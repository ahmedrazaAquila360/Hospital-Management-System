import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {basePrisma} from '../src/lib/prisma-base';
import {prisma,withBranch,requestBranch} from '../src/lib/prisma';
import {runFollowUpJobs} from '../src/server/operations/follow-up-runner';
async function main(){
 assert.equal(process.env.RUN_HOSPITAL_TRANSACTION_TESTS,'1');const tag=randomUUID();const hospital=await basePrisma.clinicSettings.findFirstOrThrow();const role=await basePrisma.role.findUniqueOrThrow({where:{name:'ADMIN'}});const branches=[];
 for(let i=0;i<2;i++)branches.push(await basePrisma.branch.create({data:{hospitalId:hospital.id,name:'Synthetic operations '+tag+' '+i}}));
 let userId='';
 try{
  await withBranch(branches[0].id,async()=>{userId=(await prisma.user.create({data:{name:'Synthetic operations admin',email:'ops-'+tag+'@example.invalid',roleId:role.id,passwordHash:'disabled-synthetic'}})).id});
  const ids=branches.map(b=>b.id);let failed=true;
  const work=async()=>{if(failed&&await requestBranch()===ids[0])throw new Error('Synthetic sensitive failure details must never be exposed');return 0};
  const first=await runFollowUpJobs(ids,work);assert.equal(first.ok,false);assert.equal(first.results[1].ok,true);
  await runFollowUpJobs(ids,work);
  await withBranch(ids[0],async()=>{const notes=await prisma.notification.findMany({where:{userId}});assert.equal(notes.length,1);assert(!JSON.stringify(notes).includes('Synthetic sensitive failure'));});
  failed=false;assert.equal((await runFollowUpJobs(ids,work)).ok,true);failed=true;await runFollowUpJobs(ids,work);
  await withBranch(ids[0],async()=>{assert.equal(await prisma.notification.count({where:{userId}}),2);assert.equal(await prisma.activityLog.count({where:{entityType:'OperationJob',action:'FAILED'}}),3)});
  console.log('Operations jobs passed: branch failure isolation, admin failure alert, incident deduplication, recovery/new incident and redacted diagnostics.');
 }finally{for(const b of branches)await withBranch(b.id,async()=>{await prisma.notification.deleteMany({});await prisma.activityLog.deleteMany({});if(userId)await prisma.user.deleteMany({where:{id:userId}})});await basePrisma.branch.deleteMany({where:{id:{in:branches.map(b=>b.id)}}});}
}
main().finally(()=>basePrisma.$disconnect());
