import Link from "./PendingLink";
import Icon from "./Icon";

export interface LinkMenuGroup {
  /** Names the group above its links; leave out for a single plain list. */
  title?: string;
  links: { label: string; href: string }[];
}

/**
 * A long row of page links as one closed menu, for a phone: the button names the open page, and opening it shows
 * every link at once, wrapped, where a sideways strip would hide most of them. Native <details>, so it opens without
 * JavaScript. Pair it with the wide layout: this one `lg:hidden`, the other `hidden lg:block`.
 */
export default function LinkMenu({ label, name, groups, current, className = "" }: {
  /** The navigation's name for screen readers. */
  label: string;
  /** What the links choose, before the open page's name: "Ranking". */
  name: string;
  groups: LinkMenuGroup[];
  current?: string;
  className?: string;
}) {
  const open = groups.flatMap((g) => g.links).find((l) => l.href === current);
  return (
    <nav aria-label={label} data-link-menu className={`min-w-0 ${className}`}>
      {/* Keyed by the open page, so following a link closes the menu. */}
      <details key={current} className="group rounded-control border border-edge">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-control text-fg-2 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 [overflow-wrap:anywhere]">{open ? <>{name}: <span className="font-medium text-fg">{open.label}</span></> : `Choose: ${name.toLowerCase()}`}</span>
          <Icon name="chevron" className="shrink-0 transition-transform group-open:rotate-180" />
        </summary>
        <div className="space-y-3 border-t border-line p-2">
          {groups.map((g, i) => (
            <div key={g.title ?? i}>
              {g.title && <p className="px-2 pb-1 text-th text-muted">{g.title}</p>}
              <ul className="grid grid-cols-2 gap-x-2 sm:grid-cols-3">
                {g.links.map((l) => {
                  const on = l.href === current;
                  return (
                    <li key={l.href} className="min-w-0">
                      <Link
                        href={l.href}
                        aria-current={on ? "page" : undefined}
                        className={`flex min-h-11 items-center rounded-control px-2 py-1 text-control [overflow-wrap:anywhere] ${on ? "bg-panel font-medium text-fg" : "text-fg-2 hover:text-fg"}`}
                      >
                        {l.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </details>
    </nav>
  );
}
