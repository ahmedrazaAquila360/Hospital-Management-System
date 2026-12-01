import 'server-only';
import {prisma} from '@/lib/prisma';
import {can,type SessionUser} from '@/lib/permissions';
import {encounterScope} from '@/server/encounters/scope';
import {calendarBounds} from '@/server/reports/calendar';
import {getFinancialConfig} from '@/server/billing/config';
export async function operationalDashboard(actor:SessionUser,day:string,zone:string){
 const {start,end}=await calendarBounds(day,day,zone),config=await getFinancialConfig();
 const [pendingLabs,lowStock,expiredStock,discounts,refunds]=await Promise.all([
  can(actor,'lab.view')?prisma.labOrder.count({where:{status:{notIn:['RELEASED','CANCELLED']},encounter:encounterScope(actor)}}):0,
  can(actor,'pharmacy.view')?prisma.pharmacyBatch.count({where:{quantity:{lt:config.stockLowThreshold}}}):0,
  can(actor,'pharmacy.view')?prisma.pharmacyBatch.count({where:{quantity:{gt:0},expiry:{lt:new Date(day)}}}):0,
  can(actor,'billing.view')?prisma.invoice.aggregate({where:{date:{gte:start,lt:end},voidedAt:null},_sum:{discount:true}}):null,
  can(actor,'billing.view')?prisma.payment.aggregate({where:{date:{gte:start,lt:end},amount:{lt:0}},_sum:{amount:true}}):null,
 ]);
 return {pendingLabs,lowStock,expiredStock,discounts:Number(discounts?._sum.discount??0),refunds:Math.abs(Number(refunds?._sum.amount??0)),stockThreshold:config.stockLowThreshold};
}
