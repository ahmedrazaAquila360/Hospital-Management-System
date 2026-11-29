import 'dotenv/config';
import {createHash,randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {basePrisma} from '../src/lib/prisma-base';
import {prisma,withBranch} from '../src/lib/prisma';
import {ALL_PERMISSION_KEYS,DEFAULT_ROLE_PERMISSIONS,type BuiltInRole,type SessionUser} from '../src/lib/permissions';
import {hashPassword,verifyPassword} from '../src/lib/auth/password';
import {patientSchema} from '../src/lib/validations/patient';
import {registerPatient} from '../src/server/patients/register';
import {createAppointment,updateAppointmentStatus} from '../src/server/appointments/service';
import {getWorkingHours} from '../src/server/settings/queries';
import {dayFor,DEFAULT_WORKING_HOURS} from '../src/lib/working-hours';
import {saveEncounterNote} from '../src/server/clinical/notes';
import {recordVitals} from '../src/server/vitals/service';
import {signPrescription} from '../src/server/prescriptions/sign';
import {medicationReview} from '../src/server/medications/safety';
import {receiveStock} from '../src/server/pharmacy/receive-transaction';
import {dispensePrescription} from '../src/server/pharmacy/dispense-transaction';
import {orderLabTest,advanceLabOrder} from '../src/server/laboratory-workflow';
import {createAdmission,changeAdmission} from '../src/server/admissions/transactions';
import {createManualInvoice} from '../src/server/billing/create-invoice';
import {postInvoicePayment} from '../src/server/billing/payment-transaction';
import {initializePilotRegister} from '../src/server/pilot/service';
import {scanRevenueGuardian} from '../src/server/revenue-guardian/scan';
const marker='LOCAL-DEMO-V1';
let stage='configuration';
const form=(values:Record<string,string>)=>{const f=new FormData();for(const[k,v]of Object.entries(values))f.set(k,v);return f};
function submission(key:string){const h=createHash('sha256').update(marker+key).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;}
async function main(){
 const url=new URL(process.env.HOSPITAL_DATABASE_URL??'');
 if(process.env.NODE_ENV==='production'||process.env.HOSPITAL_SEED_LOCAL_DEMO!=='1'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.pathname!=='/hospital_management_mvp')throw new Error('Opt in with HOSPITAL_SEED_LOCAL_DEMO=1; only the local synthetic hospital_management_mvp database is allowed.');
 const password=process.env.HOSPITAL_DEMO_PASSWORD||randomBytes(18).toString('base64url');assert(password.length>=16,'Use a development password of at least 16 characters.');
 const passwordHash=await hashPassword(password);
 await withBranch('branch-main',async()=>{
  const settings=await prisma.clinicSettings.findFirstOrThrow();
  const seeded=await prisma.activityLog.findFirst({where:{entityType:'LocalDemo',entityId:marker,action:'INITIALIZE'}});
  // Initial local-only presentation settings; repeat runs preserve later tester changes.
  if(!seeded){await prisma.clinicSettings.update({where:{id:settings.id},data:{currency:'PKR',timeZone:'Asia/Karachi'}});}
  const departments=[];
  for(const name of ['DEMO General Medicine','DEMO Pediatrics','DEMO Emergency'])departments.push(await prisma.department.upsert({where:{branchId_name:{branchId:'branch-main',name}},create:{name},update:{}}));
  const specs:{key:string;role:BuiltInRole;label:string}[]=[{key:'admin',role:'ADMIN',label:'Demo Administrator'},{key:'doctor',role:'DENTIST',label:'Demo Doctor One'},{key:'doctor2',role:'DENTIST',label:'Demo Doctor Two'},{key:'reception',role:'RECEPTIONIST',label:'Demo Receptionist'},{key:'nurse',role:'NURSE',label:'Demo Nurse'},{key:'lab',role:'LAB_TECH',label:'Demo Laboratory Technician'},{key:'pharmacy',role:'PHARMACIST',label:'Demo Pharmacist'},{key:'cashier',role:'CASHIER',label:'Demo Cashier'}];
  const accounts=new Map<string,SessionUser>();
  for(const spec of specs){
   const role=await prisma.role.findUniqueOrThrow({where:{name:spec.role}}),email=`v1.test.${spec.key}@hospital.example`;
   stage="account "+spec.key;
   // A native INSERT ON CONFLICT fires the membership-enrollment BEFORE INSERT
   // trigger even for an existing account. Update existing demo accounts explicitly.
   const existing=await prisma.user.findUnique({where:{email},select:{id:true}});
   const user=existing?await prisma.user.update({where:{id:existing.id},data:{passwordHash,status:'ACTIVE',roleId:role.id},omit:{passwordHash:false}}):await prisma.user.create({data:{name:spec.label,email,passwordHash,roleId:role.id,departmentId:departments[spec.key==='doctor2'?1:0].id},omit:{passwordHash:false}});
   stage="branch assignment "+spec.key;
   await basePrisma.branchMembership.upsert({where:{userId_branchId:{userId:user.id,branchId:'branch-main'}},create:{userId:user.id,branchId:'branch-main',active:true,departmentId:departments[spec.key==='doctor2'?1:0].id},update:{active:true}});
   assert(await verifyPassword(password,user.passwordHash));
   accounts.set(spec.key,{id:user.id,name:user.name,email,phone:null,avatarUrl:null,role:{name:spec.role,label:spec.label},permissions:spec.role==='ADMIN'?[...ALL_PERMISSION_KEYS]:DEFAULT_ROLE_PERMISSIONS[spec.role]});
  }
  const admin=accounts.get('admin')!,doctor=accounts.get('doctor')!,doctor2=accounts.get('doctor2')!,nurse=accounts.get('nurse')!,tech=accounts.get('lab')!;
  if(!seeded)await prisma.activityLog.create({data:{userId:admin.id,entityType:'LocalDemo',entityId:marker,action:'INITIALIZE',metadata:{synthetic:true,currency:'PKR',timeZone:'Asia/Karachi'}}});
  const hours=await getWorkingHours()??DEFAULT_WORKING_HOURS;
  for(const d of [doctor,doctor2])await prisma.doctorProfile.upsert({where:{userId:d.id},create:{userId:d.id,qualifications:'Synthetic demonstration profile',specialty:'General outpatient demo',consultationFee:800,hours:JSON.parse(JSON.stringify(hours))},update:{}});
  stage="patient registration";
  const patients=[];
  for(let i=1;i<=8;i++){
   const input=patientSchema.parse({fullName:`DEMO Patient ${String(i).padStart(2,'0')} (Synthetic)`,dob:`1990-01-${String(i).padStart(2,'0')}`,gender:i%2?'MALE':'FEMALE',phone:`0001000000${i}`,email:`demo.patient.${i}@example.invalid`,address:'Synthetic training address; not a real patient',bloodGroup:'UNKNOWN',allergies:i===2?'Synthetic demo allergy text (not a clinical allergy record)':undefined,notes:marker+' — synthetic data only. Prices, observations and treatments are demonstration fixtures.'});
   let patient=await prisma.patient.findFirst({where:{fullName:input.fullName,phone:input.phone}});
   if(!patient){const result=await registerPatient(input,admin);assert(result.patient,'Local demo registration must create a single identity');patient=result.patient;}patients.push(patient);
  }
  stage="appointment scheduling";
  const current=await prisma.clinicSettings.findFirstOrThrow();const today=new Intl.DateTimeFormat('en-CA',{timeZone:current.timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  let date='',start=0;
  for(let offset=0;offset<14;offset++){
   const day=new Date(new Date(today+'T00:00:00Z').getTime()+offset*86400000).toISOString().slice(0,10);const schedule=dayFor(hours,day).hours;
   const shift=schedule.shifts.find(s=>{const minutes=(v:string)=>Number(v.slice(0,2))*60+Number(v.slice(3));return minutes(s.close)-minutes(s.open)>=90});
   if(!schedule.closed&&shift){date=day;start=Number(shift.open.slice(0,2))*60+Number(shift.open.slice(3));break;}
  }
  assert(date,'Configure a working shift with at least 90 minutes before seeding appointments.');
  const clock=(n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');const appointments=[];
  for(let i=0;i<6;i++){
   const notes=`${marker}:appointment:${i} — synthetic training visit`;
   let appointment=await prisma.appointment.findFirst({where:{patientId:patients[i].id,notes}});
   if(!appointment){const slot=start+Math.floor(i/2)*30;const booking=await createAppointment(admin,{},form({patientId:patients[i].id,dentistId:i%2?doctor2.id:doctor.id,date,startTime:clock(slot),endTime:clock(slot+30),type:'CONSULTATION',notes}));assert(booking.appointmentId,booking.error);appointment=await prisma.appointment.findUniqueOrThrow({where:{id:booking.appointmentId}});
    if(i<=2)await updateAppointmentStatus(admin,appointment.id,'CHECKED_IN');else if(i===3)await updateAppointmentStatus(admin,appointment.id,'CONFIRMED');else if(i===5)await updateAppointmentStatus(admin,appointment.id,'CANCELLED');
   }appointments.push(appointment);
  }
  stage="pharmacy receiving";
  const receipts=[];
  for(let i=0;i<3;i++)receipts.push(await receiveStock({requestId:submission('receipt'+i),generic:`DEMO Medication ${String.fromCharCode(65+i)} - NOT FOR CLINICAL USE`,brand:'Synthetic demonstration product',strength:'Test item only',form:'Demo',category:'Synthetic training stock',lot:marker+'-LOT-'+i,supplier:'DEMO Synthetic Supplier',expiry:i===2?'2020-01-01':'2099-12-31',purchase:'10.00',price:'20.00',quantity:i===0?100:i===1?5:10},admin));
  stage="clinical and laboratory examples";
  const labTest=await prisma.labTest.upsert({where:{name:'DEMO Laboratory Panel - synthetic only'},create:{name:'DEMO Laboratory Panel - synthetic only',category:'Synthetic demonstration',price:450,referenceRange:'Demonstration only; no clinical reference range'},update:{}});
  for(let i=0;i<2;i++){
   const attending=i?doctor2:doctor,encounter=await prisma.encounter.findUniqueOrThrow({where:{appointmentId:appointments[i].id}});
   if(!await prisma.clinicalNote.findFirst({where:{encounterId:encounter.id}})){
    await saveEncounterNote(form({encounterId:encounter.id,diagnosis:'DEMO consultation scenario — not a clinical diagnosis',narrative:'Synthetic training consultation. Practice reviewing patient history and documenting an encounter.',instructions:'Demonstration only; do not use for clinical care.',followUp:new Date(new Date(today+'T00:00:00Z').getTime()+7*86400000).toISOString().slice(0,10)}),attending);
    await recordVitals({encounterId:encounter.id,observedAt:new Date(),values:{pulse:80,saturation:98,temperature:37}},nurse);
   }
   let prescription=await prisma.prescription.findFirst({where:{encounterId:encounter.id},include:{medicines:true}});
   if(!prescription){
    const f=form({patientId:patients[i].id,dentistId:attending.id,appointmentId:appointments[i].id,encounterId:encounter.id,medicineName:'DEMO Medication A - NOT FOR CLINICAL USE',dosage:'Demo only',frequency:'Demo only',duration:'Demo only',instructions:'Synthetic medication; not for clinical use.',reviewedAllergies:patients[i].allergies??''});
    const unverified=(names:string[],allergies:string|null)=>medicationReview(names,allergies,async()=>null);
    const review=await signPrescription(f,attending,unverified);assert(review.reviewToken,review.error);f.set('medicationReview',review.reviewToken);
    const signed=await signPrescription(f,attending,unverified);assert(signed.prescriptionId,signed.error);prescription=await prisma.prescription.findUniqueOrThrow({where:{id:signed.prescriptionId},include:{medicines:true}});
   }
   if(i===0&&!await prisma.dispensing.findFirst({where:{medicineId:prescription.medicines[0].id}}))await dispensePrescription({medicineId:prescription.medicines[0].id,batchId:receipts[0].batchId,quantity:2},admin.id);
   let order=await prisma.labOrder.findFirst({where:{encounterId:encounter.id,testId:labTest.id}});
   if(!order){order=await orderLabTest(form({encounterId:encounter.id,testId:labTest.id}),attending);
    for(const status of (i===0?['SAMPLE_PENDING','SAMPLE_COLLECTED','PROCESSING','COMPLETED']:['SAMPLE_PENDING','SAMPLE_COLLECTED','PROCESSING']))await advanceLabOrder(form({id:order.id,status,sampleId:marker+'-SAMPLE-'+i,result:'DEMO RESULT — synthetic narrative only; no clinical interpretation.'}),tech);
    if(i===0){await advanceLabOrder(form({id:order.id,status:'VERIFIED'}),admin);await advanceLabOrder(form({id:order.id,status:'RELEASED'}),admin);}
   }
  }
  if((await prisma.appointment.findUniqueOrThrow({where:{id:appointments[0].id}})).status==='IN_PROGRESS')await updateAppointmentStatus(admin,appointments[0].id,'COMPLETED');
  stage="inpatient examples";
  const beds=[];for(let i=1;i<=4;i++)beds.push(await prisma.bed.upsert({where:{id:marker+'-bed-'+i},create:{id:marker+'-bed-'+i,ward:'DEMO Ward',room:i<=2?'DEMO Room A':'DEMO Room B',label:'DEMO-'+i,category:'Synthetic general bed',nightlyRate:500},update:{}}));
  for(let i=6;i<8;i++)if(!await prisma.admission.findFirst({where:{patientId:patients[i].id}})){
   const admission=await createAdmission({patientCode:patients[i].patientCode,doctorId:doctor.id,bedId:beds[i-6].id,diagnosis:'DEMO admission — synthetic training only'},false,500,'CASH',admin.id);
   const encounter=await prisma.encounter.findUniqueOrThrow({where:{admissionId:admission.id}});
   await saveEncounterNote(form({encounterId:encounter.id,diagnosis:'Synthetic inpatient scenario',narrative:'DEMO inpatient note — not for clinical use.',instructions:'Synthetic training only',followUp:''}),doctor);
   if(i===7){await changeAdmission(admission.id,'request',form({}),admin.id);await changeAdmission(admission.id,'discharge',form({summary:'DEMO discharge summary — synthetic training only; not for clinical use.'}),admin.id);}
  }
  stage="billing examples";
  const invoice=await createManualInvoice({patientId:patients[4].id,dentistId:doctor.id,discount:0,tax:0,notes:marker+' — partial-payment training invoice',items:[{description:'DEMO manual service (synthetic price)',quantity:1,unitPrice:1200}]},submission('manual-invoice'),admin);
  if(!await prisma.payment.findFirst({where:{invoiceId:invoice.id}})){const result=await postInvoicePayment({invoiceId:invoice.id,amount:400,method:'CASH',requestId:submission('partial-payment')},admin);assert(!result.error,result.error);}
  const service=await prisma.service.upsert({where:{branchId_name:{branchId:'branch-main',name:'DEMO observation service'}},create:{name:'DEMO observation service',category:'Synthetic training',price:300,departmentId:departments[0].id},update:{}});
  await prisma.serviceCharge.upsert({where:{id:marker+'-pending-charge'},create:{id:marker+'-pending-charge',patientId:patients[4].id,serviceId:service.id,quantity:1,unitPrice:300,amount:300,createdById:admin.id},update:{}});
  await prisma.emergencyCase.upsert({where:{id:marker+'-emergency'},create:{id:marker+'-emergency',patientId:patients[5].id,presentingConcern:'DEMO emergency registration — no triage category or clinical acuity assigned',recordedById:admin.id,clinicianId:doctor.id},update:{}});
  stage="pilot headings and revenue alerts";
  await initializePilotRegister(admin);await scanRevenueGuardian(admin.id);
  console.log(JSON.stringify({synthetic:true,branch:'branch-main',demoPatients:patients.length,demoAppointments:appointments.length,accounts:specs.map(s=>({role:s.label,email:`v1.test.${s.key}@hospital.example`})),password,policies:'Awaiting Operator Approval; no policy activation',scenarios:['Waiting queue and OPD','Signed demo prescriptions; pending and dispensed','Processing and released laboratory results','Low-stock and expired stock','Active admission and discharged patient','Partial payment and unbilled service alert']},null,2));
 });
}
main().catch(error=>{console.error('Local demo stage: '+stage);console.error(error instanceof Error?error.message:'Local demo seed failed.');process.exitCode=1}).finally(()=>basePrisma.$disconnect());
