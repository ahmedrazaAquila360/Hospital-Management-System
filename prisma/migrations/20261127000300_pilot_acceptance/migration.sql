CREATE TYPE "PilotAcceptanceStatus" AS ENUM('AWAITING_OPERATOR_APPROVAL','IN_REVIEW','APPROVED','REJECTED','NOT_APPLICABLE');
CREATE TABLE "PilotReviewer"(id text PRIMARY KEY,"branchId" text NOT NULL DEFAULT hospital_current_branch() REFERENCES "Branch"(id),"accountUserId" text REFERENCES "User"(id),"departmentId" text REFERENCES "Department"(id),name text NOT NULL,responsibility text NOT NULL,email text,phone text,active boolean NOT NULL DEFAULT true,"updatedAt" timestamp(3) NOT NULL);
CREATE INDEX "PilotReviewer_branchId_active_idx" ON "PilotReviewer"("branchId",active);
CREATE TABLE "PilotContact"(id text PRIMARY KEY,"branchId" text NOT NULL DEFAULT hospital_current_branch() REFERENCES "Branch"(id),name text NOT NULL,responsibility text NOT NULL,email text,phone text,"escalationOrder" integer CHECK("escalationOrder">0),instructions text,active boolean NOT NULL DEFAULT true,"updatedAt" timestamp(3) NOT NULL);
CREATE INDEX "PilotContact_branchId_active_idx" ON "PilotContact"("branchId",active);
CREATE TABLE "PilotDevice"(id text PRIMARY KEY,"branchId" text NOT NULL DEFAULT hospital_current_branch() REFERENCES "Branch"(id),kind text NOT NULL,name text NOT NULL,location text,details text,active boolean NOT NULL DEFAULT true,"updatedAt" timestamp(3) NOT NULL);
CREATE INDEX "PilotDevice_branchId_kind_active_idx" ON "PilotDevice"("branchId",kind,active);
CREATE TABLE "PilotAcceptanceItem"(id text PRIMARY KEY,"branchId" text NOT NULL DEFAULT hospital_current_branch() REFERENCES "Branch"(id),"coverageKey" text,"gateKey" text,category text NOT NULL,title text NOT NULL,details text,required boolean NOT NULL DEFAULT true,"reviewerId" text REFERENCES "PilotReviewer"(id),"deviceId" text REFERENCES "PilotDevice"(id),status "PilotAcceptanceStatus" NOT NULL DEFAULT 'AWAITING_OPERATOR_APPROVAL',version integer NOT NULL DEFAULT 1,"decisionComment" text,"evidenceReference" text,"formalApprovalDate" date,"approvedAt" timestamp(3),"decidedById" text REFERENCES "User"(id),"reviewerIdentity" text,"approvalHash" text,"createdAt" timestamp(3) NOT NULL DEFAULT now(),"updatedAt" timestamp(3) NOT NULL);
CREATE UNIQUE INDEX "PilotAcceptanceItem_branchId_coverageKey_key" ON "PilotAcceptanceItem"("branchId","coverageKey");
CREATE UNIQUE INDEX "PilotAcceptanceItem_branchId_gateKey_key" ON "PilotAcceptanceItem"("branchId","gateKey");
CREATE INDEX "PilotAcceptanceItem_branchId_status_required_idx" ON "PilotAcceptanceItem"("branchId",status,required);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['PilotReviewer','PilotContact','PilotDevice','PilotAcceptanceItem'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY branch_scope ON %I TO hospital_branch_runtime USING("branchId"=hospital_current_branch()) WITH CHECK("branchId"=hospital_current_branch())',t);
 EXECUTE format('CREATE TRIGGER branch_links BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION hospital_check_visible_links()',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE ON %I TO hospital_branch_runtime',t);
END LOOP; END $$;
INSERT INTO "Permission"(id,key,label,module) VALUES('pilot-view','pilot.view','View pilot acceptance','pilot'),('pilot-manage','pilot.manage','Configure pilot register','pilot'),('pilot-review','pilot.review','Record assigned pilot decisions','pilot') ON CONFLICT(key) DO NOTHING;
INSERT INTO "RolePermission"(id,"roleId","permissionId") SELECT 'pilot-'||r.id||p.id,r.id,p.id FROM "Role" r CROSS JOIN "Permission" p WHERE p.module='pilot' AND r.name IN('ADMIN','SUPER_ADMIN') ON CONFLICT("roleId","permissionId") DO NOTHING;
