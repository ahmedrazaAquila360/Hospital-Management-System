import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {basePrisma} from '../src/lib/prisma-base';
import {prisma} from '../src/lib/prisma';
async function main(){
 assert.equal(process.env.RUN_HOSPITAL_TRANSACTION_TESTS,'1');const origin=process.env.HOSPITAL_TEST_ORIGIN;assert(origin);const admin=await prisma.user.findUniqueOrThrow({where:{email:'admin@hospital.example'}});const hospital=await prisma.clinicSettings.findFirstOrThrow();const tag=randomUUID(),token=randomBytes(32).toString('hex');
 const patient=await prisma.patient.create({data:{patientCode:'print-header-'+tag,fullName:'Synthetic header test',dob:new Date('2000-01-01'),gender:'OTHER',phone:'0000000000'}});
 const shift=await prisma.cashierShift.create({data:{cashierId:admin.id,openingCash:0}});let invoiceId='';
 try{
  await basePrisma.session.create({data:{sessionToken:token,userId:admin.id,activeBranchId:'branch-main',expires:new Date(Date.now()+600000)}});
  const invoice=await prisma.invoice.create({data:{invoiceNumber:'header-'+tag,patientId:patient.id,subtotal:50,total:50,status:'PAID',payments:{create:{patientId:patient.id,receivedById:admin.id,amount:50,method:'CASH',cashierShiftId:shift.id}}},include:{payments:true}});invoiceId=invoice.id;
  const urls=new Set<string>();
  for(const route of ['/billing/payments/'+invoice.payments[0].id+'/receipt','/billing/patients/'+patient.id+'/statement','/billing/shifts/'+shift.id+'/report']){
   const response:Response=await fetch(origin+route,{headers:{cookie:'hospital_session='+token},redirect:'manual'});assert.equal(response.status,200,route);const html=await response.text();assert(/<header[^>]*data-print-document-header/.test(html),route+' document branding must be preserved for print');assert(html.includes(hospital.clinicName));
   assert.equal((html.match(/<main(?:\s|>)/g)??[]).length,1,'Avoid nested main landmarks');
   for(const match of html.matchAll(/<link\b[^>]*href="([^"]+\.css[^\"]*)"[^>]*>/g))urls.add(match[1].replaceAll('&amp;','&'));
  }
  assert(urls.size>0);let guardedHeader=false;
  for(const url of urls){const css=await (await fetch(new URL(url,origin))).text();if(css.includes('header:not([data-print-document-header])'))guardedHeader=true;for(const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)){if(/display\s*:\s*none/.test(rule[2]))assert(!rule[1].split(',').some(selector=>selector.trim()==='header'),'A blanket header print rule hides hospital branding');}}
  assert(guardedHeader,'The bundled print stylesheet must preserve document headers');
  console.log('Print headers passed: branded receipt, statement and cashier report, one main landmark and compiled CSS that preserves document headers. Physical printing remains unverified.');
 }finally{await basePrisma.session.deleteMany({where:{sessionToken:token}});await prisma.payment.deleteMany({where:{patientId:patient.id}});if(invoiceId)await prisma.invoice.delete({where:{id:invoiceId}});await prisma.cashierShift.delete({where:{id:shift.id}});await prisma.patient.delete({where:{id:patient.id}});}
}
main().finally(()=>prisma.$disconnect());
