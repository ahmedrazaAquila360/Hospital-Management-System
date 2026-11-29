import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import pg from 'pg';
import {spawnSync} from 'node:child_process';
import {basePrisma} from '../src/lib/prisma-base';
import {prisma,withBranch} from '../src/lib/prisma';
async function main(){
 assert.equal(process.env.RUN_HOSPITAL_TRANSACTION_TESTS,'1');assert.equal(new URL(process.env.HOSPITAL_DATABASE_URL!).pathname,'/hospital_management_mvp');
 const tag=randomUUID(),roleName='hms_test_app_'+randomBytes(8).toString('hex'),password=randomBytes(32).toString('hex');
 const hospital=await basePrisma.clinicSettings.findFirstOrThrow(),admin=await basePrisma.user.findUniqueOrThrow({where:{email:'admin@hospital.example'}});
 const branch=await basePrisma.branch.create({data:{hospitalId:hospital.id,name:'Synthetic restricted runtime '+tag}});
 let patientId='',noteId='',appointmentId='',encounterId='';let client:pg.Client|undefined;let created=false;
 try{
  await withBranch(branch.id,async()=>{
   const patient=await prisma.patient.create({data:{patientCode:'runtime-'+tag,fullName:'Synthetic private identity '+tag,dob:new Date('2000-01-01'),gender:'OTHER',phone:'0000000000'}});patientId=patient.id;
   await prisma.branchMembership.upsert({where:{userId_branchId:{userId:admin.id,branchId:branch.id}},create:{userId:admin.id,branchId:branch.id},update:{active:true}});
   const appointment=await prisma.appointment.create({data:{patientId,dentistId:admin.id,date:new Date('2020-01-01'),startTime:new Date('2020-01-01T04:00Z'),endTime:new Date('2020-01-01T04:30Z')}});appointmentId=appointment.id;
   const encounter=await prisma.encounter.create({data:{appointmentId}});encounterId=encounter.id;
   noteId=(await prisma.clinicalNote.create({data:{authorId:admin.id,encounterId,diagnosis:'Private synthetic diagnosis',narrative:'Private synthetic note'}})).id;
  });
  await basePrisma.$executeRawUnsafe(`CREATE ROLE "${roleName}" LOGIN PASSWORD '${password}' INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`);created=true;
  await basePrisma.$executeRawUnsafe(`GRANT hospital_auth_runtime,hospital_branch_runtime TO "${roleName}"`);
  const url=new URL(process.env.HOSPITAL_DATABASE_URL!);url.username=roleName;url.password=password;client=new pg.Client({connectionString:url.toString()});await client.connect();
  assert.equal((await client.query('SELECT current_user AS role')).rows[0].role,roleName);
  assert((await client.query('SELECT id FROM "Branch" WHERE id=$1',[branch.id])).rows.length===1,'Auth metadata must expose assigned branch choices');
  assert.equal((await client.query('SELECT id FROM "ClinicalNote" WHERE id=$1',[noteId])).rows.length,0,'Auth capability must not expose another branch clinical records');
  assert.equal((await client.query('SELECT id FROM "Patient" WHERE id=$1',[patientId])).rows.length,0);
  assert.equal((await client.query('SELECT hospital_patient_identity_exists($1,$2::date,$3) AS found',['Synthetic private identity '+tag,'2000-01-01','0000000000'])).rows[0].found,true);
  const token=randomBytes(32).toString('hex');
  await client.query('INSERT INTO "Session"(id,"sessionToken","userId","activeBranchId",expires,"createdAt") VALUES($1,$2,$3,$4,now()+interval \'1 hour\',now())',[tag,token,admin.id,branch.id]);
  assert.equal((await client.query('SELECT id FROM "Session" WHERE "sessionToken"=$1',[token])).rows.length,1);
  await client.query('BEGIN');await client.query('SET LOCAL ROLE hospital_branch_runtime');await client.query("SELECT set_config('hospital.branch_id',$1,true)",[branch.id]);
  assert.equal((await client.query('SELECT id FROM "ClinicalNote" WHERE id=$1',[noteId])).rows.length,1);
  assert.equal((await client.query('SELECT id FROM "Branch" WHERE id=$1',['branch-main'])).rows.length,0,'Clinical role must not inherit the global authentication policy');await client.query('ROLLBACK');
  await client.query('SELECT hospital_enroll_existing_patient($1,$2,$3)',['runtime-'+tag,'branch-main',admin.id]);
  assert.equal((await client.query('SELECT id FROM "Patient" WHERE id=$1',[patientId])).rows.length,1);
  await assert.rejects(client.query('DELETE FROM "_prisma_migrations"'));
  await assert.rejects(client.query('SELECT logs FROM "_prisma_migrations"'));
  await assert.rejects(client.query('ALTER TABLE "Patient" ADD COLUMN forbidden text'));
  await assert.rejects(client.query('CREATE TABLE public.forbidden_runtime_table(id text)'));
  await assert.rejects(client.query('DELETE FROM "VitalObservation"'));
  const audit=spawnSync('pnpm',['exec','tsx','scripts/verify-deployment-database.ts','--allow-synthetic'],{env:{...process.env,HOSPITAL_DATABASE_URL:url.toString()},encoding:'utf8'});
  assert.equal(audit.status,0,'Read-only database deployment audit must pass under a real restricted LOGIN: '+audit.stdout+audit.stderr);
  assert.equal(JSON.parse(audit.stdout).databaseChecksPassed,true);
  await client.query('DELETE FROM "Session" WHERE id=$1',[tag]);
  console.log('Restricted runtime passed: real nonowner login, global auth metadata/session, scoped clinical records, central duplicate/enrollment helpers, role separation and denied DDL/history deletion.');
 }finally{
  if(client)await client.end();if(created)await basePrisma.$executeRawUnsafe(`DROP ROLE "${roleName}"`);
  await basePrisma.session.deleteMany({where:{id:tag}});await basePrisma.activityLog.deleteMany({where:{entityId:patientId}});
  if(noteId)await basePrisma.clinicalNote.delete({where:{id:noteId}});if(encounterId)await basePrisma.encounter.delete({where:{id:encounterId}});if(appointmentId)await basePrisma.appointment.delete({where:{id:appointmentId}});if(patientId)await basePrisma.patient.delete({where:{id:patientId}});
  await basePrisma.branchMembership.deleteMany({where:{branchId:branch.id}});await basePrisma.branch.delete({where:{id:branch.id}});
 }
}
main().finally(()=>basePrisma.$disconnect());
