"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import GameIcon from "@/components/game/GameIcon";
import { suggestUrl, type Suggestion } from "@/components/ui/SearchBar";
import { QUALITY_TEXT, qualityOf } from "@/components/ui/quality";
import { MAX_QUANTITY } from "./inventory";

const FIELD = "min-h-11 w-full min-w-0 rounded-control border border-edge bg-canvas px-3 py-2 text-base text-fg focus:border-accent";
type Status = { q: string; rows: Suggestion[] } | "loading" | "failed" | "quantity" | { added: string } | null;

/**
 * Finds an item by name and hands its ID and quantity up, one line of the list at a time. It sits inside the list's own
 * form, so it is no form itself: Enter searches here and never sends the list. `locked` is a valuation running: the
 * list is settled then, so a search still on its way must not add to it.
 */
export default function AddItem({ locked, onAdd }: { locked: boolean; onAdd: (itemId: number, quantity: number, name?: string) => void }) {
  const [text, setText] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [status, setStatus] = useState<Status>(null);
  const asking = useRef<AbortController | null>(null);
  useEffect(() => () => asking.current?.abort(), []);
  useEffect(() => {
    if (!locked) return;
    asking.current?.abort();
    setStatus(null);
  }, [locked]);

  // A search belongs to the words and quantity it was sent with: once either changes, its answer no longer applies.
  const edit = (change: () => void) => {
    asking.current?.abort();
    setStatus(null);
    change();
  };
  const add = (id: number, name?: string) => {
    const count = Number(quantity);
    onAdd(id, count, name);
    setText("");
    setQuantity("1");
    setStatus({ added: `${name ?? `Item ${id}`} × ${count.toLocaleString("en-US")}` });
  };
  async function find() {
    const q = text.trim();
    if (!q || locked) return;
    asking.current?.abort();
    const count = Number(quantity);
    if (!Number.isInteger(count) || count < 1 || count > MAX_QUANTITY) return setStatus("quantity");
    if (/^[1-9]\d{0,9}$/.test(q)) return add(Number(q));
    const ctrl = asking.current = new AbortController();
    setStatus("loading");
    try {
      const response = await fetch(suggestUrl(q, "item"), { signal: ctrl.signal });
      if (!response.ok) throw new Error("Item search failed.");
      const body = await response.json() as { results?: Suggestion[] };
      if (ctrl.signal.aborted) return;
      const rows = (body.results ?? []).filter((row) => row.type === "item" && row.id !== undefined);
      // Two items can share a name, so only a single exact match is taken without asking.
      const exact = rows.filter((row) => row.label.toLowerCase() === q.toLowerCase());
      if (exact.length === 1) add(exact[0].id!, exact[0].label);
      else setStatus({ q, rows });
    } catch {
      if (!ctrl.signal.aborted) setStatus("failed");
    }
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void find();
  };

  const found = status && typeof status === "object" && "rows" in status ? status : null;
  return (
    <div className="space-y-2" data-add-item>
      <div className="grid grid-cols-[minmax(0,1fr)_6rem] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_auto]">
        <label className="min-w-0 space-y-1 text-sm text-fg-2" htmlFor="inventory-add-name">
          <span className="block">Add an item by name</span>
          <input id="inventory-add-name" type="search" autoComplete="off" maxLength={100} placeholder="Linen Cloth" className={FIELD}
            value={text} onChange={(event) => { const { value } = event.target; edit(() => setText(value)); }} onKeyDown={onKeyDown} />
        </label>
        <label className="min-w-0 space-y-1 text-sm text-fg-2" htmlFor="inventory-add-quantity">
          <span className="block">Quantity</span>
          <input id="inventory-add-quantity" inputMode="numeric" autoComplete="off" maxLength={10} className={FIELD}
            value={quantity} onChange={(event) => { const { value } = event.target; edit(() => setQuantity(value.trim())); }} onKeyDown={onKeyDown} />
        </label>
        <button type="button" className="btn col-span-2 min-h-11 sm:col-span-1" onClick={() => void find()}>Add to the list</button>
      </div>
      <p role="status" className="text-sm text-fg-2">
        {status === "loading" && "Finding the item…"}
        {status === "failed" && "Item names could not be searched right now. An item ID still works here."}
        {status === "quantity" && "The quantity needs to be a whole number, 1 or more."}
        {status && typeof status === "object" && "added" in status && `Added ${status.added}.`}
        {found && (found.rows.length ? "Pick the item:" : `No item found for “${found.q}”.`)}
      </p>
      {found && found.rows.length > 0 && (
        <ul role="list" aria-label="Items found" className="flex flex-wrap gap-2">
          {found.rows.map((row) => (
            <li key={row.id}>
              <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-control border border-line bg-canvas px-3 text-left text-sm hover:border-edge" onClick={() => add(row.id!, row.label)}>
                {row.icon && <GameIcon src={row.icon} />}
                <span className={typeof row.quality === "number" && row.quality <= 5 ? QUALITY_TEXT[qualityOf(row.quality)] : "text-fg"}>{row.label}</span>
                {found.rows.some((other) => other !== row && other.label === row.label) && <span className="text-muted">Item {row.id}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
