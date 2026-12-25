/** Folded columns whose fact a phone does not show: per row, "header value" of a hidden cell absent from the row's first cell. Empty means nothing was lost. */
export function lostOnPhone(table: Element, joined: readonly string[] = []): string[] {
  const words = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();
  const heads = [...table.querySelectorAll("thead th")].map(words);
  return [...table.querySelectorAll("tbody tr")].flatMap((tr) => {
    const [first, ...folded] = [...tr.children];
    const facts = [...first.querySelectorAll("[data-phone-facts] > div")].map(words);
    const lead = first.cloneNode(true) as Element;
    lead.querySelector(".dt-meta")?.remove();
    return folded.flatMap((td, i) => {
      // A column a phone keeps (`foldFrom`) hides nothing.
      if (!td.matches(".dt-fold, .hidden")) return [];
      const head = heads[i + 1];
      const shown = joined.includes(head) ? words(lead).includes(words(td)) : facts.includes(`${head} ${words(td)}`);
      return shown ? [] : [`${head} ${words(td)}`];
    });
  });
}
