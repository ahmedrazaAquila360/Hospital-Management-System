import 'server-only';
import {prisma} from '@/lib/prisma';
import {can,requiresPatientAssignment,type SessionUser} from '@/lib/permissions';
/** Current emergency patients, including retained appointment-based emergency visits. */
export async function emergencyPatientCount(actor:SessionUser){
 if(!can(actor,'emergency.view'))return 0;
 const assigned=requiresPatientAssignment(actor);
 const cases=await prisma.emergencyCase.findMany({where:{status:{in:['REGISTERED','TRIAGED']},...(assigned?{clinicianId:actor.id}:{})},select:{patientId:true}});
 const visits=await prisma.appointment.findMany({where:{emergency:true,status:{in:['CHECKED_IN','IN_PROGRESS']},...(assigned?{dentistId:actor.id}:{})},select:{patientId:true}});
 return new Set([...cases,...visits].map(row=>row.patientId)).size;
}
