import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {basePrisma} from '../src/lib/prisma-base';
async function main(){
 assert.equal(process.env.RUN_HOSPITAL_TRANSACTION_TESTS,'1');const origin=process.env.HOSPITAL_TEST_ORIGIN;assert(origin);const admin=await basePrisma.user.findUniqueOrThrow({where:{email:'admin@hospital.example'}});const token=randomBytes(32).toString('hex');
 try{
  await basePrisma.session.create({data:{sessionToken:token,userId:admin.id,activeBranchId:'branch-main',expires:new Date(Date.now()+600000)}});
  const cases:{route:string;html:string}[]=[];
  for(const route of ['/login','/appointments','/patients/new','/billing/invoices/new','/billing/guardian','/emergency','/branches','/attendance','/pharmacy','/pharmacy/ledger','/follow-ups','/laboratory','/pilot-acceptance']){
   const response:Response=await fetch(origin+route,{headers:route==='/login'?{}:{cookie:'hospital_session='+token},redirect:'manual'});assert.equal(response.status,200,route);cases.push({route,html:await response.text()});
  }
  const check=spawnSync('python3',['scripts/check-rendered-accessibility.py'],{input:JSON.stringify(cases),encoding:'utf8',maxBuffer:1024*1024});
  assert.equal(check.status,0,check.stdout||check.stderr);console.log('Rendered accessibility passed: language, alternate text and named native controls across 13 operational screens. Browser keyboard/contrast/mobile checks remain separate.');
 }finally{await basePrisma.session.deleteMany({where:{sessionToken:token}})}
}
main().finally(()=>basePrisma.$disconnect());
