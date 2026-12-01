import 'server-only';
import {z} from 'zod';
import {prisma} from '@/lib/prisma';
import type {Prisma} from '@/generated/prisma/client';
import {can,type SessionUser} from '@/lib/permissions';
import {currentPilotGate} from '@/server/pilot/approval';
const limit=z.number().multipleOf(0.01).min(0).max(99999999.99).nullable().default(null);
export const financialConfigSchema=z.object({
 consolidatedEncounters:z.boolean().default(false),
 printFooter:z.string().trim().max(500).default(""),
 stockLowThreshold:z.number().int().min(0).max(1000000).default(10),
 taxRates:z.array(z.object({code:z.string().trim().min(1).max(40),label:z.string().trim().min(1).max(100),rate:z.number().multipleOf(0.01).min(0).max(100)})).max(30).default([]),
 limits:z.array(z.object({roleId:z.string().min(1),discountAmount:limit,discountPercent:z.number().multipleOf(0.01).min(0).max(100).nullable().default(null),refundAmount:limit,refundPercent:z.number().multipleOf(0.01).min(0).max(100).nullable().default(null)})).max(100).default([]),
}).refine(v=>new Set(v.taxRates.map(r=>r.code)).size===v.taxRates.length,'Tax codes must be unique').refine(v=>new Set(v.limits.map(r=>r.roleId)).size===v.limits.length,'Configure one limit per role');
export async function financialConfig(tx:Prisma.TransactionClient){const row=await tx.clinicSettings.findFirst({select:{financialConfig:true}});return financialConfigSchema.parse(row?.financialConfig??{});}
export async function consolidatedEncounterDefault(tx:Prisma.TransactionClient){return (await financialConfig(tx)).consolidatedEncounters;}
export async function authorizeFinancialAmount(tx:Prisma.TransactionClient,actor:SessionUser,kind:'DISCOUNT'|'REFUND',amount:Prisma.Decimal,base:Prisma.Decimal){
 if(!can(actor,kind==='DISCOUNT'?'billing.discount':'billing.refund'))throw new Error('Financial authorization permission required.');
 const role=await tx.role.findUniqueOrThrow({where:{name:actor.role.name},select:{id:true}});
 const config=await financialConfig(tx),rule=config.limits.find(r=>r.roleId===role.id),admin=['ADMIN','SUPER_ADMIN'].includes(actor.role.name);
 if(!admin&&(!rule||!await currentPilotGate(tx,'FINANCIAL')||!await currentPilotGate(tx,'PRODUCTION_RELEASE')))throw new Error('Administrator approval is required until current hospital financial limits are approved.');
 if(rule){const max=kind==='DISCOUNT'?rule.discountAmount:rule.refundAmount,percent=kind==='DISCOUNT'?rule.discountPercent:rule.refundPercent;
  if(!admin&&max===null&&percent===null)throw new Error('No discretionary limit is approved for this role.');
  if(max!==null&&amount.gt(max)||percent!==null&&(base.lte(0)||amount.mul(100).gt(base.mul(percent))))throw new Error('Amount exceeds the configured role limit. Request authorized approval.');
 }
}
export async function getFinancialConfig(){return prisma.$transaction(tx=>financialConfig(tx));}
