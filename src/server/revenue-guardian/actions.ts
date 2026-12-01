"use server";
import {guardianConfigSchema} from "./config";
import {z} from "zod";
import {revalidatePath} from "next/cache";
import {requirePermission} from "@/lib/auth/guard";
import {prisma} from "@/lib/prisma";
import {scanRevenueGuardian} from "./scan";
export async function runGuardianScan(){const actor=await requirePermission("billing.guardianManage");await scanRevenueGuardian(actor.id);revalidatePath("/billing/guardian");}
export async function reviewGuardianAlert(form:FormData){
 const actor=await requirePermission("billing.guardian");
 const data=z.object({id:z.string().min(1),status:z.enum(["REVIEWED","DISMISSED"]),assigneeId:z.string().optional(),reason:z.string().optional()}).parse(Object.fromEntries(form));
 const {reviewAlert}=await import('./review');await reviewAlert(data,actor);revalidatePath("/billing/guardian");
}

export async function saveGuardianConfig(form:FormData){
 const actor=await requirePermission("billing.guardianManage");
 const optional=(key:string)=>{const value=form.get(key);return value===""||value===null?null:Number(value)};
 const config=guardianConfigSchema.parse({enabled:form.get("enabled")==="on",discountAmount:optional("discountAmount"),discountPercent:optional("discountPercent"),refundAmount:optional("refundAmount"),approvedByOperator:false});
 await prisma.$transaction(async tx=>{
  const key=await tx.clinicSettings.findFirstOrThrow({select:{id:true}});
  await tx.$queryRaw`SELECT id FROM "ClinicSettings" WHERE id=${key.id} FOR UPDATE`;
  const settings=await tx.clinicSettings.findUniqueOrThrow({where:{id:key.id},select:{id:true,guardianConfig:true}});
  const after={...config,rules:guardianConfigSchema.parse(settings.guardianConfig??{}).rules};
  await tx.clinicSettings.update({where:{id:settings.id},data:{guardianConfig:after}});
  await tx.activityLog.create({data:{userId:actor.id,action:"CONFIGURE",entityType:"RevenueGuardian",metadata:{before:settings.guardianConfig??{},after}}});
 });revalidatePath("/billing/guardian");
}

export async function saveGuardianRule(form:FormData){
 const actor=await requirePermission('billing.guardianManage');const {GUARDIAN_RULES}=await import('./rules');
 const rule=z.enum(GUARDIAN_RULES).parse(form.get('rule'));
 await prisma.$transaction(async tx=>{const row=await tx.clinicSettings.findFirstOrThrow();await tx.$queryRaw`SELECT id FROM "ClinicSettings" WHERE id=${row.id} FOR UPDATE`;const current=await tx.clinicSettings.findUniqueOrThrow({where:{id:row.id},select:{guardianConfig:true}});const before=guardianConfigSchema.parse(current.guardianConfig??{});
 const after=guardianConfigSchema.parse({...before,approvedByOperator:false,rules:{...before.rules,[rule]:{enabled:form.get('enabled')==='on',severity:form.get('severity')||null,minImpact:form.get('minImpact')?Number(form.get('minImpact')):null}}});
 await tx.clinicSettings.update({where:{id:row.id},data:{guardianConfig:after}});await tx.activityLog.create({data:{userId:actor.id,action:'CONFIGURE_RULE',entityType:'RevenueGuardian',metadata:{before,after}}});});revalidatePath('/billing/guardian');revalidatePath('/pilot-acceptance');
}
