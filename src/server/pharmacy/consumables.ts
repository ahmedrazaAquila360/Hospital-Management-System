import 'server-only';
import {z} from 'zod';
import {createHash} from 'node:crypto';
import {prisma,requestBranch} from '@/lib/prisma';
import {can,type SessionUser} from '@/lib/permissions';
import {stockContext} from './stock-context';
import {addEpisodeLine,encounterPatient} from '@/server/billing/episode';
import {assertProductionPolicy} from '@/server/pilot/approval';
export async function sellConsumable(input:Record<string,unknown>,actor:SessionUser){
 if(!can(actor,'pharmacy.view')||!can(actor,'pharmacy.edit'))throw new Error('Pharmacy sales permission required.');await assertProductionPolicy('FINANCIAL');
 const data=z.object({requestId:z.uuid(),patientCode:z.string().trim().min(1),batchId:z.string().min(1),quantity:z.coerce.number().int().min(1).max(1000000),encounterId:z.string().optional()}).parse(input);
 if(!data.encounterId)delete data.encounterId;const branchId=await requestBranch(),hash=createHash('sha256').update(JSON.stringify(data)).digest('hex');
 return prisma.$transaction(async tx=>{
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${branchId+':stock-sale:'+data.requestId},0))::text`;
  const prior=await tx.stockSale.findUnique({where:{branchId_requestId:{branchId,requestId:data.requestId}}});if(prior){if(prior.requestHash!==hash)throw new Error('Sale submission already used with different details.');return prior;}
  const patient=await tx.patient.findFirstOrThrow({where:{patientCode:data.patientCode,archivedAt:null},select:{id:true}});
  const settings=await tx.clinicSettings.findFirstOrThrow({select:{timeZone:true}}),today=new Intl.DateTimeFormat('en-CA',{timeZone:settings.timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  await stockContext(tx,actor.id,'DISPENSE',data.requestId,'Consumable sale');
  const batch=await tx.pharmacyBatch.update({where:{id:data.batchId,quantity:{gte:data.quantity},expiry:{gte:new Date(today)},medication:{kind:'CONSUMABLE'}},data:{quantity:{decrement:data.quantity}},include:{medication:true}});
  let context;if(data.encounterId)context=await encounterPatient(tx,data.encounterId,patient.id,true);
  const amount=batch.price.mul(data.quantity);if(amount.gt('99999999.99'))throw new Error('Sale exceeds invoice limit.');
  let invoice,item;
  if(context?.consolidatedBilling){const posted=await addEpisodeLine(tx,{encounterId:context.id,patientId:patient.id,doctorId:context.appointment?.dentistId??context.admission!.doctorId,actorId:actor.id,source:'STOCK-'+data.requestId,category:'CONSUMABLE',description:batch.medication.brand+' · '+batch.lot,price:batch.price,quantity:data.quantity});invoice=posted.invoice;item=posted.item;}
  else{invoice=await tx.invoice.create({data:{invoiceNumber:'STOCK-'+data.requestId,patientId:patient.id,createdById:actor.id,subtotal:amount,total:amount,status:amount.isZero()?'PAID':'UNPAID',items:{create:{sourceKey:'STOCK-'+data.requestId,sourceCategory:'CONSUMABLE',description:batch.medication.brand+' · '+batch.lot,quantity:data.quantity,unitPrice:batch.price,amount}}},include:{items:true}});item=invoice.items[0];}
  const sale=await tx.stockSale.create({data:{requestId:data.requestId,requestHash:hash,batchId:batch.id,invoiceId:invoice.id,invoiceItemId:item.id,quantity:data.quantity,createdById:actor.id}});
  await tx.activityLog.create({data:{userId:actor.id,action:'SALE',entityType:'StockSale',entityId:sale.id,metadata:{batchId:batch.id,quantity:data.quantity,invoiceId:invoice.id}}});return sale;
 });
}
export async function returnConsumable(input:Record<string,unknown>,actor:SessionUser){
 if(!can(actor,'pharmacy.edit'))throw new Error('Pharmacy return permission required.');await assertProductionPolicy('FINANCIAL');
 const data=z.object({id:z.string().min(1),quantity:z.coerce.number().int().positive(),expected:z.coerce.number().int().min(0),reason:z.string().trim().min(3).max(500),restock:z.boolean()}).parse(input);
 return prisma.$transaction(async tx=>{
  const ref=await tx.stockSale.findUniqueOrThrow({where:{id:data.id},select:{batchId:true}});await tx.$queryRaw`SELECT id FROM "PharmacyBatch" WHERE id=${ref.batchId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "StockSale" WHERE id=${data.id} FOR UPDATE`;
  const sale=await tx.stockSale.findUniqueOrThrow({where:{id:data.id},include:{invoiceItem:true}});if(sale.returned!==data.expected||data.quantity>sale.quantity-sale.returned)throw new Error('Return quantity changed or exceeds the sale.');
  await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id=${sale.invoiceId} FOR UPDATE`;
  const invoice=await tx.invoice.findUniqueOrThrow({where:{id:sale.invoiceId},include:{payments:true}});if(invoice.voidedAt)throw new Error('This invoice has been voided.');
  const credit=sale.invoiceItem.unitPrice.mul(data.quantity),total=invoice.total.minus(credit),paid=invoice.payments.reduce((n,p)=>n.plus(p.amount),credit.mul(0));
  if(total.lt(0))throw new Error("Return exceeds the current invoice total. An authorized billing review is required.");
  await tx.invoice.update({where:{id:invoice.id},data:{subtotal:{decrement:credit},total,status:paid.gte(total)?'PAID':paid.gt(0)?'PARTIALLY_PAID':'UNPAID',items:{create:{description:'Consumable return · '+data.reason,sourceKey:'RETURN-STOCK-'+sale.id+'-'+(sale.returned+data.quantity),sourceCategory:'CONSUMABLE',quantity:-data.quantity,unitPrice:sale.invoiceItem.unitPrice,amount:credit.neg()}}}});
  await tx.stockSale.update({where:{id:sale.id},data:{returned:{increment:data.quantity}}});
  await stockContext(tx,actor.id,'SALE_RETURN',sale.id,data.reason);if(data.restock)await tx.pharmacyBatch.update({where:{id:sale.batchId},data:{quantity:{increment:data.quantity}}});
  await tx.activityLog.create({data:{userId:actor.id,entityType:'StockSale',entityId:sale.id,action:'RETURN',metadata:{quantity:data.quantity,restock:data.restock,credit:credit.toFixed(2),reason:data.reason}}});
 });
}
