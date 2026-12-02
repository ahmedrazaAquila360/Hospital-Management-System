# V1 internal test evidence — 2026-11-26

Environment: dedicated synthetic `hospital_management_mvp` PostgreSQL database; local Next server on port 3179. No real patient database, live R2 bucket or hospital deployment was tested.

## Regression run

All **32 test files passed** in the final regression run. Transaction suites require `RUN_HOSPITAL_TRANSACTION_TESTS=1` and `NODE_OPTIONS=--conditions=react-server`. HTTP suites use `WAITING_BOARD_TEST_URL=http://localhost:3179/api/waiting-board` and `HOSPITAL_TEST_ORIGIN=http://localhost:3179`. Never run these synthetic fixtures against production.

| Test file | Result |
|---|---|
| `tests/admission-concurrency.test.ts` | PASS |
| `tests/appointment-regression.test.ts` | PASS |
| `tests/attendance.test.ts` | PASS |
| `tests/branch-isolation.test.ts` | PASS |
| `tests/cashier-shift.test.ts` | PASS |
| `tests/emergency-transfer.test.ts` | PASS |
| `tests/financial-approvals.test.ts` | PASS |
| `tests/follow-up-access.test.ts` | PASS |
| `tests/follow-up-link.test.ts` | PASS |
| `tests/follow-up-reminder.test.ts` | PASS |
| `tests/guardian-financial.test.ts` | PASS |
| `tests/guardian-review.test.ts` | PASS |
| `tests/guardian-roles.test.ts` | PASS |
| `tests/invoice-void.test.ts` | PASS |
| `tests/job-endpoints.test.ts` | PASS |
| `tests/laboratory-workflow.test.ts` | PASS |
| `tests/login-throttle.test.ts` | PASS |
| `tests/manual-invoice.test.ts` | PASS |
| `tests/medication-safety.test.ts` | PASS |
| `tests/page-access.test.ts` | PASS |
| `tests/pharmacy-concurrency.test.ts` | PASS |
| `tests/report-calendar-db.test.ts` | PASS |
| `tests/report-calendar.test.ts` | PASS |
| `tests/revenue-guardian.test.ts` | PASS |
| `tests/security-policy.test.ts` | PASS |
| `tests/service-charge-guardian.test.ts` | PASS |
| `tests/stock-ledger.test.ts` | PASS |
| `tests/transaction-concurrency.test.ts` | PASS |
| `tests/vitals.test.ts` | PASS |
| `tests/waiting-board-branches.test.ts` | PASS |
| `tests/waiting-board-token.test.ts` | PASS |
| `tests/waiting-board.test.ts` | PASS |

## Additional checks

- TypeScript `pnpm exec tsc --noEmit`: passed after correcting branch-helper generic typing and explicit test response types.
- Targeted ESLint for added operational pages, services and scripts: passed.
- `git diff --check`: passed.
- Prisma schema validation: passed; six additive migrations applied to the synthetic database only, bringing the local total to 41 migrations.
- Encrypted backup rehearsal: restored into a uniquely named temporary database, matched all 55 public table counts and verified branch-runtime reads; temporary database removed. A fresh rehearsal also covered the latest invoice protection functions.
- HTTP page checks exercised administrator, cashier, nurse, laboratory technician and pharmacist sessions. Denied pages redirected to the access page. These checks validate rendering and access, not visual or physical-device usability.

## Evidence limits

Service/database tests are not full human-operated UI acceptance. No claim is made for actual printer output, complete keyboard/screen-reader accessibility, lobby-device suitability, live R2/CORS, hosted scheduler execution, production monitoring delivery, staging recovery duration, actual dental visual regression, clinical validation or regulatory approval. See `pilot-runbook.md` and `deployment-environment.md` for remaining release gates.

Production webpack build: passed compilation, TypeScript and page generation; completion recorded after final build trace collection. Build output is kept in the local `/tmp/hospital-v1-verified-build.log` during this session. Raw synthetic test output is in `/tmp/hospital-v1-final-tests.log`; these temporary logs are not committed.

