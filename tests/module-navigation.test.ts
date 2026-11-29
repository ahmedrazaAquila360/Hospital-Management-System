import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {basePrisma} from '../src/lib/prisma-base';
import {spawnSync} from 'node:child_process';
import type {NavItem} from '../src/lib/nav';
import {BUILT_IN_ROLES,can,effectivePermissions,type PermissionKey} from '../src/lib/permissions';
async function main(){
 assert.equal(process.env.RUN_HOSPITAL_TRANSACTION_TESTS,'1');assert.equal(new URL(process.env.HOSPITAL_DATABASE_URL!).pathname,'/hospital_management_mvp');
 const origin=process.env.HOSPITAL_TEST_ORIGIN;assert(origin);
 // Navigation includes client icon components, so serialize its metadata with normal React conditions.
 const metadata=spawnSync('pnpm',['exec','tsx','-e',"import {NAV_ITEMS} from './src/lib/nav';console.log(JSON.stringify(NAV_ITEMS))"],{env:{...process.env,NODE_OPTIONS:''},encoding:'utf8'});
 assert.equal(metadata.status,0,metadata.stderr);const NAV_ITEMS:NavItem[]=JSON.parse(metadata.stdout);
 const routes=new Map<string,PermissionKey|undefined>();
 for(const item of NAV_ITEMS){if(!item.href.startsWith('#'))routes.set(item.href,item.permission);for(const child of item.children??[])routes.set(child.href,child.permission??item.permission);}
 const failures:string[]=[];let checks=0;
 const inspect=async(role:string,path:string,token:string,allowed:boolean)=>{
  const response=await fetch(origin+path,{headers:{cookie:'hospital_session='+token},redirect:'manual'});checks++;
  const html=await response.text();
  const streamedRedirect=html.match(/<meta[^>]*http-equiv="refresh"[^>]*content="[^"]*url=([^"]*)"/)?.[1];
  if(allowed){if(response.status!==200||streamedRedirect||/NEXT_REDIRECT;(replace|push);/.test(html)||html.includes('Application error: a server-side exception')||html.includes('Only plain objects can be passed')||/\$2[aby]\$\d\d\$[A-Za-z0-9./]{53}/.test(html))failures.push(`${role} ${path}: authorized render failed (${response.status}) or leaked password hash`);}
  else {
   const target=response.headers.get('location')??streamedRedirect;
   if(!target||(![303,307].includes(response.status)&&response.status!==200))failures.push(`${role} ${path}: unauthorized page was not redirected (${response.status})`);
   if(target&&!target.startsWith('/no-access?')&&path!=='/dashboard')failures.push(`${role} ${path}: unexpected denial target`);
   if(/MRN-\d{7}|DEMO Patient \d/.test(html))failures.push(`${role} ${path}: unauthorized patient data in response`);
  }
 };
 for(const spec of BUILT_IN_ROLES){
  const role=await basePrisma.role.findUniqueOrThrow({where:{name:spec.name},include:{permissions:{include:{permission:true}}}});
  const actor={permissions:effectivePermissions(role.name,role.permissions.map(p=>p.permission.key),[])};
  const user=await basePrisma.user.create({data:{name:'Synthetic navigation verifier',email:'navigation-'+randomUUID()+'@example.invalid',passwordHash:'disabled-synthetic',roleId:role.id}}),token=randomBytes(32).toString('hex');
  try{
   await basePrisma.branchMembership.upsert({where:{userId_branchId:{userId:user.id,branchId:'branch-main'}},create:{userId:user.id,branchId:'branch-main'},update:{active:true}});
   await basePrisma.session.create({data:{sessionToken:token,userId:user.id,activeBranchId:'branch-main',expires:new Date(Date.now()+900000)}});
   const notification=await basePrisma.notification.create({data:{userId:user.id,type:'SYSTEM',title:'Synthetic own notification',message:'Role verification fixture only'}});
   const api:Response=await fetch(origin+'/api/notifications',{headers:{cookie:'hospital_session='+token}});
   assert.equal(api.status,can(actor,'notifications.view')?200:403,role.name+' notification API permission');
   if(api.ok){const payload=await api.json();assert(payload.notifications.every((n:{userId:string})=>n.userId===user.id));assert(payload.notifications.some((n:{id:string})=>n.id===notification.id));}
   const patch:Response=await fetch(origin+'/api/notifications',{method:'PATCH',headers:{cookie:'hospital_session='+token,'content-type':'application/json'},body:JSON.stringify({id:notification.id})});
   assert.equal(patch.status,can(actor,'notifications.view')?200:403,role.name+' notification mutation permission');

   const entries=[...routes];
   for(let offset=0;offset<entries.length;offset+=2){
    // Read-only HTTP checks can overlap; keep concurrency below the runtime pool size.
    await Promise.all(entries.slice(offset,offset+2).map(([path,permission])=>inspect(role.name,path,token,path==='/settings'||!permission||can(actor,permission))));
   }
   if(spec.name==='ADMIN'){
    const patient=await basePrisma.patient.findFirstOrThrow({where:{archivedAt:null},select:{id:true}});
    const appointment=await basePrisma.appointment.findFirst({where:{status:'SCHEDULED'},select:{id:true}});
    const prescription=await basePrisma.prescription.findFirst({select:{id:true}});
    const invoice=await basePrisma.invoice.findFirst({where:{voidedAt:null},select:{id:true}});
    const payment=await basePrisma.payment.findFirst({select:{id:true}});
    const lab=await basePrisma.labOrder.findFirst({where:{status:'RELEASED'},select:{id:true}});
    const admission=await basePrisma.admission.findFirst({where:{status:'DISCHARGED'},select:{id:true}});
    const details=[`/patients/${patient.id}`,`/patients/${patient.id}/edit`,`/billing/patients/${patient.id}/statement`,`/dental-chart?patientId=${patient.id}&view=2d`,`/dental-chart?patientId=${patient.id}&view=3d`,'/appointments/new','/appointments/requests','/prescriptions/new','/staff/new',`/staff/${user.id}/edit`,'/treatments/new'];
    if(appointment)details.push(`/appointments/${appointment.id}`,`/appointments/${appointment.id}/edit`);
    if(prescription)details.push(`/prescriptions/${prescription.id}`,`/prescriptions/${prescription.id}/print`);
    if(invoice)details.push(`/billing/invoices/${invoice.id}`,`/billing/invoices/${invoice.id}/print`);
    if(payment)details.push(`/billing/payments/${payment.id}/receipt`);
    if(lab)details.push(`/laboratory/${lab.id}/print`);
    if(admission)details.push(`/admissions/${admission.id}/print`);
    for(const path of details)await inspect('ADMIN details',path,token,true);
   }
   console.log(`Checked module navigation: ${spec.name}`);
  }finally{await basePrisma.notification.deleteMany({where:{userId:user.id}});await basePrisma.session.deleteMany({where:{userId:user.id}});await basePrisma.branchMembership.deleteMany({where:{userId:user.id}});await basePrisma.user.delete({where:{id:user.id}});}
 }
 assert.deepEqual(failures,[],failures.join('\n'));console.log(`Module navigation passed: ${routes.size} routes across ${BUILT_IN_ROLES.length} built-in roles plus representative detail/print pages; ${checks} HTTP checks. This is rendering/access coverage, not proof of every form mutation or device behavior.`);
}
main().finally(()=>basePrisma.$disconnect());
