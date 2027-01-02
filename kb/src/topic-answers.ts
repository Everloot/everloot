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
      es: "WoW: Forever es la forma corta de World of Warcraft: Forever, el lanzamiento de Blizzard al que Everloot le da seguimiento. Lo oficial sobre el juego lo dice Blizzard, y la página de WoW: Forever en Everloot enlaza lo que han anunciado.",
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
      es: "Everloot es una base de datos y un conjunto de herramientas para WoW: Forever. Las probabilidades de botín, los puntos de aparición, las misiones y el progreso de las hermandades salen de jugadores que usan el addon de Everloot y deciden subir lo que este registró. Para navegar no necesitas cuenta.",
    },
    source: own("About Everloot", "/about"), licence: LICENCE, asOf: null, page: page("/about"),
  },
  {
    id: "how-does-the-everloot-addon-work",
    ask: { en: /^how (?:does|do) (?:the )?everloot(?: addon)? work$/, es: /^como funciona (?:el )?(?:addon de )?everloot$/ },
    text: {
      en: "The Everloot addon notes what happens around you while you play: drops, vendors, auction prices you browse, recipes, trainers, gold in and out. It saves them to a file on your computer, and nothing leaves your machine until you upload. You choose when to upload. On the website's upload page you see a preview of everything before it is sent; the optional Desktop App can upload after you log out, and it shows what leaves your computer.",
      es: "Mientras juegas, el addon de Everloot apunta lo que pasa a tu alrededor: el botín, los vendedores, los precios de subasta que consultas, las recetas, los entrenadores y el oro que ganas y gastas. Todo queda en un archivo en tu computadora y nada sale de ahí hasta que lo subes. Tú decides cuándo. En la página de subida del sitio ves todo lo que se va a enviar antes de mandarlo; la Desktop App, que es opcional, puede subirlo cuando cierras sesión y te muestra lo que sale de tu computadora.",
    },
    source: own("How It Works", "/docs/how-it-works"), licence: LICENCE, asOf: null, page: page("/docs/how-it-works"),
  },
  {
    id: "does-everloot-read-my-character-data",
    ask: {
      en: /^(?:does|will) everloot (?:read|see|access) my characters? (?:data|info|information)$/,
      es: /^(?:everloot (?:lee|ve)|(?:lee|ve) everloot) (?:los )?datos de mi personaje$/,
    },
    text: {
      en: "The addon saves what it records to a file on your computer. An upload is those records plus a random install id, with no account and no character login. You choose when to upload: on the website's upload page you preview everything before it is sent, and the optional Desktop App can upload after you log out and shows what leaves your computer. Named data (guild, gear, gold, collection) is sent only if you tick it and have a verified sharing grant; the Desktop App never sends it. For a character you link, the Desktop App syncs your own boss kills, with no separate boss-kill consent.",
      es: "El addon guarda lo que apunta en un archivo en tu computadora. Cuando subes, se envían esos registros y un identificador de instalación aleatorio; no se envía tu cuenta ni el acceso a tu personaje. Tú decides cuándo subir: en la página de subida del sitio ves todo antes de enviarlo, y la Desktop App, que es opcional, puede subirlo cuando cierras sesión y te muestra lo que sale de tu computadora. Los datos que llevan el nombre de tu personaje (hermandad, equipo, oro y colección) solo se envían si marcas esa opción y tienes un permiso verificado para compartirlos; la Desktop App nunca los envía. Si vinculas un personaje, la Desktop App sincroniza los jefes que tú derrotas, sin pedirte un permiso aparte para eso.",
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
