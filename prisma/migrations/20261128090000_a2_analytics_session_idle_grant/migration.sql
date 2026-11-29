-- A2 audit: dormant-tenant login derivation uses each session's own idle window (DEC-3), so the analytics role needs this column.
GRANT SELECT ("idleTimeoutSeconds") ON "Session" TO platform_analytics_role;
