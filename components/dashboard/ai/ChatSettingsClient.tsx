"use client";

import { useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { ShieldCheck, Bot, Wrench } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FormFooter, FormSectionCard } from "@/components/dashboard/forms/FormCards";
import { useFormErrors } from "@/components/dashboard/forms/useFormErrors";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Field } from "@/components/dashboard/ui/Field";
import { NativeSelect } from "@/components/shared/NativeSelect";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { TOOL_NAMES, type ToolName } from "@/lib/ai/tools/tool-names";
import { TOOL_LABELS } from "@/lib/ai/tools/tool-labels";
import {
  ASSISTANT_NAME_MAX_CHARS,
  CHAT_TONES,
  DEFAULT_CHAT_TONE,
  PREFIX_MAX_CHARS,
  type ChatTone,
} from "@/lib/ai/chat/constants";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

// Module 11.2 (SRS 3.11.5 / 3.11.6). The live toggle is deliberately FIRST: it is the single most
// consequential control. The counter and disabled Save are conveniences only - the PUT route enforces the
// 2,000-character cap and the safety scan server-side.
export function ChatSettingsClient() {
  const reduce = useReducedMotion();
  const rise = (i: number) => ({
    initial: reduce ? false : { opacity: 0 },
    animate: { opacity: 1 },
    transition: { duration: 0.15, ease: "easeOut" as const, delay: reduce ? 0 : i * 0.03 },
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [name, setName] = useState("");
  const [tone, setTone] = useState<ChatTone>(DEFAULT_CHAT_TONE);
  const [prefix, setPrefix] = useState("");
  // RAG-2: smart assistant (tools). toolsOff = tools the tenant switched off (default empty = every read-only tool on).
  const [agentOn, setAgentOn] = useState(false);
  // F-3323: diagnosis follow-up has its own switch.
  const [followupOn, setFollowupOn] = useState(false);
  // F-2773: the store's own switch for photo diagnosis (on by default, as before).
  const [diagnosisOn, setDiagnosisOn] = useState(true);
  const [toolsOff, setToolsOff] = useState<ToolName[]>([]);
  const [usage, setUsage] = useState<{ costUsd: number; answers: number; since: string } | null>(null);
  const [dailyCap, setDailyCap] = useState<number | null>(null);
  const formErrors = useFormErrors();
  const errors = formErrors.fields;
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // What the server currently has: drives the dirty flag, the Save button and the "not live yet" caption.
  const [saved, setSaved] = useState({ enabled: false, name: "", tone: DEFAULT_CHAT_TONE as ChatTone, prefix: "", agentOn: false, followupOn: false, toolsOff: [] as ToolName[], diagnosisOn: true });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoadError(false);
      try {
        const res = await fetch("/api/dashboard/ai/settings");
        const body = await res.json().catch(() => null);
        if (!res.ok) throw parseApiError(body);
        if (cancelled) return;
        const loadedTone: ChatTone = CHAT_TONES.some((t) => t.value === body.chatTone) ? body.chatTone : DEFAULT_CHAT_TONE;
        setEnabled(!!body.chatbotEnabled);
        setName(body.chatAssistantName ?? "");
        setTone(loadedTone);
        setPrefix(body.chatSystemPromptPrefix ?? "");
        const off: ToolName[] = Array.isArray(body.chatAgentToolsDisabled) ? body.chatAgentToolsDisabled.filter((t: unknown): t is ToolName => (TOOL_NAMES as readonly string[]).includes(t as string)) : [];
        setAgentOn(!!body.chatAgentEnabled);
        setFollowupOn(!!body.diagnosisFollowupEnabled);
        setDiagnosisOn(body.diagnosisEnabled !== false);
        setToolsOff(off);
        setUsage(body.agentUsage ?? null);
        setDailyCap(typeof body.dailyCapUsd === "number" ? body.dailyCapUsd : null);
        setSaved({ enabled: !!body.chatbotEnabled, name: body.chatAssistantName ?? "", tone: loadedTone, prefix: body.chatSystemPromptPrefix ?? "", agentOn: !!body.chatAgentEnabled, followupOn: !!body.diagnosisFollowupEnabled, toolsOff: off, diagnosisOn: body.diagnosisEnabled !== false });
      } catch (err) {
        // Never fall through to an editable form of defaults: saving it would overwrite the real settings.
        if (!cancelled) setLoadError(true);
        toast.error(apiErrorMessage(err, "Could not load your chatbot settings."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const over = prefix.length > PREFIX_MAX_CHARS;
  const sameTools = (a: ToolName[], b: ToolName[]) => a.length === b.length && a.every((t) => b.includes(t));
  const dirty = enabled !== saved.enabled || name !== saved.name || tone !== saved.tone || prefix !== saved.prefix || agentOn !== saved.agentOn || followupOn !== saved.followupOn || diagnosisOn !== saved.diagnosisOn || !sameTools(toolsOff, saved.toolsOff);

  async function save() {
    if (over || saving || !dirty) return;
    formErrors.clear();
    setSaving(true);
    try {
      const res = await fetch("/api/dashboard/ai/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chatbotEnabled: enabled,
          chatAssistantName: name,
          chatTone: tone,
          chatSystemPromptPrefix: prefix,
          chatAgentEnabled: agentOn,
          chatAgentToolsDisabled: toolsOff,
          diagnosisFollowupEnabled: followupOn,
          diagnosisEnabled: diagnosisOn,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setSaved({ enabled, name, tone, prefix, agentOn, followupOn, toolsOff, diagnosisOn });
      toast.success(enabled ? "Saved. The chatbot is live on your storefront." : "Saved. The chatbot is off.");
    } catch (err) {
      formErrors.apply(err);
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex w-full max-w-3xl flex-col gap-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        <h1 className="font-heading mb-1 text-xl font-semibold tracking-tight text-foreground">AI chatbot</h1>
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          Could not load your chatbot settings.
        </p>
        <div>
          <Button
            onClick={() => {
              setLoading(true);
              setReloadKey((k) => k + 1);
            }}
            className={cn("h-11", FOCUS_RING)}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <PageHeader
        title="AI chatbot"
        description="Turn the storefront assistant on or off and shape how it talks to your farmers."
        className="pb-0"
      />

      <form noValidate onSubmit={(e) => { e.preventDefault(); void save(); }} className="flex flex-col gap-4">
      <motion.div {...rise(1)}>
      <Card className={cn("border border-border/80 bg-card/70 shadow-2xs backdrop-blur-xs transition-all duration-150 motion-reduce:transition-none", enabled ? "border-primary/40 bg-primary/5 shadow-xs" : "")}>
        <CardContent className="flex items-center justify-between gap-4 pt-4">
          <span className={cn("hidden size-11 shrink-0 items-center justify-center rounded-xl border sm:flex shadow-2xs transition-colors duration-150 motion-reduce:transition-none", enabled ? "border-primary/30 bg-primary/10 text-primary-ink" : "border-border/70 bg-muted/60 text-muted-foreground")}>
            <Bot className="size-5" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="chatbot-live" className="text-base font-semibold tracking-tight text-foreground cursor-pointer">
              {enabled === saved.enabled ? (enabled ? "Chatbot is live on your storefront" : "Chatbot is off") : enabled ? "Chatbot will go live when you save" : "Chatbot will turn off when you save"}
            </Label>
            <p className="text-sm text-muted-foreground">
              {enabled
                ? "Farmers see the chat button on every storefront page and can open /chatbot."
                : "The chat button is hidden and /chatbot redirects to your home page."}
            </p>
          </div>
          <Switch
            id="chatbot-live"
            checked={enabled}
            onCheckedChange={(v) => setEnabled(v === true)}
            aria-label="Chatbot live toggle"
            className="relative h-7 w-12 shrink-0 after:absolute after:-inset-2 after:content-[''] data-checked:bg-primary [&>span]:size-6 [&>span]:data-checked:translate-x-[22px]"
          />
        </CardContent>
      </Card>
      </motion.div>

      <motion.div {...rise(2)}>
      <FormSectionCard id="chat-persona" title="Persona" description="How the assistant introduces itself and sounds. Answers always come from your uploaded documents.">
        <div className="flex flex-col gap-5">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Assistant name" error={errors.chatAssistantName}>
              {(p) => (
                <Input
                  {...p}
                  value={name}
                  onChange={(e) => { setName(e.target.value); formErrors.clearField("chatAssistantName"); }}
                  maxLength={ASSISTANT_NAME_MAX_CHARS}
                  placeholder="e.g. Green Guide"
                  className={cn("min-h-11 md:min-h-9", FOCUS_RING)}
                />
              )}
            </Field>
            <Field label="Tone">
              {(p) => (
                <NativeSelect {...p} wrapperClassName="w-full" value={tone} onChange={(e) => setTone(e.target.value as ChatTone)}>
                  {CHAT_TONES.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          </div>

          <Field
            label="Custom instructions"
            labelAside={
              <span className={cn("shrink-0 text-xs tabular-nums", over ? "text-destructive" : "text-muted-foreground")}>
                {prefix.length.toLocaleString("en-US")} / {PREFIX_MAX_CHARS.toLocaleString("en-US")} characters
              </span>
            }
            hint={
              <span className="flex items-start gap-1.5">
                <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>Your custom instructions are added ON TOP OF our standard AI safety disclaimer, and the disclaimer itself cannot be removed or overridden.</span>
              </span>
            }
            error={over ? `Custom instructions can be at most ${PREFIX_MAX_CHARS.toLocaleString("en-US")} characters.` : errors.chatSystemPromptPrefix}
          >
            {(p) => (
              <Textarea
                {...p}
                value={prefix}
                onChange={(e) => { setPrefix(e.target.value); formErrors.clearField("chatSystemPromptPrefix"); }}
                rows={8}
                placeholder="e.g. We are a family-run supplier in Punjab. Always mention our helpline for bulk orders."
                className="min-h-40 resize-y"
              />
            )}
          </Field>
        </div>
      </FormSectionCard>
      </motion.div>

      <motion.div {...rise(3)}>
      <FormSectionCard
        id="chat-agent"
        title="Smart assistant (tools)"
        description="Lets the assistant look things up in your store instead of only reading documents. Off by default; if it ever fails, the normal chatbot answers instead."
      >
        <div className="flex flex-col gap-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor="chat-agent-on" className="text-base font-medium">
                {agentOn ? "Smart assistant is on" : "Smart assistant is off"}
              </Label>
              <p id="chat-agent-hint" className="text-sm text-muted-foreground">
                It can search your products, check stock, work out a dose from your settings, list field officers and tell a logged-in customer the status of their own order. It can only read: it never changes carts, orders or sends messages.
                Each answer uses a little more AI budget than a normal answer.
              </p>
            </div>
            <Switch
              id="chat-agent-on"
              checked={agentOn}
              onCheckedChange={(v) => setAgentOn(v === true)}
              aria-label="Smart assistant (tools) toggle"
              aria-describedby="chat-agent-hint"
              className="relative h-7 w-12 shrink-0 after:absolute after:-inset-2 after:content-[''] data-checked:bg-primary [&>span]:size-6 [&>span]:data-checked:translate-x-[22px]"
            />
          </div>

          <fieldset className="flex flex-col gap-1.5 border-0 p-0" disabled={!agentOn}>
            <legend className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <div className="flex size-5 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary-ink shadow-2xs">
                <Wrench className="size-3.5" aria-hidden="true" />
              </div>
              Tools it may use
            </legend>
            <ul className="grid gap-2 sm:grid-cols-2">
              {TOOL_NAMES.map((t) => {
                const on = !toolsOff.includes(t);
                return (
                  <li key={t}>
                    <label htmlFor={`tool-${t}`} className={cn("flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-border/80 bg-card/60 p-3 shadow-2xs backdrop-blur-xs transition-all duration-150 hover:border-primary/40 hover:bg-card motion-reduce:transition-none", on && "border-primary/30 bg-primary/5", !agentOn && "cursor-not-allowed opacity-60")}>
                      <input
                        id={`tool-${t}`}
                        type="checkbox"
                        checked={on}
                        onChange={(e) => setToolsOff((cur) => (e.target.checked ? cur.filter((x) => x !== t) : [...cur, t]))}
                        className={cn("mt-0.5 size-4.5 shrink-0 accent-primary rounded", FOCUS_RING)}
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold tracking-tight text-foreground">{TOOL_LABELS[t].label}</span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{TOOL_LABELS[t].hint}</span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>

          <div className="rounded-xl border border-border/80 bg-muted/30 p-4 shadow-2xs backdrop-blur-xs" data-testid="agent-cost">
            <p className="text-sm font-semibold tracking-tight text-foreground">Smart assistant cost this month</p>
            <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
              {usage ? (
                <>
                  <span className="tabular-nums font-mono font-medium text-foreground">${usage.costUsd.toFixed(usage.costUsd < 1 ? 3 : 2)}</span> across{" "}
                  <span className="tabular-nums font-mono font-medium text-foreground">{usage.answers.toLocaleString("en-US")}</span> answers since {usage.since}.
                </>
              ) : (
                "Not available right now."
              )}
              {dailyCap !== null && <> Your plan&apos;s daily AI limit is <span className="font-mono font-medium text-foreground">${dailyCap.toFixed(2)}</span> for all AI features together.</>}
            </p>
          </div>
        </div>
      </FormSectionCard>
      </motion.div>

      <motion.div {...rise(4)}>
      <FormSectionCard
        id="diagnosis-followup"
        title="Diagnosis follow-up"
        description="After a crop diagnosis, the farmer can ask follow-up questions about the treatment. It uses the same rules as the rest of the assistant and is separate from the smart assistant."
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="diagnosis-followup-on" className="text-base font-medium">
              {followupOn ? "Diagnosis follow-up is on" : "Diagnosis follow-up is off"}
            </Label>
            <p id="diagnosis-followup-hint" className="text-sm text-muted-foreground">
              Turning this off stops follow-up questions only. The smart assistant and the normal chatbot keep working.
            </p>
          </div>
          <Switch
            id="diagnosis-followup-on"
            checked={followupOn}
            onCheckedChange={(v) => setFollowupOn(v === true)}
            aria-label="Diagnosis follow-up toggle"
            aria-describedby="diagnosis-followup-hint"
            className="relative h-7 w-12 shrink-0 after:absolute after:-inset-2 after:content-[''] data-checked:bg-primary [&>span]:size-6 [&>span]:data-checked:translate-x-[22px]"
          />
        </div>
      </FormSectionCard>
      </motion.div>

      <motion.div {...rise(5)}>
      <FormSectionCard
        id="photo-diagnosis"
        title="Photo diagnosis"
        description="Farmers can photograph a crop and get a likely disease with product suggestions. Turn it off if you do not want to offer crop advice on your store."
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="photo-diagnosis-on" className="text-base font-medium">
              {diagnosisOn ? "Photo diagnosis is on" : "Photo diagnosis is off"}
            </Label>
            <p id="photo-diagnosis-hint" className="text-sm text-muted-foreground">
              Turning this off hides the diagnosis page and stops photo scans. The rest of the store and the assistant keep working.
            </p>
          </div>
          <Switch
            id="photo-diagnosis-on"
            checked={diagnosisOn}
            onCheckedChange={(v) => setDiagnosisOn(v === true)}
            aria-label="Photo diagnosis toggle"
            aria-describedby="photo-diagnosis-hint"
            className="relative h-7 w-12 shrink-0 after:absolute after:-inset-2 after:content-[''] data-checked:bg-primary [&>span]:size-6 [&>span]:data-checked:translate-x-[22px]"
          />
        </div>
      </FormSectionCard>
      </motion.div>

      <FormFooter dirty={dirty} saving={saving} error={formErrors.formError} disabled={over} onDiscard={() => { setEnabled(saved.enabled); setName(saved.name); setTone(saved.tone); setPrefix(saved.prefix); setAgentOn(saved.agentOn); setFollowupOn(saved.followupOn); setDiagnosisOn(saved.diagnosisOn); setToolsOff(saved.toolsOff); formErrors.clear(); }} />
      </form>
    </div>
  );
}
