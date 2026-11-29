import 'server-only';
import {z} from 'zod';
import {prisma,requestBranch} from '@/lib/prisma';
import {can,type SessionUser} from '@/lib/permissions';
import type {Prisma} from '@/generated/prisma/client';
import {PILOT_CATEGORIES,PILOT_GATES,REQUIRED_PILOT_ITEMS} from './catalog';
import {pilotFingerprint,pilotReadiness} from './approval';
const text=z.string().trim().min(2).max(200);
const optional=z.string().trim().max(2000).optional();
const email=z.union([z.literal(''),z.email()]).optional();
const manages=(actor:SessionUser)=>can(actor,'pilot.manage')&&['ADMIN','SUPER_ADMIN'].includes(actor.role.name);
export function canManagePilot(actor:SessionUser){return manages(actor);}
function administrator(actor:SessionUser){if(!manages(actor))throw new Error('Hospital administrator pilot-management access required.');}
async function audit(tx:Prisma.TransactionClient,actor:SessionUser,type:string,id:string,action:string,before:unknown,after:unknown){await tx.activityLog.create({data:{userId:actor.id,entityType:type,entityId:id,action,metadata:JSON.parse(JSON.stringify({before,after}))}});}
const cleared={status:'AWAITING_OPERATOR_APPROVAL' as const,approvalHash:null,approvedAt:null,formalApprovalDate:null,decidedById:null,reviewerIdentity:null,decisionComment:null,evidenceReference:null};
async function invalidateRelease(tx:Prisma.TransactionClient,actor:SessionUser,reason:string){
 const item=await tx.pilotAcceptanceItem.findFirst({where:{gateKey:'PRODUCTION_RELEASE',status:{in:['APPROVED','NOT_APPLICABLE']}}});
 if(item){const after=await tx.pilotAcceptanceItem.update({where:{id:item.id},data:{...cleared,version:{increment:1}}});await audit(tx,actor,'PilotAcceptanceItem',item.id,'INVALIDATE',item,{...after,reason});}
}
export async function initializePilotRegister(actor:SessionUser){
 administrator(actor);const branchId=await requestBranch();
 return prisma.$transaction(async tx=>{
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'pilot:'+branchId},0))::text`;
  for(const [key,category,title,gate]of REQUIRED_PILOT_ITEMS){const exists=await tx.pilotAcceptanceItem.findUnique({where:{branchId_coverageKey:{branchId,coverageKey:key}}});if(exists)continue;const item=await tx.pilotAcceptanceItem.create({data:{coverageKey:key,category,title,gateKey:gate,status:'AWAITING_OPERATOR_APPROVAL'}});await audit(tx,actor,'PilotAcceptanceItem',item.id,'CREATE',null,item);}
  if(!await tx.pilotAcceptanceItem.findFirst({where:{gateKey:'PRODUCTION_RELEASE'}})){const item=await tx.pilotAcceptanceItem.create({data:{category:'REGULATORY',title:'Overall pilot authorization',gateKey:'PRODUCTION_RELEASE',required:true}});await audit(tx,actor,'PilotAcceptanceItem',item.id,'CREATE',null,item);}
 });
}
export async function savePilotParty(kind:'reviewer'|'contact'|'device',input:Record<string,unknown>,actor:SessionUser){
 administrator(actor);const branchId=await requestBranch();
 const common=z.object({id:z.string().optional(),name:text,active:z.boolean(),details:optional}).parse(input);
 return prisma.$transaction(async tx=>{
  let before:unknown=null,after:{id:string};
  if(kind==='reviewer'){
   const data=z.object({name:text,responsibility:text,email,phone:z.string().max(80).optional(),accountUserId:z.string().optional(),departmentId:z.string().optional(),active:z.boolean()}).parse(input);
   if(data.accountUserId)await tx.user.findFirstOrThrow({where:{id:data.accountUserId,status:'ACTIVE',branchMemberships:{some:{branchId,active:true}}},select:{id:true}});
   if(data.departmentId)await tx.department.findFirstOrThrow({where:{id:data.departmentId,active:true},select:{id:true}});
   const normalized={...data,email:data.email||null,phone:data.phone||null,accountUserId:data.accountUserId||null,departmentId:data.departmentId||null};
   if(common.id)before=await tx.pilotReviewer.findUniqueOrThrow({where:{id:common.id}});
   after=common.id?await tx.pilotReviewer.update({where:{id:common.id},data:normalized}):await tx.pilotReviewer.create({data:normalized});
  }else if(kind==='contact'){
   const data=z.object({name:text,responsibility:text,email,phone:z.string().max(80).optional(),escalationOrder:z.number().int().min(1).max(999).nullable().optional(),instructions:optional,active:z.boolean()}).parse(input);
   if(!data.email&&!data.phone)throw new Error('Provide a support contact email or phone.');
   if(common.id)before=await tx.pilotContact.findUniqueOrThrow({where:{id:common.id}});
   after=common.id?await tx.pilotContact.update({where:{id:common.id},data}):await tx.pilotContact.create({data});
  }else{
   const data=z.object({name:text,kind:z.enum(['PRINTER','BARCODE_SCANNER','QUEUE_DISPLAY','OTHER']),location:z.string().max(200).optional(),details:optional,active:z.boolean()}).parse(input);
   if(common.id)before=await tx.pilotDevice.findUniqueOrThrow({where:{id:common.id}});
   after=common.id?await tx.pilotDevice.update({where:{id:common.id},data}):await tx.pilotDevice.create({data});
  }
  await audit(tx,actor,'Pilot'+kind[0].toUpperCase()+kind.slice(1),after.id,common.id?'UPDATE':'CREATE',before,after);
  if(common.id&&kind!=='contact'){
   const items=await tx.pilotAcceptanceItem.findMany({where:kind==='reviewer'?{reviewerId:common.id}:{deviceId:common.id}});
   for(const item of items){const updated=await tx.pilotAcceptanceItem.update({where:{id:item.id},data:{...cleared,version:{increment:1}}});await audit(tx,actor,'PilotAcceptanceItem',item.id,'INVALIDATE',item,updated);}
  }
  await invalidateRelease(tx,actor,'Reviewer, device or support configuration changed.');return after;
 });
}
export async function savePilotItem(input:Record<string,unknown>,actor:SessionUser){
 administrator(actor);
 const data=z.object({id:z.string().optional(),version:z.number().int().positive().optional(),title:text,category:z.enum(PILOT_CATEGORIES),details:optional,reviewerId:z.string().optional(),deviceId:z.string().optional(),required:z.boolean(),gateKey:z.enum(PILOT_GATES).nullable().optional()}).parse(input);
 return prisma.$transaction(async tx=>{
  let before=null;
  if(data.id){await tx.$queryRaw`SELECT id FROM "PilotAcceptanceItem" WHERE id=${data.id} FOR UPDATE`;before=await tx.pilotAcceptanceItem.findUniqueOrThrow({where:{id:data.id}});if(before.version!==data.version)throw new Error('Acceptance item changed. Refresh before editing.');}
  if(data.reviewerId)await tx.pilotReviewer.findFirstOrThrow({where:{id:data.reviewerId,active:true}});if(data.deviceId)await tx.pilotDevice.findFirstOrThrow({where:{id:data.deviceId,active:true}});
  const values={title:data.title,category:data.category,details:data.details,reviewerId:data.reviewerId||null,deviceId:data.deviceId||null,required:before?.coverageKey||before?.gateKey?true:data.required,gateKey:before?.gateKey??data.gateKey??null};
  const after=before?await tx.pilotAcceptanceItem.update({where:{id:before.id},data:{...values,...cleared,version:{increment:1}}}):await tx.pilotAcceptanceItem.create({data:values});
  await audit(tx,actor,'PilotAcceptanceItem',after.id,before?'UPDATE':'CREATE',before,after);await invalidateRelease(tx,actor,'Acceptance configuration changed.');return after;
 });
}
export async function decidePilotItem(input:Record<string,unknown>,actor:SessionUser){
 if(!can(actor,'pilot.view')||!can(actor,'pilot.review'))throw new Error('Pilot review permission required.');
 const data=z.object({id:z.string().min(1),version:z.number().int().positive(),status:z.enum(['IN_REVIEW','APPROVED','REJECTED','NOT_APPLICABLE']),comment:z.string().trim().min(3).max(4000),evidenceReference:z.string().trim().max(1000).optional(),formalApprovalDate:z.iso.date().optional(),externalAttestation:z.boolean().optional()}).parse(input);
 return prisma.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM "PilotAcceptanceItem" WHERE id=${data.id} FOR UPDATE`;
  const before=await tx.pilotAcceptanceItem.findUniqueOrThrow({where:{id:data.id},include:{reviewer:true}});if(before.version!==data.version)throw new Error('Acceptance item changed. Refresh before reviewing.');
  const reviewer=before.reviewer;if(!reviewer?.active)throw new Error('Assign an active authorized reviewer first.');
  if(reviewer.accountUserId){if(reviewer.accountUserId!==actor.id)throw new Error('Only the assigned account may record this reviewer decision.');}
  else if(!manages(actor)||!data.externalAttestation||!reviewer.responsibility||(!reviewer.email&&!reviewer.phone))throw new Error('An administrator must attest external reviewer identity, contact and approval evidence.');
  const final=['APPROVED','NOT_APPLICABLE'].includes(data.status);
  if(final&&!data.evidenceReference?.trim())throw new Error('A hospital evidence reference is required.');
  if(data.status==='NOT_APPLICABLE'&&before.gateKey)throw new Error('Production policy gates require approval; they cannot be marked not applicable.');
  if(data.status==='APPROVED'&&!before.details?.trim())throw new Error('Record the tested workflow or actual policy details before approval.');
  if(data.status==='APPROVED'&&before.deviceId&&!await tx.pilotDevice.findFirst({where:{id:before.deviceId,active:true}}))throw new Error('The assigned device is inactive.');
  const intendedKind:Record<string,string>={printing:'PRINTER',barcode:'BARCODE_SCANNER',queue:'QUEUE_DISPLAY'};
  if(data.status==='APPROVED'&&before.coverageKey&&intendedKind[before.coverageKey]){
   const device=before.deviceId?await tx.pilotDevice.findFirst({where:{id:before.deviceId,active:true}}):null;
   if(!device||device.kind!==intendedKind[before.coverageKey]||!device.details?.trim())throw new Error('Assign the actual intended device and record its details before device acceptance.');
  }
  const settings=await tx.clinicSettings.findFirstOrThrow({select:{timeZone:true}});const today=new Intl.DateTimeFormat('en-CA',{timeZone:settings.timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  if(data.formalApprovalDate&&data.formalApprovalDate>today)throw new Error('Approval date cannot be in the future.');
  if(final&&!reviewer.accountUserId&&!data.formalApprovalDate)throw new Error('Record the external reviewer formal approval date.');
  if(data.status==='APPROVED'&&before.gateKey==='PRODUCTION_RELEASE'){
   const readiness=await pilotReadiness(tx);if(!readiness.ready)throw new Error('Complete current required acceptance items before overall pilot authorization.');
   const contacts=await tx.pilotContact.findMany({where:{active:true}});
   if(!contacts.some(c=>c.instructions?.trim()&&(c.email||c.phone)))throw new Error('Configure support contacts and escalation instructions before overall authorization.');
  }
  const after=await tx.pilotAcceptanceItem.update({where:{id:before.id},data:{status:data.status,version:{increment:1},decisionComment:data.comment,evidenceReference:data.evidenceReference||null,formalApprovalDate:data.formalApprovalDate?new Date(data.formalApprovalDate):null,approvedAt:final?new Date():null,decidedById:actor.id,reviewerIdentity:reviewer.name,approvalHash:final?await pilotFingerprint(tx,before):null}});
  await audit(tx,actor,'PilotAcceptanceItem',after.id,reviewer.accountUserId?'REVIEW':'RECORD_EXTERNAL_REVIEW',before,after);
  if(before.gateKey!=='PRODUCTION_RELEASE')await invalidateRelease(tx,actor,'Acceptance decision changed.');return after;
 });
}
