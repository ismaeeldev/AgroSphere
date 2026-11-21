import Link from "next/link";

// "jane.doe@farmco.com" -> "j*******@farmco.com": confirms WHERE we will write without echoing the full address on a bearer-token URL.
function maskEmail(email: string | null | undefined): string | null {
  if (!email || !email.includes("@")) return null;
  const [local, domain] = email.split("@");
  return `${local.slice(0, 1)}${"*".repeat(Math.max(2, Math.min(local.length - 1, 7)))}@${domain}`;
}

const PENDING_STEPS = [
  { title: "Application received", body: "Your details and chosen plan are saved.", state: "done" },
  { title: "Under review", body: "The AgroSphere team checks that every store belongs to a legitimate crop-protection business.", state: "current" },
  { title: "Owner invite by email", body: "Once approved you receive a secure link to set your password and sign in to your dashboard.", state: "next" },
  { title: "Connect Stripe and launch", body: "Add your first products and connect payouts. Your store goes live on your own subdomain.", state: "next" },
] as const;


/** The "pending review" body of the application status page: timeframe, where the email goes, what happens next, bookmark hint. */
export function ApplicationPendingView({ name, ownerEmail, submitted }: { name: string; ownerEmail: string | null; submitted: string | null }) {
  return (
    <div className="mt-2 text-left">
    <p className="text-center text-sm text-muted-foreground">
      We&apos;re reviewing your application.
      {submitted ? ` Submitted ${submitted}.` : ""}
    </p>
    <p className="mt-4 rounded-2xl bg-secondary/10 p-4 text-sm leading-relaxed text-foreground">
      <strong className="font-semibold">What to expect:</strong> most applications are reviewed within 5 business days.
      {maskEmail(ownerEmail) ? (
        <> We will email you at <span className="font-mono font-semibold [overflow-wrap:anywhere]">{maskEmail(ownerEmail)}</span> as soon as there is a decision, so keep an eye on your inbox and spam folder.</>
      ) : (
        <> We will email you as soon as there is a decision.</>
      )}
    </p>
    <ol className="mt-6 space-y-0">
      {PENDING_STEPS.map((step, i) => (
        <li key={step.title} className="relative flex gap-4 pb-6 last:pb-0">
          {i < PENDING_STEPS.length - 1 && <span aria-hidden="true" className="absolute left-[0.8rem] top-7 h-[calc(100%-1.5rem)] w-px bg-border" />}
          <span
            aria-hidden="true"
            className={`relative mt-0.5 flex size-[1.65rem] shrink-0 items-center justify-center rounded-full text-xs font-bold ${step.state === "done" ? "bg-brand-action text-white" : step.state === "current" ? "bg-secondary/20 text-primary-ink ring-2 ring-secondary" : "bg-muted text-muted-foreground"}`}
          >
            {step.state === "done" ? "✓" : i + 1}
            {step.state === "current" && <span className="mk-ping absolute inset-0 rounded-full bg-secondary/40" />}
          </span>
          <div>
            <p className="text-sm font-semibold text-foreground">
              {step.title}
              {step.state === "current" && <span className="ml-2 rounded-full bg-secondary/15 px-2 py-0.5 text-xs font-semibold text-primary-ink">You are here</span>}
            </p>
            <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
          </div>
        </li>
      ))}
    </ol>
    <p className="mt-6 border-t pt-4 text-xs leading-relaxed text-muted-foreground">
      Bookmark this page: it is your private link for checking your status, and you can return to it any time.
      Need to change something or have a question? <Link href="/contact" className="font-medium text-primary-ink underline underline-offset-4">Contact us</Link> and mention <span className="font-medium text-foreground">{name}</span>.
    </p>
                </div>
  );
}
