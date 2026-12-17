/**
 * Short curated answers to broad player questions, in English and Spanish, each written only from what an
 * Everloot page already says and linked to that page. A question none of these match goes on to the usual
 * evidence search. docs/evals/topic-answers-2026-12-17.md lists the bank's topic questions with no
 * published Everloot answer and why.
 */
import { LICENCE, SITE } from "@everloot/protocol";
import { LAUNCH } from "../../web/src/data/wow-forever.js";

export interface TopicAnswer {
  id: string;
  lang: "en" | "es";
  text: string;
  /** Where the claim comes from: the Everloot page, or the official post that page quotes. */
  source: { title: string; url: string };
  licence: string;
  /** The date the stated numbers describe; null when the answer does not change with time. */
  asOf: string | null;
  /** The Everloot page that says it. */
  page: string;
}

const BLIZZARD = "Blizzard Entertainment, official announcement";
const date = (iso: string, locale: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(locale, { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

const CENSUS_POST = "/news/wow-forever-most-played-class-race-census";
const page = (path: string) => `${SITE}${path}`;
const own = (title: string, path: string) => ({ title: `Everloot: ${title}`, url: page(path) });

interface Topic {
  id: string;
  ask: Record<"en" | "es", RegExp>;
  text: Record<"en" | "es", string>;
  source: { title: string; url: string };
  licence: string;
  asOf: string | null;
  page: string;
}

const FOREVER = "(?:wow |world of warcraft )?forever";

const TOPICS: readonly Topic[] = [
  {
    id: "what-is-wow-forever",
    ask: { en: new RegExp(`^(?:what is|whats) ${FOREVER}$`), es: new RegExp(`^que es ${FOREVER}$`) },
    text: {
      en: "WoW: Forever is short for World of Warcraft: Forever, the Blizzard release Everloot follows. Anything official about it is Blizzard’s to say, and Everloot’s WoW: Forever page links what they have said.",
      es: "WoW: Forever es World of Warcraft: Forever, el lanzamiento de Blizzard que sigue Everloot. Lo oficial sobre el juego le toca decirlo a Blizzard, y la página de WoW: Forever en Everloot enlaza lo que han publicado.",
    },
    source: own("What is WoW: Forever?", "/wow-forever"), licence: LICENCE, asOf: null, page: page("/wow-forever"),
  },
  {
    id: "when-does-forever-launch",
    ask: {
      en: new RegExp(`^(?:when (?:does|did|will) ${FOREVER} (?:launch|come out|release|go live)|when is (?:the )?${FOREVER} (?:launch|release)(?: date)?)$`),
      es: new RegExp(`^cuando (?:sale|salio|se lanza|se lanzo|lanzan|lanzaron) ${FOREVER}$`),
    },
    text: {
      en: `World of Warcraft: Forever launched globally on ${date(LAUNCH.date, "en-US")}, at 3:00 p.m. PST, as Blizzard announced.`,
      es: `World of Warcraft: Forever salió a nivel mundial el ${date(LAUNCH.date, "es")}, a las 3:00 p. m. PST, según el anuncio de Blizzard.`,
    },
    source: { title: `${LAUNCH.sourceName}, ${LAUNCH.sourceTitle}`, url: LAUNCH.sourceUrl }, licence: BLIZZARD, asOf: null,
    page: page("/wow-forever#launch"),
  },
  {
    id: "what-is-everloot",
    ask: { en: /^(?:what is|whats) everloot$/, es: /^que es everloot$/ },
    text: {
      en: "Everloot is a database and a set of tools for WoW: Forever. Drop rates, spawn points, quests and guild progression come from players who run the Everloot addon and choose to upload what it recorded. You don’t need an account to browse.",
      es: "Everloot es una base de datos y un conjunto de herramientas para WoW: Forever. Las probabilidades de botín, los puntos de aparición, las misiones y el progreso de las hermandades vienen de jugadores que usan el addon de Everloot y deciden subir lo que grabó. No necesitas cuenta para navegar.",
    },
    source: own("About Everloot", "/about"), licence: LICENCE, asOf: null, page: page("/about"),
  },
  {
    id: "how-does-the-everloot-addon-work",
    ask: { en: /^how (?:does|do) (?:the )?everloot(?: addon)? work$/, es: /^como funciona (?:el )?(?:addon de )?everloot$/ },
    text: {
      en: "The Everloot addon notes what happens around you while you play: drops, vendors, auction prices you browse, recipes, trainers, gold in and out. It saves them to a file on your computer, and nothing leaves your machine until you upload. You choose when to upload, and you see a preview of everything before it is sent.",
      es: "El addon de Everloot anota lo que pasa a tu alrededor mientras juegas: botín, vendedores, los precios de subasta que miras, recetas, entrenadores y el oro que entra y sale. Lo guarda en un archivo en tu computadora y nada sale de ella hasta que lo subes. Tú decides cuándo subirlo y ves una vista previa de todo antes de enviarlo.",
    },
    source: own("How It Works", "/docs/how-it-works"), licence: LICENCE, asOf: null, page: page("/docs/how-it-works"),
  },
  {
    id: "does-everloot-read-my-character-data",
    ask: {
      en: /^(?:does|do|can|will) everloot (?:read|see|collect|upload|take|access) my (?:character )?(?:data|info|information)$/,
      es: /^(?:everloot (?:lee|ve|recoge|sube)|(?:lee|ve|recoge|sube) everloot) (?:los )?datos de mi personaje$/,
    },
    text: {
      en: "The addon saves what it records to a file on your computer, and nothing is sent until you upload and check the preview. An upload carries those records and a random install id, with no account and no character login. Named data (guild, gear, gold, collection) is sent only if you tick it and have a verified sharing grant.",
      es: "El addon guarda lo que registra en un archivo en tu computadora y no se envía nada hasta que lo subes y revisas la vista previa. Una subida lleva esos registros y un id de instalación aleatorio, sin cuenta ni inicio de sesión del personaje. Los datos con nombre (hermandad, equipo, oro, colección) solo se envían si los marcas y tienes un permiso verificado para compartirlos.",
    },
    source: own("Privacy and your data", "/docs/guides/privacy"), licence: LICENCE, asOf: null, page: page("/docs/guides/privacy"),
  },
  {
    id: "which-faction-has-more-players",
    ask: { en: /^(?:which|what) faction has (?:more|the most) players$/, es: /^(?:que|cual) faccion tiene mas jugadores$/ },
    text: {
      en: "In Everloot’s census, Horde was 58% and Alliance 42% of the characters seen, both from December 4 to 10, 2026 and since launch. It is a small sample (19 installs that week) of what Everloot contributors saw, not a server population.",
      es: "En el censo de Everloot, la Horda fue el 58 % y la Alianza el 42 % de los personajes vistos, tanto del 4 al 10 de diciembre de 2026 como desde el lanzamiento. Es una muestra pequeña (19 instalaciones esa semana) de lo que vieron los contribuyentes de Everloot, no la población del servidor.",
    },
    source: own("WoW: Forever Most Played Class and Race: December Census Data", CENSUS_POST), licence: LICENCE, asOf: "2026-12-10", page: page(CENSUS_POST),
  },
];

/** Lower case, accents and apostrophes off, punctuation as spaces: "¿Qué es Everloot?" reads "que es everloot". */
const normal = (question: string) =>
  question.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[\u2019']/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** The curated answer written for this question, in the language it was asked in, or null. */
export function topicAnswer(question: string): TopicAnswer | null {
  const q = normal(question);
  for (const t of TOPICS) for (const lang of ["en", "es"] as const) {
    if (t.ask[lang].test(q)) return { id: t.id, lang, text: t.text[lang], source: t.source, licence: t.licence, asOf: t.asOf, page: t.page };
  }
  return null;
}

/** Every curated topic, for tests and the report. */
export const TOPIC_ANSWER_IDS: readonly string[] = TOPICS.map((t) => t.id);
