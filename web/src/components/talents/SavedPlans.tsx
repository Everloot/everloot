"use client";

import { useEffect, useState } from "react";
import Link from "@/components/Link";
import { useWorkspaceOwner } from "@/components/workspace/LocalPlanSave";
import { signInPath } from "@/lib/auth/return-to";
import { ACCOUNT_MISMATCH, EXPECTED_OWNER_HEADER, validId, type AccountBuilds } from "@/lib/saved-builds";
import type { PlanRef, Side } from "@/lib/talents/compare";

// The signed-in player's saved builds of one class, to put in the comparison's boxes. Read only when asked for, as
// SaveBuild reads them: strict about whose they are, and never shown for another account than the one they came for.

interface SavedPlan extends PlanRef { key: string; name: string }
type Read = { owner: string } & ({ state: "off" | "signed-out" | "error" } | { state: "ready"; plans: SavedPlan[] });

const plansOf = (data: AccountBuilds, classSlug: string): SavedPlan[] => data.builds.filter((b) => b.classSlug === classSlug).flatMap((b) => [
  { key: b.id, name: b.name, code: b.code, order: b.order ?? null },
  ...(b.code2 ? [{ key: `${b.id}-2`, name: `${b.name}, set 2`, code: b.code2, order: b.order2 ?? null }] : []),
]);

export default function SavedPlans({ classSlug, className, onPick }: {
  classSlug: string;
  className: string;
  onPick: (side: Side, plan: PlanRef) => void;
}) {
  const [owner, recheck] = useWorkspaceOwner({ strict: true });
  const ownerKey = owner.status === "ready" ? (owner.owner.kind === "account" ? owner.owner.userId : "signed-out") : owner.status;
  const [read, setRead] = useState<Read | null>(null);

  useEffect(() => {
    // Only an account this tab knows by its id is asked for its builds.
    if (!validId(ownerKey)) return;
    let live = true;
    const settle = (next: Read) => { if (live) setRead(next); };
    (async () => {
      try {
        const response = await fetch("/api/me/builds", { cache: "no-store", headers: { [EXPECTED_OWNER_HEADER]: ownerKey } });
        if (response.status === 404) return settle({ owner: ownerKey, state: "off" });
        if (response.status === 401) return settle({ owner: ownerKey, state: "signed-out" });
        if (response.status === 409 && (await response.json().catch(() => ({}))).code === ACCOUNT_MISMATCH) {
          if (live) recheck();
          return;
        }
        if (!response.ok) throw new Error("unavailable");
        settle({ owner: ownerKey, state: "ready", plans: plansOf(await response.json() as AccountBuilds, classSlug) });
      } catch {
        settle({ owner: ownerKey, state: "error" });
      }
    })();
    return () => { live = false; };
  }, [ownerKey, classSlug, recheck]);

  const shown = read?.owner === ownerKey ? read : null;
  const state = ownerKey === "signed-out" ? "signed-out" : ownerKey === "unavailable" ? "error" : shown?.state ?? "loading";
  return (
    <div data-saved-plans className="space-y-2 text-sm text-fg-2">
      <p role="status">
        {state === "loading" && "Looking for your saved builds…"}
        {state === "off" && "Saved builds are not available right now. A share code still works here."}
        {state === "error" && "Your saved builds could not be read. Reload the page and try again, or paste a share code."}
        {state === "ready" && shown?.state === "ready" && shown.plans.length === 0 && `You have no saved ${className} builds yet. Save one in the calculator and it shows here.`}
        {state === "signed-out" && <><Link href={signInPath(`/tools/talents/${classSlug}/compare`)} className="underline decoration-edge underline-offset-4 hover:decoration-fg">Sign in</Link> to use the builds you saved.</>}
      </p>
      {shown?.state === "ready" && shown.plans.length > 0 && (
        <ul role="list" aria-label={`Your saved ${className} builds`} className="divide-y divide-line rounded-control border border-line">
          {shown.plans.map((plan) => (
            <li key={plan.key} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="min-w-0 flex-1 text-fg [overflow-wrap:anywhere]">{plan.name}</span>
              {(["a", "b"] as const).map((side) => (
                <button key={side} type="button" className="btn text-sm" aria-label={`Use ${plan.name} as plan ${side.toUpperCase()}`}
                  onClick={() => onPick(side, { code: plan.code, order: plan.order })}>Plan {side.toUpperCase()}</button>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
