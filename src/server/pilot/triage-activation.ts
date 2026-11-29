import 'server-only';
import {prisma} from '@/lib/prisma';
import {can,type SessionUser} from '@/lib/permissions';
import {currentPilotGate} from './approval';
export async function setTriageActivation(id:string,active:boolean,actor:SessionUser){
 if(!can(actor,'emergency.manage')||!['ADMIN','SUPER_ADMIN'].includes(actor.role.name))throw new Error('Hospital administrator triage-management access required.');
 return prisma.$transaction(async tx=>{
  const before=await tx.triageCategory.findUniqueOrThrow({where:{id}});
  if(active&&(!await currentPilotGate(tx,'TRIAGE')||!await currentPilotGate(tx,'PRODUCTION_RELEASE')))throw new Error('Awaiting Operator Approval: current triage and overall pilot authorization are required.');
  const after=await tx.triageCategory.update({where:{id},data:{active}});
  await tx.activityLog.create({data:{userId:actor.id,entityType:'TriageCategory',entityId:id,action:active?'ACTIVATE':'DEACTIVATE',metadata:{before,after}}});return after;
 });
}
