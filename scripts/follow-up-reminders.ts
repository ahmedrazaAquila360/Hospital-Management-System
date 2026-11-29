import 'dotenv/config';
import {basePrisma} from '../src/lib/prisma-base';
import {runFollowUpJobs} from '../src/server/operations/follow-up-runner';
async function main(){const result=await runFollowUpJobs();for(const branch of result.results)console.log(`${branch.branchId}: ${branch.ok?'success':'FAILED'} · ${branch.sent} internal reminder(s) · outcome ${branch.outcomeRecorded?'recorded':'unavailable'}`);if(!result.ok)process.exitCode=1;}
main().catch(()=>{console.error('Follow-up reminder job failed. Check restricted deployment diagnostics.');process.exitCode=1}).finally(()=>basePrisma.$disconnect());
