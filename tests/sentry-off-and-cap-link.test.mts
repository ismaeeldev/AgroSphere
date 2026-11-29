// Offline: production-like env with NO Sentry DSN runs cleanly (15.3 decision "Sentry off"), and the 15.4 demo cap copy links to sign-up.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { initObservability, dsnFromEnv } from "@/lib/observability/sentry";
import { reportError } from "@/lib/error-reporting";
import { sentryConnectOrigin } from "@/lib/csp";
import { ENV_SPEC } from "@/lib/deploy/env-spec";
import { DEMO_AI_CAP_MESSAGE } from "@/lib/demo/constants";
import { DiagnoseMessage } from "@/components/storefront/diagnose/DiagnoseResult";

let failed = 0;
const ok = (n: string, c: boolean) => { if (!c) failed++; console.log(`${c ? "PASS" : "FAIL"}  ${n}`); };
let inits = 0;
const fake = { init: () => { inits++; }, withScope: () => {}, captureException: () => {} };
const prodEnv = { NODE_ENV: "production", SENTRY_DSN: "", NEXT_PUBLIC_SENTRY_DSN: undefined };
ok("no DSN -> dsnFromEnv null", dsnFromEnv(prodEnv) === null);
ok("no DSN -> initObservability false, Sentry.init never called", (await initObservability({ sentry: fake, env: prodEnv })) === false && inits === 0);
let threw = false;
try { reportError(new Error("x"), { source: "server" } as never); } catch { threw = true; }
ok("reportError without reporter does not throw", !threw);
ok("no DSN -> CSP not widened", sentryConnectOrigin(undefined) === null);
ok("Sentry vars optional in staging/production", ["SENTRY_DSN", "NEXT_PUBLIC_SENTRY_DSN", "SENTRY_ENVIRONMENT", "NEXT_PUBLIC_SENTRY_ENVIRONMENT"].every((n) => ENV_SPEC.find((v) => v.name === n)?.need.production === "optional"));
const html = renderToStaticMarkup(createElement(DiagnoseMessage, { message: DEMO_AI_CAP_MESSAGE }));
ok("demo cap message has sign-up link", /<a [^>]*href="[^"]*\/get-started"[^>]*>sign up<\/a>/.test(html));
ok("other messages unchanged", renderToStaticMarkup(createElement(DiagnoseMessage, { message: "Plain." })) === "Plain.");
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
