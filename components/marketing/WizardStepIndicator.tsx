import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

const STEP_LABELS = ["Company", "Owner", "Business", "Plan"];

// Custom composition on top of shadcn primitives — shadcn has no built-in Stepper, per 4.5's UI
// Reference ("do NOT reach for a third-party stepper library, per the shadcn-first policy").
// Colors are a LOCKED spec, not a judgment call: completed circles use the #2E7D32 Marketing
// Site contrast-override (Module 4.1) rather than bg-secondary, since bg-secondary only achieves
// 2.78:1 contrast with white at this circle's icon-only size, failing WCAG AA — the current
// step's translucent-fill + border + text treatment has no such contrast issue since it never
// pairs white text on a solid secondary fill.
export function WizardStepIndicator({ currentStep, labels = STEP_LABELS }: { currentStep: number; labels?: readonly string[] }) {
  const STEP_LABELS_ACTIVE = labels;
  return (
    <div className="flex items-center">
      {STEP_LABELS_ACTIVE.map((label, i) => {
        const stepNumber = i + 1;
        const isCompleted = stepNumber < currentStep;
        const isCurrent = stepNumber === currentStep;

        return (
          <div key={label} className={cn("flex items-center", i < STEP_LABELS_ACTIVE.length - 1 && "flex-1")}>
            <div className="flex flex-col items-center gap-1.5">
              {/* A plain color-only transition, not a scale/bounce — this page's own spec calls
                  for restraint over flashiness (no demo framing, business-registration-grade
                  register), so the step indicator should feel settled rather than playful while
                  still avoiding an instant, slightly jarring color snap between states. */}
              <div
                className={cn(
                  "flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold transition-colors duration-300",
                  isCompleted && "bg-[#2E7D32] text-white",
                  isCurrent && "border-2 border-secondary bg-secondary/10 text-secondary",
                  !isCompleted && !isCurrent && "bg-muted text-muted-foreground"
                )}
              >
                {isCompleted ? <Check className="size-4" /> : stepNumber}
              </div>
              <span className="hidden text-xs text-muted-foreground sm:block">{label}</span>
            </div>
            {i < STEP_LABELS_ACTIVE.length - 1 && (
              <div
                className={cn(
                  "mx-2 h-px flex-1 transition-colors duration-300",
                  isCompleted ? "bg-secondary" : "bg-border"
                )}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
