import 'dotenv/config';
import {readFile,writeFile} from 'node:fs/promises';
import {z} from 'zod';
import {resolveMedicine,medicationReview,type Identity} from '../src/server/medications/safety';
async function main(){
 const catalogIndex=process.argv.indexOf('--catalog'),smoke=process.argv.includes('--smoke');
 if(!smoke&&catalogIndex<0)throw new Error('Use --catalog <approved-medicine-names.json> or --smoke for a technical connectivity sample. No patient data is accepted.');
 const names=z.array(z.string().trim().min(1).max(150)).min(1).max(500).parse(catalogIndex>=0?JSON.parse(await readFile(process.argv[catalogIndex+1],'utf8')):['acetaminophen','amoxicillin','ibuprofen']);
 const results:{name:string;status:'IDENTITY_VERIFIED'|'UNVERIFIED';identity:Identity|null}[]=[];
 for(const name of [...new Set(names)]){let identity:Identity|null=null;try{identity=await resolveMedicine(name)}catch{/* Never describe unavailable terminology as safe. */}results.push({name,status:identity?'IDENTITY_VERIFIED':'UNVERIFIED',identity});}
 const identities=new Map(results.map(r=>[r.name,r.identity]));let technicalChecks:{allergyTextWarning:boolean;duplicateIngredientWarning:boolean}|undefined;
 if(smoke){const allergy=await medicationReview(['amoxicillin'],'amoxicillin',async name=>identities.get(name)??null);const duplicate=await medicationReview(['acetaminophen','acetaminophen'],null,async name=>identities.get(name)??null);technicalChecks={allergyTextWarning:allergy.result.warnings.some(w=>w.includes('recorded allergy text mentions')),duplicateIngredientWarning:duplicate.result.warnings.some(w=>w.includes('review duplicate therapy'))};}
 const report={checkedAt:new Date().toISOString(),source:'NLM RxNorm',sourceUrl:'https://lhncbc.nlm.nih.gov/RxNav/APIs/',mode:catalogIndex>=0?'operator-supplied medicine-name catalog':'technical smoke sample; not an approved formulary',clinicalApproved:false,limitation:'Identity and ingredient matching only. No interaction, dose suitability, allergy-class or cross-reactivity validation. Hospital clinician review is required.',summary:{requested:results.length,verified:results.filter(r=>r.identity).length,unverified:results.filter(r=>!r.identity).length},technicalChecks,results};
 const output=process.env.HOSPITAL_TERMINOLOGY_REPORT??'/tmp/hospital-medication-terminology.json';await writeFile(output,JSON.stringify(report,null,2),{mode:0o600});console.log(JSON.stringify({summary:report.summary,technicalChecks,clinicalApproved:false,report:output}));if(report.summary.unverified||technicalChecks&&Object.values(technicalChecks).some(v=>!v))process.exitCode=1;
}
main().catch(()=>{console.error('Terminology verification could not complete. Check the catalog format or NLM service connectivity. No medicine is marked clinically approved.');process.exitCode=1});
