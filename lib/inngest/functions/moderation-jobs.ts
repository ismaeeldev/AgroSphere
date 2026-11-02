import { inngest } from "@/lib/inngest/client";
import {
  CASE_STUDY_EVENT,
  CHAT_RESPONSE_EVENT,
  realClassify,
  realCostAnomalyDeps,
  runCaseStudyModeration,
  runChatAnomalyCheck,
  runCostAnomalyScan,
} from "@/lib/moderation/pipelines";

// Module 11.4 background jobs. All three are fired AFTER the user-facing action completed (chat answer streamed,
// case study published) or on a schedule, so none of them can add latency to a farmer/tenant request.

export const chatAnomalyCheck = inngest.createFunction(
  { id: "chat-anomaly-check", name: "Moderation - chat response anomaly check", triggers: [{ event: CHAT_RESPONSE_EVENT }], retries: 3 },
  async ({ event, step }) => {
    const { tenantId, chatMessageId } = event.data as { tenantId: string; chatMessageId: string };
    return step.run("classify-and-flag", () => runChatAnomalyCheck({ classify: realClassify }, { tenantId, chatMessageId }));
  },
);

export const caseStudyModeration = inngest.createFunction(
  { id: "case-study-moderation", name: "Moderation - published case study scan", triggers: [{ event: CASE_STUDY_EVENT }], retries: 3 },
  async ({ event, step }) => {
    const { tenantId, caseStudyId } = event.data as { tenantId: string; caseStudyId: string };
    return step.run("classify-and-flag", () => runCaseStudyModeration({ classify: realClassify }, { tenantId, caseStudyId }));
  },
);

export const aiCostAnomalyAlert = inngest.createFunction(
  {
    id: "ai-cost-anomaly-alert",
    name: "AI cost anomaly alerting (hourly)",
    triggers: [{ cron: "TZ=UTC 7 * * * *" }],
    concurrency: { limit: 1 },
  },
  async ({ step }) => step.run("scan", () => runCostAnomalyScan(realCostAnomalyDeps)),
);
