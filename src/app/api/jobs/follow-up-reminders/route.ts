import {NextResponse} from 'next/server';
import {jobAuthorized} from '@/server/jobs/auth';
import {runFollowUpJobs} from '@/server/operations/follow-up-runner';
export async function POST(request:Request){
 if(!jobAuthorized(request))return NextResponse.json({error:'Unauthorized'},{status:401});
 try{
  const result=await runFollowUpJobs();console[result.ok?'info':'error'](JSON.stringify({event:'follow_up_job',status:result.ok?'success':'failed',branches:result.results.length,sent:result.sent}));
  return NextResponse.json(result.ok?{ok:true,sent:result.sent}:{error:'Reminder job failed in one or more branches.'},{status:result.ok?200:503,headers:{'Cache-Control':'no-store'}});
 }catch{console.error(JSON.stringify({event:'follow_up_job',status:'failed'}));return NextResponse.json({error:'Reminder job failed.'},{status:503,headers:{'Cache-Control':'no-store'}});}
}
