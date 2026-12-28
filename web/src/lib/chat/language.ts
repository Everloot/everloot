import { readsAsFrench } from "@kb/french";
import { readsAsSpanish } from "@kb/spanish";

export type ChatLanguage = "en" | "es" | "fr";

export function chatLanguage(text: string): ChatLanguage {
  return readsAsFrench(text) ? "fr" : readsAsSpanish(text) ? "es" : "en";
}

export function chatLabel(language: ChatLanguage, english: string, spanish: string, french: string): string {
  return language === "fr" ? french : language === "es" ? spanish : english;
}
