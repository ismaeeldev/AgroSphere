// Shared (client-safe) list contract for /dashboard/reviews and its API.
export const REVIEW_SORTS = ["createdAt", "rating"] as const;
export const REVIEW_STATUSES = ["visible", "hidden", "flagged", "responded", "unanswered"] as const;
export const REVIEW_STATUS_LABELS: Record<(typeof REVIEW_STATUSES)[number], string> = {
  visible: "Visible",
  hidden: "Hidden",
  flagged: "Flagged",
  responded: "Responded",
  unanswered: "Awaiting reply",
};
