"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Card, CopyButton, SectionHeading, Tooltip } from "@/components/ui";
import type { LegacyPerkCatalog } from "@kb/legacy-perks/catalog";
import LegacyTree from "./LegacyTree";
import type { PerkArt } from "./perk-art";
import { createPlanner, decodePlan, encodePlan, type Purchase } from "./plan";

const STORAGE_KEY = "everloot.legacy-plan";
const HASH_KEY = "legacy=";
const hashParts = (hash: string) => hash.slice(1).split("&").filter(Boolean);
const action = "btn btn-sm disabled:cursor-not-allowed disabled:border-line disabled:bg-canvas disabled:text-muted";

export default function LegacyPlanner({ catalog, art }: { catalog: LegacyPerkCatalog; art?: PerkArt }) {
  const planner = useMemo(() => createPlanner(catalog), [catalog]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");
  const [importNotes, setImportNotes] = useState<string[]>([]);
  const [manualLink, setManualLink] = useState(false);
  // Reset asks once: the first press arms it, the second clears the plan (owner decision, 2026-12-04).
  const [resetArmed, setResetArmed] = useState(false);
  // The pressed button leaves the page on each step, so focus moves on purpose: to Keep plan when armed, back to
  // Reset plan after Keep plan, and to Load saved plan (else the status line) after the reset.
  const [focusNext, setFocusNext] = useState<"keep" | "reset" | "after-reset" | null>(null);
  const resetRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const loadRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!focusNext) return;
    const target = focusNext === "keep" ? keepRef.current : focusNext === "reset" ? resetRef.current
      : loadRef.current && !loadRef.current.disabled ? loadRef.current : statusRef.current;
    target?.focus();
    setFocusNext(null);
  }, [focusNext]);
  // A plan that changes while the reset is armed (a rank edit, a load, a link) is not the one the warning named.
  useEffect(() => setResetArmed(false), [purchases]);

  const readPlan = useCallback((code: string, source: "linked" | "saved") => {
    const plan = decodePlan(code);
    if (!plan) {
      setMessage(`This ${source} Legacy plan is damaged or uses an unsupported format.`);
      return;
    }
    const result = planner.replay(plan.purchases);
    setPurchases(result.purchases);
    setImportNotes([...new Set(result.skipped)]);
    setManualLink(false);
    const loaded = `Loaded the ${source} plan`;
    const origin = plan.buildId !== catalog.build.buildId ? ` from build ${plan.buildId} using build ${catalog.build.version}` : "";
    const skipped = result.skipped.length === 1 ? "1 rank could not be restored." : `${result.skipped.length} ranks could not be restored.`;
    setMessage(`${loaded}${origin}. ${result.skipped.length ? skipped : ""}`.trim());
  }, [planner, catalog.build.buildId, catalog.build.version]);

  useEffect(() => {
    const loadLink = () => {
      const value = hashParts(window.location.hash).find((part) => part.startsWith(HASH_KEY));
      if (value) readPlan(value.slice(HASH_KEY.length), "linked");
    };
    const checkSave = () => {
      try { setSaved(window.localStorage.getItem(STORAGE_KEY) !== null); }
      catch { setSaved(false); }
    };
    loadLink();
    checkSave();
    window.addEventListener("hashchange", loadLink);
    window.addEventListener("storage", checkSave);
    return () => {
      window.removeEventListener("hashchange", loadLink);
      window.removeEventListener("storage", checkSave);
    };
  }, [readPlan]);

  const code = encodePlan(catalog.build.buildId, purchases);
  function shareURL() {
    const url = new URL(window.location.pathname, window.location.origin);
    url.hash = `${HASH_KEY}${code}`;
    return url.href;
  }

  function savePlan() {
    try {
      window.localStorage.setItem(STORAGE_KEY, code);
      setSaved(true);
      setMessage("Plan saved in this browser.");
    } catch {
      setMessage("This browser could not save the plan.");
    }
  }

  function loadPlan() {
    try {
      const savedCode = window.localStorage.getItem(STORAGE_KEY);
      if (savedCode !== null) readPlan(savedCode, "saved");
      else {
        setSaved(false);
        setMessage("There is no saved plan in this browser.");
      }
    } catch {
      setMessage("This browser could not read the saved plan.");
    }
  }

  return (
    <div className="space-y-6">
      <Card as="section" aria-labelledby="legacy-planner" padding="sm">
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h2 id="legacy-planner" className="text-h2 font-semibold text-fg">Point budget</h2>
              <span className="text-meta text-muted"><Tooltip label="Point costs, the shared cap and where spend gates count are unconfirmed game-file estimates. Rank limits and known prerequisites govern this plan.">Unconfirmed</Tooltip></span>
            </div>
            <div className="space-y-2 text-meta" aria-live="polite">
              <p className="text-fg"><span className="font-mono tabular-nums">{purchases.length}</span> {purchases.length === 1 ? "rank" : "ranks"} planned</p>
              {planner.totals(purchases).map(({ currencyId, spent, cap }) => (
                <div key={currencyId} className="space-y-1">
                  <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-fg-2">
                    <span>
                      {catalog.currencies.length > 1 && <>Currency <span className="font-mono">{currencyId}</span> · </>}
                      {spent === null ? "Estimated points spent unknown" : <><span className="font-mono">{spent}</span> estimated points spent</>}
                    </span>
                    <span>Estimated shared cap {cap === null ? "unknown" : <span className="font-mono">{cap}</span>}</span>
                  </p>
                  {spent !== null && cap !== null && (
                    <>
                      <div role="meter" aria-label="Estimated points spent (unconfirmed)" aria-valuemin={0} aria-valuemax={cap}
                        aria-valuenow={Math.min(spent, cap)} aria-valuetext={`${spent} of ${cap} estimated points spent`}
                        className="h-2 overflow-hidden rounded-full border border-line bg-canvas">
                        <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(spent / cap, 1) * 100}%` }} />
                      </div>
                      {spent > cap && <p className="text-fg"><span className="font-mono">{spent - cap}</span> over estimate</p>}
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <CopyButton className={`${action} btn-primary`} text={shareURL} label="Copy link" disabled={!purchases.length} onResult={(ok) => {
              setManualLink(!ok);
              setMessage(ok ? "Plan link copied." : "Clipboard unavailable. Select the plan link below to copy it.");
            }} />
            <button type="button" className={action} onClick={savePlan} disabled={!purchases.length}>Save on this device</button>
            <button ref={loadRef} type="button" className={action} onClick={loadPlan} disabled={!saved}>Load saved plan</button>
            {resetArmed ? (
              <>
                <button type="button" className={action} onClick={() => {
                  setPurchases([]);
                  setImportNotes([]);
                  setManualLink(false);
                  setResetArmed(false);
                  setMessage("Plan reset.");
                  setFocusNext("after-reset");
                  const url = new URL(window.location.href);
                  url.hash = hashParts(url.hash).filter((part) => !part.startsWith(HASH_KEY)).join("&");
                  window.history.replaceState(window.history.state, "", url);
                }}>Confirm reset</button>
                <button ref={keepRef} type="button" className={action} onClick={() => {
                  setResetArmed(false);
                  setMessage("Plan kept.");
                  setFocusNext("reset");
                }}>Keep plan</button>
              </>
            ) : (
              <button ref={resetRef} type="button" className={action} disabled={!purchases.length && !importNotes.length} onClick={() => {
                setResetArmed(true);
                setMessage("Reset clears every planned rank. Select Confirm reset to go on, or Keep plan.");
                setFocusNext("keep");
              }}>Reset plan</button>
            )}
          </div>
        </div>
        {manualLink && <input className="mt-3 w-full rounded-control border border-edge bg-canvas p-2 text-cell text-fg" aria-label="Plan link" value={shareURL()} readOnly onFocus={(event) => event.currentTarget.select()} />}
        <p ref={statusRef} tabIndex={-1} className="mt-2 text-meta text-fg-2 empty:hidden" role="status">{message}</p>
        {importNotes.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-4 text-meta text-fg-2">{importNotes.map((note) => <li key={note}>{note}</li>)}</ul>}
      </Card>
      <div>
        <SectionHeading id="legacy-trees" note="Select a perk to see its details. Lines connect prerequisites. Use arrow keys to move between perks, and + or - to change ranks.">Legacy trees</SectionHeading>
        <div className="grid items-start gap-4 lg:grid-cols-3">
          {catalog.trees.map((tree) => (
            <LegacyTree key={tree.id} tree={tree} art={art} planner={planner} purchases={purchases} onChange={setPurchases} />
          ))}
        </div>
      </div>
    </div>
  );
}
