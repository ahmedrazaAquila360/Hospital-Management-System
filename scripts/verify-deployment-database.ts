import 'dotenv/config';
import pg from 'pg';
import {readdir} from 'node:fs/promises';
async function main(){
 const source=process.env.HOSPITAL_DATABASE_URL;if(!source)throw new Error('Configure HOSPITAL_DATABASE_URL.');
 const url=new URL(source);const synthetic=url.pathname==='/hospital_management_mvp';
 if(synthetic&&!process.argv.includes('--allow-synthetic'))throw new Error('Synthetic target detected; use --allow-synthetic for an internal read-only rehearsal.');
 const client=new pg.Client({connectionString:source,connectionTimeoutMillis:10000,statement_timeout:10000});await client.connect();
 const checks:{id:string;passed:boolean;count?:number}[]=[];
 try{
  await client.query('BEGIN READ ONLY');
  const role=(await client.query('SELECT rolsuper,rolbypassrls,rolcreatedb,rolcreaterole FROM pg_roles WHERE rolname=current_user')).rows[0];
  checks.push({id:'runtime.nonprivileged',passed:!role.rolsuper&&!role.rolbypassrls&&!role.rolcreatedb&&!role.rolcreaterole});
  const runtime=(await client.query("SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname='hospital_branch_runtime'")).rows[0];
  checks.push({id:'branch-role.restricted',passed:Boolean(runtime&&!runtime.rolsuper&&!runtime.rolbypassrls)});
  const auth=(await client.query("SELECT rolsuper,rolbypassrls,rolcreatedb,rolcreaterole FROM pg_roles WHERE rolname='hospital_auth_runtime'")).rows[0];
  checks.push({id:'auth-role.restricted',passed:Boolean(auth&&!auth.rolsuper&&!auth.rolbypassrls&&!auth.rolcreatedb&&!auth.rolcreaterole)});
  const privileged=(await client.query("SELECT count(*)::int AS count FROM pg_roles WHERE (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole) AND pg_has_role(current_user,oid,'MEMBER')")).rows[0].count;
  checks.push({id:'runtime.no-privileged-memberships',passed:privileged===0,count:privileged});
  checks.push({id:'branch-role.no-auth-membership',passed:!(await client.query("SELECT pg_has_role('hospital_branch_runtime','hospital_auth_runtime','MEMBER') AS inherited")).rows[0].inherited});
  const owned=(await client.query("SELECT count(*)::int AS count FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relowner=(SELECT oid FROM pg_roles WHERE rolname=current_user)")).rows[0].count;
  checks.push({id:'runtime.not-public-table-owner',passed:owned===0,count:owned});
  const tables=await client.query(`SELECT DISTINCT c.relname,c.relrowsecurity,pg_get_userbyid(c.relowner)=current_user AS owned
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
   WHERE n.nspname='public' AND c.relkind='r' AND a.attname='branchId' AND NOT a.attisdropped`);
  checks.push({id:'branch-tables.rls-enabled',passed:tables.rows.length>0&&tables.rows.every(r=>r.relrowsecurity),count:tables.rows.filter(r=>!r.relrowsecurity).length});
  checks.push({id:'runtime.not-branch-table-owner',passed:tables.rows.every(r=>!r.owned),count:tables.rows.filter(r=>r.owned).length});
  checks.push({id:'runtime.can-assume-branch-role',passed:(await client.query("SELECT pg_has_role(current_user,'hospital_branch_runtime','MEMBER') AS allowed")).rows[0].allowed});
  const migrations=(await client.query('SELECT migration_name,finished_at,rolled_back_at FROM "_prisma_migrations"')).rows;
  const expected=(await readdir('prisma/migrations',{withFileTypes:true})).filter(e=>e.isDirectory()).map(e=>e.name);
  const applied=new Set(migrations.filter(m=>m.finished_at&&!m.rolled_back_at).map(m=>m.migration_name));
  checks.push({id:'migrations.all-applied',passed:expected.every(name=>applied.has(name)),count:expected.filter(name=>!applied.has(name)).length});
  checks.push({id:'migrations.no-unfinished',passed:migrations.every(m=>m.finished_at||m.rolled_back_at)});
  const branches=(await client.query('SELECT id FROM "Branch"')).rows;
  await client.query('SET LOCAL ROLE hospital_branch_runtime');let legacy=0;
  for(const branch of branches){await client.query("SELECT set_config('hospital.branch_id',$1,true)",[branch.id]);legacy+=(await client.query(`SELECT count(*)::int AS count FROM "Document" WHERE "fileUrl" NOT LIKE 'private:%' AND "fileUrl" NOT LIKE 'r2:%'`)).rows[0].count;}
  checks.push({id:'documents.no-legacy-public',passed:legacy===0,count:legacy});
  await client.query('ROLLBACK');
  console.log(JSON.stringify({scope:synthetic?'Synthetic read-only audit; not deployment evidence':'Deployment read-only audit; clinical and operational approval remain separate',databaseChecksPassed:checks.every(c=>c.passed),releaseApproved:false,checks},null,2));if(checks.some(c=>!c.passed))process.exitCode=1;
 }finally{await client.end();}
}
main().catch(()=>{console.error('Database verification failed. Check connectivity, TLS, role access, schema and migrations in restricted deployment diagnostics. No data was changed.');process.exitCode=1;});
