'use server';
import {z} from 'zod';
import {revalidatePath} from 'next/cache';
import {requirePermission} from '@/lib/auth/guard';
import {prisma,requestBranch} from '@/lib/prisma';
import {financialConfig,financialConfigSchema} from './config';
import type {Prisma} from '@/generated/prisma/client';
import type {SessionUser} from '@/lib/permissions';
async function administrator(){const actor=await requirePermission('settings.edit');if(!['ADMIN','SUPER_ADMIN'].includes(actor.role.name))throw new Error('Hospital administrator configuration access required.');return actor;}
async function audit(tx:Prisma.TransactionClient,actor:SessionUser,entityType:string,entityId:string,before:unknown,after:unknown){await tx.activityLog.create({data:{userId:actor.id,action:'CONFIGURE',entityType,entityId,metadata:JSON.parse(JSON.stringify({before,after}))}});}
async function configure(form:FormData,section:'mode'|'tax'|'limit'){
 const actor=await administrator();await prisma.$transaction(async tx=>{
  const settings=await tx.clinicSettings.findFirstOrThrow();await tx.$queryRaw`SELECT id FROM "ClinicSettings" WHERE id=${settings.id} FOR UPDATE`;
  const before=await financialConfig(tx);let after={...before};
  if(section==='mode')after={...after,consolidatedEncounters:form.get('consolidatedEncounters')==='on',printFooter:form.get("printFooter")===null?before.printFooter:String(form.get("printFooter")),stockLowThreshold:form.get('stockLowThreshold')===null?before.stockLowThreshold:Number(form.get('stockLowThreshold'))};
  if(section==='tax'){
   const value=financialConfigSchema.shape.taxRates.unwrap().element.parse({code:form.get('code'),label:form.get('label'),rate:Number(form.get('rate'))});
   after={...after,taxRates:[...after.taxRates.filter(t=>t.code!==value.code),...(form.get('remove')==='on'?[]:[value])]};
  }
  if(section==='limit'){
   const number=(key:string)=>form.get(key)===''||form.get(key)===null?null:Number(form.get(key));
   const roleId=z.string().min(1).parse(form.get('roleId'));await tx.role.findUniqueOrThrow({where:{id:roleId}});
   const value=financialConfigSchema.shape.limits.unwrap().element.parse({roleId,discountAmount:number('discountAmount'),discountPercent:number('discountPercent'),refundAmount:number('refundAmount'),refundPercent:number('refundPercent')});
   after={...after,limits:[...after.limits.filter(r=>r.roleId!==roleId),...(form.get('remove')==='on'?[]:[value])]};
  }
  after=financialConfigSchema.parse(after);await tx.clinicSettings.update({where:{id:settings.id},data:{financialConfig:after}});await audit(tx,actor,'FinancialPolicy',settings.id,before,after);
 });revalidatePath('/settings/financial');revalidatePath('/pilot-acceptance');
}
export async function saveBillingMode(form:FormData){await configure(form,'mode');}
export async function saveTaxRate(form:FormData){await configure(form,'tax');}
export async function saveRoleLimit(form:FormData){await configure(form,'limit');}
export async function savePriceList(form:FormData){
 const actor=await administrator(),branchId=await requestBranch();const name=z.string().trim().min(2).max(120).parse(form.get('name')),active=form.get('active')==='on';
 await prisma.$transaction(async tx=>{const before=await tx.priceList.findUnique({where:{branchId_name:{branchId,name}}});const after=await tx.priceList.upsert({where:{branchId_name:{branchId,name}},create:{name,active},update:{active}});await audit(tx,actor,'PriceList',after.id,before,after)});revalidatePath('/settings/financial');
}
export async function savePriceListItem(form:FormData){
 const actor=await administrator();const data=z.object({priceListId:z.string().min(1),serviceId:z.string().min(1),price:z.string().regex(/^\d{1,8}(\.\d{1,2})?$/)}).parse(Object.fromEntries(form));
 await prisma.$transaction(async tx=>{await tx.priceList.findUniqueOrThrow({where:{id:data.priceListId}});await tx.service.findUniqueOrThrow({where:{id:data.serviceId}});const key={priceListId:data.priceListId,serviceId:data.serviceId},before=await tx.priceListItem.findUnique({where:{priceListId_serviceId:key}});const after=await tx.priceListItem.upsert({where:{priceListId_serviceId:key},create:data,update:{price:data.price}});await audit(tx,actor,'PriceListItem',after.id,before,after)});revalidatePath('/settings/financial');
}
