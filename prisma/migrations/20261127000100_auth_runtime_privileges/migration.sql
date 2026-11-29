-- Authentication metadata has a separate capability from branch clinical access.
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='hospital_auth_runtime') THEN
  CREATE ROLE hospital_auth_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE INHERIT;
 END IF;
END $$;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO hospital_auth_runtime;
GRANT SELECT ON "User","UserPermission","Role","RolePermission","Permission","ClinicSettings" TO hospital_auth_runtime;
GRANT SELECT,INSERT ON "Branch" TO hospital_auth_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON "BranchMembership","Session","LoginThrottle" TO hospital_auth_runtime;
GRANT INSERT ON "ActivityLog" TO hospital_auth_runtime;
GRANT SELECT (migration_name,finished_at,rolled_back_at) ON "_prisma_migrations" TO hospital_auth_runtime;
CREATE POLICY auth_identity_read ON "User" FOR SELECT TO hospital_auth_runtime USING(true);
CREATE POLICY auth_overrides_read ON "UserPermission" FOR SELECT TO hospital_auth_runtime USING(true);
CREATE POLICY auth_branch_read ON "Branch" FOR SELECT TO hospital_auth_runtime USING(true);
CREATE POLICY auth_branch_create ON "Branch" FOR INSERT TO hospital_auth_runtime WITH CHECK(true);
CREATE POLICY auth_membership_manage ON "BranchMembership" TO hospital_auth_runtime USING(true) WITH CHECK(true);
CREATE POLICY auth_session_manage ON "Session" TO hospital_auth_runtime USING(true) WITH CHECK(true);
CREATE POLICY auth_branch_audit ON "ActivityLog" FOR INSERT TO hospital_auth_runtime WITH CHECK(true);
-- Central duplicate detection exposes only existence, never another branch's patient row.
CREATE FUNCTION hospital_patient_identity_exists(p_name text,p_dob date,p_phone text) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM "Patient" WHERE lower(trim("fullName"))=lower(trim(p_name)) AND dob=p_dob AND trim(phone)=trim(p_phone));
$$;
REVOKE ALL ON FUNCTION hospital_patient_identity_exists(text,date,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hospital_patient_identity_exists(text,date,text) TO hospital_branch_runtime,hospital_auth_runtime;
-- Authorized branch enrollment preserves one patient identity without granting global clinical SELECT.
CREATE FUNCTION hospital_enroll_existing_patient(p_code text,p_branch text,p_actor text) RETURNS text
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE target text; BEGIN
 IF NOT EXISTS(SELECT 1 FROM "BranchMembership" m JOIN "User" u ON u.id=m."userId" WHERE m."userId"=p_actor AND m."branchId"=p_branch AND m.active AND u.status='ACTIVE') THEN
  RAISE EXCEPTION 'Active branch assignment required';
 END IF;
 SELECT id INTO target FROM "Patient" WHERE "patientCode"=p_code AND "archivedAt" IS NULL;
 IF target IS NULL THEN RAISE EXCEPTION 'Patient unavailable'; END IF;
 INSERT INTO "PatientBranch"("patientId","branchId") VALUES(target,p_branch) ON CONFLICT DO NOTHING;
 INSERT INTO "ActivityLog"(id,"branchId","userId",action,"entityType","entityId","createdAt") VALUES(gen_random_uuid()::text,p_branch,p_actor,'ENROLL_BRANCH','Patient',target,now());
 RETURN target;
END $$;
REVOKE ALL ON FUNCTION hospital_enroll_existing_patient(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hospital_enroll_existing_patient(text,text,text) TO hospital_auth_runtime;
