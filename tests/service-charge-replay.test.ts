import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {basePrisma} from '../src/lib/prisma-base';
import {prisma,withBranch} from '../src/lib/prisma';
import {ALL_PERMISSION_KEYS,type SessionUser} from '../src/lib/permissions';
import {createServiceCharge,consolidateServiceCharges} from '../src/server/billing/charge-transaction';
async function main(){
 assert.equal(process.env.RUN_HOSPITAL_TRANSACTION_TESTS,'1');assert.equal(new URL(process.env.HOSPITAL_DATABASE_URL!).pathname,'/hospital_management_mvp');
 const tag=randomUUID(),settings=await basePrisma.clinicSettings.findFirstOrThrow(),user=await basePrisma.user.findUniqueOrThrow({where:{email:'admin@hospital.example'}}),branch=await basePrisma.branch.create({data:{hospitalId:settings.id,name:'Synthetic charge replay '+tag}});
 const actor:SessionUser={id:user.id,name:user.name,email:user.email,phone:null,avatarUrl:null,permissions:[...ALL_PERMISSION_KEYS],role:{name:'ADMIN',label:'Admin'}};
 try{
  await basePrisma.clinicSettings.update({where:{id:settings.id},data:{financialConfig:{taxRates:[{code:'DEMO',label:'Synthetic tax',rate:12}],limits:[]}}});await basePrisma.branchMembership.create({data:{userId:user.id,branchId:branch.id}});
  await withBranch(branch.id,async()=>{
   const department=await prisma.department.create({data:{name:'Synthetic department'}}),service=await prisma.service.create({data:{name:'Synthetic service',category:'Synthetic',departmentId:department.id,price:40}}),patient=await prisma.patient.create({data:{patientCode:'charge-'+tag,fullName:'Synthetic charge patient',dob:new Date('2000-01-01'),gender:'OTHER',phone:'0000000000'}});
   const appointment=await prisma.appointment.create({data:{patientId:patient.id,dentistId:user.id,date:new Date('2020-01-01'),startTime:new Date('2020-01-01T01:00Z'),endTime:new Date('2020-01-01T01:30Z'),status:'CHECKED_IN'}}),encounter=await prisma.encounter.create({data:{appointmentId:appointment.id,consolidatedBilling:true}});
   const list=await prisma.priceList.create({data:{name:'Synthetic list'}});await prisma.priceListItem.create({data:{priceListId:list.id,serviceId:service.id,price:25}});
   const input={requestId:randomUUID(),patientId:patient.id,serviceId:service.id,quantity:2,encounterId:encounter.id,priceListId:list.id,taxCode:'DEMO'};
   await assert.rejects(createServiceCharge(input,{...actor,permissions:[]}));
   const rows=await Promise.all(Array.from({length:4},()=>createServiceCharge(input,actor)));assert.equal(new Set(rows.map(r=>r.id)).size,1);assert.equal(rows[0].unitPrice.toFixed(2),'25.00');assert.equal(rows[0].taxAmount.toFixed(2),'6.00');
   await assert.rejects(createServiceCharge({...input,quantity:3},actor),/different/);
   await prisma.priceListItem.update({where:{priceListId_serviceId:{priceListId:list.id,serviceId:service.id}},data:{price:99}});
   assert.equal((await createServiceCharge(input,actor)).unitPrice.toFixed(2),'25.00','Replay retains the original price snapshot');
   const requestId=randomUUID(),bills=await Promise.all(Array.from({length:3},()=>consolidateServiceCharges(patient.id,requestId,actor,encounter.id)));assert.equal(new Set(bills.map(i=>i.id)).size,1);assert.equal(bills[0].total.toFixed(2),'56.00');assert.equal(await prisma.invoice.count(),1);assert.equal(await prisma.invoiceItem.count(),1);
   await withBranch('branch-main',async()=>{assert.equal(await prisma.priceList.findUnique({where:{id:list.id}}),null);assert.equal(await prisma.priceListItem.count({where:{priceListId:list.id}}),0);assert.equal(await prisma.invoice.findUnique({where:{id:bills[0].id}}),null);await assert.rejects(createServiceCharge({...input,requestId:randomUUID()},actor));});
   const other=await prisma.patient.create({data:{patientCode:'charge-'+tag+'-other',fullName:'Synthetic wrong-context patient',dob:new Date('2000-01-01'),gender:'OTHER',phone:'0000000000'}});
   await assert.rejects(prisma.serviceCharge.create({data:{patientId:other.id,encounterId:encounter.id,serviceId:service.id,quantity:1,unitPrice:1,amount:1,createdById:actor.id}}),/Billing patient must match encounter/);
  });console.log('Service charging passed: concurrent replay/changed-payload denial, retained price/tax snapshots, branch scope and one consolidated encounter invoice.');
 }finally{
  await basePrisma.clinicSettings.update({where:{id:settings.id},data:{financialConfig:settings.financialConfig??undefined}});if(settings.financialConfig===null)await basePrisma.$executeRaw`UPDATE "ClinicSettings" SET "financialConfig"=NULL WHERE id=${settings.id}`;
  const where={branchId:branch.id};await basePrisma.serviceCharge.deleteMany({where});await basePrisma.invoice.deleteMany({where});await basePrisma.priceListItem.deleteMany({where});await basePrisma.priceList.deleteMany({where});await basePrisma.encounter.deleteMany({where});await basePrisma.appointment.deleteMany({where});const patients=await basePrisma.patient.findMany({where:{patientCode:{startsWith:'charge-'+tag}}});await basePrisma.patient.deleteMany({where:{id:{in:patients.map(p=>p.id)}}});await basePrisma.service.deleteMany({where});await basePrisma.department.deleteMany({where});await basePrisma.activityLog.deleteMany({where});await basePrisma.branchMembership.deleteMany({where});await basePrisma.branch.delete({where:{id:branch.id}});
 }
}
main().finally(()=>basePrisma.$disconnect());
