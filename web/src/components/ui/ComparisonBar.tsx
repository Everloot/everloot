/** A zero-based visual comparison of visible values in one board. The printed value is the accessible equivalent. */
export default function ComparisonBar({ value, highest, fill = "bg-accent" }: {
  value: number | null;
  highest: number;
  fill?: string;
}) {
  if (value === null || !Number.isFinite(value) || value <= 0 || !Number.isFinite(highest) || highest <= 0) return null;
  return <span aria-hidden="true" className="block h-1 w-full overflow-hidden rounded-full bg-edge">
    <span data-comparison-bar className={`block h-full rounded-full ${fill}`} style={{ width: `${Math.min(100, value / highest * 100)}%` }} />
  </span>;
}
