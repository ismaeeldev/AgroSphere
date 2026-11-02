"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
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
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [name, setName] = useState("");
  const [tone, setTone] = useState<ChatTone>(DEFAULT_CHAT_TONE);
  const [prefix, setPrefix] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoadError(false);
      try {
        const res = await fetch("/api/dashboard/ai/settings");
        const body = await res.json().catch(() => null);
        if (!res.ok) throw parseApiError(body);
        if (cancelled) return;
        setEnabled(!!body.chatbotEnabled);
        setName(body.chatAssistantName ?? "");
        setTone(CHAT_TONES.some((t) => t.value === body.chatTone) ? body.chatTone : DEFAULT_CHAT_TONE);
        setPrefix(body.chatSystemPromptPrefix ?? "");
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

  async function save() {
    if (over) return;
    setErrors({});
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
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        if (body?.field) setErrors({ [body.field]: body.message });
        throw parseApiError(body);
      }
      toast.success(enabled ? "Saved. The chatbot is live on your storefront." : "Saved. The chatbot is off.");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not save your chatbot settings."));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">AI chatbot</h1>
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
      <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">AI chatbot</h1>

      <Card>
        <CardContent className="flex items-center justify-between gap-4 pt-4">
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="chatbot-live" className="text-base font-medium">
              {enabled ? "Chatbot is live on your storefront" : "Chatbot is off"}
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
            className="h-7 w-12 shrink-0 data-checked:bg-primary [&>span]:size-6 [&>span]:data-checked:translate-x-[22px]"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Persona</CardTitle>
          <CardDescription>How the assistant introduces itself and sounds. Answers always come from your uploaded documents.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="chat-name">Assistant name</Label>
              <Input
                id="chat-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={ASSISTANT_NAME_MAX_CHARS}
                placeholder="e.g. Green Guide"
                aria-invalid={!!errors.chatAssistantName}
                aria-describedby={errors.chatAssistantName ? "chat-name-error" : undefined}
                className={cn("h-11", FOCUS_RING)}
              />
              {errors.chatAssistantName && (
                <p id="chat-name-error" role="alert" className="text-sm text-destructive">
                  {errors.chatAssistantName}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="chat-tone">Tone</Label>
              <Select
                value={tone}
                onValueChange={(v) => setTone(v as ChatTone)}
                items={CHAT_TONES.map((t) => ({ value: t.value, label: t.label }))}
              >
                <SelectTrigger id="chat-tone" aria-label="Tone" className={cn("h-11 w-full", FOCUS_RING)}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHAT_TONES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="chat-prefix">Custom instructions</Label>
            <Textarea
              id="chat-prefix"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              rows={8}
              placeholder="e.g. We are a family-run supplier in Punjab. Always mention our helpline for bulk orders."
              aria-invalid={over || !!errors.chatSystemPromptPrefix}
              aria-describedby="chat-prefix-counter chat-prefix-note"
              className={cn("min-h-40 resize-y", FOCUS_RING)}
            />
            <div className="flex items-start justify-between gap-3">
              <p id="chat-prefix-note" className="flex items-start gap-1.5 text-xs text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Your custom instructions are added ON TOP OF our standard AI safety disclaimer — the disclaimer itself cannot be removed or overridden.
                </span>
              </p>
              <p
                id="chat-prefix-counter"
                className={cn("shrink-0 text-xs tabular-nums", over ? "text-destructive" : "text-muted-foreground")}
              >
                {prefix.length.toLocaleString("en-US")} / {PREFIX_MAX_CHARS.toLocaleString("en-US")} characters
              </p>
            </div>
            {errors.chatSystemPromptPrefix && (
              <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                {errors.chatSystemPromptPrefix}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button onClick={save} disabled={saving || over} className={cn("h-11 min-w-28", FOCUS_RING)}>
          {saving && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          Save changes
        </Button>
      </div>
    </div>
  );
}
