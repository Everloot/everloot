"use client";

import Link from "@/components/Link";
import { useEffect, useState } from "react";
import { viewHref } from "./overview";

export const REMEMBERED_SLOT = "everloot.completion.character.v1";

type Remembered = { install: string; character: string };

function read(): Remembered | null {
  try {
    const v = JSON.parse(localStorage.getItem(REMEMBERED_SLOT) ?? "null") as Partial<Remembered> | null;
    return v && typeof v.install === "string" && v.install && typeof v.character === "string" ? { install: v.install, character: v.character } : null;
  } catch {
    return null;
  }
}

/**
 * Keeps one install id and character key in this browser's storage, so the overview can be opened again
 * without typing them. Nothing is sent anywhere. With nothing chosen it offers the remembered one back.
 */
export default function RememberCharacter({ install, character, view }: { install: string; character: string; view?: string }) {
  // Read after mount, so the server's markup and the first client render agree.
  const [saved, setSaved] = useState<Remembered | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => setSaved(read()), []);

  const current = install.trim() ? { install: install.trim(), character: character.trim() } : null;
  const isSaved = Boolean(current && saved && saved.install === current.install && saved.character === current.character);

  const remember = () => {
    if (!current) return;
    try {
      localStorage.setItem(REMEMBERED_SLOT, JSON.stringify(current));
      setSaved(current);
      setProblem("");
    } catch { setProblem("Could not remember this character. Check your browser storage settings."); }
  };
  const forget = () => {
    try {
      localStorage.removeItem(REMEMBERED_SLOT);
      setSaved(null);
      setProblem("");
    } catch { setProblem("Could not forget this character. Check your browser storage settings."); }
  };

  if (!current) {
    if (!saved) return null;
    return (
      <p data-remember className="flex min-h-11 flex-wrap items-center gap-x-2 text-sm text-fg-2">
        <Link href={viewHref({ ...saved, view })} className="inline-flex min-h-11 items-center text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">
          Open saved character
        </Link>
        {saved.character && <span className="font-mono text-xs text-muted">{saved.character}</span>}
      </p>
    );
  }
  return (
    <div data-remember className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg-2">
      <button type="button" onClick={isSaved ? forget : remember} className="btn text-sm">
        {isSaved ? "Forget saved character" : "Remember on this browser"}
      </button>
      <span role="status">{problem || (isSaved ? "Remembered on this browser." : "")}</span>
    </div>
  );
}
