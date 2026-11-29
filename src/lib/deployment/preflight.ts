import path from 'node:path';
export type DeploymentCheck={id:string;passed:boolean;message:string};
export function deploymentPreflight(env:Record<string,string|undefined>,root=process.cwd()){
 const checks:DeploymentCheck[]=[];
 const add=(id:string,passed:boolean,message:string)=>checks.push({id,passed,message});
 for(const name of ['HOSPITAL_DATABASE_URL','HOSPITAL_BACKUP_DATABASE_URL','HOSPITAL_RESTORE_DATABASE_URL','HOSPITAL_APP_ORIGIN','HOSPITAL_AUTH_HMAC_KEY','HOSPITAL_WAITING_BOARD_KEY','HOSPITAL_JOB_TOKEN','HOSPITAL_R2_ACCOUNT_ID','HOSPITAL_R2_ACCESS_KEY_ID','HOSPITAL_R2_SECRET_ACCESS_KEY','HOSPITAL_R2_BUCKET','HOSPITAL_BACKUP_KEY','HOSPITAL_BACKUP_DIR'])add(name,Boolean(env[name]?.trim()),'Required deployment setting.');
 add('deployment.production-stage',env.HOSPITAL_DEPLOYMENT_STAGE==='production','Production preflight requires an explicit production stage; staging is for non-live validation only.');
 const database=(name:string)=>{try{const u=new URL(env[name]??'');const local=['localhost','127.0.0.1','[::1]'].includes(u.hostname);add(name+'.postgres',['postgres:','postgresql:'].includes(u.protocol),'Use a PostgreSQL connection URL.');add(name+'.synthetic',u.pathname!=='/hospital_management_mvp','A deployment must not use the reserved synthetic test database.');add(name+'.transport',local||['require','verify-ca','verify-full'].includes(u.searchParams.get('sslmode')??''),'Remote database connections must declare TLS; local/on-premise transport and certificates require deployment review.');return u}catch{add(name+'.url',false,'A valid connection URL is required.');return null}};
 const source=database('HOSPITAL_DATABASE_URL'),restore=database('HOSPITAL_RESTORE_DATABASE_URL'),backup=database('HOSPITAL_BACKUP_DATABASE_URL');
 if(source&&backup)add('backup.same-hospital',JSON.stringify([source.hostname.toLowerCase(),source.port||'5432',source.pathname])===JSON.stringify([backup.hostname.toLowerCase(),backup.port||'5432',backup.pathname]),'Backup and runtime credentials must target the same hospital database.');
 if(source&&restore){const identity=(u:URL)=>JSON.stringify([u.hostname.toLowerCase(),u.port||'5432',u.pathname]);add('database.restore-isolation',identity(source)!==identity(restore),'Restore must use a different database target.');}
 try{const u=new URL(env.HOSPITAL_APP_ORIGIN??'');add('origin.https',u.protocol==='https:'&&!['localhost','127.0.0.1','[::1]'].includes(u.hostname),'Use the real HTTPS deployment origin.');add('origin.exact',u.origin===env.HOSPITAL_APP_ORIGIN,'Origin must have no credentials, path, query or trailing slash.')}catch{add('origin.url',false,'A valid deployed origin is required.')}
 const names=['HOSPITAL_AUTH_HMAC_KEY','HOSPITAL_WAITING_BOARD_KEY','HOSPITAL_JOB_TOKEN'];
 for(const name of names)add(name+'.length',(env[name]?.length??0)>=32,'Use a distinct random secret with at least 32 characters.');
 const secrets=names.map(n=>env[n]).filter(Boolean);add('secrets.separate',new Set(secrets).size===secrets.length,'Authentication, waiting-board and job secrets must be different.');
 const key=env.HOSPITAL_BACKUP_KEY??'';add('backup.key',/^[A-Za-z0-9+/]+={0,2}$/.test(key)&&Buffer.from(key,'base64').length===32,'Backup encryption requires a base64-encoded 32-byte key.');
 const dir=env.HOSPITAL_BACKUP_DIR??'';const resolved=path.resolve(root,dir),publicDir=path.resolve(root,'public');add('backup.private-directory',Boolean(dir)&&path.isAbsolute(dir)&&resolved!==publicDir&&!resolved.startsWith(publicDir+path.sep),'Choose an absolute private directory outside public assets; inspect symlinks and storage permissions on deployment.');
 add('production.no-demo-password',!env.HOSPITAL_DEMO_PASSWORD,'Do not configure synthetic seed passwords in production.');
 return {configurationValid:checks.every(c=>c.passed),releaseApproved:false,checks};
}
