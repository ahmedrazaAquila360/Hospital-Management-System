import "server-only";
import {prisma,requestBranch} from "@/lib/prisma";
import {getGuardianConfig} from "./config";
import {Prisma} from "@/generated/prisma/client";

type Candidate={rule:string;sourceId:string;patientId:string|null;evidence:Prisma.InputJsonValue;impact:Prisma.Decimal|null;severity:"HIGH"|"MEDIUM"|"LOW";};
const money=(value:Prisma.Decimal)=>value.toFixed(2);
/** Deterministic branch scan; no financial write is performed. Only released lab results are chargeable. */
export async function scanRevenueGuardian(actorId:string){
 const branchId=await requestBranch();
 const config=await getGuardianConfig();
 if(!config.enabled)return {candidates:0,created:0};
 const [labs,appointments,fills,invoices,admissions,services]=await Promise.all([
  prisma.labOrder.findMany({where:{status:"RELEASED"},include:{encounter:{include:{appointment:true,admission:true}}}}),
  prisma.appointment.findMany({where:{status:"COMPLETED",type:"CONSULTATION"},include:{dentist:{include:{doctorProfile:true}}}}),
  prisma.dispensing.findMany({include:{invoice:{include:{items:true}},batch:{include:{medication:true}},medicine:{include:{prescription:true}}}}),
  prisma.invoice.findMany({where:{voidedAt:null,OR:[{discount:{gt:0}},{payments:{some:{amount:{lt:0}}}}]},include:{payments:true,approvalRequests:{where:{status:"APPLIED"}}}}),
  prisma.admission.findMany({where:{status:"DISCHARGED"},select:{id:true,number:true,patientId:true,encounter:{select:{id:true,consolidatedBilling:true}}}}),
  prisma.serviceCharge.findMany({where:{status:{in:["PENDING","POSTED"]}},include:{service:{select:{name:true}}}}),
 ]);
 const candidates:Candidate[]=[];
 for(const service of services){
  if(service.invoiceItemId)continue;
  candidates.push({rule:"SERVICE_CHARGE_UNBILLED",sourceId:service.id,patientId:service.patientId,evidence:{service:service.service.name,quantity:service.quantity,unitPrice:money(service.unitPrice),chargeStatus:service.status,calculation:"Quantity multiplied by recorded service unit price plus snapshotted tax"},impact:service.amount.plus(service.taxAmount),severity:"HIGH"});
 }
 const duplicateItems=await prisma.invoiceItem.groupBy({by:["treatmentId"],where:{treatmentId:{not:null},invoice:{voidedAt:null}},_count:{_all:true},having:{treatmentId:{_count:{gt:1}}}});
 for(const group of duplicateItems){
  if(!group.treatmentId)continue;
  const lines=await prisma.invoiceItem.findMany({where:{treatmentId:group.treatmentId,invoice:{voidedAt:null}},include:{invoice:{select:{patientId:true}}}});
  const overage=lines.slice(1).reduce((sum,line)=>sum.plus(line.amount),new Prisma.Decimal(0));
  candidates.push({rule:"DUPLICATE_TREATMENT_CHARGE",sourceId:group.treatmentId,patientId:lines[0]?.invoice.patientId??null,evidence:{invoiceItemIds:lines.map(l=>l.id),count:lines.length,calculation:"Sum of duplicate lines after the first"},impact:overage.gt(0)?overage:null,severity:"HIGH"});
 }
 for(const order of labs){
  if(order.price.lte(0))continue; // Free tests are not revenue leakage.
  const patientId=order.encounter.appointment?.patientId??order.encounter.admission?.patientId;
  const exists=patientId?await prisma.invoice.findFirst({where:{patientId,voidedAt:null,OR:[{invoiceNumber:"LAB-"+order.id,items:{some:{quantity:{gt:0},amount:{equals:order.price}}}},{items:{some:{sourceKey:"LAB-"+order.id,quantity:{gt:0},amount:{equals:order.price}}}}]},select:{id:true}}):null;
  if(!exists)candidates.push({rule:"RELEASED_LAB_UNBILLED",sourceId:order.id,patientId:order.encounter.appointment?.patientId??order.encounter.admission?.patientId??null,evidence:{status:order.status,testId:order.testId,expectedSource:"LAB-"+order.id,price:money(order.price),calculation:"Released test price without a matching invoice"},impact:order.price,severity:"HIGH"});
 }
 for(const appt of appointments){
  const fee=appt.dentist.doctorProfile?.consultationFee;
  if(!fee||fee.lte(0))continue;
  // Historical consultation fees are retained in invoice lines; do not reprice them
  // from the current doctor fee. An empty/voided/wrong-patient header is not a charge.
  const exists=await prisma.invoice.findFirst({where:{patientId:appt.patientId,voidedAt:null,OR:[{invoiceNumber:"OPD-"+appt.id,items:{some:{quantity:{gt:0},amount:{gt:0}}}},{items:{some:{sourceKey:"OPD-"+appt.id,quantity:{gt:0},amount:{gt:0}}}}]},select:{id:true}});
  if(!exists)candidates.push({rule:"COMPLETED_CONSULTATION_UNBILLED",sourceId:appt.id,patientId:appt.patientId,evidence:{expectedSource:"OPD-"+appt.id,configuredFee:money(fee)},impact:fee,severity:"HIGH"});
 }
 for(const fill of fills){
  const original=fill.invoiceItemId?fill.invoice.items.find(i=>i.id===fill.invoiceItemId):fill.invoice.items.find(i=>i.quantity>0);
  const expected=(original?.unitPrice??fill.batch.price).mul(fill.quantity-fill.returned);
  const fillLines=fill.invoiceItemId?fill.invoice.items.filter(i=>i.id===fill.invoiceItemId||i.sourceKey?.startsWith("RETURN-PH-"+fill.medicineId+"-")):fill.invoice.items;
  const billed=fillLines.reduce((sum,item)=>sum.plus(item.amount),new Prisma.Decimal(0));
  if(!billed.eq(expected))candidates.push({rule:"DISPENSE_BILL_MISMATCH",sourceId:fill.id,patientId:fill.medicine.prescription.patientId,evidence:{quantity:fill.quantity,returned:fill.returned,unitPrice:money(original?.unitPrice??fill.batch.price),expected:money(expected),invoiceId:fill.invoiceId,billed:money(billed),calculation:"(Dispensed quantity minus returned quantity) multiplied by unit price"},impact:expected.minus(billed).gt(0)?expected.minus(billed):null,severity:"HIGH"});
 }
 for(const invoice of invoices){
  if(invoice.discount.gt(0)){
   const auth=invoice.authorization as {discountPermission?:boolean;discount?:string}|null;
   const initial=auth?.discountPermission?new Prisma.Decimal(auth.discount??0):new Prisma.Decimal(0);
   const approved=invoice.approvalRequests.filter(a=>a.kind==="DISCOUNT").reduce((sum,a)=>sum.plus(a.amount),initial);
   if(approved.lt(invoice.discount) || (config.approvedByOperator && ((config.discountAmount!==null && invoice.discount.gt(config.discountAmount)) || (config.discountPercent!==null && invoice.subtotal.gt(0) && invoice.discount.div(invoice.subtotal).mul(100).gt(config.discountPercent)))))candidates.push({rule:"DISCOUNT_REVIEW",sourceId:invoice.id,patientId:invoice.patientId,evidence:{invoiceNumber:invoice.invoiceNumber,discount:money(invoice.discount),authorizedAmount:money(approved)},impact:invoice.discount.minus(approved).gt(0)?invoice.discount.minus(approved):invoice.discount,severity:"MEDIUM"});
  }
  for(const refund of invoice.payments.filter(p=>p.amount.lt(0))){
   const approved=invoice.approvalRequests.some(a=>a.kind==="REFUND"&&a.appliedPaymentId===refund.id);
   if(!approved || (config.approvedByOperator && config.refundAmount!==null && refund.amount.abs().gt(config.refundAmount)))candidates.push({rule:"REFUND_REVIEW",sourceId:refund.id,patientId:invoice.patientId,evidence:{invoiceId:invoice.id,refundAmount:money(refund.amount.abs()),reasonRecorded:!!refund.reference,approvalRecorded:approved},impact:refund.amount.abs(),severity:"MEDIUM"});
  }
 }
 for(const admission of admissions){
  const exists=await prisma.invoice.findFirst({where:{patientId:admission.patientId,voidedAt:null,...(admission.encounter?.consolidatedBilling?{encounterId:admission.encounter.id}:{invoiceNumber:"IPD-"+admission.number})},select:{id:true}});
  const pending=await prisma.serviceCharge.findMany({where:{status:"PENDING",...(admission.encounter?{encounterId:admission.encounter.id}:{id:{in:[]}})}});
  if(pending.length)candidates.push({rule:"DISCHARGED_PENDING_CHARGES",sourceId:admission.id,patientId:admission.patientId,evidence:{admissionNumber:admission.number,chargeIds:pending.map(c=>c.id),calculation:"Sum of linked pending charges including recorded tax"},impact:pending.reduce((n,c)=>n.plus(c.amount).plus(c.taxAmount),new Prisma.Decimal(0)),severity:"HIGH"});
  if(!exists)candidates.push({rule:"DISCHARGED_UNBILLED",sourceId:admission.id,patientId:admission.patientId,evidence:{admissionNumber:admission.number,expectedSource:"IPD-"+admission.number},impact:null,severity:"HIGH"});
 }
 const sales=await prisma.stockSale.findMany({include:{invoice:{include:{items:true}},invoiceItem:true}});
 for(const sale of sales){const expected=sale.invoiceItem.unitPrice.mul(sale.quantity-sale.returned),lines=sale.invoice.items.filter(i=>i.id===sale.invoiceItemId||i.sourceKey?.startsWith('RETURN-STOCK-'+sale.id+'-')),billed=lines.reduce((n,i)=>n.plus(i.amount),new Prisma.Decimal(0));if(!billed.eq(expected))candidates.push({rule:'STOCK_SALE_BILL_MISMATCH',sourceId:sale.id,patientId:sale.invoice.patientId,evidence:{invoiceId:sale.invoiceId,quantity:sale.quantity,returned:sale.returned,expected:money(expected),billed:money(billed)},impact:expected.minus(billed).abs(),severity:'HIGH'});}
 const eligible=candidates.filter(c=>{const rule=config.rules[c.rule];return rule?.enabled!==false&&!(rule?.minImpact!=null&&c.impact!==null&&c.impact.abs().lt(rule.minImpact));});
 for(const c of eligible)if(config.rules[c.rule]?.severity)c.severity=config.rules[c.rule].severity!;
 candidates.splice(0,candidates.length,...eligible);
 return prisma.$transaction(async tx=>{
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${branchId+':guardian'},0))::text`;
  const active=new Set(candidates.map(c=>c.rule+':'+c.sourceId));
  const existing=await tx.revenueAlert.findMany({where:{status:{in:["OPEN","REVIEWED"]}}});
  for(const alert of existing)if(!active.has(alert.rule+':'+alert.sourceId))await tx.revenueAlert.update({where:{id:alert.id},data:{status:"RESOLVED",resolvedAt:new Date()}});
  let created=0;
  for(const item of candidates){
   const old=await tx.revenueAlert.findUnique({where:{branchId_rule_sourceId:{branchId,rule:item.rule,sourceId:item.sourceId}}});
   if(!old){await tx.revenueAlert.create({data:{...item,branchId}});created++;}
   else if(old.status!=="DISMISSED")await tx.revenueAlert.update({where:{id:old.id},data:{...(old.status==="RESOLVED"?{status:"OPEN",resolvedAt:null}:{}),severity:item.severity,evidence:item.evidence,impact:item.impact}});
  }
  await tx.activityLog.create({data:{userId:actorId,action:"SCAN",entityType:"RevenueGuardian",metadata:{candidates:candidates.length,created,resolved:existing.filter(a=>!active.has(a.rule+':'+a.sourceId)).length}}});
  return {candidates:candidates.length,created};
 });
}
