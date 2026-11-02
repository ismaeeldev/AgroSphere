-- Module 11.2: AI chatbot persona settings on Tenant (SRS 3.11.5). chatbotEnabled already exists.
ALTER TABLE "Tenant" ADD COLUMN "chatAssistantName" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "chatTone" TEXT NOT NULL DEFAULT 'friendly';
ALTER TABLE "Tenant" ADD COLUMN "chatSystemPromptPrefix" TEXT;
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_chatSystemPromptPrefix_len" CHECK ("chatSystemPromptPrefix" IS NULL OR char_length("chatSystemPromptPrefix") <= 2000);
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_chatTone_valid" CHECK ("chatTone" IN ('friendly','professional','technical'));
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_chatAssistantName_len" CHECK ("chatAssistantName" IS NULL OR char_length("chatAssistantName") <= 60);
