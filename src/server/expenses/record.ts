import 'server-only';
import {prisma} from '@/lib/prisma';
import {can,type SessionUser} from '@/lib/permissions';
import {expenseSchema,type ExpenseInput} from '@/lib/validations/expense';
import {calendarBounds} from '@/server/reports/calendar';
import {assertProductionPolicy} from '@/server/pilot/approval';
export async function recordExpense(input:ExpenseInput,actor:SessionUser){
 if(!can(actor,'expenses.create'))throw new Error('Expense creation permission required.');
 await assertProductionPolicy('FINANCIAL');
 const data=expenseSchema.parse(input);
 const settings=await prisma.clinicSettings.findFirstOrThrow({select:{timeZone:true,currency:true}});
 const {start}=await calendarBounds(data.date,data.date,settings.timeZone);
 return prisma.$transaction(async tx=>{
  const expense=await tx.expense.create({data:{title:data.title,category:data.category,amount:data.amount.toFixed(2),date:start,description:data.description||null,addedById:actor.id}});
  await tx.activityLog.create({data:{userId:actor.id,action:'CREATE',entityType:'Expense',entityId:expense.id,description:`${actor.name} logged an expense: ${data.title} (${settings.currency} ${expense.amount.toFixed(2)}).`,metadata:{after:{title:data.title,category:data.category,amount:expense.amount.toFixed(2),currency:settings.currency,date:data.date,timeZone:settings.timeZone}}}});
  return expense;
 });
}
