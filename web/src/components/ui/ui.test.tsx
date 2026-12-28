import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));

import AgreementMeter, { agreementLabel, clampAgreement } from "./AgreementMeter";
import Badge from "./Badge";
import Card from "./Card";
import Container from "./Container";
import DataTable, { filledColumns, type Column, type SparseColumn } from "./DataTable";
import EmptyState, { installsNeeded } from "./EmptyState";
import { Entry } from "./EntryList";
import Facts from "./Facts";
import Pager, { pageWindow } from "./Pager";
import { phoneFacts } from "./phone-facts";
import PageHeader from "./PageHeader";
import Prose from "./Prose";
import ReadingLayout, { RailFacts } from "./ReadingLayout";
import SectionHeading from "./SectionHeading";
import TooltipFrame from "./TooltipFrame";
import { qualityOf, QUALITY_TEXT } from "./quality";

const render = (node: ReactNode) => renderToStaticMarkup(<>{node}</>);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

describe("Prose", () => {
  test("inline code may break anywhere, so a long path never widens the page; code blocks keep their lines", () => {
    const html = renderToStaticMarkup(<Prose><p>At <code>/characters/&lt;ruleset&gt;/&lt;realm&gt;/&lt;name&gt;</code>.</p></Prose>);
    expect(html).toContain("[&amp;_:not(pre)&gt;code]:[overflow-wrap:anywhere]");
  });
});

describe("Container", () => {
  test("has two widths, wide by default", () => {
    expect(render(<Container>x</Container>)).toContain("max-w-wide");
    expect(render(<Container width="reading">x</Container>)).toContain("max-w-reading");
  });
});

describe("ReadingLayout", () => {
  const items = [{ id: "a", label: "First" }, { id: "b", label: "Second" }];

  test("is a plain reading column without a rail when it has no meta and no contents", () => {
    const html = render(<ReadingLayout>x</ReadingLayout>);
    expect(html).toContain("max-w-reading");
    expect(html).not.toContain("<aside");
  });

  test("puts the meta and a contents list of anchors in the rail", () => {
    const html = render(<ReadingLayout items={items} meta={<RailFacts items={[{ label: "Published", value: "today" }]} />}>body</ReadingLayout>);
    expect(html).toContain("data-reading-layout");
    expect(html).toContain('href="#a"');
    expect(html).toContain('href="#b"');
    expect(text(html)).toContain("Published today");
    // The text comes first, so a phone opens on the title and a screen reader reaches the h1 before the rail.
    expect(html.indexOf("body")).toBeLessThan(html.indexOf("<aside"));
  });
});

describe("PageHeader", () => {
  const trail = [{ name: "Home", path: "/" }, { name: "Database", path: "/database" }, { name: "Linen Cloth", path: "/database/items/2589" }];

  test("draws one h1, the lede, meta and actions", () => {
    const html = render(<PageHeader title="Linen Cloth" lede="A trade good." meta={<span>Item 2589</span>} actions={<a href="/x">Copy link</a>} />);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(text(html)).toContain("Linen Cloth A trade good. Item 2589 Copy link");
  });

  test("one compact title size on every page", () => {
    const html = render(<PageHeader title="T" />);
    expect(html).toMatch(/<h1 class="[^"]*text-title-sm[^"]*sm:text-title(?:\s|")/);
  });

  test("nothing above the title: no eyebrow and no visible breadcrumb", () => {
    // A route the layout knows, so the header emits no JSON-LD and all of its text is visible text.
    const html = render(<PageHeader title="Talent calculator" trail={[{ name: "Home", path: "/" }, { name: "Talent calculator", path: "/tools/talents" }]} />);
    expect(html).not.toContain("BreadcrumbList");
    expect(html).not.toContain('aria-label="Breadcrumb"');
    expect(text(html)).toBe("Talent calculator");
  });

  test("an entity page's trail is not drawn but still gets its BreadcrumbList", () => {
    const html = render(<PageHeader title="Linen Cloth" trail={trail} />);
    expect(html).not.toContain('aria-label="Breadcrumb"');
    expect(html).toContain("BreadcrumbList");
    expect(html).toContain('"name":"Database"');
  });

  test("a route the layout already knows does not get a second BreadcrumbList", () => {
    const html = render(<PageHeader title="Census" trail={[{ name: "Home", path: "/" }, { name: "Census", path: "/census" }]} />);
    expect(html).not.toContain("BreadcrumbList");
  });

  test("colours the title by quality", () => {
    expect(render(<PageHeader title="Truesilver Champion" quality="rare" />)).toMatch(/<h1 class="[^"]*text-q-rare/);
  });
});

