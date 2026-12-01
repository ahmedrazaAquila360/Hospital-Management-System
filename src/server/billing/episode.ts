import 'server-only';
import {Prisma} from '@/generated/prisma/client';
export async function encounterPatient(tx:Prisma.TransactionClient,id:string,patientId:string,open=false){
 let row=await tx.encounter.findUniqueOrThrow({where:{id},include:{appointment:true,admission:true}});
 if(open){if(row.admissionId)await tx.$queryRaw`SELECT id FROM "Admission" WHERE id=${row.admissionId} FOR UPDATE`;else if(row.appointmentId)await tx.$queryRaw`SELECT id FROM "Appointment" WHERE id=${row.appointmentId} FOR UPDATE`;await tx.$queryRaw`SELECT id FROM "Encounter" WHERE id=${id} FOR UPDATE`;row=await tx.encounter.findUniqueOrThrow({where:{id},include:{appointment:true,admission:true}});}
 if((row.appointment?.patientId??row.admission?.patientId)!==patientId)throw new Error('Patient must match the selected encounter.');
 if(open&&(row.admission?.dischargedAt||row.admission?.status==='CANCELLED'||row.appointment&&['CANCELLED','NO_SHOW','COMPLETED'].includes(row.appointment.status)))throw new Error('This encounter is closed for new charges.');
 return row;
}
export async function episodeInvoice(tx:Prisma.TransactionClient,encounterId:string,patientId:string,doctorId:string,actorId:string){
 await encounterPatient(tx,encounterId,patientId);
 await tx.$queryRaw`SELECT id FROM "Encounter" WHERE id=${encounterId} FOR UPDATE`;
 const invoice=await tx.invoice.upsert({where:{encounterId},update:{},create:{encounterId,invoiceNumber:'EP-'+encounterId,patientId,dentistId:doctorId,createdById:actorId,subtotal:0,total:0,status:'PAID'}});
 await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id=${invoice.id} FOR UPDATE`;
 if(invoice.voidedAt)throw new Error('This encounter invoice has been voided.');return invoice;
}
export async function refreshEpisodeTotal(tx:Prisma.TransactionClient,id:string){
 const invoice=await tx.invoice.findUniqueOrThrow({where:{id},include:{items:true,payments:true}});
 const subtotal=invoice.items.reduce((n,i)=>n.plus(i.amount),new Prisma.Decimal(0));
 const total=subtotal.minus(invoice.discount).plus(invoice.tax);if(total.lt(0)||total.gt('99999999.99'))throw new Error('Consolidated invoice total is outside supported bounds.');
 const paid=invoice.payments.reduce((n,p)=>n.plus(p.amount),new Prisma.Decimal(0));
 return tx.invoice.update({where:{id},data:{subtotal,total,status:paid.gte(total)?'PAID':paid.gt(0)?'PARTIALLY_PAID':'UNPAID'}});
}
export async function addEpisodeLine(tx:Prisma.TransactionClient,input:{encounterId:string;patientId:string;doctorId:string;actorId:string;source:string;category:string;description:string;price:Prisma.Decimal;quantity:number;tax?:Prisma.Decimal}){
 const invoice=await episodeInvoice(tx,input.encounterId,input.patientId,input.doctorId,input.actorId);
 const prior=await tx.invoiceItem.findFirst({where:{sourceKey:input.source}});
 if(prior){if(prior.invoiceId!==invoice.id||prior.quantity!==input.quantity||!prior.unitPrice.equals(input.price))throw new Error('Charge source already posted with different details.');return {invoice,item:prior};}
 const item=await tx.invoiceItem.create({data:{invoiceId:invoice.id,sourceKey:input.source,sourceCategory:input.category,description:input.description,quantity:input.quantity,unitPrice:input.price,amount:input.price.mul(input.quantity)}});
 if(input.tax)await tx.invoice.update({where:{id:invoice.id},data:{tax:{increment:input.tax}}});
 return {invoice:await refreshEpisodeTotal(tx,invoice.id),item};
}
export async function postPendingEpisodeCharges(tx:Prisma.TransactionClient,encounterId:string,patientId:string,doctorId:string,actorId:string){
 const charges=await tx.serviceCharge.findMany({where:{encounterId,status:'PENDING'},include:{service:true},orderBy:{id:'asc'}});
 for(const charge of charges){await tx.$queryRaw`SELECT id FROM "ServiceCharge" WHERE id=${charge.id} FOR UPDATE`;const current=await tx.serviceCharge.findUniqueOrThrow({where:{id:charge.id}});if(current.status!=='PENDING')continue;
  const posted=await addEpisodeLine(tx,{encounterId,patientId,doctorId,actorId,source:'SERVICE-'+charge.id,category:charge.service.category,description:charge.service.name,price:charge.unitPrice,quantity:charge.quantity,tax:charge.taxAmount});
  await tx.serviceCharge.update({where:{id:charge.id,status:'PENDING'},data:{status:'POSTED',invoiceItemId:posted.item.id,postedAt:new Date()}});
  await tx.activityLog.create({data:{userId:actorId,action:'POST',entityType:'ServiceCharge',entityId:charge.id,metadata:{invoiceId:posted.invoice.id,encounterId}}});
 }
}
