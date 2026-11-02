// Single shared AuditLog action-type registry — established here (Module 5.2, the first file in
// Module 5 that writes AuditLog rows for tenant lifecycle actions) so every subsequent Module 5
// sub-module (5.3, 5.4, 5.5) imports its relevant constants from this one object rather than
// inventing its own ad hoc action-name strings, which would risk inconsistent casing/naming and
// defeat SRS 2.7.1's "filterable by action type" requirement. Later files only ADD new entries
// here if a genuinely new action type is needed — never redefine an existing one.
export const AUDIT_ACTIONS = {
  TENANT_APPROVED: "tenant_approved",
  TENANT_REJECTED: "tenant_rejected",
  TENANT_EDITED: "tenant_edited",
  TENANT_SUSPENDED: "tenant_suspended",
  TENANT_REACTIVATED: "tenant_reactivated",
  TENANT_DELETED: "tenant_deleted",
  TENANT_RESTORED: "tenant_restored",
  IMPERSONATION_LAUNCH: "impersonation_launch",
  IMPERSONATION_END: "impersonation_end",
  PLATFORM_ANALYTICS_QUERY: "platform_analytics_query",
  // Module 6.1 — tenant-scoped staff management. actorNameSnapshot (AuditLog's own generic
  // field, per SRS 3.1.4a) carries attribution here the same way it does for every action above
  // — this registry adds NO staff-management-specific attribution field, confirming (per Master
  // Testing Prompt item 10) the mechanism is reusable by Module 6.5's internal-notes feature
  // later without any narrowing.
  STAFF_INVITED: "staff_invited",
  STAFF_INVITE_CANCELLED: "staff_invite_cancelled",
  STAFF_INVITE_RESENT: "staff_invite_resent",
  STAFF_INVITE_ACCEPTED: "staff_invite_accepted",
  STAFF_ROLE_CHANGED: "staff_role_changed",
  STAFF_REMOVED: "staff_removed",
  OWNERSHIP_TRANSFERRED: "ownership_transferred",
  // Module 6.5 — order state machine (lib/orders/state-machine.ts) and manual order entry.
  ORDER_CREATED_MANUALLY: "order_created_manually",
  ORDER_STATUS_CHANGED: "order_status_changed",
  ORDER_CUSTOMER_CANCELLED: "order_customer_cancelled",
  ORDER_REFUND_FAILED: "order_refund_failed",
  ORDER_OVERSOLD_CANCELLED_NO_REFUND: "order_oversold_cancelled_no_refund",
  // Module 8.5 — written by the charge.refunded / charge.dispute.* webhook handlers.
  ORDER_REFUNDED: "order_refunded",
  ORDER_DISPUTE_OPENED: "order_dispute_opened",
  ORDER_DISPUTE_CLOSED: "order_dispute_closed",
  // Module 8 audit (H2) — paid Checkout Session for a cancelled/payment_failed/refunded order.
  ORDER_LATE_PAYMENT_REFUNDED: "order_late_payment_refunded",
  ORDER_LATE_PAYMENT_REFUND_FAILED: "order_late_payment_refund_failed",
  // Module 9.1 — tenant-side field officer listing actions (targetType "OfficerTenantListing",
  // except the correction flag whose target is the shared "Officer" identity).
  OFFICER_LISTED: "officer_listed",
  OFFICER_LISTING_UPDATED: "officer_listing_updated",
  OFFICER_VERIFIED: "officer_verified",
  OFFICER_UNVERIFIED: "officer_unverified",
  OFFICER_LISTING_DEACTIVATED: "officer_listing_deactivated",
  OFFICER_LISTING_REACTIVATED: "officer_listing_reactivated",
  OFFICER_CORRECTION_FLAGGED: "officer_correction_flagged",
  // Module 9.2 — tenant-side case study lifecycle (targetType "CaseStudy").
  CASE_STUDY_CREATED: "case_study_created",
  CASE_STUDY_UPDATED: "case_study_updated",
  CASE_STUDY_PUBLISHED: "case_study_published",
  CASE_STUDY_UNPUBLISHED: "case_study_unpublished",
  CASE_STUDY_DELETED: "case_study_deleted",
  // Module 9.4 - customer block/unblock (targetType "User") and support-channel edits (targetType "Tenant").
  CUSTOMER_BLOCKED: "customer_blocked",
  CUSTOMER_UNBLOCKED: "customer_unblocked",
  SUPPORT_CHANNEL_UPDATED: "support_channel_updated",
  CUSTOMERS_EXPORTED: "customers_exported",
  CHATBOT_SETTINGS_UPDATED: "chatbot_settings_updated",
  // Module 11.4 - platform moderation queue resolutions (targetType "ModerationItem").
  MODERATION_APPROVED: "moderation_approved",
  MODERATION_REJECTED: "moderation_rejected",
  MODERATION_ACKNOWLEDGED: "moderation_acknowledged",
  MODERATION_DISMISSED: "moderation_dismissed",
  // Module 12.1 - bulk product CSV import/export (targetType "ProductImportJob" / "Tenant").
  PRODUCT_IMPORT_STARTED: "product_import_started",
  PRODUCT_IMPORT_COMPLETED: "product_import_completed",
  PRODUCTS_EXPORTED: "products_exported",
} as const;