A final targeted emergency regression also passed after requiring a receiving encounter before OPD/IPD handoff. It covers same-patient links, clinician scope, missing-workspace denial and immutable completed handoff. Subsequent TypeScript validation passed. Browser visual verification was attempted, but the browser access host was unavailable; no screenshot or visual approval is claimed.

## Next internal verification increment — 2026-11-27

The guarded `pnpm test:hospital` run passed **35/35 test files**, including `connected-hospital-workflow.test.ts`, `pharmacy-receipt.test.ts` and `pdf-output.test.mts`. The latter exercises real authenticated HTTP exports and configured-currency rendering on dashboard, patient, billing, treatment/dental, expense and report routes. Physical printer behavior and browser interaction are separate pending checks.

| Current test file | Result |
|---|---|
| `tests/admission-concurrency.test.ts` | PASS |
| `tests/appointment-regression.test.ts` | PASS |
| `tests/attendance.test.ts` | PASS |
| `tests/branch-isolation.test.ts` | PASS |
| `tests/cashier-shift.test.ts` | PASS |
| `tests/connected-hospital-workflow.test.ts` | PASS |
| `tests/emergency-transfer.test.ts` | PASS |
| `tests/financial-approvals.test.ts` | PASS |
| `tests/follow-up-access.test.ts` | PASS |
| `tests/follow-up-link.test.ts` | PASS |
| `tests/follow-up-reminder.test.ts` | PASS |
| `tests/guardian-financial.test.ts` | PASS |
| `tests/guardian-review.test.ts` | PASS |
| `tests/guardian-roles.test.ts` | PASS |
| `tests/invoice-void.test.ts` | PASS |
| `tests/job-endpoints.test.ts` | PASS |
| `tests/laboratory-workflow.test.ts` | PASS |
| `tests/login-throttle.test.ts` | PASS |
| `tests/manual-invoice.test.ts` | PASS |
| `tests/medication-safety.test.ts` | PASS |
| `tests/page-access.test.ts` | PASS |
| `tests/pdf-output.test.mts` | PASS |
| `tests/pharmacy-concurrency.test.ts` | PASS |
| `tests/pharmacy-receipt.test.ts` | PASS |
| `tests/report-calendar-db.test.ts` | PASS |
| `tests/report-calendar.test.ts` | PASS |
| `tests/revenue-guardian.test.ts` | PASS |
| `tests/security-policy.test.ts` | PASS |
| `tests/service-charge-guardian.test.ts` | PASS |
| `tests/stock-ledger.test.ts` | PASS |
| `tests/transaction-concurrency.test.ts` | PASS |
| `tests/vitals.test.ts` | PASS |
| `tests/waiting-board-branches.test.ts` | PASS |
| `tests/waiting-board-token.test.ts` | PASS |
| `tests/waiting-board.test.ts` | PASS |

- Production webpack build and TypeScript validation passed. Targeted ESLint and `git diff --check` passed.
- The synthetic connected workflow used real shared application services and one MRN through OPD and IPD, independently verified laboratory results, reviewed unverified test medicines, dispensing and six reconciled invoices/payments totalling 172.00. The medicine resolver deliberately returned unavailable identities; this test does not verify a medicine dataset or establish clinical safety.
- Receipt tests cover simultaneous same-request retries, concurrent distinct deliveries to one lot, changed-payload denial, quantity/value correctness, rollback, runtime immutability and branch isolation.
- Initial page-access testing detected a stale development Prisma singleton after model generation; restarting the development process resolved it. The complete subsequent run passed.
- Real HTTP PDF generation passed for invoices, voided invoices and 20-medicine prescriptions. PyMuPDF content/bounds checks and raster inspection cover all six generated pages, PKR currency, complete rows, patient/page references, long identifiers and void marks on continuation pages. Python QA dependencies are isolated outside the application; no new application dependency was added.
- Samples and rendered PNGs are temporary synthetic QA artifacts under `/tmp/pdfs/hospital-v1`; raw suite output is `/tmp/hospital-v1-regression.log`.

The receipt-aware encrypted restore rehearsal also passed: **56** public table counts matched in the isolated restored database, including runtime access to the new receipt table. Temporary restore database and files were removed. The final TypeScript check passed after the last display-only void-status adjustment.

## Latest pilot/deployment-control verification — 2026-11-30

