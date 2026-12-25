const PRICE = /<span class="money"><span class="sr-only">([^<]*)<\/span>.*?<\/span><\/span><\/span>/gs;
const short = (words: string) => words.replace("minus ", "-").replace(/ (g|s|c)(?:old|ilver|opper)/g, "$1");

/** A page's HTML with every drawn price written as the short text a player reads in it: "1g 27s 2c". */
export const moneyHtml = (html: string) => html.replace(PRICE, (_, words: string) => short(words));

/** An element's text, its drawn prices written the same way. */
export function moneyText(element: Element | null | undefined): string {
  if (!element) return "";
  const copy = element.cloneNode(true) as Element;
  for (const price of copy.querySelectorAll(".money")) price.replaceWith(short(price.querySelector(".sr-only")!.textContent!));
  return copy.textContent ?? "";
}
