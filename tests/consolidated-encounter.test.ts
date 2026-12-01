import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {basePrisma} from '../src/lib/prisma-base';
import {prisma,withBranch} from '../src/lib/prisma';
import {ALL_PERMISSION_KEYS,DEFAULT_ROLE_PERMISSIONS,type SessionUser} from '../src/lib/permissions';
import {registerPatient} from '../src/server/patients/register';
import {patientSchema} from '../src/lib/validations/patient';
import {updateAppointmentStatus} from '../src/server/appointments/service';
import {saveEncounterNote} from '../src/server/clinical/notes';
import {receiveStock} from '../src/server/pharmacy/receive-transaction';
import {dispensePrescription} from '../src/server/pharmacy/dispense-transaction';
import {returnDispensedStock} from '../src/server/pharmacy/return-transaction';
import {sellConsumable,returnConsumable} from '../src/server/pharmacy/consumables';
import {createServiceCharge,consolidateServiceCharges} from '../src/server/billing/charge-transaction';
import {createAdmission,changeAdmission,postAdmissionDeposit} from '../src/server/admissions/transactions';
import {orderLabTest,advanceLabOrder} from '../src/server/laboratory-workflow';
import {postInvoicePayment} from '../src/server/billing/payment-transaction';
import {getFinancialReport} from '../src/server/reports/queries';
import {scanRevenueGuardian} from '../src/server/revenue-guardian/scan';
const form=(v:Record<string,string>)=>{const f=new FormData();for(const[k,s]of Object.entries(v))f.set(k,s);return f};
async function main(){
 assert.equal(process.env.RUN_HOSPITAL_TRANSACTION_TESTS,'1');assert.equal(new URL(process.env.HOSPITAL_DATABASE_URL!).pathname,'/hospital_management_mvp');
 const tag=randomUUID(),settings=await basePrisma.clinicSettings.findFirstOrThrow(),admin=await basePrisma.user.findUniqueOrThrow({where:{email:'admin@hospital.example'}}),branch=await basePrisma.branch.create({data:{hospitalId:settings.id,name:'Synthetic consolidated '+tag}});
 const actor:SessionUser={id:admin.id,name:admin.name,email:admin.email,phone:null,avatarUrl:null,role:{name:'ADMIN',label:'Admin'},permissions:[...ALL_PERMISSION_KEYS]};let doctorId='',techId='',patientId='';
 try{
  await basePrisma.$executeRaw`UPDATE "ClinicSettings" SET "financialConfig"=${JSON.stringify({consolidatedEncounters:true,taxRates:[{code:'DEMO',label:'Synthetic',rate:10}],limits:[]})}::jsonb WHERE id=${settings.id}`;
  await basePrisma.branchMembership.create({data:{userId:admin.id,branchId:branch.id}});
  await withBranch(branch.id,async()=>{
   const dept=await prisma.department.create({data:{name:'Synthetic department'}}),drRole=await prisma.role.findUniqueOrThrow({where:{name:'DENTIST'}}),labRole=await prisma.role.findUniqueOrThrow({where:{name:'LAB_TECH'}});
   const dr=await prisma.user.create({data:{name:'Synthetic doctor',email:'episode-dr-'+tag+'@example.invalid',passwordHash:'disabled',roleId:drRole.id,departmentId:dept.id}});doctorId=dr.id;
   await prisma.branchMembership.update({where:{userId_branchId:{userId:dr.id,branchId:branch.id}},data:{departmentId:dept.id}});
   const techRow=await prisma.user.create({data:{name:'Synthetic technician',email:'episode-tech-'+tag+'@example.invalid',passwordHash:'disabled',roleId:labRole.id}});techId=techRow.id;
   const doctor={...actor,id:dr.id,role:{name:'DENTIST',label:'Doctor'},permissions:DEFAULT_ROLE_PERMISSIONS.DENTIST},tech={...actor,id:techRow.id,permissions:DEFAULT_ROLE_PERMISSIONS.LAB_TECH,role:{name:'LAB_TECH',label:'Technician'}};
   await prisma.doctorProfile.create({data:{userId:dr.id,qualifications:'Synthetic',specialty:'Synthetic',consultationFee:10}});
   const patient=(await registerPatient(patientSchema.parse({fullName:'Synthetic consolidated '+tag,dob:'2000-01-01',gender:'OTHER',phone:'0000000000'}),actor)).patient!;patientId=patient.id;
   const lab=await prisma.labTest.create({data:{name:'Synthetic episode lab '+tag,category:'Synthetic',price:25}}),service=await prisma.service.create({data:{name:'Synthetic care '+tag,category:'PROCEDURE',price:10,departmentId:dept.id}});
   const stock=await receiveStock({requestId:randomUUID(),generic:'Synthetic medicine '+tag,brand:'Synthetic medicine '+tag,strength:'Test',form:'Test',category:'Synthetic',supplier:'Synthetic supplier '+tag,lot:tag,expiry:'2099-12-31',purchase:'1.00',price:'3.00',quantity:20},actor);
   const product=await receiveStock({requestId:randomUUID(),generic:'Synthetic consumable '+tag,brand:'Synthetic consumable '+tag,strength:'Test',form:'Test',category:'Synthetic',supplier:'Synthetic supplier '+tag,kind:'CONSUMABLE',lot:tag,expiry:'2099-12-31',purchase:'1.00',price:'4.00',quantity:20},actor);
   const appointment=await prisma.appointment.create({data:{patientId:patient.id,dentistId:dr.id,date:new Date('2099-01-01'),startTime:new Date('2099-01-01T01:00Z'),endTime:new Date('2099-01-01T01:30Z')}});await updateAppointmentStatus(actor,appointment.id,'CHECKED_IN');
   const outpatient=await prisma.encounter.findUniqueOrThrow({where:{appointmentId:appointment.id}});assert(outpatient.consolidatedBilling);
   async function clinical(encounterId:string,appointmentId?:string){
    await saveEncounterNote(form({encounterId,diagnosis:'Synthetic',narrative:'Synthetic consultation only',instructions:'Test only',followUp:''}),doctor);
    const rx=await prisma.prescription.create({data:{patientId:patient.id,dentistId:dr.id,encounterId,appointmentId,medicines:{create:{medicineName:'Synthetic medicine '+tag,dosage:'Test',frequency:'Test',duration:'Test'}}},include:{medicines:true}});
    const fill=await dispensePrescription({medicineId:rx.medicines[0].id,batchId:stock.batchId,quantity:2},admin.id);
    const order=await orderLabTest(form({encounterId,testId:lab.id}),doctor);for(const status of ['SAMPLE_PENDING','SAMPLE_COLLECTED','PROCESSING','COMPLETED'])await advanceLabOrder(form({id:order.id,status,sampleId:'sample-'+order.id,result:'Synthetic result only'}),tech);await advanceLabOrder(form({id:order.id,status:'VERIFIED'}),actor);await advanceLabOrder(form({id:order.id,status:'RELEASED'}),actor);return fill;
   }
   const opdFill=await clinical(outpatient.id,appointment.id);
   await createServiceCharge({requestId:randomUUID(),patientId:patient.id,serviceId:service.id,quantity:2,encounterId:outpatient.id,taxCode:'DEMO'},actor);await consolidateServiceCharges(patient.id,randomUUID(),actor,outpatient.id);
   await updateAppointmentStatus(actor,appointment.id,'COMPLETED');let opdBill=await prisma.invoice.findUniqueOrThrow({where:{encounterId:outpatient.id}});assert.equal(opdBill.total.toFixed(2),'63.00');assert.equal((await postInvoicePayment({invoiceId:opdBill.id,amount:20,method:'CASH',requestId:randomUUID()},actor)).error,undefined);
   await returnDispensedStock({fillId:opdFill.id,quantity:1,reason:'Synthetic return',expectedReturned:0,restock:true},admin.id);opdBill=await prisma.invoice.findUniqueOrThrow({where:{id:opdBill.id}});assert.equal(opdBill.total.toFixed(2),'60.00');await postInvoicePayment({invoiceId:opdBill.id,amount:40,method:'CASH',requestId:randomUUID()},actor);
   const beds=[];for(let i=0;i<2;i++)beds.push(await prisma.bed.create({data:{ward:'Synthetic',room:'Test',label:String(i),category:'Test',nightlyRate:100}}));
   const admission=await createAdmission({patientCode:patient.patientCode,doctorId:dr.id,bedId:beds[0].id,diagnosis:'Synthetic'},false,25,'CASH',admin.id),inpatient=await prisma.encounter.findUniqueOrThrow({where:{admissionId:admission.id}});assert(inpatient.consolidatedBilling);
   const ipdFill=await clinical(inpatient.id);
   const deposit=await Promise.allSettled([1,2].map(()=>postAdmissionDeposit({id:admission.id,amount:'10.00',expectedTotal:'25.00',method:'CASH'},admin.id)));assert.equal(deposit.filter(r=>r.status==='fulfilled').length,1);
   await createServiceCharge({requestId:randomUUID(),patientId:patient.id,serviceId:service.id,quantity:2,encounterId:inpatient.id},actor);
   const saleInput={requestId:randomUUID(),patientCode:patient.patientCode,batchId:product.batchId,quantity:3,encounterId:inpatient.id};await assert.rejects(sellConsumable({...saleInput,requestId:randomUUID()},{...actor,permissions:[]}));
   await assert.rejects(sellConsumable({...saleInput,requestId:randomUUID(),batchId:stock.batchId},actor));
   await assert.rejects(sellConsumable({...saleInput,requestId:randomUUID(),quantity:21},actor));
   await prisma.pharmacyBatch.update({where:{id:product.batchId},data:{expiry:new Date('2000-01-01')}});
   await assert.rejects(sellConsumable({...saleInput,requestId:randomUUID()},actor));
   await prisma.pharmacyBatch.update({where:{id:product.batchId},data:{expiry:new Date('2099-12-31')}});
   assert.equal((await prisma.pharmacyBatch.findUniqueOrThrow({where:{id:product.batchId}})).quantity,20);
   const sales=await Promise.all([sellConsumable(saleInput,actor),sellConsumable(saleInput,actor)]);
   await assert.rejects(sellConsumable({...saleInput,quantity:4},actor),/different details/);assert.equal(sales[0].id,sales[1].id);await assert.rejects(prisma.stockSale.update({where:{id:sales[0].id},data:{quantity:4}}),/permission denied/);
   await changeAdmission(admission.id,'transfer',form({expectedBedId:beds[0].id,bedId:beds[1].id}),admin.id);await changeAdmission(admission.id,'request',form({}),admin.id);await changeAdmission(admission.id,'discharge',form({summary:'Synthetic discharge summary'}),admin.id);
   let bill=await prisma.invoice.findUniqueOrThrow({where:{encounterId:inpatient.id}});assert.equal(bill.total.toFixed(2),'163.00');assert.equal(await prisma.serviceCharge.count({where:{encounterId:inpatient.id,status:'PENDING'}}),0);
   await Promise.all([returnConsumable({id:sales[0].id,quantity:1,expected:0,reason:'Synthetic return',restock:true},actor),returnDispensedStock({fillId:ipdFill.id,quantity:1,expectedReturned:0,reason:'Synthetic medicine return',restock:true},admin.id)]);
   bill=await prisma.invoice.findUniqueOrThrow({where:{id:bill.id},include:{payments:true}});assert.equal(bill.total.toFixed(2),'156.00');await postInvoicePayment({invoiceId:bill.id,amount:121,method:'CASH',requestId:randomUUID()},actor);
   assert.equal(await prisma.invoice.count({where:{patientId:patient.id}}),2);assert.equal(await prisma.invoice.count({where:{patientId:patient.id,status:{not:'PAID'}}}),0);assert.equal((await prisma.patient.findUniqueOrThrow({where:{id:patientId}})).patientCode,patient.patientCode);
   const report=await getFinancialReport(new Date('1900-01-01'),new Date('2100-01-01'));assert.equal(report.revenue,216);assert(Math.abs(report.serviceRevenue.reduce((n,r)=>n+r.revenue,0)-216)<0.001);
   await scanRevenueGuardian(admin.id);assert.equal(await prisma.revenueAlert.count({where:{patientId:patient.id,status:{in:['OPEN','REVIEWED']}}}),0);
  });console.log('Consolidated care passed: shared MRN, OPD and IPD lab/pharmacy/services, tax snapshots, deposits and transfer/discharge, product replay/returns, one bill per encounter, complete settlement, reconciled collections and no false Guardian leakage.');
 }finally{
  await basePrisma.$executeRaw`UPDATE "ClinicSettings" SET "financialConfig"=${settings.financialConfig===null?null:JSON.stringify(settings.financialConfig)}::jsonb WHERE id=${settings.id}`;
  const w={branchId:branch.id};await basePrisma.revenueAlert.deleteMany({where:w});await basePrisma.stockSale.deleteMany({where:w});await basePrisma.dispensing.deleteMany({where:w});await basePrisma.serviceCharge.deleteMany({where:w});await basePrisma.payment.deleteMany({where:w});await basePrisma.invoice.deleteMany({where:w});await basePrisma.prescription.deleteMany({where:w});await basePrisma.labOrder.deleteMany({where:w});await basePrisma.clinicalNote.deleteMany({where:w});await basePrisma.encounter.deleteMany({where:w});await basePrisma.bedStay.deleteMany({where:w});await basePrisma.admission.deleteMany({where:w});await basePrisma.appointment.deleteMany({where:w});if(patientId)await basePrisma.patient.delete({where:{id:patientId}});await basePrisma.pharmacyReceipt.deleteMany({where:w});await basePrisma.stockMovement.deleteMany({where:w});await basePrisma.pharmacyBatch.deleteMany({where:w});await basePrisma.supplier.deleteMany({where:w});await basePrisma.service.deleteMany({where:w});await basePrisma.bed.deleteMany({where:w});await basePrisma.notification.deleteMany({where:w});await basePrisma.activityLog.deleteMany({where:w});await basePrisma.doctorProfile.deleteMany({where:{userId:doctorId}});await basePrisma.branchMembership.deleteMany({where:w});await basePrisma.user.deleteMany({where:{id:{in:[doctorId,techId]}}});await basePrisma.department.deleteMany({where:w});await basePrisma.labTest.deleteMany({where:{name:'Synthetic episode lab '+tag}});await basePrisma.medication.deleteMany({where:{generic:{in:['Synthetic medicine '+tag,'Synthetic consumable '+tag]}}});await basePrisma.branch.delete({where:{id:branch.id}});
 }
}
main().finally(()=>basePrisma.$disconnect());
