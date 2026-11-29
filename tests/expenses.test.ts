import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {basePrisma} from '../src/lib/prisma-base';
import {recordExpense} from '../src/server/expenses/record';
import {calendarDay} from '../src/lib/report-calendar';
import type {SessionUser} from '../src/lib/permissions';
async function main(){
 assert.equal(process.env.RUN_HOSPITAL_TRANSACTION_TESTS,'1');assert.equal(new URL(process.env.HOSPITAL_DATABASE_URL!).pathname,'/hospital_management_mvp');
 const user=await basePrisma.user.findUniqueOrThrow({where:{email:'admin@hospital.example'}}),settings=await basePrisma.clinicSettings.findFirstOrThrow();
 const actor:SessionUser={id:user.id,name:user.name,email:user.email,phone:null,avatarUrl:null,role:{name:'ADMIN',label:'Admin'},permissions:['expenses.create']};
 const input={title:'Synthetic expense '+randomUUID(),amount:12.50,category:'OTHER' as const,date:'2026-01-15',description:'Synthetic expense verification only'};let id='';
 try{
  await assert.rejects(recordExpense(input,{...actor,permissions:[]}));
  await assert.rejects(recordExpense({...input,date:'not-a-date'},actor));
  await assert.rejects(recordExpense({...input,amount:-1},actor));await assert.rejects(recordExpense({...input,amount:1.001},actor));await assert.rejects(recordExpense({...input,amount:100000000},actor));
  assert.equal(await basePrisma.expense.count({where:{title:input.title}}),0);
  const row=await recordExpense(input,actor);id=row.id;assert.equal(row.amount.toFixed(2),'12.50');assert.equal(row.addedById,user.id);assert.equal(calendarDay(settings.timeZone,row.date),input.date,'Expense must remain on the selected hospital-local date');
  const audit=await basePrisma.activityLog.findFirstOrThrow({where:{entityType:'Expense',entityId:id,action:'CREATE'}});assert.equal(audit.userId,user.id);
  assert(audit.description?.includes(settings.currency+' 12.50'));assert.equal((audit.metadata as {after:{amount:string}}).after.amount,'12.50');
  console.log('Expenses passed: permission/amount/date validation, selected hospital-local day, precise persisted amount, linked actor audit and configured currency.');
 }finally{if(id){await basePrisma.activityLog.deleteMany({where:{entityType:'Expense',entityId:id}});await basePrisma.expense.delete({where:{id}});}}
}
main().finally(()=>basePrisma.$disconnect());
