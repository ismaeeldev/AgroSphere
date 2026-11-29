// Validation of the owner's AI settings payload (model, limits, per-visitor cap, output cap, fallback). Pure.
import { isAllowedChatModel } from "./models";

export interface SettingsPatch {
  chatModel?: string | null;
  dailyMessages?: number | null;
  monthlyMessages?: number | null;
  dailySpendMicro?: number | null;
  monthlySpendMicro?: number | null;
  maxOutputTokens?: number;
  perVisitorPerHour?: number | null;
  fallbackEnabled?: boolean;
  fallbackAcknowledged?: boolean;
}
export type ParsedSettings = { ok: true; patch: SettingsPatch } | { ok: false; field: string; message: string };

const MAX_MESSAGES = 1_000_000;
const MAX_SPEND_USD = 100_000;

function intOrNull(v: unknown, min: number, max: number): number | null | undefined | "bad" {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) return "bad";
  return v;
}

export function parseSettingsInput(body: unknown): ParsedSettings {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, field: "body", message: "The settings are malformed." };
  const o = body as Record<string, unknown>;
  const patch: SettingsPatch = {};
  if ("chatModel" in o) {
    if (o.chatModel !== null && !isAllowedChatModel(o.chatModel)) return { ok: false, field: "chatModel", message: "Pick a model from the list." };
    patch.chatModel = o.chatModel as string | null;
  }
  for (const f of ["dailyMessages", "monthlyMessages"] as const) {
    const v = intOrNull(o[f], 1, MAX_MESSAGES); // F-3010: 0 would silently block every visitor
    if (v === "bad") return { ok: false, field: f, message: "Enter a whole number of messages, or leave it empty for no limit." };
    if (v !== undefined) patch[f] = v;
  }
  for (const [usd, micro] of [["dailySpendUsd", "dailySpendMicro"], ["monthlySpendUsd", "monthlySpendMicro"]] as const) {
    const v = o[usd];
    if (v === undefined) continue;
    if (v === null || v === "") {
      patch[micro] = null;
      continue;
    }
    if (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > MAX_SPEND_USD) return { ok: false, field: usd, message: `Enter an amount in USD above 0 and up to ${MAX_SPEND_USD}, or leave it empty for no limit.` };
    patch[micro] = Math.round(v * 1_000_000); // integer micro-USD, never floats downstream
  }
  if (o.maxOutputTokens !== undefined) {
    const v = o.maxOutputTokens;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 100 || v > 4000) return { ok: false, field: "maxOutputTokens", message: "Answer length must be a whole number from 100 to 4000 tokens." };
    patch.maxOutputTokens = v;
  }
  const pv = intOrNull(o.perVisitorPerHour, 1, 1000);
  if (pv === "bad") return { ok: false, field: "perVisitorPerHour", message: "Enter a whole number from 1 to 1000, or leave it empty." };
  if (pv !== undefined) patch.perVisitorPerHour = pv;
  if (o.fallbackEnabled !== undefined) {
    if (typeof o.fallbackEnabled !== "boolean") return { ok: false, field: "fallbackEnabled", message: "The backup setting must be on or off." };
    patch.fallbackEnabled = o.fallbackEnabled;
    if (o.fallbackEnabled && o.fallbackAcknowledged !== true) return { ok: false, field: "fallbackAcknowledged", message: "Please confirm the backup provider note before turning it on." };
    patch.fallbackAcknowledged = o.fallbackAcknowledged === true;
  }
  if (!Object.keys(patch).length) return { ok: false, field: "body", message: "Nothing to change." };
  return { ok: true, patch };
}
