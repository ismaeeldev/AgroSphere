-- Module 13.2: read grants the cross-tenant analytics queries need (the Module 2.6 blanket grant predates these tables).
-- Session is granted COLUMN-LEVEL and deliberately excludes "sessionToken": the BYPASSRLS role must never be able to read credentials.
GRANT SELECT ("userId", "expires", "isImpersonation") ON "Session" TO platform_analytics_role;
GRANT SELECT ON "AiSpendDaily" TO platform_analytics_role;
