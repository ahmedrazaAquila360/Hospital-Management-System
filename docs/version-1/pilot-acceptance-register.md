# Pilot Acceptance Register

The existing Administration navigation includes `/pilot-acceptance`. It is a branch-scoped register, not a certification or automatic approval of hospital operations. Punjab is the proposed pilot location; the hospital and authorized reviewers are still unconfirmed.

## Configure and review

1. An administrator with `pilot.manage` initializes the required coverage headings. Initialization is idempotent and creates only Awaiting Operator Approval items, with no reviewer, device specification or policy threshold invented.
2. Enter the hospital's authorized reviewer names, responsibilities, departments and contact information. Link an active branch account for authenticated review, or identify an external reviewer whose documented decision will be recorded by an administrator. Assign `pilot.view` and `pilot.review` explicitly to linked reviewer accounts using existing permission management.
3. Configure actual technical support contacts, escalation ordering and response instructions. Enter intended printer, barcode scanner and queue-display identities, location and actual connection/specification information. No device model or escalation response time is assumed.
4. Assign acceptance items to reviewers and devices. Approval of printing, barcode and queue-display coverage requires an active device of the matching type with actual device details; an evidenced Not Applicable decision is available for ordinary coverage where the operator determines it does not apply. Record actual workflow/policy details, test procedure, limitations and evidence references. The required coverage includes clinical workflows, financial transactions, staff permissions, printing, barcode devices, queue displays, backup policy, recovery rehearsal, medication review, support/escalation, regulatory review, triage policy, Guardian thresholds and cashier closing policy. Add hospital-specific items as needed.
5. The assigned account records its own decision. An administrator cannot impersonate a linked reviewer. An external decision requires administrator attestation, identified reviewer contact, formal approval date, comments and evidence reference. Future approval dates are rejected. Policy gates cannot be marked Not Applicable; ordinary applicability exclusions require a reviewer decision and evidence.
6. Record overall pilot authorization only after every required item has a current evidenced decision, required policy gates are approved and an active support contact with communication details and escalation instructions exists. Mandatory coverage cannot be removed from required acceptance by editing a checkbox. This register records the hospital's approval; technical release checks, real recovery evidence and deployment configuration remain separate obligations.

## Audit and production controls

Each item has a revision, status, reviewer identity, decision actor, formal approval date where supplied, recording timestamp, comments and evidence reference. Reviewer/contact/device changes and all item decisions are audited with before/after context. Configuration changes reset affected decisions and overall authorization; configuration fingerprints also reject stale approvals. Concurrent decisions against the same revision cannot both succeed. Records are retained; the application runtime has no DELETE grant on register tables.

Administrators manage the register. Custom reviewers see only assigned items and cannot configure the roster, evidence procedures or devices. Branch RLS applies to register records, linked reviewers/devices and audit history. Patient information should be referenced through authorized ERP records, not copied into free-text acceptance notes.

Production clinical and financial actions require current applicable policy and overall pilot authorization. Triage activation additionally checks current triage approval; thresholds become effective in production only with current Guardian approval. Staging mode is explicitly non-live and is not clinical, regulatory or production approval. The backend is configurable by the authorized operator, so deployment configuration must also be reviewed before patient care.

## Evidence still required from the hospital

Actual authorized reviewer identities; approved clinical/triage, financial, Guardian and cashier policies; physical printer/barcode/display results; clinical formulary review; backup retention/RPO/RTO; staging database and document restore results; support contacts and escalation procedure; staff-operated workflow evidence; confirmed pilot location and applicable regulatory review. All unsupplied policy decisions remain Awaiting Operator Approval.

Punjab regulatory review must be performed by hospital management and qualified local reviewers against current official [PHC licensing information](https://os.phc.org.pk/licensingType.aspx) and [PHC MSDS implementation information](https://os.phc.org.pk/msdsImplimentation.aspx). No PHC certification or compliance claim is made by this implementation.
