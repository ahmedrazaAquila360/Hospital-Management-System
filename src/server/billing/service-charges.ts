"use server";

import {revalidatePath} from "next/cache";
import {redirect} from "next/navigation";
import {requirePermission} from "@/lib/auth/guard";
import {prisma} from "@/lib/prisma";
import {z} from "zod";

export async function recordServiceCharge(form:FormData){
 const actor=await requirePermission("billing.create");
 const {createServiceCharge}=await import('./charge-transaction');await createServiceCharge(Object.fromEntries(form),actor);
 revalidatePath('/billing/service-charges');
}

export async function postConsolidatedCharges(form:FormData){
 const actor=await requirePermission('billing.create');
 const {consolidateServiceCharges}=await import('./charge-transaction');
 const invoice=await consolidateServiceCharges(z.string().min(1).parse(form.get('patientId')),z.uuid().parse(form.get('requestId')),actor,String(form.get('encounterId')||'')||undefined);
 revalidatePath('/billing/service-charges');revalidatePath('/billing/invoices');redirect('/billing/invoices/'+invoice.id);
}

export async function voidPendingServiceCharge(form:FormData){
 const actor=await requirePermission("billing.create");
 if(!["ADMIN","SUPER_ADMIN"].includes(actor.role.name))throw new Error("Administrator approval is required to void a charge.");
 const data=z.object({id:z.string().min(1),reason:z.string().trim().min(3).max(500)}).parse(Object.fromEntries(form));
 await prisma.$transaction(async tx=>{
  const charge=await tx.serviceCharge.update({where:{id:data.id,status:"PENDING"},data:{status:"VOIDED",voidedAt:new Date(),voidReason:data.reason}});
  await tx.activityLog.create({data:{userId:actor.id,action:"VOID",entityType:"ServiceCharge",entityId:charge.id,metadata:{reason:data.reason,amount:charge.amount.toFixed(2)}}});
 });revalidatePath("/billing/service-charges");
}
