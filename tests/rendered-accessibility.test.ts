import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {basePrisma} from '../src/lib/prisma-base';
async function main(){
 assert.equal(process.env.RUN_HOSPITAL_TRANSACTION_TESTS,'1');const origin=process.env.HOSPITAL_TEST_ORIGIN;assert(origin);const admin=await basePrisma.user.findUniqueOrThrow({where:{email:'admin@hospital.example'}});const token=randomBytes(32).toString('hex');
 let fixture:{patientId:string;appointmentId:string;encounterId:string;noteId:string}|undefined;
 try{
  fixture=await basePrisma.$transaction(async tx=>{
   const patient=await tx.patient.create({data:{patientCode:'a11y-'+randomUUID(),fullName:'Synthetic accessible follow-up',dob:new Date('2000-01-01'),gender:'OTHER',phone:'0000000000'}});
   const appointment=await tx.appointment.create({data:{patientId:patient.id,dentistId:admin.id,date:new Date('1900-01-01'),startTime:new Date('1900-01-01T00:00Z'),endTime:new Date('1900-01-01T00:15Z')}});
   const encounter=await tx.encounter.create({data:{appointmentId:appointment.id}});
   const note=await tx.clinicalNote.create({data:{encounterId:encounter.id,authorId:admin.id,diagnosis:'Synthetic fixture',narrative:'Accessibility fixture only'}});
   await tx.followUp.create({data:{patientId:patient.id,noteId:note.id,dueDate:new Date()}});
   return {patientId:patient.id,appointmentId:appointment.id,encounterId:encounter.id,noteId:note.id};
  });
  await basePrisma.session.create({data:{sessionToken:token,userId:admin.id,activeBranchId:'branch-main',expires:new Date(Date.now()+600000)}});
  const cases:{route:string;html:string}[]=[];
  for(const route of ['/login','/appointments','/patients/new','/billing/invoices/new','/billing/guardian','/emergency','/branches','/attendance','/pharmacy','/pharmacy/ledger','/follow-ups','/laboratory','/pilot-acceptance','/settings/financial','/billing/service-charges']){
   const response:Response=await fetch(origin+route,{headers:route==='/login'?{}:{cookie:'hospital_session='+token},redirect:'manual'});assert.equal(response.status,200,route);cases.push({route,html:await response.text()});
  }
  const check=spawnSync('python3',['scripts/check-rendered-accessibility.py'],{input:JSON.stringify(cases),encoding:'utf8',maxBuffer:1024*1024});
  assert.equal(check.status,0,check.stdout||check.stderr);console.log('Rendered accessibility passed: language, alternate text and named native controls across 15 operational screens. Browser keyboard/contrast/mobile checks remain separate.');
 }finally{
  await basePrisma.session.deleteMany({where:{sessionToken:token}});
  if(fixture){await basePrisma.followUp.deleteMany({where:{noteId:fixture.noteId}});await basePrisma.clinicalNote.delete({where:{id:fixture.noteId}});await basePrisma.encounter.delete({where:{id:fixture.encounterId}});await basePrisma.appointment.delete({where:{id:fixture.appointmentId}});await basePrisma.patient.delete({where:{id:fixture.patientId}});}
 }
}
main().finally(()=>basePrisma.$disconnect());
