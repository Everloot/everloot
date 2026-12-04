/** The gathering cheat sheet's address and title, for the page and the /guides link. */
export const GATHERING_GOLD_HREF = "/guides/gathering-for-gold";
export const GATHERING_GOLD_TITLE = "Gathering for gold in WoW: Forever";

/**
 * Who reviewed the gathering cheat sheet, and when. Null while it is a draft: the page says so, stays out of search
 * and /guides does not link it. Only the person who read it sets this, by hand.
 */
export const GATHERING_GOLD_REVIEW: { by: string; on: string } | null = { by: "Everloot", on: "2026-12-04" };
