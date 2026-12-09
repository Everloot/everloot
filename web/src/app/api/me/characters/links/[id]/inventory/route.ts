import { NextResponse } from "next/server";
import { fail, linkAccount, NO_STORE } from "@/lib/character-links-store";
import { changeInventoryConsent, inventoryOn } from "@/lib/character-inventory-store";
import { unavailable } from "@/lib/private-sync-store";
import { validId } from "@/lib/saved-builds";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!inventoryOn()) return fail(404, "Not found");
    const account = await linkAccount(req, false);
    if (account instanceof Response) return account;
    const { id } = await params;
    if (!validId(id)) return fail(404, "Not found");
    let body: unknown;
    try { body = await req.json(); } catch { return fail(400, "Send { granted: true or false }."); }
    const granted = (body as { granted?: unknown } | null)?.granted;
    if (typeof granted !== "boolean") return fail(400, "Send { granted: true or false }.");
    const result = await changeInventoryConsent(account, id, granted);
    if (result === "not_found") return fail(404, "Not found");
    if (result === "frozen") return fail(409, "This character is frozen.");
    return NextResponse.json({ granted }, { headers: NO_STORE });
  } catch {
    return unavailable();
  }
}
