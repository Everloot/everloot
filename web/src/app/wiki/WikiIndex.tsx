"use client";

import { Card, Input, SectionHeading } from "@/components/ui";
import { useState } from "react";

export interface WikiGroup { type: string; label: string; pages: { slug: string; title: string; summary: string }[] }

/**
 * The hub's pages by type, with a box that narrows them by title as you type. Without JavaScript every
 * page is listed and the box does nothing.
 */
export default function WikiIndex({ groups }: { groups: WikiGroup[] }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = groups
    .map((g) => ({ ...g, pages: q ? g.pages.filter((p) => p.title.toLowerCase().includes(q)) : g.pages }))
    .filter((g) => g.pages.length > 0);
  return (
    <div className="space-y-8">
      <div role="search" className="max-w-xl">
        <label htmlFor="wiki-q" className="sr-only">Find a guide by title</label>
        <Input
          id="wiki-q"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          maxLength={80}
          placeholder="Find a guide by title"
          className="min-h-11 w-full rounded-control border border-edge bg-canvas px-3 text-fg placeholder:text-muted"
        />
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-muted" aria-live="polite">No page title matches “{query.trim()}”.</p>
      ) : (
        shown.map((g) => (
          <section key={g.type} aria-labelledby={`type-${g.type}`}>
            <SectionHeading id={`type-${g.type}`}>{g.label}</SectionHeading>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {g.pages.map((p) => (
                <li key={p.slug}>
                  <Card href={`/wiki/${p.slug}`} padding="sm" className="h-full">
                    <h3 className="font-semibold text-fg">{p.title}</h3>
                    <p className="mt-1 text-cell text-fg-2">{p.summary}</p>
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
