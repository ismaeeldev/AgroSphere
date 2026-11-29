// Super Admin trial settings (R-29, section 3): validated ranges, defaults, cached 30 s. A settings read failure fails CLOSED
// for the trial (killSwitch true) so a database problem can never open platform-key spending.
export interface TrialSettings {
  weeklyMessages: number;
  lifetimeDiagnoses: number;
  embeddingBudget: number;
  maxOutputTokens: number;
  maxToolIterations: number;
  globalDailyCeiling: number;
  kindwiseReserve: number;
  killSwitch: boolean;
  transitionAt: Date | null;
}

export const TRIAL_DEFAULTS: TrialSettings = {
  weeklyMessages: 50,
  lifetimeDiagnoses: 3,
  embeddingBudget: 100_000,
  maxOutputTokens: 400,
  maxToolIterations: 3,
  globalDailyCeiling: 500,
  kindwiseReserve: 20,
  killSwitch: false,
  transitionAt: null,
};

export const TRIAL_RANGES: Record<Exclude<keyof TrialSettings, "killSwitch" | "transitionAt">, [number, number]> = {
  weeklyMessages: [0, 500],
  lifetimeDiagnoses: [0, 20],
  embeddingBudget: [0, 2_000_000],
  maxOutputTokens: [100, 1_000],
  maxToolIterations: [1, 5],
  globalDailyCeiling: [0, 100_000],
  kindwiseReserve: [0, 100],
};

export type TrialValidation = { ok: true; value: TrialSettings } | { ok: false; field: string; message: string };

/** Validates a full settings object (numbers must be integers inside their range; transition date within 0..90 days of now). */
export function validateTrialSettings(input: unknown, now: Date = new Date()): TrialValidation {
  if (!input || typeof input !== "object") return { ok: false, field: "body", message: "The settings are malformed." };
  const o = input as Record<string, unknown>;
  const out = { ...TRIAL_DEFAULTS } as TrialSettings;
  for (const [k, [min, max]] of Object.entries(TRIAL_RANGES)) {
    const v = o[k];
    if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) return { ok: false, field: k, message: `${k} must be a whole number from ${min} to ${max}.` };
    (out as unknown as Record<string, number>)[k] = v;
  }
  if (typeof o.killSwitch !== "boolean") return { ok: false, field: "killSwitch", message: "killSwitch must be on or off." };
  out.killSwitch = o.killSwitch;
  if (o.transitionAt === null || o.transitionAt === undefined || o.transitionAt === "") out.transitionAt = null;
  else {
    const d = new Date(String(o.transitionAt));
    if (Number.isNaN(d.getTime())) return { ok: false, field: "transitionAt", message: "The transition date is not a valid date." };
    const days = (d.getTime() - now.getTime()) / 864e5;
    if (days < -1 || days > 90) return { ok: false, field: "transitionAt", message: "The transition date must be within the next 90 days." };
    out.transitionAt = d;
  }
  return { ok: true, value: out };
}

let cache: { v: TrialSettings; at: number } | null = null;
export function clearTrialSettingsCache(): void {
  cache = null;
}

export async function getTrialSettings(): Promise<TrialSettings> {
  if (cache && Date.now() - cache.at < 30_000) return cache.v;
  try {
    const { prisma } = await import("@/lib/prisma");
    const r = await prisma.platformAiTrialSettings.findUnique({ where: { id: "default" } });
    const v: TrialSettings = r
      ? {
          weeklyMessages: r.weeklyMessages,
          lifetimeDiagnoses: r.lifetimeDiagnoses,
          embeddingBudget: r.embeddingBudget,
          maxOutputTokens: r.maxOutputTokens,
          maxToolIterations: r.maxToolIterations,
          globalDailyCeiling: r.globalDailyCeiling,
          kindwiseReserve: r.kindwiseReserve,
          killSwitch: r.killSwitch,
          transitionAt: r.transitionAt,
        }
      : TRIAL_DEFAULTS;
    cache = { v, at: Date.now() };
    return v;
  } catch (e) {
    console.error("[ai-trial] settings unavailable; trial fails closed", (e as Error).message);
    return { ...TRIAL_DEFAULTS, killSwitch: true };
  }
}
