import type { ReactNode } from "react";

export interface SegmentedOption<T> {
  value: T;
  label: ReactNode;
  /** Shown but not choosable; it stays in the tab order and says why through its label. */
  disabled?: boolean;
}

/** The frame and the parts of joined buttons, shared with a set whose choices are links. Wider than the screen, it scrolls. */
export const SEGMENTS = "max-w-full overflow-x-auto rounded-control border border-edge bg-panel";
/** On: the accent tint and a 2 px accent line under the choice. The frame clips, so the focus ring sits inside. */
export const segment = (on: boolean) =>
  `inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap px-3 text-sm border-b-2 border-l border-l-edge first:border-l-0 font-medium transition-colors focus-visible:-outline-offset-2 sm:min-h-[30px] sm:text-control ${on ? "border-b-accent bg-accent/[0.14] text-fg" : "border-b-transparent text-fg-2 hover:text-fg"}`;

/**
 * A small set of choices that switch a view in place: talent set 1 or 2, raid size, which tree a
 * phone shows. Toggle buttons (aria-pressed) in one frame. Not Tabs: Tabs keep their state in the URL
 * hash, which these tools use for their share links.
 */
export default function Segmented<T extends string | number>({ label, options, value, onChange, stretch = false }: {
  label: string;
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Fill the row, each option an equal share (a phone's tree switch). */
  stretch?: boolean;
}) {
  return (
    <div role="group" aria-label={label} data-segmented className={`${stretch ? "flex w-full" : "inline-flex"} ${SEGMENTS}`}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={on}
            aria-disabled={!!o.disabled}
            onClick={() => { if (!o.disabled) onChange(o.value); }}
            className={`${segment(on)} aria-disabled:cursor-not-allowed aria-disabled:opacity-50 ${stretch ? "min-w-0 flex-1" : "shrink-0"}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
