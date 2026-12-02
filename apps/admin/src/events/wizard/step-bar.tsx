/**
 * The wizard's slim step bar (D5): numbered steps in one row on a hairline, the current step
 * underlined in ink, a tick on finished steps. Steps reached can be revisited; steps not reached
 * yet are plain text. On a phone the steps that are not current close to their number.
 * Local to the wizard: the kit's Stepper keeps its own look for other screens.
 */
import { cn } from "@synan/ui/components";
import { GUTTER_X } from "../../kit";
import { STEP_LABEL, WIZARD_STEPS } from "./shared";
import type { WizardStep } from "@synan/mock/command";

function Tick() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="inline size-3 text-success">
      <path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

export function StepBar({ current, reached, onStep }: { current: WizardStep; reached: number; onStep?: (step: WizardStep) => void }) {
  const currentIndex = WIZARD_STEPS.indexOf(current);
  return (
    <nav aria-label="Event setup steps" className={GUTTER_X}>
      <ol className="flex gap-x-4 shadow-[inset_0_-1px_0_var(--rule)] sm:gap-x-7">
        {WIZARD_STEPS.map((step, index) => {
          const isCurrent = index === currentIndex;
          const done = !isCurrent && (index < currentIndex || index < reached);
          const reachable = !isCurrent && index <= reached && onStep;
          const cell = cn(
            "flex h-11 min-w-6 items-center gap-2 text-13 whitespace-nowrap",
            isCurrent ? "font-medium text-foreground shadow-[inset_0_-2px_0_var(--color-foreground)]" : done ? "text-foreground" : "text-muted-foreground",
          );
          const body = (
            <>
              <span className="flex items-center gap-1 font-mono text-12 tabular-nums">
                {index + 1}
                {done ? <Tick /> : null}
              </span>
              {/* On a phone only the current step shows its name; the others keep it for screen readers. */}
              <span className={isCurrent ? undefined : "sr-only sm:not-sr-only"}>{STEP_LABEL[step]}</span>
              {done ? <span className="sr-only">, done</span> : null}
              {!isCurrent && index > reached ? <span className="sr-only">, not reached yet</span> : null}
            </>
          );
          return (
            <li key={step} className="min-w-0">
              {reachable ? (
                <button
                  type="button"
                  onClick={() => onStep(step)}
                  className={cn(cell, "hover:underline hover:decoration-foreground/40 hover:underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring")}
                >
                  {body}
                </button>
              ) : (
                <span aria-current={isCurrent ? "step" : undefined} className={cell}>
                  {body}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
