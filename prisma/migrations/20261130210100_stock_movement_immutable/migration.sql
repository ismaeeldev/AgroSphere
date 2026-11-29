-- F-1306: the ledger rows are immutable for the application role (no UPDATE); DELETE stays only for tenant purge/erasure.
REVOKE UPDATE ON "StockMovement" FROM app_user;
