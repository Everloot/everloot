"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function InventoryConsent({ linkId, granted }: { linkId: string; granted: boolean }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  async function change() {
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch(`/api/me/characters/links/${linkId}/inventory`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ granted: !granted }),
      });
      if (!response.ok) throw new Error("Inventory consent did not change.");
      setMessage(granted ? "Website inventory deleted." : "Sync enabled. Capture your inventory and reload the game with Desktop running.");
      router.refresh();
    } catch {
      setMessage("Inventory consent could not be changed. Try again.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="space-y-2">
      <button type="button" onClick={() => void change()} disabled={saving}
        className="rounded-md border border-edge px-3 py-2 text-sm font-medium text-fg hover:border-fg focus-visible:outline-2 disabled:opacity-60">
        {granted ? "Stop sync and delete website inventory" : "Enable private bag and bank sync"}
      </button>
      <p role="status" className="text-sm text-fg-2">{message}</p>
    </div>
  );
}
