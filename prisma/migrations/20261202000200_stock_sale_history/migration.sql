-- Original consumable sale identity, quantity, actor and billing references are history.
-- Runtime can only advance the returned quantity through the authorized return service.
REVOKE UPDATE ON "StockSale" FROM hospital_branch_runtime;
GRANT UPDATE (returned) ON "StockSale" TO hospital_branch_runtime;
