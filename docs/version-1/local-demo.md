# Local hospital demo

The dedicated local `hospital_management_mvp` database contains synthetic hospital examples. Start the local app with `pnpm dev --port 3179`, then open <http://localhost:3179/login>. Use development mode for local testing; real deployment credentials are not needed yet.

The additive demo setup reuses registration, appointment/check-in, clinical notes, vital observations, prescription review, laboratory, pharmacy receiving/dispensing, admission/discharge, billing/payment and Revenue Guardian services. It creates eight clearly labeled synthetic patients, six appointments in several lifecycle states, two demo doctors, nursing observations, follow-ups, pending and dispensed prescriptions, processing and released laboratory results, four beds, active/discharged admission examples, partial payment, a pending service charge, and low-stock/expired-stock examples. Each patient also retains the existing dental record initialization. Prices and clinical values are explicitly synthetic fixtures, not hospital policies or clinical guidance.

## Test accounts

| Role | Email |
|---|---|
| Hospital administrator | `v1.test.admin@hospital.example` |
| Doctor | `v1.test.doctor@hospital.example` |
| Second doctor | `v1.test.doctor2@hospital.example` |
| Receptionist | `v1.test.reception@hospital.example` |
| Nurse | `v1.test.nurse@hospital.example` |
| Laboratory technician | `v1.test.lab@hospital.example` |
| Pharmacist | `v1.test.pharmacy@hospital.example` |
| Cashier | `v1.test.cashier@hospital.example` |

The development-only password is provided in the seed command output and the local testing handoff. It is not committed. All listed demo accounts share that generated development password for testing role changes. Existing unrelated accounts and records are preserved.

## Repeatable setup

```
pnpm demo:seed
```

This command explicitly opts into local seeding and refuses production mode, a remote database host, or any database name other than `hospital_management_mvp`. It requires the existing migrated synthetic database. Repeated execution reuses the same fixture identities, receipts and invoice/payment request IDs instead of duplicating them. It creates missing records and preserves later clinical/financial edits. Run it as one operator process at a time. Each run resets the listed demo account passwords to `HOSPITAL_DEMO_PASSWORD` when configured, or to a newly generated value printed by that run. Do not run it merely to start the app.

The first initialization uses PKR and Asia/Karachi presentation settings in this synthetic database; subsequent runs preserve tester changes. No database reset or schema migration is performed. Existing configured working hours determine the first suitable appointment date and slots. The seeded pending service charge deliberately produces an explainable unbilled-service alert. Expired demo stock remains unavailable for dispensing.

The acceptance register contains required headings only. No reviewer identities, triage categories or policy approvals are invented. Production policy statuses remain Awaiting Operator Approval. Actual deployment, R2, clinical approval and hospital-device acceptance are separate release gates.

Verification: the seed completed twice with eight demo patients and six demo appointments retained. Actual HTTP login form submissions and authenticated administrator dashboard, doctor OPD and cashier billing pages passed. Temporary verification sessions were removed. TypeScript and targeted lint checks passed.
