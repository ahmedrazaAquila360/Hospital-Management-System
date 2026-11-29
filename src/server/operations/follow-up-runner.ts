import 'server-only';
import {basePrisma} from '@/lib/prisma-base';
import {prisma,withBranch} from '@/lib/prisma';
import {processDueFollowUpReminders} from '@/server/follow-ups/reminder-job';
const job='follow-up-reminders';
async function recordOutcome(branchId:string,ok:boolean,sent:number){
 return withBranch(branchId,()=>prisma.$transaction(async tx=>{
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'operation:'+job+':'+branchId},0))::text`;
  const prior=await tx.activityLog.findFirst({where:{entityType:'OperationJob',entityId:job},orderBy:{createdAt:'desc'},select:{action:true}});
  if(!ok&&prior?.action!=='FAILED'){
   const recipients=await tx.user.findMany({where:{status:'ACTIVE',role:{name:{in:['ADMIN','SUPER_ADMIN']}},branchMemberships:{some:{branchId,active:true}}},select:{id:true}});
   await tx.notification.createMany({data:recipients.map(user=>({userId:user.id,type:'SYSTEM',title:'Follow-up reminder job failed',message:'An internal job failed. Review restricted deployment logs and retry. No patient details are included in this alert.',link:'/notifications'}))});
  }
  await tx.activityLog.create({data:{action:ok?'SUCCEEDED':'FAILED',entityType:'OperationJob',entityId:job,metadata:{job,ok,sent}}});
 }));
}
/** Trusted CLI/job entry point. One branch failure must not suppress processing in other branches. */
export async function runFollowUpJobs(branchIds?:string[],work:()=>Promise<number>=processDueFollowUpReminders){
 const ids=branchIds??(await basePrisma.branch.findMany({select:{id:true}})).map(b=>b.id);
 const results:{branchId:string;ok:boolean;sent:number;outcomeRecorded:boolean}[]=[];
 for(const branchId of ids){
  let ok=false,sent=0;try{sent=await withBranch(branchId,work);ok=true}catch{/* Do not put patient data or exception arguments in logs/notifications. */}
  let outcomeRecorded=true;try{await recordOutcome(branchId,ok,sent)}catch{outcomeRecorded=false}
  results.push({branchId,ok,sent,outcomeRecorded});
 }
 return {ok:results.every(r=>r.ok&&r.outcomeRecorded),sent:results.reduce((n,r)=>n+r.sent,0),results};
}
