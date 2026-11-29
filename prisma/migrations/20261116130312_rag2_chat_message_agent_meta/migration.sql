-- RAG-2: per-answer metadata of the tool-using assistant (steps, tool names, cost in micro-USD). Additive, nullable.
ALTER TABLE "ChatMessage" ADD COLUMN "agentMeta" JSONB;
