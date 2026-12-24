import { Check, type LucideIcon } from "lucide-react";

/** Shows only recorded milestones. Callers decide the current step from server data. */
export function ProgressSteps({
  steps,
  current,
  label,
  icons,
  notes,
}: {
  steps: string[];
  current: number;
  label: string;
  /** One icon per step, in place of its number. */
  icons?: LucideIcon[];
  /** Recorded time or amount per step; undefined leaves the step without a note. */
  notes?: (string | undefined)[];
}) {
  return (
    <ol className={"ui-progress-steps" + (icons ? " has-icons" : "")} aria-label={label}>
      {steps.map((step, index) => {
        const Icon = icons?.[index];
        return <li
          key={step}
          className={
            index < current
              ? "is-complete"
              : index === current
                ? "is-current"
                : ""
          }
          aria-current={index === current ? "step" : undefined}
        >
          <span aria-hidden="true">
            {Icon ? <Icon size={24} strokeWidth={1.6} /> : index < current ? <Check size={15} /> : index + 1}
          </span>
          <strong>{step}</strong>
          {notes?.[index] && <small>{notes[index]}</small>}
        </li>;
      })}
    </ol>
  );
}
