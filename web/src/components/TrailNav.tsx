import Link from "@/components/Link";
import type { Crumb } from "@/lib/jsonld";

/**
 * The visible trail above a database page's title: each page above this one as a link, then, on a list, the list
 * itself as plain text (`current`). Search engines read the same path from the BreadcrumbList JSON-LD, not from here.
 */
export default function TrailNav({ links, current }: { links: readonly Crumb[]; current?: string }) {
  return (
    <nav aria-label="Database breadcrumb" className="basis-full">
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-muted">
        {links.map((crumb, i) => (
          <li key={crumb.path} className="flex items-center gap-2">
            {i > 0 && <span aria-hidden="true">/</span>}
            <Link href={crumb.path} className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">{crumb.name}</Link>
          </li>
        ))}
        {current && <li className="flex items-center gap-2"><span aria-hidden="true">/</span><span aria-current="page">{current}</span></li>}
      </ol>
    </nav>
  );
}
