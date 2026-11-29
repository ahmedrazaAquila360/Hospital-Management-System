import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {basePrisma} from '../src/lib/prisma-base';
import {prisma,withBranch} from '../src/lib/prisma';
import {ALL_PERMISSION_KEYS,type SessionUser} from '../src/lib/permissions';
import {emergencyPatientCount} from '../src/server/dashboard/emergency-census';
async function main(){
 assert.equal(process.env.RUN_HOSPITAL_TRANSACTION_TESTS,'1');assert.equal(new URL(process.env.HOSPITAL_DATABASE_URL!).pathname,'/hospital_management_mvp');
 const tag=randomUUID(),hospital=await basePrisma.clinicSettings.findFirstOrThrow(),user=await basePrisma.user.findUniqueOrThrow({where:{email:'admin@hospital.example'}});
 const branches=await Promise.all([0,1].map(i=>basePrisma.branch.create({data:{hospitalId:hospital.id,name:'Synthetic emergency census '+tag+' '+i}})));
 const actor:SessionUser={id:user.id,name:user.name,email:user.email,phone:null,avatarUrl:null,permissions:[...ALL_PERMISSION_KEYS],role:{name:'ADMIN',label:'Admin'}};
 try{
  await basePrisma.branchMembership.create({data:{userId:user.id,branchId:branches[0].id}});
  await withBranch(branches[0].id,async()=>{
   const patients=[];for(let i=0;i<3;i++)patients.push(await prisma.patient.create({data:{patientCode:'census-'+tag+'-'+i,fullName:'Synthetic census fixture',dob:new Date('2000-01-01'),gender:'OTHER',phone:'0000000000'}}));
   await prisma.emergencyCase.create({data:{patientId:patients[0].id,recordedById:user.id,clinicianId:user.id,presentingConcern:'Synthetic active case'}});
   await prisma.emergencyCase.create({data:{patientId:patients[1].id,recordedById:user.id,presentingConcern:'Synthetic unassigned case'}});
   await prisma.emergencyCase.create({data:{patientId:patients[2].id,recordedById:user.id,status:'CLOSED',closedAt:new Date(),presentingConcern:'Synthetic closed case'}});
   await prisma.appointment.create({data:{patientId:patients[0].id,dentistId:user.id,date:new Date('2020-01-01'),startTime:new Date('2020-01-01T01:00Z'),endTime:new Date('2020-01-01T01:30Z'),emergency:true,status:'IN_PROGRESS'}});
   assert.equal(await emergencyPatientCount(actor),2,'Active case and legacy visit for the same patient count once; closed case excluded');
   const doctor={...actor,role:{name:'DENTIST',label:'Doctor'}};assert.equal(await emergencyPatientCount(doctor),1,'Doctors see assigned emergency cases');
   assert.equal(await emergencyPatientCount({...actor,permissions:['appointments.view']}),0,'Appointment permission alone cannot expose emergency census');
   assert.equal(await emergencyPatientCount({...doctor,role:{name:'CUSTOM_REVIEWER',label:'Custom'},permissions:['emergency.view']}),1);
   await withBranch(branches[1].id,async()=>assert.equal(await emergencyPatientCount(actor),0,'Another branch cannot see the census'));
  });
  console.log('Emergency dashboard passed: active case inclusion, legacy compatibility, patient deduplication, closed case exclusion and role/branch scope.');
 }finally{
  const where={branchId:{in:branches.map(b=>b.id)}};await basePrisma.emergencyCase.deleteMany({where});await basePrisma.appointment.deleteMany({where});
  const patients=await basePrisma.patient.findMany({where:{patientCode:{startsWith:'census-'+tag}}});await basePrisma.patient.deleteMany({where:{id:{in:patients.map(p=>p.id)}}});await basePrisma.branchMembership.deleteMany({where});await basePrisma.branch.deleteMany({where:{id:{in:branches.map(b=>b.id)}}});
 }
}
main().finally(()=>basePrisma.$disconnect());
