-- Application roles may inspect migration completion metadata, but cannot alter history or read engine logs.
REVOKE ALL ON "_prisma_migrations" FROM hospital_branch_runtime;
REVOKE ALL ON "_prisma_migrations" FROM hospital_auth_runtime;
GRANT SELECT(migration_name,finished_at,rolled_back_at) ON "_prisma_migrations" TO hospital_auth_runtime;
