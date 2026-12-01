ALTER TABLE "ClinicSettings" ADD COLUMN "financialConfig" jsonb;
ALTER TABLE "Encounter" ADD COLUMN "consolidatedBilling" boolean NOT NULL DEFAULT false;
ALTER TABLE "Invoice" ADD COLUMN "encounterId" text REFERENCES "Encounter"(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX "Invoice_encounterId_key" ON "Invoice"("encounterId");
ALTER TABLE "InvoiceItem" ADD COLUMN "sourceKey" text,ADD COLUMN "sourceCategory" text;
CREATE UNIQUE INDEX "InvoiceItem_branchId_sourceKey_key" ON "InvoiceItem"("branchId","sourceKey");
ALTER TABLE "Dispensing" ADD COLUMN "invoiceItemId" text REFERENCES "InvoiceItem"(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX "Dispensing_invoiceItemId_key" ON "Dispensing"("invoiceItemId");
DROP INDEX "Dispensing_invoiceId_key";
CREATE INDEX "Dispensing_invoiceId_idx" ON "Dispensing"("invoiceId");
ALTER TABLE "Medication" ADD COLUMN kind text NOT NULL DEFAULT 'MEDICINE' CHECK(kind IN('MEDICINE','CONSUMABLE'));
CREATE TABLE "PriceList"(id text PRIMARY KEY,"branchId" text NOT NULL DEFAULT hospital_current_branch() REFERENCES "Branch"(id),name text NOT NULL,active boolean NOT NULL DEFAULT true,"updatedAt" timestamp(3) NOT NULL);
CREATE UNIQUE INDEX "PriceList_branchId_name_key" ON "PriceList"("branchId",name);
CREATE TABLE "PriceListItem"(id text PRIMARY KEY,"branchId" text NOT NULL DEFAULT hospital_current_branch() REFERENCES "Branch"(id),"priceListId" text NOT NULL REFERENCES "PriceList"(id),"serviceId" text NOT NULL REFERENCES "Service"(id),price decimal(10,2) NOT NULL CHECK(price>=0));
CREATE UNIQUE INDEX "PriceListItem_priceListId_serviceId_key" ON "PriceListItem"("priceListId","serviceId");
CREATE INDEX "PriceListItem_branchId_idx" ON "PriceListItem"("branchId");
ALTER TABLE "ServiceCharge" ADD COLUMN "requestId" text,ADD COLUMN "requestHash" text,ADD COLUMN "encounterId" text REFERENCES "Encounter"(id),ADD COLUMN "priceListId" text REFERENCES "PriceList"(id),ADD COLUMN "taxRate" decimal(5,2) NOT NULL DEFAULT 0 CHECK("taxRate">=0 AND "taxRate"<=100),ADD COLUMN "taxAmount" decimal(10,2) NOT NULL DEFAULT 0 CHECK("taxAmount">=0),ADD CONSTRAINT "ServiceCharge_request_pair" CHECK(("requestId" IS NULL)=("requestHash" IS NULL));
CREATE UNIQUE INDEX "ServiceCharge_branchId_requestId_key" ON "ServiceCharge"("branchId","requestId");
CREATE TABLE "StockSale"(id text PRIMARY KEY,"branchId" text NOT NULL DEFAULT hospital_current_branch() REFERENCES "Branch"(id),"requestId" text NOT NULL,"requestHash" text NOT NULL,"batchId" text NOT NULL REFERENCES "PharmacyBatch"(id),"invoiceId" text NOT NULL REFERENCES "Invoice"(id),"invoiceItemId" text NOT NULL UNIQUE REFERENCES "InvoiceItem"(id),quantity integer NOT NULL CHECK(quantity>0),returned integer NOT NULL DEFAULT 0 CHECK(returned>=0 AND returned<=quantity),"createdById" text NOT NULL REFERENCES "User"(id),"createdAt" timestamp(3) NOT NULL DEFAULT now());
CREATE UNIQUE INDEX "StockSale_branchId_requestId_key" ON "StockSale"("branchId","requestId");
CREATE INDEX "StockSale_branchId_createdAt_idx" ON "StockSale"("branchId","createdAt");
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['PriceList','PriceListItem','StockSale'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY branch_scope ON %I TO hospital_branch_runtime USING("branchId"=hospital_current_branch()) WITH CHECK("branchId"=hospital_current_branch())',t);
 EXECUTE format('CREATE TRIGGER branch_links BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION hospital_check_visible_links()',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE ON %I TO hospital_branch_runtime',t);
END LOOP; END $$;
CREATE FUNCTION hospital_billing_patient_context() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE p text; BEGIN
 IF NEW."encounterId" IS NOT NULL THEN
  SELECT coalesce(a."patientId",d."patientId") INTO p FROM "Encounter" e LEFT JOIN "Appointment" a ON a.id=e."appointmentId" LEFT JOIN "Admission" d ON d.id=e."admissionId" WHERE e.id=NEW."encounterId";
  IF p IS DISTINCT FROM NEW."patientId" THEN RAISE EXCEPTION 'Billing patient must match encounter' USING ERRCODE='23514';END IF;
 END IF;RETURN NEW;END $$;
CREATE TRIGGER billing_patient_context BEFORE INSERT OR UPDATE ON "Invoice" FOR EACH ROW EXECUTE FUNCTION hospital_billing_patient_context();
CREATE TRIGGER billing_patient_context BEFORE INSERT OR UPDATE ON "ServiceCharge" FOR EACH ROW EXECUTE FUNCTION hospital_billing_patient_context();
