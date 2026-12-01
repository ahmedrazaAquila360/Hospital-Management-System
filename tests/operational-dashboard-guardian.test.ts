import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {basePrisma} from '../src/lib/prisma-base';
import {prisma,withBranch} from '../src/lib/prisma';
import {ALL_PERMISSION_KEYS,type SessionUser} from '../src/lib/permissions';
import {operationalDashboard} from '../src/server/dashboard/operations';
import {scanRevenueGuardian} from '../src/server/revenue-guardian/scan';
import {Prisma} from '../src/generated/prisma/client';
async function main(){
 assert.equal(process.env.RUN_HOSPITAL_TRANSACTION_TESTS,'1');assert.equal(new URL(process.env.HOSPITAL_DATABASE_URL!).pathname,'/hospital_management_mvp');
 const tag=randomUUID(),settings=await basePrisma.clinicSettings.findFirstOrThrow(),admin=await basePrisma.user.findUniqueOrThrow({where:{email:'admin@hospital.example'}}),branch=await basePrisma.branch.create({data:{hospitalId:settings.id,name:'Synthetic operations '+tag}});
 const actor:SessionUser={id:admin.id,name:admin.name,email:admin.email,phone:null,avatarUrl:null,permissions:[...ALL_PERMISSION_KEYS],role:{name:'ADMIN',label:'Admin'}};let patientId='',testId='',medicationId='';
 try{
  await basePrisma.branchMembership.create({data:{userId:admin.id,branchId:branch.id}});
  await basePrisma.clinicSettings.update({where:{id:settings.id},data:{financialConfig:{stockLowThreshold:5}}});
  await withBranch(branch.id,async()=>{
   const p=await prisma.patient.create({data:{patientCode:'ops-'+tag,fullName:'Synthetic operations patient',dob:new Date('2000-01-01'),gender:'OTHER',phone:'0000000000'}});patientId=p.id;
   const appointment=await prisma.appointment.create({data:{patientId:p.id,dentistId:admin.id,date:new Date('2026-01-01'),startTime:new Date('2026-01-01T01:00Z'),endTime:new Date('2026-01-01T01:30Z')}}),encounter=await prisma.encounter.create({data:{appointmentId:appointment.id}});
   const test=await prisma.labTest.create({data:{name:'Synthetic ops '+tag,category:'Synthetic',price:10}});testId=test.id;await prisma.labOrder.create({data:{encounterId:encounter.id,testId:test.id,price:10,status:'ORDERED'}});
   const medication=await prisma.medication.create({data:{generic:'Synthetic ops '+tag,brand:'Synthetic ops '+tag,strength:'Test',form:'Test',category:'Synthetic'}});medicationId=medication.id;
   await prisma.pharmacyBatch.create({data:{medicationId:medication.id,lot:tag,supplier:'Synthetic supplier',expiry:new Date('2000-01-01'),quantity:2,purchase:1,price:2}});
   const invoice=await prisma.invoice.create({data:{invoiceNumber:'OPS-'+tag,patientId:p.id,date:new Date('2025-12-31T20:00Z'),subtotal:100,discount:10,total:90}});
   await prisma.payment.create({data:{invoiceId:invoice.id,patientId:p.id,amount:50,method:'CASH',date:new Date('2026-01-01T01:00Z')}});await prisma.payment.create({data:{invoiceId:invoice.id,patientId:p.id,amount:-5,method:'CASH',date:new Date('2026-01-01T02:00Z'),reference:'Synthetic refund'}});
   const actual=await operationalDashboard(actor,'2026-01-01','Asia/Karachi');assert.deepEqual(actual,{pendingLabs:1,lowStock:1,expiredStock:1,discounts:10,refunds:5,stockThreshold:5});
   const hidden=await operationalDashboard({...actor,permissions:[]},'2026-01-01','Asia/Karachi');assert.deepEqual(hidden,{pendingLabs:0,lowStock:0,expiredStock:0,discounts:0,refunds:0,stockThreshold:5});
   await withBranch('branch-main',async()=>{const other=await operationalDashboard(actor,'2026-01-01','Asia/Karachi');assert.notEqual(other.discounts,10,'Another branch must not see fixture discounts');});
   const department=await prisma.department.create({data:{name:'Synthetic operations'}}),service=await prisma.service.create({data:{name:'Synthetic operations',category:'Synthetic',price:40,departmentId:department.id}}),charge=await prisma.serviceCharge.create({data:{patientId:p.id,serviceId:service.id,unitPrice:40,quantity:1,amount:40,createdById:admin.id}});
   const setRule=async(rule:Prisma.InputJsonObject)=>prisma.clinicSettings.update({where:{id:settings.id},data:{guardianConfig:{rules:{SERVICE_CHARGE_UNBILLED:rule}}}});
   await setRule({enabled:false});await scanRevenueGuardian(admin.id);assert.equal(await prisma.revenueAlert.count({where:{sourceId:charge.id}}),0);
   await setRule({enabled:true,severity:'LOW'});await scanRevenueGuardian(admin.id);const alert=await prisma.revenueAlert.findFirstOrThrow({where:{sourceId:charge.id}});assert.equal(alert.severity,'LOW');assert.equal(alert.impact?.toFixed(2),'40.00');
   await scanRevenueGuardian(admin.id);assert.equal(await prisma.revenueAlert.count({where:{sourceId:charge.id}}),1);
   await setRule({enabled:true,minImpact:41});await scanRevenueGuardian(admin.id);assert.equal((await prisma.revenueAlert.findUniqueOrThrow({where:{id:alert.id}})).status,'RESOLVED');
   await setRule({enabled:true,severity:'HIGH'});await scanRevenueGuardian(admin.id);const reopened=await prisma.revenueAlert.findUniqueOrThrow({where:{id:alert.id}});assert.equal(reopened.status,'OPEN');assert.equal(reopened.severity,'HIGH');
   const line=await prisma.invoiceItem.create({data:{invoiceId:invoice.id,description:'Synthetic matching service',quantity:1,unitPrice:40,amount:40,sourceKey:'SERVICE-'+charge.id}});await prisma.serviceCharge.update({where:{id:charge.id},data:{status:'POSTED',invoiceItemId:line.id,postedAt:new Date()}});
   await scanRevenueGuardian(admin.id);assert.equal((await prisma.revenueAlert.findUniqueOrThrow({where:{id:alert.id}})).status,'RESOLVED');
  });console.log('Operational dashboard and Guardian passed: persisted timezone-aware finance/stock/lab counts, permission/branch scope, configurable rule enable/severity/impact, idempotent reconciliation and reopening.');
 }finally{
  await basePrisma.clinicSettings.update({where:{id:settings.id},data:{financialConfig:settings.financialConfig??Prisma.DbNull,guardianConfig:settings.guardianConfig??Prisma.DbNull}});
  const w={branchId:branch.id};await basePrisma.revenueAlert.deleteMany({where:w});await basePrisma.serviceCharge.deleteMany({where:w});await basePrisma.payment.deleteMany({where:w});await basePrisma.invoice.deleteMany({where:w});await basePrisma.labOrder.deleteMany({where:w});await basePrisma.encounter.deleteMany({where:w});await basePrisma.appointment.deleteMany({where:w});await basePrisma.stockMovement.deleteMany({where:w});await basePrisma.pharmacyBatch.deleteMany({where:w});await basePrisma.service.deleteMany({where:w});await basePrisma.department.deleteMany({where:w});await basePrisma.activityLog.deleteMany({where:w});await basePrisma.branchMembership.deleteMany({where:w});if(patientId)await basePrisma.patient.delete({where:{id:patientId}});await basePrisma.branch.delete({where:{id:branch.id}});if(testId)await basePrisma.labTest.delete({where:{id:testId}});if(medicationId)await basePrisma.medication.delete({where:{id:medicationId}});
 }
}
main().finally(()=>basePrisma.$disconnect());
