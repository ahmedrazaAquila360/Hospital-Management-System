import 'server-only';
import {createHash} from 'node:crypto';
import {prisma} from '@/lib/prisma';
import type {Prisma,PilotAcceptanceItem} from '@/generated/prisma/client';
import {REQUIRED_PILOT_ITEMS,type PilotGate} from './catalog';
export async function pilotFingerprint(tx:Prisma.TransactionClient,item:PilotAcceptanceItem){
 const reviewer=item.reviewerId?await tx.pilotReviewer.findUnique({where:{id:item.reviewerId}}):null;
 const device=item.deviceId?await tx.pilotDevice.findUnique({where:{id:item.deviceId}}):null;
 let configuration:unknown=null;
 if(item.gateKey==='FINANCIAL')configuration={settings:await tx.clinicSettings.findFirst({select:{financialConfig:true}}),prices:await tx.priceList.findMany({include:{items:{orderBy:{id:'asc'}}},orderBy:{id:'asc'}})};
 if(item.gateKey==='TRIAGE')configuration=await tx.triageCategory.findMany({select:{id:true,name:true,priority:true,color:true,escalationRule:true},orderBy:{id:'asc'}});
 if(item.gateKey==='GUARDIAN'){
  const settings=await tx.clinicSettings.findFirst({select:{guardianConfig:true}});const config=settings?.guardianConfig;
  if(config&&typeof config==='object'&&!Array.isArray(config)){const {approvedByOperator:ignored,...rest}=config;void ignored;configuration=rest;}
 }
 if(item.gateKey==='PRODUCTION_RELEASE')configuration={items:await tx.pilotAcceptanceItem.findMany({where:{required:true,id:{not:item.id}},select:{id:true,version:true,status:true,approvalHash:true,evidenceReference:true},orderBy:{id:'asc'}}),contacts:await tx.pilotContact.findMany({orderBy:{id:'asc'}})};
 const payload={title:item.title,category:item.category,details:item.details,gateKey:item.gateKey,required:item.required,reviewer,device,configuration};
 return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}
export async function itemApprovalCurrent(tx:Prisma.TransactionClient,item:PilotAcceptanceItem){
 if(!['APPROVED','NOT_APPLICABLE'].includes(item.status)||!item.reviewerId||!item.approvalHash||!item.evidenceReference)return false;
 const reviewer=await tx.pilotReviewer.findFirst({where:{id:item.reviewerId,active:true}});if(!reviewer)return false;
 if(reviewer.accountUserId&&!await tx.user.findFirst({where:{id:reviewer.accountUserId,status:"ACTIVE",branchMemberships:{some:{branchId:item.branchId,active:true}}},select:{id:true}}))return false;
 if(item.deviceId&&!await tx.pilotDevice.findFirst({where:{id:item.deviceId,active:true}}))return false;
 if(item.gateKey&&item.status!=='APPROVED')return false;
 return item.approvalHash===await pilotFingerprint(tx,item);
}
export async function pilotReadiness(tx:Prisma.TransactionClient){
 const items=await tx.pilotAcceptanceItem.findMany({where:{gateKey:{not:'PRODUCTION_RELEASE'}}});
 // Prisma's NOT excludes NULL; include ordinary workflow items as well.
 const ordinary=await tx.pilotAcceptanceItem.findMany({where:{gateKey:null}});const all=[...items,...ordinary];
 const missing:string[]=[];
 for(const [key]of REQUIRED_PILOT_ITEMS)if(!all.some(i=>i.coverageKey===key))missing.push(key);
 for(const item of all.filter(i=>i.required))if(!await itemApprovalCurrent(tx,item))missing.push(item.title);
 return {ready:missing.length===0,missing:[...new Set(missing)]};
}
export async function currentPilotGate(tx:Prisma.TransactionClient,gate:PilotGate){
 const item=await tx.pilotAcceptanceItem.findFirst({where:{gateKey:gate,status:'APPROVED'}});
 if(!item||!await itemApprovalCurrent(tx,item))return false;
 if(gate==='PRODUCTION_RELEASE')return (await pilotReadiness(tx)).ready;
 return true;
}
export async function assertProductionPolicy(gate:PilotGate){
 if(process.env.NODE_ENV!=='production'||process.env.HOSPITAL_DEPLOYMENT_STAGE==='staging')return;
 const allowed=await prisma.$transaction(async tx=>await currentPilotGate(tx,gate)&&await currentPilotGate(tx,'PRODUCTION_RELEASE'));
 if(!allowed)throw new Error('Awaiting Operator Approval: current hospital policy and pilot authorization are required before live activation.');
}