describe("SectionHeading", () => {
  test("one style, h2 by default, h3 on request", () => {
    const h2 = render(<SectionHeading>Used in</SectionHeading>);
    const h3 = render(<SectionHeading as="h3">Used in</SectionHeading>);
    expect(h2).toMatch(/<h2 class="scroll-mt-24 text-xl font-semibold tracking-tight text-fg">Used in<\/h2>/);
    expect(h3).toMatch(/<h3 class="scroll-mt-24 text-xl font-semibold tracking-tight text-fg">Used in<\/h3>/);
  });

  test("size data is the data-section step of a database or entity page, 8 px over its content", () => {
    const html = render(<SectionHeading size="data" id="lore" note="From the archive">Lore</SectionHeading>);
    expect(html).toMatch(/^<div class="mb-2">/);
    expect(html).toMatch(/<h2 id="lore" class="scroll-mt-24 text-h2-sm font-semibold text-fg sm:text-h2">Lore<\/h2>/);
    expect(html).not.toContain("text-xl");
    expect(html).toMatch(/<p class="mt-1 text-meta text-muted">From the archive<\/p>/);
  });
});

describe("Page header spacing", () => {
  test("the title never takes a stack's gap from an invisible script or style before it", () => {
    // Tailwind 3's space-y-* puts a top margin on every child after the first, and a page's JSON-LD <script> or
    // icon <style> counts as one, which pushed /players' title 24 px lower than every other page's.
    const css = readFileSync(fileURLToPath(new URL("../../app/globals.css", import.meta.url)), "utf8");
    expect(css).toMatch(/#main-content \[data-page-header\] \{\s*margin-top: 0;\s*\}/);
  });
});

describe("Entry", () => {
  test("the meta line is sans with tabular figures: it holds words as well as dates", () => {
    const html = render(<Entry title="Questie" meta="Lua · MIT · 2026-11-10" />);
    expect(html).toMatch(/<p class="text-xs tabular-nums text-muted">Lua · MIT · 2026-11-10<\/p>/);
    expect(html).not.toContain("font-mono");
  });
});

describe("Card", () => {
  test("one radius, panel fill, hairline edge", () => {
    const html = render(<Card>x</Card>);
    expect(html).toContain("rounded-card");
    expect(html).toContain("border-line");
    expect(html).toContain("bg-panel");
  });

  test("an unconfirmed card has the dashed edge", () => {
    expect(render(<Card unconfirmed>x</Card>)).toContain("border-dashed");
  });

  test("a link card is one link", () => {
    const html = render(<Card href="/tools/talents">Talents</Card>);
    expect(html).toMatch(/^<a href="\/tools\/talents"/);
  });
});

describe("Badge", () => {
  test("the files badge is a quiet hollow diamond, not a pill or a dotted ring: a tooltip and a screen-reader label", () => {
    const html = render(<Badge tone="files" />);
    expect(html).toContain("rotate-45");
    expect(html).not.toContain("border-dashed");
    expect(html).not.toContain("rounded-full");
    expect(html).not.toContain("rounded-full border px-2.5");
    expect(html).toContain('title="From the game files, not yet confirmed by players"');
    expect(html).toMatch(/<span class="sr-only">unconfirmed<\/span>/);
  });

  test("a quality badge is in its quality colour", () => {
    const html = render(<Badge tone="quality" quality="epic" />);
    expect(html).toContain("text-q-epic");
    expect(text(html)).toBe("Epic");
  });

  test("badge words are sans with tabular figures: mono is for numbers, ids, builds and dates on their own", () => {
    for (const html of [render(<Badge tone="neutral">Build 71091</Badge>), render(<Badge tone="confirmed" />), render(<Badge tone="quality" quality="rare" />), render(<Badge tone="blizzard" />)]) {
      expect(html).not.toContain("font-mono");
      expect(html).toContain("font-medium tabular-nums");
    }
  });

  test("the blizzard badge marks Blizzard staff in the blue-post colour", () => {
    const html = render(<Badge tone="blizzard" />);
    expect(html).toContain("border-blue-post text-blue-post");
    expect(text(html)).toBe("Blizzard");
  });
});

describe("AgreementMeter", () => {
  test.each([0, 1, 2, 3])("%i of 3 has an accessible label and that many filled diamonds", (n) => {
    const html = render(<AgreementMeter count={n} />);
    expect(html).toContain(`role="img" aria-label="${n} of 3 installs agree"`);
    expect(html.match(/bg-accent/g)?.length ?? 0).toBe(n);
  });

  test("clamps what it cannot draw", () => {
    expect(clampAgreement(-1)).toBe(0);
    expect(clampAgreement(7)).toBe(3);
    expect(clampAgreement(2.6)).toBe(2);
    expect(clampAgreement(Number.NaN)).toBe(0);
    expect(agreementLabel(9)).toBe("3 of 3 installs agree");
  });
});

describe("EmptyState", () => {
  test("the meter at 0, one sentence and Get the addon", () => {
    const html = render(<EmptyState message="Nobody has looted this in Forever yet." />);
    expect(html).toContain('aria-label="0 of 3 installs agree"');
    expect(text(html)).toBe("Nobody has looted this in Forever yet. Get the addon");
    expect(html).toContain('href="/addon"');
    // An outline pill: the header's Get the addon, or the page's own form, is the one filled button in view.
    expect(html).toContain('class="btn shrink-0"');
    expect(html).not.toContain("btn-primary");
  });

  test("fills its action only when asked, for a page where it is the one thing to do", () => {
    expect(render(<EmptyState message="No uploads this week." primary />)).toContain("btn shrink-0 btn-primary");
  });

  test("the line every empty player-data tab ends on says how many installs it takes, and counts what has reported", () => {
    expect(installsNeeded()).toBe("It shows once 3 installs report it.");
    expect(installsNeeded(1)).toBe("1 of 3 installs reported; it shows once 3 do.");
    expect(installsNeeded(9)).toBe("3 of 3 installs reported; it shows once 3 do.");
    const html = render(<EmptyState message={`Nobody has looted this in Forever yet. ${installsNeeded()}`} />);
    expect(text(html)).toBe("Nobody has looted this in Forever yet. It shows once 3 installs report it. Get the addon");
  });

  test("takes a better action when the page has one", () => {
    const html = render(<EmptyState message="No uploads this week." action={{ href: "/upload", label: "Upload a save file" }} />);
    expect(html).toContain('href="/upload"');
    expect(html).not.toContain('href="/addon"');
  });
});

describe("TooltipFrame", () => {
  test("dark frame, name in its quality colour, foot line", () => {
    const html = render(<TooltipFrame name="Linen Cloth" quality="common" foot="Build 1.60.1.70450 · unconfirmed"><p>Trade Goods</p></TooltipFrame>);
    expect(html).toContain("bg-tooltip");
    expect(html).toContain("border-tooltip-border");
    expect(html).toContain("text-q-common");
    expect(text(html)).toBe("Linen Cloth Trade Goods Build 1.60.1.70450 · unconfirmed");
  });
});

describe("DataTable", () => {
  type Row = { id: number; name: string; quality: number; count: number };
  const rows: Row[] = [{ id: 2589, name: "Linen Cloth", quality: 1, count: 12 }, { id: 7960, name: "Truesilver Champion", quality: 3, count: 0 }];
  const columns: Column<Row>[] = [
    { key: "name", header: "Item", cell: (r) => <span className={QUALITY_TEXT[qualityOf(r.quality)]}>{r.name}</span>, sortable: true },
    { key: "count", header: "Seen", numeric: true, cell: (r) => r.count, sortable: true },
  ];

  test("headers, rows, quality-coloured names and tabular numbers", () => {
    const html = render(<DataTable caption="Items" columns={columns} rows={rows} rowKey={(r) => String(r.id)} />);
    expect(html).toContain('<caption class="sr-only">Items</caption>');
    expect(html.match(/<th scope="col"/g)).toHaveLength(2);
    expect(html).toContain('class="text-q-rare">Truesilver Champion');
    expect(html).toMatch(/<td class="[^"]*text-right font-mono tabular-nums[^"]*">12<\/td>/);
  });

  test("the framed table's headers and cells are the dense table's steps: sans 32 px headers, 14 px cells", () => {
    const html = render(<DataTable caption="Items" columns={columns} rows={rows} rowKey={(r) => String(r.id)} />);
    expect(html.match(/<th scope="col"[^>]*class="[^"]*\bh-th\b[^"]*\btext-th\b/g)).toHaveLength(2);
    expect(html).not.toMatch(/<th [^>]*font-mono/);
    expect(html).toContain('<table class="w-full border-collapse text-cell">');
  });

  test("a wide table scrolls inside its frame, and the frame can be scrolled from the keyboard", () => {
    const html = render(<DataTable caption="Items" columns={columns} rows={rows} rowKey={(r) => String(r.id)} />);
    expect(html).toMatch(/role="region" aria-label="Items" tabindex="0" class="[^"]*overflow-x-auto/);
    expect(html).toMatch(/^<div data-table="true" class="[^"]*min-w-0 overflow-hidden/);
  });

  test("sorting is ready: aria-sort on the sorted column, headers link to the other direction", () => {
    const html = render(
      <DataTable caption="Items" columns={columns} rows={rows} rowKey={(r) => String(r.id)} sort={{ key: "count", direction: "desc" }} sortHref={(key, dir) => `?sort=${key}&dir=${dir}`} />,
    );
    expect(html).toContain('aria-sort="descending"');
    expect(html).toContain('href="?sort=count&amp;dir=asc"');
    expect(html).toContain('href="?sort=name&amp;dir=desc"');
  });

  test("dense: no card frame, sans 32 px headers that stick under the site header, 36 px rows, sort arrows and aria-sort", () => {
    const html = render(
      <DataTable dense caption="Items" columns={columns} rows={rows} rowKey={(r) => String(r.id)} sort={{ key: "name", direction: "asc" }} sortHref={(key, dir) => `?sort=${dir === "desc" ? "-" : ""}${key}`} />,
    );
    expect(html).not.toContain("rounded-card");
    expect(html).toMatch(/<th scope="col" aria-sort="ascending" class="[^"]*h-th lg:sticky lg:top-header[^"]*text-th/);
    // Not sticky below 1024 px, where a sideways-scrolling table would push its header down onto the rows.
    expect(html).not.toMatch(/[\s"]sticky[\s"]/);
    expect(html).not.toMatch(/sm:sticky/);
    expect(html).not.toContain("font-mono text-xs");
    // The 36 px row (`sm:h-row`) and the cell padding come from the one .dt-td class (globals.css).
    expect(html).toMatch(/<td class="dt-td[\s"]/);
    expect(html).toContain("▲");
    // The sorted column turns around; an unsorted text column starts A to Z, a number column high to low.
    expect(html).toContain('href="?sort=-name"');
    expect(html).toContain('href="?sort=-count"');
  });

  test("every sortable header says it can sort: aria-sort none on the unsorted ones, both table styles", () => {
    const columns2 = [...columns, { key: "plain", header: "Plain", cell: () => "x" }];
    for (const dense of [false, true]) {
      const html = render(
        <DataTable dense={dense} caption="Items" columns={columns2} rows={rows} rowKey={(r) => String(r.id)} sort={{ key: "name", direction: "asc" }} sortHref={(key) => `?sort=${key}`} />,
      );
      expect(html.match(/aria-sort="ascending"/g)).toHaveLength(1);
      expect(html.match(/aria-sort="none"/g)).toHaveLength(1);
      // A column that cannot sort carries no aria-sort; nor does a table without sort links.
      expect(html).toMatch(/<th scope="col" class="[^"]*">(?:<[^>]*>)*Plain/);
      expect(render(<DataTable dense={dense} caption="Items" columns={columns2} rows={rows} rowKey={(r) => String(r.id)} />)).not.toContain("aria-sort");
    }
  });

  test("dense with a phone line: only the first column shows below 640 px, the rest folds into its second line", () => {
    const html = render(<DataTable dense caption="Items" columns={columns} rows={rows} rowKey={(r) => String(r.id)} meta={(r) => `Seen ${r.count}`} />);
    expect(html.match(/<th [^>]*hidden sm:table-cell/g)).toHaveLength(1);
    expect(html.match(/<td class="dt-td dt-num dt-fold"/g)).toHaveLength(rows.length);
    expect(html).toContain('<div class="dt-meta">Seen 12</div>');
    // The columns that show from 640 px can still be wider than a tablet: the table scrolls inside itself below 1024 px.
    expect(html).toMatch(/role="region" aria-label="Items" tabindex="0" class="[^"]*overflow-x-auto lg:overflow-visible/);
  });

  test("the card table folds the same way with a phone line, and stays as it was without one", () => {
    const table = (meta?: (r: Row) => ReactNode) => render(<DataTable caption="Items" columns={columns} rows={rows} rowKey={(r) => String(r.id)} meta={meta} />);
    const folded = table(phoneFacts(columns));
    expect(folded.match(/<t[hd] [^>]*hidden sm:table-cell/g)).toHaveLength(1 + rows.length);
    expect(folded.match(/<dt class="inline">Seen<\/dt> <dd class="[^"]*">12<\/dd>/g)).toHaveLength(1);
    expect(folded).not.toContain('<dt class="inline">Item</dt>');
    expect(table()).not.toMatch(/sm:table-cell|dt-meta/);
    expect(table(phoneFacts(columns, ["count"]))).not.toContain("<dt");
  });

  test("a folded row's name wraps on a phone, even in a column kept on one line from 640 px, in both tables", () => {
    const [name, ...rest] = columns;
    for (const dense of [false, true]) {
      const html = render(<DataTable dense={dense} caption="Items" columns={[{ ...name, nowrap: true }, ...rest]} rows={rows} rowKey={(r) => String(r.id)} meta={phoneFacts(columns)} />);
      expect(html).toMatch(/<td class="[^"]*(?:whitespace|dt)-nowrap[^"]*"><span[^>]*>[^<]+<\/span><div class="dt-meta">/);
    }
    const css = readFileSync(fileURLToPath(new URL("../../app/globals.css", import.meta.url)), "utf8");
    expect(css).toMatch(/\ntd:has\(> \.dt-meta\) \{\s*@apply max-sm:whitespace-normal max-sm:\[overflow-wrap:anywhere\];/);
  });

  test("one line above the rows says what the hollow diamond means, only when a row carries it", () => {
    for (const dense of [false, true]) {
      const table = (fromFiles?: (row: (typeof rows)[number]) => boolean, shown = rows) =>
        render(<DataTable dense={dense} caption="Items" columns={columns} rows={shown} rowKey={(r) => String(r.id)} fromFiles={fromFiles} />);
      const marked = table((r) => r.id === rows[0].id);
      expect(marked.match(/data-files-note/g)).toHaveLength(1);
      expect(marked).toContain("<span>From the game files, not yet confirmed by players</span>");
      expect(marked.indexOf("data-files-note")).toBeLessThan(marked.indexOf("<table"));
      for (const plain of [table(), table(() => false), table(() => true, [])]) expect(plain).not.toContain("data-files-note");
    }
  });

  test("a price is Geist Mono in a table's column only", () => {
    const css = readFileSync(fileURLToPath(new URL("../../app/globals.css", import.meta.url)), "utf8");
    expect(css).toMatch(/\n\.money \{\s*@apply whitespace-nowrap tabular-nums;/);
    expect(css).toMatch(/\ntd \.money \{\s*@apply font-mono;/);
  });

  test("dense cells carry one short class each, not the cell's whole style list", () => {
    const html = render(<DataTable dense caption="Items" columns={columns} rows={rows} rowKey={(r) => String(r.id)} meta={(r) => `Seen ${r.count}`} />);
    const cells = [...html.matchAll(/<td class="([^"]*)"/g)].map((m) => m[1]);
    expect(cells).toEqual(rows.flatMap(() => ["dt-td", "dt-td dt-num dt-fold"]));
    const css = readFileSync(fileURLToPath(new URL("../../app/globals.css", import.meta.url)), "utf8");
    expect(css).toMatch(/\.dt-td \{\s*@apply h-row-sm px-3 py-1 text-left align-middle text-fg sm:h-row;/);
    expect(css).toMatch(/\.dt-num \{\s*@apply text-right font-mono tabular-nums whitespace-nowrap;/);
    expect(css).toMatch(/\.dt-fold \{\s*@apply hidden sm:table-cell;/);
  });

  test("dense without a phone line scrolls inside itself below 1024 px, not 640", () => {
    const html = render(<DataTable dense caption="Items" columns={columns} rows={rows} rowKey={(r) => String(r.id)} />);
    expect(html).toMatch(/role="region" aria-label="Items" tabindex="0" class="[^"]*overflow-x-auto lg:overflow-visible/);
    expect(html).not.toContain("sm:overflow-visible");
  });

  test("filledColumns leaves out a column blank on every row; one value anywhere keeps it", () => {
    const withSource: SparseColumn<Row>[] = [...columns, { key: "src", header: "Source", cell: (r) => (r.count ? "Drop" : "—"), blank: (r) => !r.count }];
    const keys = (rs: Row[]) => filledColumns(withSource, rs).map((c) => c.key);
    expect(keys([rows[1]])).toEqual(["name", "count"]);
    expect(keys(rows)).toEqual(["name", "count", "src"]);
    // With no rows the headers stay as given.
    expect(keys([])).toEqual(["name", "count", "src"]);
    expect(render(<DataTable dense caption="Items" columns={filledColumns(withSource, [rows[1]])} rows={[rows[1]]} rowKey={(r) => String(r.id)} />)).not.toContain("Source");
  });

  test("the numbered pager keeps the first, the last and the neighbours of the current page", () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(1, 77)).toEqual([1, 2, null, 77]);
    expect(pageWindow(40, 77)).toEqual([1, null, 39, 40, 41, null, 77]);
    expect(pageWindow(3, 4)).toEqual([1, 2, 3, 4]);
  });

  test("with no rows it keeps the headers and shows the empty state", () => {
    const html = render(
      <DataTable caption="Drops" columns={columns} rows={[]} rowKey={(r) => String(r.id)} empty={<EmptyState framed={false} message="Nobody has looted this yet." />} />,
    );
    expect(html.match(/<th /g)).toHaveLength(2);
    expect(html).toContain('colSpan="2"');
    expect(html).toContain("data-empty-state");
  });

  test("words in a numeric column are set in the sans face; digits, signs and short units stay mono", () => {
    type Cell = { id: number; v: ReactNode };
    const cells: Cell[] = [
      { id: 1, v: "Not read" },
      { id: 2, v: <span className="text-muted">Not known</span> },
      { id: 3, v: <>12 <span className="text-cell-2">seen</span></> },
      { id: 4, v: "1,204" },
      { id: 5, v: "5g 64s" },
      { id: 6, v: "—" },
    ];
    const cols: Column<Cell>[] = [{ key: "v", header: "Value", numeric: true, cell: (r) => r.v }];
    for (const dense of [false, true]) {
      const html = render(<DataTable dense={dense} caption="Values" columns={cols} rows={cells} rowKey={(r) => String(r.id)} />);
      expect(html).toContain('<span class="font-sans">Not read</span>');
      expect(html).toContain('<span class="text-muted"><span class="font-sans">Not known</span></span>');
      expect(html).toContain('12 <span class="text-cell-2"><span class="font-sans">seen</span></span>');
      // The cell keeps its tabular figures, so a word's neighbours still line up; numbers are untouched.
      expect(html).toMatch(/>1,204<\/td>/);
      expect(html).toMatch(/>5g 64s<\/td>/);
      expect(html).toMatch(/>—<\/td>/);
    }
  });
});

describe("Facts list", () => {
  test("quick facts are one column until a wide screen, so a long value is not squeezed beside another", () => {
    const html = render(<Facts layout="list" items={[{ label: "Reported name", value: "Linen Cloth" }]} />);
    expect(html).toContain('class="columns-1 gap-x-6 text-meta lg:columns-2"');
  });

  test("labels are sans in every layout and in the reading rail; a numeric value lines up without mono", () => {
    const grid = render(<Facts items={[{ label: "Item level", value: 60, numeric: true }]} />);
    expect(grid).toMatch(/<dt class="text-meta text-muted">Item level<\/dt>/);
    expect(grid).toMatch(/<dd class="[^"]*tabular-nums[^"]*">60<\/dd>/);
    expect(grid).not.toContain("font-mono");
    const rail = render(<ReadingLayout items={[{ id: "a", label: "A" }]} meta={<RailFacts items={[{ label: "Published", value: "today" }]} />}>body</ReadingLayout>);
    expect(rail).not.toMatch(/font-mono text-xs text-muted">(?:Published|On this page)/);
  });
});

describe("Pager", () => {
  test("a disabled arrow is muted text, readable as 'not available', not the border colour", () => {
    const first = render(<Pager label="Pages" page={1} pages={3} href={(p) => `?page=${p}`} />);
    expect(first).toMatch(/<span aria-hidden="true" class="[^"]*text-muted">‹<\/span>/);
    const last = render(<Pager label="Pages" page={3} pages={3} href={(p) => `?page=${p}`} />);
    expect(last).toMatch(/<span aria-hidden="true" class="[^"]*text-muted">›<\/span>/);
    expect(first + last).not.toContain("text-line");
  });
});

// The components hold to the system: the spacing scale, one card radius, no default palette.
describe("the ui folder keeps to the tokens", () => {
  const dir = fileURLToPath(new URL(".", import.meta.url));
  const files = readdirSync(dir).filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"));
  const sources = files.map((f) => ({ f, s: readFileSync(join(dir, f), "utf8") }));

  test("the scan sees the components", () => {
    expect(files.length).toBeGreaterThanOrEqual(10);
  });

  test("spacing stays on the scale (4 8 12 16 24 32 48 72 px)", () => {
    // Half steps are allowed for optical nudges inside a control (0.5, 1.5, 2.5, 3.5).
    const off = /(?:^|[\s"'`:])-?(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-y|space-x)-(5|7|9|10|11|14|16|20|24)(?=[\s"'`]|$)/;
    for (const { f, s } of sources) expect(s.split(/\r?\n/).filter((line) => off.test(line)), f).toEqual([]);
  });

  test("cards and frames use the card radius, never rounded-lg, -xl or -2xl", () => {
    for (const { f, s } of sources) expect(s, f).not.toMatch(/rounded-(?:lg|xl|2xl|md)\b/);
  });
});
