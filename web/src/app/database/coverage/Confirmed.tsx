import ComparisonBar from "@/components/ui/ComparisonBar";

/** How far a set of facts has come: the confirmed ones of `total` in words, with the bar that shows their share. */
export default function Confirmed({ confirmed, total, noun }: { confirmed: number; total: number; noun: string }) {
  return <span className="block min-w-40 max-w-64">
    <span className="tabular-nums">{confirmed.toLocaleString("en-US")} of {total.toLocaleString("en-US")} {noun}</span>
    <span className="mt-1 block"><ComparisonBar value={confirmed} highest={total} /></span>
  </span>;
}
