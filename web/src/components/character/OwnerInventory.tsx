import { Card, SectionHeading } from "@/components/ui";
import { inventoryOn, loadOwnerInventory } from "@/lib/character-inventory-store";
import { getUser } from "@/lib/supabase/server";
import { InventoryConsent } from "./InventoryConsent";
import { utcDay } from "@/lib/time";

export async function OwnerInventory({ linkId }: { linkId: string }) {
  if (!inventoryOn()) return null;
  const owner = await getUser();
  if (!owner) return null;
  try {
    const inventory = await loadOwnerInventory(owner.id, linkId);
    if (!inventory) return null;
    return (
      <section aria-labelledby="owner-stock" className="space-y-3">
        <SectionHeading id="owner-stock">Private bags and bank</SectionHeading>
        <Card className="space-y-3">
          <p className="text-sm text-fg-2">
            Share item IDs and quantities from the addon’s local inventory snapshots. Only your account
            and plugins you authorize to read your characters can see the data. Desktop needs a key with
            “Sync my linked characters.” Open your bank after enabling sync to capture it.
          </p>
          <InventoryConsent linkId={linkId} granted={inventory.grantedAt !== null} />
          {inventory.grantedAt && (["bags", "bank"] as const).map((location) => {
            const capture = inventory.locations.find((snapshot) => snapshot.location === location);
            const label = location === "bags" ? "Bags" : "Bank";
            if (!capture) return <p key={location} className="text-sm text-fg-2">{label} has no synced capture.</p>;
            return (
              <details key={location} className="space-y-2 text-sm">
                <summary className="cursor-pointer">
                  {label} · {capture.items.length} item types · Captured <time dateTime={capture.capturedAt}>{utcDay(capture.capturedAt)}</time> by the addon
                </summary>
                {capture.items.length === 0 ? <p>Observed empty.</p> : (
                  <ul className="max-h-64 space-y-1 overflow-auto">
                    {capture.items.map(({ itemId, count }) => <li key={itemId}>Item {itemId} · {count.toLocaleString("en-US")}</li>)}
                  </ul>
                )}
              </details>
            );
          })}
        </Card>
      </section>
    );
  } catch {
    return <p role="status" className="text-sm text-fg-2">Private inventory is unavailable right now.</p>;
  }
}
