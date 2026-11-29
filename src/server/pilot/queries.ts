import 'server-only';
import {prisma} from '@/lib/prisma';
import {can,type SessionUser} from '@/lib/permissions';
import {canManagePilot} from './service';
import {itemApprovalCurrent,pilotReadiness,currentPilotGate} from './approval';
export async function pilotRegister(actor:SessionUser){
 if(!can(actor,'pilot.view'))throw new Error('Pilot register access required.');const manage=canManagePilot(actor);
 return prisma.$transaction(async tx=>{
  const items=await tx.pilotAcceptanceItem.findMany({where:manage?{}:{reviewer:{is:{accountUserId:actor.id,active:true}}},include:{reviewer:true,device:true,decidedBy:{select:{name:true}}},orderBy:[{createdAt:'asc'},{id:'asc'}]});
  const ids=items.map(i=>i.id);
  // One interactive transaction uses one pg connection; keep its queries sequential.
  const reviewers=await tx.pilotReviewer.findMany({where:manage?{}:{accountUserId:actor.id},orderBy:{name:'asc'}});
  const contacts=await tx.pilotContact.findMany({where:manage?{}:{active:true},orderBy:[{escalationOrder:'asc'},{name:'asc'}]});
  const devices=await tx.pilotDevice.findMany({where:manage?{}:{items:{some:{id:{in:ids}}}},orderBy:{name:'asc'}});
  const departments=manage?await tx.department.findMany({where:{active:true},select:{id:true,name:true},orderBy:{name:'asc'}}):[];
  const accounts=manage?await tx.user.findMany({where:{status:'ACTIVE'},select:{id:true,name:true},orderBy:{name:'asc'}}):[];
  const history=await tx.activityLog.findMany({where:{entityType:'PilotAcceptanceItem',entityId:{in:ids}},select:{id:true,entityId:true,action:true,createdAt:true,metadata:true,user:{select:{name:true}}},orderBy:{createdAt:'desc'},take:300});
  const resourceHistory=manage?await tx.activityLog.findMany({where:{entityType:{in:['PilotReviewer','PilotContact','PilotDevice']}},select:{id:true,action:true,entityType:true,createdAt:true,metadata:true,user:{select:{name:true}}},orderBy:{createdAt:'desc'},take:200}):[];
  const current=new Map<string,boolean>();for(const item of items)current.set(item.id,await itemApprovalCurrent(tx,item));
  return {manage,items,reviewers,contacts,devices,departments,accounts,history,resourceHistory,current,readiness:manage?await pilotReadiness(tx):null,authorized:manage?await currentPilotGate(tx,'PRODUCTION_RELEASE'):false};
 });
}