The guarded synthetic regression run passes **41/41 test files**, including the original 35 suites and these six additions:

| Added test | Verified behavior |
|---|---|
| `deployment-preflight.test.ts` | Missing/insecure settings, isolated restore target, separate secrets, private backup path, redacted reports; no inferred release approval. |
| `operation-job.test.ts` | Per-branch failure isolation, successful unaffected branches, internal admin failure notification, incident deduplication and recovery/new incident. |
| `runtime-privileges.test.ts` | Actual temporary nonowner LOGIN; auth/session metadata, scoped clinical reads, exact duplicate boolean/enrollment helpers, denied DDL/clinical-history deletion/migration-history edits; read-only deployment audit passes under restricted credentials. |
| `pilot-acceptance.test.ts` | Awaiting defaults, idempotent coverage, custom-role and branch isolation, reviewer identity/date/evidence checks, required device details, concurrent decision rejection, complete synthetic authorization and audited invalidation; production appointment/deposit paths reject awaiting policies. |
| `print-document-headers.test.ts` | Real authenticated receipt/statement/shift-report HTML preserves branded print headers and one main landmark; compiled print CSS has no blanket header suppression. |
| `rendered-accessibility.test.ts` | Real HTTP-rendered HTML on 13 screens checks language, image alternatives and named native controls. This is not a browser accessibility or responsive-device certification. |

The page-access suite now additionally verifies administrator access to the pilot register and denial for cashier, nurse, laboratory technician and pharmacist roles. Synthetic tests grant no real hospital approvals; fixtures and temporary restricted database LOGINs are removed afterward.

