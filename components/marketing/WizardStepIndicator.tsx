import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

const STEP_LABELS = ["Company", "Owner", "Business", "Plan"];

// Custom composition on top of shadcn primitives — shadcn has no built-in Stepper, per 4.5's UI
// Reference ("do NOT reach for a third-party stepper library, per the shadcn-first policy").
// Colors follow a contrast spec, not a judgment call: completed circles use the --brand-action token (#2E7D32, the Marketing
// Site contrast-override from Module 4.1, now routed through the theme token instead of a hardcoded hex) rather than bg-secondary, since bg-secondary only achieves
// 2.78:1 contrast with white at this circle's icon-only size, failing WCAG AA — the current
// step's translucent-fill + border + text treatment has no such contrast issue since it never
// pairs white text on a solid secondary fill.
export function WizardStepIndicator({ currentStep, labels = STEP_LABELS }: { currentStep: number; labels?: readonly string[] }) {
  const STEP_LABELS_ACTIVE = labels;
  const step = Number.isFinite(currentStep) ? currentStep : 1;
  const total = STEP_LABELS_ACTIVE.length;
  const currentLabel = STEP_LABELS_ACTIVE[step - 1];
  return (
    <>
    <p className="mb-3 text-center text-sm font-medium text-muted-foreground sm:hidden">
      Step {step} of {total}{currentLabel ? ` · ${currentLabel}` : ""}
    </p>
    <ol aria-label="Application progress" className="flex items-start">
      {STEP_LABELS_ACTIVE.map((label, i) => {
        const stepNumber = i + 1;
        const isCompleted = stepNumber < step;
        const isCurrent = stepNumber === step;

        return (
          <li key={label} aria-current={isCurrent ? "step" : undefined} className={cn("flex items-start", i < STEP_LABELS_ACTIVE.length - 1 && "flex-1")}>
            <div className="flex flex-col items-center gap-1.5">
              {/* A plain color-only transition, not a scale/bounce — this page's own spec calls
                  for restraint over flashiness (no demo framing, business-registration-grade
                  register), so the step indicator should feel settled rather than playful while
                  still avoiding an instant, slightly jarring color snap between states. */}
              <div
                className={cn(
                  "flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold transition-colors duration-300",
                  isCompleted && "bg-brand-action text-white",
                  isCurrent && "border-2 border-secondary bg-secondary/10 text-primary-ink",
                  !isCompleted && !isCurrent && "bg-muted text-muted-foreground"
                )}
              >
                {isCompleted ? <Check className="size-4" aria-hidden="true" /> : stepNumber}
              </div>
              <span className="sr-only">{isCompleted ? `${label}, completed` : isCurrent ? `${label}, current step` : label}</span>
              <span aria-hidden="true" className="hidden text-xs text-muted-foreground sm:block">{label}</span>
            </div>
            {i < STEP_LABELS_ACTIVE.length - 1 && (
              <div
                aria-hidden="true"
                className={cn(
                  "mx-2 mt-4 h-0.5 flex-1 rounded-full transition-colors duration-300",
                  isCompleted ? "bg-secondary" : "bg-border"
                )}
              />
            )}
          </li>
        );
      })}
    </ol>
    </>
  );
}
