'use server';
import {z} from 'zod';
import {revalidatePath} from 'next/cache';
import {requirePermission} from '@/lib/auth/guard';
import {initializePilotRegister,savePilotParty,savePilotItem,decidePilotItem} from './service';
const fields=(form:FormData)=>({...Object.fromEntries(form),active:form.get('active')==='on'});
const refresh=()=>revalidatePath('/pilot-acceptance');
export async function initializePilot(){await initializePilotRegister(await requirePermission('pilot.manage'));refresh();}
export async function saveReviewer(form:FormData){await savePilotParty('reviewer',fields(form),await requirePermission('pilot.manage'));refresh();}
export async function saveContact(form:FormData){await savePilotParty('contact',{...fields(form),escalationOrder:form.get('escalationOrder')?Number(form.get('escalationOrder')):null},await requirePermission('pilot.manage'));refresh();}
export async function saveDevice(form:FormData){await savePilotParty('device',fields(form),await requirePermission('pilot.manage'));refresh();}
export async function saveAcceptance(form:FormData){await savePilotItem({...Object.fromEntries(form),version:form.get('version')?Number(form.get('version')):undefined,required:form.get('required')==='on'},await requirePermission('pilot.manage'));refresh();}
export async function decideAcceptance(form:FormData){const status=z.enum(['IN_REVIEW','APPROVED','REJECTED','NOT_APPLICABLE']).parse(form.get('status'));await decidePilotItem({...Object.fromEntries(form),status,version:Number(form.get('version')),formalApprovalDate:form.get('formalApprovalDate')||undefined,externalAttestation:form.get('externalAttestation')==='on'},await requirePermission('pilot.review'));refresh();}