Production build, TypeScript validation, targeted ESLint and whitespace checks passed. The encrypted rehearsal restored an isolated temporary database and matched all **60** public table counts. A live NLM technical smoke sample resolved three medicine identities and exercised basic exact allergy-text and duplicate-ingredient warning paths. The sample is not an approved hospital formulary, interaction service or clinical safety validation. See [NLM RxNav APIs](https://www.lhncbc.nlm.nih.gov/RxNav/APIs/index.html) and [NLM's service limitations](https://www.lhncbc.nlm.nih.gov/RxNav/information/FAQs.html).

Private local evidence: `/tmp/hospital-v1-regression.log`, `/tmp/hospital-v1-current-run.log`, `/tmp/hospital-v1-current-build.log`, `/tmp/hospital-v1-current-recovery.log`, `/tmp/hospital-medication-terminology.json`. No real R2/deployment secrets or staging database were available. Browser host access was unavailable; physical printer/barcode/display results, actual deployment recovery and hospital sign-off remain unverified. **NO-GO for live patient care.**

## Full module verification refresh — 2026-11-30

**44/44** guarded test files passed after the verification repairs. New suites:

- `dashboard-emergency.test.ts`: active dedicated emergency cases, legacy flagged appointments, patient deduplication, closed-case exclusion, assignment permissions and branch isolation.
- `expenses.test.ts`: unauthorized/invalid date/invalid precision/out-of-range amount denial; precise record amount; hospital-local calendar day; linked audit actor/currency/context.
- `module-navigation.test.ts`: actual navigation metadata, 35 routes across 12 built-in roles, 20 representative detail/form/print routes (**440 HTTP page checks**) plus notification GET/PATCH authorization and own-record checks (**24 API requests**). It understands Next.js streamed redirect metadata and rejects unauthorized patient content, serialized password hashes and known server/client serialization warnings.

The accessibility suite now creates a real temporary follow-up row so populated controls are checked. The Guardian regression first reproduced an incorrect reconciliation against an empty invoice header; it now requires a matching posted charge line before resolution. Expense records and audit entries use one transaction. Notification permission enforcement covers the page, API and read actions; notification and global-search cache keys include user/branch scope, with search also distinguishing effective permissions.

Native Chrome inspection covered dashboard/OPD/permission rendering. It does not prove every form mutation, browser account-switching cache behavior, WebGL/dental interaction, small-screen layout or physical output. No clinical or regulatory acceptance is inferred. The current module-by-module scope and remaining implementation gaps are in [the verification report](module-verification-2026-11-30.md).

Evidence: `/tmp/hospital-module-final-regression.log`, `/tmp/hospital-v1-regression.log`, `/tmp/hospital-module-navigation-final.log`, `/tmp/hospital-module-build.log`, `/tmp/hospital-module-types.log`, `/tmp/hospital-module-lint.log`. The baseline 41-suite run initially found the populated follow-up label defect (40/41); subsequent final expanded regression passed. No production DB, R2 credentials or real hospital policies were used.

The final production build, TypeScript, targeted lint and whitespace checks passed. The development server was restarted after the build. No schema migration was introduced.

## Completion increment — 2026-12-02

The guarded full run passed **47/47 test files** on the dedicated local database. Three added suites cover service-entry replay, connected consolidated encounters and operational dashboard/Guardian configuration. Pilot acceptance coverage now includes current approved role limits, denied over-limit/permission attempts, cumulative split-discount concurrency and exact refund replay after a changed net-payment balance. No real hospital approvals were recorded.

The navigation suite now reads **36 routes across 12 roles**, plus representative details/prints: **452 HTTP page checks** and **24 notification API checks**. These are server-rendering/access checks, not complete form/device acceptance. The final targeted rendered-accessibility run checks **15 screens**, adding financial configuration and service-charge forms. Final targeted connected and replay tests also verify the narrowed consumable-history privilege, allowed returns, branch-scoped price/invoice reads and raw database patient/encounter mismatch denial.

`pnpm build` (Prisma generation + Next webpack build), `pnpm exec tsc --noEmit`, lint of changed/new TypeScript files and `git diff --check` pass. The final limited history grant and schema relation alignment were followed by targeted verification and a new build; the full 47-file run preceded that narrow permission-only migration.

`tests/pdf-output.test.mts` generates invoice, voided invoice and 20-item prescription samples with a synthetic configured print notice. `scripts/verify-pdf-samples.py` passes notice/currency/page-number/bounds/void/row-continuity checks for all six pages; all six were rendered and visually inspected. This does not verify actual hospital printers or paper settings.

Encrypted backup/restore rehearsal after both new migrations passed: **63 public table counts match** in an isolated temporary database, with branch/auth runtime read checks including PriceList, PriceListItem and StockSale. The source was not reset; the temporary restore was removed. This is synthetic database recovery only, not staging object recovery or an approved RPO/RTO measurement.

No new production secrets/services were required. The main branch's 15 pilot register items still show **Awaiting Operator Approval**, financial configuration is unpopulated until explicitly configured by the administrator, and all temporary synthetic test branches were cleaned up. Local login endpoint returns 200 after server restart; existing demo credentials are retained.

## Chrome acceptance follow-up

Using the local synthetic administrator and an isolated Chrome profile, keyboard sign-in reached the dashboard. Patients, appointments, pharmacy, financial configuration, Guardian and the waiting board opened at 1440 and 390 CSS pixels. One initial phone-width measurement on financial configuration showed four pixels of overflow. A repeat after the form appeared found no elements past the viewport edge.

On the dental chart, switching History, 2D and 3D worked. With WebGL disabled at phone width, the hardware notice intercepted pointer clicks on a tooth. The notice now occupies its own row on narrow screens. The repeat check sent an arrow key to the model, clicked the previously obstructed tooth with the notice visible and verified its selected state. Hospital GPU, printer, barcode and waiting-room device acceptance still require the intended equipment.

Production preflight still reports missing deployment secrets, application origin, backup/restore connections and R2 settings. Hospital reviewer decisions and actual staging recovery evidence remain outstanding. Synthetic local evaluation remains the approved scope of this engineering handoff.

## Private document browser acceptance — 2026-12-03

A synthetic administrator signed in through Chrome, uploaded a small PNG from the Documents dialog, and downloaded the saved file from its protected route. Downloaded bytes matched the upload and the response specified private, no-store caching. A fresh browser context requesting the same document was redirected to login. The sample is retained in the local Documents list as “Synthetic private storage acceptance.”

The upload action now validates document details and checks patient access before promoting a staged object to permanent R2 storage. Document registration and its audit entry commit together, and the audit identifies the created document. This browser run exercised local private storage. Hosted R2 CORS, private bucket access and staging document recovery require the deployment environment.
