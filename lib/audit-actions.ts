// Single shared AuditLog action-type registry — established here (Module 5.2, the first file in
// Module 5 that writes AuditLog rows for tenant lifecycle actions) so every subsequent Module 5
// sub-module (5.3, 5.4, 5.5) imports its relevant constants from this one object rather than
// inventing its own ad hoc action-name strings, which would risk inconsistent casing/naming and
// defeat SRS 2.7.1's "filterable by action type" requirement. Later files only ADD new entries
// here if a genuinely new action type is needed — never redefine an existing one.
export const AUDIT_ACTIONS = {
  TENANT_APPROVED: "tenant_approved",
  // QA16g2 (SRS 1.5/1.9): applicant accepted ToS/Privacy/DPA at signup; metadata pins the document versions (platform-level, hidden from tenants).
  TENANT_TERMS_ACCEPTED: "tenant_terms_accepted",
  TENANT_REJECTED: "tenant_rejected",
  TENANT_EDITED: "tenant_edited",
  TENANT_CREATED_MANUAL: "tenant_created_manual", // SRS 2.2.1 / 2.8: platform_owner manually created a pending tenant
  TENANT_SUSPENDED: "tenant_suspended",
  TENANT_REACTIVATED: "tenant_reactivated",
  TENANT_DELETED: "tenant_deleted",
  TENANT_RESTORED: "tenant_restored",
  TENANT_INVITE_RESENT: "tenant_invite_resent", // Module 5.2 audit: a platform admin re-sent the owner's set-password email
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
  // SF2: shipping and policy settings, customer return requests, return request resolution.
  STORE_POLICIES_UPDATED: "store_policies_updated",
  STORE_ANNOUNCEMENT_UPDATED: "store_announcement_updated",
  RETURN_REQUESTED: "return_requested",
  RETURN_REQUEST_RESOLVED: "return_request_resolved",
  TENANT_TIMEZONE_UPDATED: "tenant_timezone_updated",
  CUSTOMERS_EXPORTED: "customers_exported",
  SUBSCRIBERS_EXPORTED: "subscribers_exported",
  SUBSCRIBER_DELETED: "subscriber_deleted",
  // Module 9.3 (targetType CropOption / ProductDosageConfig / Tenant) and 9.6 / 9.7 (targetType Tenant, PageConfig, SectionContent).
  DOSAGE_CROP_CREATED: "dosage_crop_created",
  DOSAGE_CROP_UPDATED: "dosage_crop_updated",
  DOSAGE_CROP_DELETED: "dosage_crop_deleted",
  DOSAGE_CONFIG_CREATED: "dosage_config_created",
  DOSAGE_CONFIG_UPDATED: "dosage_config_updated",
  DOSAGE_CONFIG_DELETED: "dosage_config_deleted",
  DOSAGE_SEVERITY_UPDATED: "dosage_severity_updated",
  STOREFRONT_THEME_UPDATED: "storefront_theme_updated",
  STOREFRONT_SECTION_DRAFT_SAVED: "storefront_section_draft_saved",
  STOREFRONT_SECTION_PUBLISHED: "storefront_section_published",
  STOREFRONT_SECTION_REVERTED: "storefront_section_reverted",
  STOREFRONT_SECTIONS_REORDERED: "storefront_sections_reordered",
  CMS_PAGE_PUBLISH: "cms_page_publish",
  CMS_PAGE_DISCARD: "cms_page_discard",
  CMS_PAGE_RESTORE: "cms_page_restore",
  CUSTOM_PAGE_CREATED: "custom_page_created",
  CUSTOM_PAGE_RENAMED: "custom_page_renamed",
  CUSTOM_PAGE_DELETED: "custom_page_deleted",
  CUSTOM_PAGE_PUBLISHED: "custom_page_published",
  CUSTOM_PAGE_UNPUBLISHED: "custom_page_unpublished",
  CUSTOM_PAGES_DOWNGRADE_UNPUBLISHED: "custom_pages_downgrade_unpublished",
  STOREFRONT_PAGE_VISIBILITY_UPDATED: "storefront_page_visibility_updated",
  STOREFRONT_PAGE_SEO_UPDATED: "storefront_page_seo_updated",
  DASHBOARD_THEME_UPDATED: "dashboard_theme_updated",
  CHATBOT_SETTINGS_UPDATED: "chatbot_settings_updated",
  CHATBOT_AGENT_SETTINGS_UPDATED: "chatbot_agent_settings_updated",
  // AI BYOK (docs/AI-BYOK-MASTER-PROMPT.md R-6). Metadata never contains key material.
  AI_KEY_ADDED: "ai_key_added",
  AI_KEY_REPLACED: "ai_key_replaced",
  AI_KEY_REMOVED: "ai_key_removed",
  AI_KEY_VALIDATION_FAILED: "ai_key_validation_failed",
  AI_MODEL_CHANGED: "ai_model_changed",
  AI_LIMITS_CHANGED: "ai_limits_changed",
  AI_FALLBACK_TOGGLED: "ai_fallback_toggled",
  AI_TRIAL_SETTINGS_CHANGED: "ai_trial_settings_changed",
  // Module 11.4 - platform moderation queue resolutions (targetType "ModerationItem").
  MODERATION_APPROVED: "moderation_approved",
  MODERATION_REJECTED: "moderation_rejected",
  MODERATION_ACKNOWLEDGED: "moderation_acknowledged",
  MODERATION_DISMISSED: "moderation_dismissed",
  // Module 12.1 - bulk product CSV import/export (targetType "ProductImportJob" / "Tenant").
  PRODUCT_IMPORT_STARTED: "product_import_started",
  PRODUCT_IMPORT_COMPLETED: "product_import_completed",
  PRODUCTS_EXPORTED: "products_exported",
  // Module 12.2-12.4 (qa12b) - privileged staff actions that previously left no tenant-visible trail.
  ORDERS_EXPORTED: "orders_exported",
  INVOICE_GENERATED: "invoice_generated",
  TENANT_DATA_EXPORTED: "tenant_data_exported",
  TENANT_DELETION_REQUESTED: "tenant_deletion_requested", // F-440: the owner asked the platform team to delete the store
  ORDER_LICENCE_VERIFIED: "order_licence_verified",
  RECALL_NOTICE_SENT: "recall_notice_sent",
  OFFPLATFORM_PAYMENT_RECORDED: "offplatform_payment_recorded",
  ORDER_ADDRESS_CORRECTED: "order_address_corrected",
  BUNDLE_CREATED: "bundle_created",
  BUNDLE_UPDATED: "bundle_updated",
  BUNDLE_DELETED: "bundle_deleted",
  BUNDLE_STATUS_CHANGED: "bundle_status_changed",
  PRICE_BREAKS_UPDATED: "price_breaks_updated",
  // Audit C-002 (SD-219): inventory / catalog-taxonomy / review / AI-document mutations previously left no tenant-visible trail.
  LOW_STOCK_DIGEST_TOGGLED: "low_stock_digest_toggled",
  // Round 5 (SD-219 remainder): order notes, diagnosis rules, image uploads.
  ORDER_NOTE_ADDED: "order_note_added",
  ORDER_ITEMS_RESTOCKED: "order_items_restocked",
  AI_DOCUMENT_AUDIENCE_CHANGED: "ai_document_audience_changed",
  ORDER_NOTE_EDITED: "order_note_edited",
  ORDER_NOTE_DELETED: "order_note_deleted",
  DIAGNOSIS_RULE_CHANGED: "diagnosis_rule_changed",
  IMAGE_UPLOADED: "image_uploaded",
  MEDIA_ASSET_DELETED: "media_asset_deleted",
  MEDIA_HISTORY_FREED: "media_history_freed",
  PRODUCT_STOCK_ADJUSTED: "product_stock_adjusted",
  CATEGORY_CREATED: "category_created",
  CATEGORY_UPDATED: "category_updated",
  CATEGORY_DELETED: "category_deleted",
  REVIEW_MODERATED: "review_moderated",
  REVIEW_DELETED: "review_deleted",
  REVIEW_RESPONDED: "review_responded",
  AI_DOCUMENT_UPLOADED: "ai_document_uploaded",
  AI_DOCUMENT_DELETED: "ai_document_deleted",
  AI_DOCUMENT_RETRIED: "ai_document_retried",
  AI_CHAT_THREAD_VIEWED: "ai_chat_thread_viewed",
  // Module 16.3 (SRS 3.14.11 "who changed a price... who deleted a product") - catalog mutations by staff (targetType "Product").
  PRODUCT_CREATED: "product_created",
  PRODUCT_PRICE_CHANGED: "product_price_changed",
  PRODUCT_ARCHIVED: "product_archived",
  PRODUCT_DELETED: "product_deleted",
  // Module 10.5 - written by lib/profile/delete-account.ts. Keeps its ORIGINAL upper-case spelling so rows
  // already stored (and the Module 12.7 label map) keep matching; formalized into the registry in 12.7.
  CUSTOMER_ACCOUNT_ERASED: "CUSTOMER_ACCOUNT_ERASED",
  // Module 13.1 - platform billing (targetType FeatureFlag / Plan / PlatformSettings / Tenant).
  FEATURE_FLAG_EDITED: "feature_flag_edited",
  // SA-A-11: formerly inline strings outside the registry (platform console).
  FEATURE_FLAG_TENANT_OVERRIDE_EDITED: "feature_flag_tenant_override_edited",
  FEATURE_FLAG_ROLLOUT_EDITED: "feature_flag_rollout_edited",
  MODERATION_REOPENED: "moderation_reopened",
  AUDIT_CHAIN_BROKEN: "audit_chain_broken", // written by the nightly audit tamper-evidence job (SA-A-12)
  PLAN_PRICE_EDITED: "plan_price_edited",
  BILLING_GRACE_PERIOD_EDITED: "billing_grace_period_edited",
  TENANT_PRICE_RELOCKED: "tenant_price_relocked",
  // Audit B: regulatory review workflow (SA-026) and Stripe reserve tier (SA-042).
  TENANT_REGULATORY_CLEARED: "tenant_regulatory_cleared",
  TENANT_REGULATORY_RESET: "tenant_regulatory_reset",
  TENANT_RESERVE_TIER_CHANGED: "tenant_reserve_tier_changed",
  TENANT_ONBOARDING_NUDGE_SENT: "tenant_onboarding_nudge_sent", // SA-199: once-only marker per (tenant, step)
  TENANT_AUTO_SUSPENDED_BILLING: "tenant_auto_suspended_billing",
  // Module 13.2 - dormant-tenant rule edited (targetType PlatformSettings).
  DORMANT_RULE_EDITED: "dormant_rule_edited",
  // Module 13.3 - platform settings (targetType PlatformStaffInvite / User / PlatformAnnouncement / DefaultContentSeed / SectionContent / LegalDocument).
  PLATFORM_STAFF_INVITED: "platform_staff_invited",
  PLATFORM_STAFF_INVITE_ACCEPTED: "platform_staff_invite_accepted",
  PLATFORM_STAFF_REMOVED: "platform_staff_removed",
  ANNOUNCEMENT_EDITED: "announcement_edited",
  DEFAULT_SEED_EDITED: "default_seed_edited",
  MARKETING_CONTENT_EDITED: "marketing_content_edited",
  LEGAL_PAGE_PUBLISHED: "legal_page_published",
  // Module 13.4 - support tickets (targetType SupportTicket).
  SUPPORT_TICKET_CREATED: "support_ticket_created",
  SUPPORT_TICKET_REPLIED: "support_ticket_replied",
  SUPPORT_TICKET_STATUS_CHANGED: "support_ticket_status_changed",
  SUPPORT_TICKET_STAFF_REPLIED: "support_ticket_staff_replied",
  SUPPORT_TICKET_STAFF_STATUS_CHANGED: "support_ticket_staff_status_changed",
  CHAT_ANOMALY_ESCALATED: "chat_anomaly_escalated",
  // Module 14.3 - observability.
  INCIDENT_OPENED: "incident_opened",
  INCIDENT_UPDATED: "incident_updated",
  INCIDENT_TENANTS_NOTIFIED: "incident_tenants_notified",
  COST_ANOMALY_REVIEWED: "cost_anomaly_reviewed",
  // Module 14.5 - one platform-level entry per (non-dry-run) retention sweep (targetType DataRetentionRun).
  DATA_RETENTION_SWEEP: "data_retention_sweep",
  BACKUP_RUN: "backup_run",
  // Module 15.4 - demo tenant (re)provision / daily reset (platform-level, hidden from tenants).
  DEMO_RESET: "demo_reset",
  // Module 13 audit - was an inline string in lib/legal-documents.ts (system-written, platform-only, hidden from tenants).
  LEGAL_DOCUMENT_MATERIAL_CHANGE_PENDING: "legal_document_material_change_pending_notification",
  SUPPORT_TICKET_ASSIGNED: "support_ticket_assigned",
  SUPPORT_TICKET_NOTE_ADDED: "support_ticket_note_added",
  // G1 audit additions - account security + discounts + refunds.
  DISCOUNT_CREATED: "discount_created",
  DISCOUNT_UPDATED: "discount_updated",
  DISCOUNT_DEACTIVATED: "discount_deactivated",
  DISCOUNT_DELETED: "discount_deleted",
  DISCOUNT_REDEMPTION_FAILED: "discount_redemption_failed", // written by the payment-confirmation webhook handler
  AUDIT_LOG_EXPORTED: "audit_log_exported", // platform owner exported the platform audit log as CSV (platform-only)
  ACCOUNT_PASSWORD_CHANGED: "account_password_changed",
  ACCOUNT_SESSIONS_REVOKED: "account_sessions_revoked",
  PASSWORD_RESET_REQUESTED: "password_reset_requested", // forgot-password link issued (never carries the token)
  PASSWORD_RESET_COMPLETED: "password_reset_completed", // emailed link used: password replaced, every session revoked
  ACCOUNT_MFA_ENROLLED: "account_mfa_enrolled",
  ACCOUNT_MFA_RESET: "account_mfa_reset",
  ACCOUNT_MFA_RESET_BY_ADMIN: "account_mfa_reset_by_admin", // closing pass F: an owner/admin/platform owner reset ANOTHER account MFA
  ACCOUNT_MFA_RECOVERY_CODE_USED: "account_mfa_recovery_code_used", // DEC-2: a single-use recovery code replaced a TOTP
  ACCOUNT_MFA_RECOVERY_CODES_REGENERATED: "account_mfa_recovery_codes_regenerated", // DEC-2: new set issued, old set invalidated
  ACCOUNT_PROFILE_UPDATED: "account_profile_updated",
  ORDER_REFUND_INITIATED: "order_refund_initiated",
  // K2 - reconciliation sweep + notification outbox.
  NOTIFICATION_OUTBOX_GAVE_UP: "notification_outbox_gave_up",
  ORDER_RECONCILED_PAYMENT: "order_reconciled_payment",
  ORDER_RECONCILE_REFUND_FAILED: "refund_failed",
  ORDER_RECONCILE_REFUND_RETRIED: "order_reconcile_refund_retried",
  PLAN_UPGRADED_SELF_SERVICE: "plan_upgraded_self_service",
  PLAN_DOWNGRADE_SCHEDULED: "plan_downgrade_scheduled",
  PLAN_DOWNGRADE_CANCELLED: "plan_downgrade_cancelled",
  PLAN_DOWNGRADE_APPLIED: "plan_downgrade_applied",
  SUBSCRIPTION_CANCEL_SCHEDULED: "subscription_cancel_scheduled",
  SUBSCRIPTION_CANCEL_RESUMED: "subscription_cancel_resumed",
  SUBSCRIPTION_SYNCED: "subscription_synced",
} as const;
