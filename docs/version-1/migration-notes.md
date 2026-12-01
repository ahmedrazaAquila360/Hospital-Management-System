# V1 additive migration notes — 2026-11-26

Only the dedicated synthetic `hospital_management_mvp` database was migrated. The original Dental Hub database and production environments were not changed.

| Migration | Effect |
|---|---|
| `20261124001600_login_throttle` | Global keyed login-failure counter; inaccessible to branch runtime. No raw email stored. |
| `20261124001700_invoice_void` | Nullable invoice void metadata, index, explicit admin permission and payment guard. Original invoice/items retained. |
| `20261126000100_vital_observations` | New observation/review tables, branch RLS, visible-link checks and granular permissions. Existing clinical JSON retained. |
| `20261126000200_attendance` | New shifts, timestamp checks, one open shift per user, branch RLS and self/manager permissions. |
| `20261126000300_stock_ledger` | New supplier and stock-movement tables. Explicit opening balance backfill and supplier-name backfill from existing batches. Quantity trigger records future movements. Negative stock and direct runtime ledger edits are blocked. |
| `20261126000400_invoice_void_guards` | Serializes payment inserts against void updates and rejects paid/linked voids or updates to voided invoices. |

Review these SQL files before deployment, take a backup and apply with `pnpm exec prisma migrate deploy`. Existing custom roles gain own-attendance permission in the attendance migration; managers should review this new self-service access. Clinical vital permissions are added only to administrator/doctor/nurse defaults as specified. Existing custom roles require explicit clinical permissions and remain subject to assignment controls.

No destructive down migration is supplied: dropping new tables after staff enter records would erase history. Use a tested backup/recovery plan rather than resetting the database. The encrypted local rehearsal successfully restored all 55 table counts and tested runtime grants; staging recovery with the real PostgreSQL provider, private documents, encryption-key custody and actual recovery timing is still required. Restore tooling refuses an existing nonempty target.

The new stock ledger begins at its activation balance. It does not reconstruct earlier transactions or replace earlier activity logs. Purchase returns change physical stock and record purchase value; they do not automatically create supplier payments or refunds.

## Additional receipt migration

`20261126000500_pharmacy_receipts` adds immutable, branch-scoped purchase receipts with a unique submission ID, request fingerprint, batch reference, quantity, supplier snapshot, purchase value and actor. Receiving writes the receipt, stock movement and audit atomically. No existing batch or patient records are removed; no historical receipts are fabricated. Earlier receiving activity remains in the stock ledger. Restart application processes after Prisma generation so they load the new model. The development database now has 42 migrations.

## Runtime isolation and pilot register migrations

| Migration | Effect |
|---|---|
| `20261127000100_auth_runtime_privileges` | Separate NOLOGIN authentication capability; narrow central duplicate/enrollment functions; public schema CREATE revoked from PUBLIC in the dedicated hospital database. |
| `20261127000200_migration_history_privileges` | Runtime roles cannot edit migration history or read migration engine logs; only migration names/status columns are readable by auth runtime. |
| `20261127000300_pilot_acceptance` | Four branch-scoped register tables, approval status enum, indexes, link validation, RLS and pilot view/manage/review permissions. No reviewer, policy, device or approval data is fabricated. Runtime retains register records without DELETE privileges. |

These three migrations were applied only to the synthetic database; the development schema now has 45 migrations and 60 public tables including migration history. Restart application processes after Prisma generation. Deployment requires a migration owner capable of creating roles/functions and policies; a separate restricted application LOGIN must inherit both capability roles. Keep migration, backup and restore connections outside web runtime secrets. Review schema-wide CREATE revocation before applying in the dedicated hospital database; do not run these migrations on a shared original Dental Hub database.

Recovery remains additive-schema backup/restore rather than destructive down migrations. The updated encrypted synthetic rehearsal restored all 60 table counts into a uniquely named temporary database. It does not verify actual deployment storage or approved recovery objectives.

## Billing completion migration — 2026-12-02

`20261202000100_billing_completion` adds financial configuration JSON, retained encounter billing mode (default **false**), optional unique invoice/encounter links, optional unique invoice-item source keys/categories, optional dispensing/item links, price lists and items, service request fingerprints/context/tax snapshots, medication kind (existing rows remain **MEDICINE**) and consumable sale records. Dispensing invoices may now contain more than one dispensing; exact original item pointers preserve returns. New tables use branch RLS, visible-link validation and restricted runtime grants. Billing encounter/patient consistency is checked in PostgreSQL.

Applied only to local synthetic `hospital_management_mvp`. Existing encounters/invoices retain their previous behavior, historical source keys/receipt records are not fabricated, and no records are dropped. The dedicated schema now has **47 migrations and 63 public tables** including migration history. Existing medicine receipt request hashes are unchanged. New consumable hashes include product kind.

Before deployment, review the additive SQL, verify backups/recovery, generate Prisma, apply using the separate migration credential and restart all app processes. A schema-diff inspection finds existing hand-written foreign-key/default/index conventions that differ from Prisma's generated defaults; **do not apply a generated destructive diff to normalize them**. No generated diff was applied. Recovery remains restore into an empty target, not destructive down migration. New encounter consolidation is opt-in; do not switch policy or merge historical invoices without authorized review.

`20261202000200_stock_sale_history` narrows runtime UPDATE privilege on consumable sales to `returned` only. Original sale identity, quantity, billing links and actor cannot be overwritten by application runtime. The connected test verifies denied original-quantity updates and successful authorized returns. It changes permissions only, without editing sale history.
