import 'server-only';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {Prisma} from '@/generated/prisma/client';
import {prisma,requestBranch} from '@/lib/prisma';
import {can,type SessionUser} from '@/lib/permissions';
import {financialConfig} from './config';
import {addEpisodeLine,encounterPatient} from './episode';
import {assertProductionPolicy} from '@/server/pilot/approval';
const schema=z.object({requestId:z.uuid(),patientId:z.string().min(1),serviceId:z.string().min(1),quantity:z.coerce.number().int().min(1).max(100),encounterId:z.string().optional(),priceListId:z.string().optional(),taxCode:z.string().optional()});
export async function createServiceCharge(input:Record<string,unknown>,actor:SessionUser){
 if(!can(actor,'billing.create'))throw new Error('Service charge permission required.');await assertProductionPolicy('FINANCIAL');
 const data=schema.parse(input);for(const key of ['encounterId','priceListId','taxCode']as const)if(!data[key])delete data[key];
 const branchId=await requestBranch(),hash=createHash('sha256').update(JSON.stringify(data)).digest('hex');
 return prisma.$transaction(async tx=>{
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${branchId+':service-request:'+data.requestId},0))::text`;
  const prior=await tx.serviceCharge.findUnique({where:{branchId_requestId:{branchId,requestId:data.requestId}}});if(prior){if(prior.requestHash!==hash)throw new Error('Submission already used with different service details.');return prior;}
  await tx.patient.findFirstOrThrow({where:{id:data.patientId,archivedAt:null},select:{id:true}});
  if(data.encounterId)await encounterPatient(tx,data.encounterId,data.patientId,true);
  const service=await tx.service.findFirstOrThrow({where:{id:data.serviceId,active:true}});let price=service.price;
  if(data.priceListId){await tx.priceList.findFirstOrThrow({where:{id:data.priceListId,active:true}});price=(await tx.priceListItem.findUniqueOrThrow({where:{priceListId_serviceId:{priceListId:data.priceListId,serviceId:data.serviceId}}})).price;}
  const config=await financialConfig(tx),tax=data.taxCode?config.taxRates.find(t=>t.code===data.taxCode):undefined;if(data.taxCode&&!tax)throw new Error('Select a configured tax code.');
  const amount=price.mul(data.quantity),taxRate=new Prisma.Decimal(tax?.rate??0),taxAmount=amount.mul(taxRate).div(100).toDecimalPlaces(2);
  if(amount.plus(taxAmount).gt('99999999.99'))throw new Error('Service charge exceeds supported amount.');
  const charge=await tx.serviceCharge.create({data:{requestId:data.requestId,requestHash:hash,patientId:data.patientId,serviceId:service.id,quantity:data.quantity,unitPrice:price,amount,encounterId:data.encounterId,priceListId:data.priceListId,taxRate,taxAmount,createdById:actor.id}});
  await tx.activityLog.create({data:{userId:actor.id,action:'RECORD',entityType:'ServiceCharge',entityId:charge.id,metadata:{requestId:data.requestId,encounterId:data.encounterId??null,unitPrice:price.toFixed(2),taxRate:taxRate.toString(),taxAmount:taxAmount.toFixed(2)}}});return charge;
 });
}
export async function consolidateServiceCharges(patientId:string,requestId:string,actor:SessionUser,encounterId?:string){
 if(!can(actor,'billing.create'))throw new Error('Billing permission required.');z.uuid().parse(requestId);await assertProductionPolicy('FINANCIAL');const branchId=await requestBranch();
 return prisma.$transaction(async tx=>{
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${branchId+':consolidate-request:'+requestId},0))::text`;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${branchId+':consolidate:'+patientId},0))::text`;
  const requestHash=createHash('sha256').update(JSON.stringify({patientId,encounterId:encounterId||null})).digest('hex');
  const prior=await tx.activityLog.findFirst({where:{entityType:'Invoice',action:'CONSOLIDATE',metadata:{path:['requestId'],equals:requestId}}});
  if(prior){const m=prior.metadata as {requestHash:string};if(m.requestHash!==requestHash)throw new Error('Submission already used with different consolidation details.');return tx.invoice.findUniqueOrThrow({where:{id:prior.entityId!}});}
  if(encounterId)await encounterPatient(tx,encounterId,patientId,true);
  const charges=await tx.serviceCharge.findMany({where:{patientId,status:'PENDING',...(encounterId?{encounterId}:{OR:[{encounterId:null},{encounter:{is:{consolidatedBilling:false}}}]})},include:{service:true},orderBy:{id:'asc'}});if(!charges.length)throw new Error('No pending service charges for this selection.');
  for(const c of charges)await tx.$queryRaw`SELECT id FROM "ServiceCharge" WHERE id=${c.id} FOR UPDATE`;
  let invoice;
  if(encounterId){const context=await encounterPatient(tx,encounterId,patientId);if(!context.consolidatedBilling)throw new Error('This encounter uses retained separate-invoice billing. Post patient service charges separately.');
   for(const c of charges){if(c.status!=='PENDING')throw new Error('Charges changed. Reload.');const posted=await addEpisodeLine(tx,{encounterId,patientId,doctorId:context.appointment?.dentistId??context.admission!.doctorId,actorId:actor.id,source:'SERVICE-'+c.id,category:c.service.category,description:c.service.name,price:c.unitPrice,quantity:c.quantity,tax:c.taxAmount});invoice=posted.invoice;await tx.serviceCharge.update({where:{id:c.id,status:'PENDING'},data:{status:'POSTED',invoiceItemId:posted.item.id,postedAt:new Date()}});}
  }else{
   const subtotal=charges.reduce((n,c)=>n.plus(c.amount),new Prisma.Decimal(0)),tax=charges.reduce((n,c)=>n.plus(c.taxAmount),new Prisma.Decimal(0));if(subtotal.plus(tax).gt('99999999.99'))throw new Error('Invoice exceeds supported amount.');
   const [{value}]=await tx.$queryRaw<{value:bigint}[]>`SELECT nextval('hospital_invoice_number') AS value`;
   invoice=await tx.invoice.create({data:{requestId,requestHash,invoiceNumber:`HINV-${String(value).padStart(7,'0')}`,patientId,subtotal,tax,total:subtotal.plus(tax),status:subtotal.plus(tax).isZero()?'PAID':'UNPAID',createdById:actor.id}});
   for(const c of charges){const item=await tx.invoiceItem.create({data:{invoiceId:invoice.id,sourceKey:'SERVICE-'+c.id,sourceCategory:c.service.category,description:c.service.name,quantity:c.quantity,unitPrice:c.unitPrice,amount:c.amount}});await tx.serviceCharge.update({where:{id:c.id,status:'PENDING'},data:{status:'POSTED',invoiceItemId:item.id,postedAt:new Date()}});}
  }
  if(!invoice)throw new Error('No charges posted.');await tx.activityLog.create({data:{userId:actor.id,action:'CONSOLIDATE',entityType:'Invoice',entityId:invoice.id,metadata:{requestId,requestHash,chargeIds:charges.map(c=>c.id)}}});return invoice;
 });
}
