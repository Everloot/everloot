# Blizzard icons, tooltip text and interface art

How the site gets Blizzard's own icons, tooltip text, talent window art and map pictures, and what a
maintainer does to put them on the site. The rules are in
[DATA_POLICY](DATA_POLICY.md) ("Blizzard's icons, tooltip text and window frame"). In short: only
from unencrypted files in the public client, read by our extractor; kept in asset storage with a
build stamp, **never in git**; credited on every page that shows them; pages only, never the API,
the MCP server or the data downloads. Blizzard's marketing art (key art, marketing logos, press kit,
wallpapers) is not part of this and is never used.

The talent art was decided first; item, class, buff and profession icons, item tooltip facts and map
pictures were approved on 2026-10-18 (DATA_POLICY, "Extension"). Loading screens, race and faction
emblems, spell tooltips where a spell is named and the game's own WoW: Forever logo were approved the
same day (DATA_POLICY, "Second extension", which quotes Carlos's decision). The code stays off on any
deployment where the variables below are unset.

The site works without any of this. With `NEXT_PUBLIC_GAME_ASSETS_URL` unset, or a manifest that
cannot be read in 2.5 seconds, every page shows the text it always had, with no error, no empty
image box and no credit line (the credit is there only when the art is). Without the private bucket
variables (`GAME_DATA_*`), item links stay plain while the other art still shows.

The instance Maps tab also accepts reviewed interior images in the build's manifest. An optional
`instanceMaps` entry is keyed by the dungeon or raid's game `MapID`. Its value is an array in floor order,
with `floorId`, `name`, `file`, `width`, `height` and `heldBack` on each floor. The file is a relative path
in the same build folder. Keep the usual asset checksums and review the layout and build before publishing
a floor. The site's outdoor map uses the separate zone pictures and entrance records. The build 71139
snapshot has no dungeon or raid interiors in its `UiMap` assignments, so the current map art extract
does not populate this section.

**Model pictures.** Approved on 2026-11-25 (DATA_POLICY, "Fourth extension"). A still picture of a creature or
of an item's own model (weapon, shield, off-hand, helmet, shoulders, cloak), drawn by our own renderer from
the model, skin and texture files of the public client. The files are fetched from Blizzard's CDN like the icons, by
the file data ids that `CreatureDisplayInfo`, `CreatureModelData`, `ItemDisplayInfo`, `ModelFileData` and
`TextureFileData` give. No key is loaded and no listfile is used. A display with an encrypted or missing
file is counted in the manifest and gets no picture. Nothing is drawn in its place. One WebP per display id,
512 px, posed in its standing pose against a transparent background, with no added scenery, text or
effects. The pictures follow every rule above: asset storage with a build stamp, never in git, credited on
every page that shows them, pages only (never the API, the MCP server or the data downloads), removed on
Blizzard's request. Only what is live is drawn: an item 3 installs reported, and the display of an NPC the
site lists (the same gates the pages use; see "Model pictures" below). An item's picture shows only where its
page may already show the item; a creature's only on a page for an NPC the site already lists. The model,
skin and texture files themselves are never stored or served. Dressed humanoid NPCs, armour shown on a
character and an interactive 3D view are not part of this and would each need their own decision.

Item social previews may also show the same item icon as the page (approved 2026-11-10). They
respect the asset configuration and item visibility rule, embed one fetched icon, and keep the
text card when art is disabled, missing or unreadable. Other share cards stay text-only.

## Where the art shows

| Page | What appears |
| --- | --- |
| `/armory/<region>/<character>` | Small API-provided avatar when available, otherwise an existing race/class icon; equipment icons and tooltips under the same item visibility rules as database pages. No full character model. API media stays within the armory's credited, ad-free, page-only boundary. |
| `/tools/talents/<class>` | Talent icons, tooltips, node frames and spec backgrounds |
| `/database/drops`, `/database/vendors/<id>`, `/tools/auctions` | Item icon beside each item link, the item's tooltip on hover and keyboard focus |
| `/database/items/<id>` | The item's tooltip as a card, once players have reported the item; the icon of each spell that creates or uses the item, beside that relation; the item's name, quality colour and icon where the game files and the Warcraft Wiki give the same name |
| `/database/items/<class>/<subclass>` | Icon and game file name of each listed item players have reported, and name, quality colour and icon for every item the game files or the Warcraft Wiki name; other rows stay "Item N" |
| `/database/instances` | Each dungeon's and raid's loading screen, small, before its name; a held-back one shows none |
| `/database/zones` | Each zone's own map picture, small, before its name (the picture its zone page shows) |
| `/tools/professions` | Profession icons as a picker |
| `/tools/raid` | Class, talent tree and buff icons, each buff's tooltip on hover and keyboard focus, and Molten Core's loading screen as the banner |
| `/map` | The game's own continent and zone pictures under the zone outlines, with a switch to hide them; the continent's loading screen as the banner; each dungeon's and raid's loading screen, small, beside its entrance; the game's minimap icons on the legend rows and the pins they switch, where the upload has them |
| `/changes` | Kalimdor's loading screen as the banner; a talent or raid buff a post names gets its icon, its tooltip and a link to the page that shows it |
| `/` | The launch banner: the game's own WoW: Forever logo over Eastern Kingdoms' loading screen, the launch countdown (moved from the hero onto the banner), and "Not affiliated with or endorsed by Blizzard Entertainment" on the banner. Class and profession icons, linking to the talent calculator and the profession hubs |
| `/wow-forever` | Race and faction emblems beside the race and faction names in the race and class table |

Every icon sits beside the name it already had, so it is marked decorative (`alt=""`,
`aria-hidden`). An item's or spell's tooltip text is also its description for screen readers. Banners
and the logo are decorative too: the page title, the game's name and the disclaimer are real text,
never part of a picture.

The launch banner is drawn only when the upload has the game's own logo. Without it there is no
banner, and nothing stands in for it: Blizzard's marketing logos are not used. Spell names in patch
notes are matched only for names of two words or more that stand for one spell the site shows
(`web/src/lib/spell-mentions.ts`), so a plain word like "Precision" is never taken for a talent.

Spoilers follow the same rule as everywhere else:

- **Items.** A page asks for an item's facts only when 3 installs have reported the item (a drop, a
  vendor offer, an auction scan). An id typed into a URL gets nothing, and nothing is read for it.
  The item facts live in a private bucket that only the site's server reads, because the extract
  holds every named item in the build, released or not.
- **Maps.** A held-back zone's picture, outline and name show only with spoilers on. A continent's
  own picture always shows: it is the original world's parchment map, with no names and no new land.
- **Loading screens.** A dungeon or raid with a map id after the original world's (above 533,
  Naxxramas) is marked held back, and its picture shows only with spoilers on. The banners the pages
  use (Eastern Kingdoms, Kalimdor, Molten Core) are all original maps.

## What the extractor makes

```
cd kb
npm run kb -- client-extract --product wowf --refresh   # once per build, adds the item, spell, atlas and map art tables
npm run kb -- client-assets data/client/<product>-<build>-<config>.sqlite
```

`client-assets` needs Python with [Pillow](https://pypi.org/project/pillow/) (`pip install pillow`).
It writes two folders under `kb/data/assets/` (gitignored, like all of `kb/data/`):

```
<product>-<build>-<config>/            -> the PUBLIC bucket
  manifest.json            build stamp, label, counts, one entry per talent, class, profession,
                           buff spell (icon and tooltip), map, loading screen, race and faction, and the
                           logo; file names and sizes, no hashes, no item data
  icons/<fileDataID>.webp  one icon per icon file (talents, items, classes, trees, professions, buffs),
                           64 px as the game stores it
  frames/<name>.webp       node frames (round, square, choice; grey, green, gold), connector arrows,
                           the row gate piece and one background per spec
  maps/<uiMapID>-<hash>.webp      one picture per continent and zone, at the game's base zoom,
  maps/<uiMapID>-small-<hash>.webp  and a copy at most 320 px for the zoomed-out view; <hash> is
                           the start of the picture's sha256, so a redrawn picture gets a new name
  loading/<fileDataID>.webp  one loading screen picture, at most 1600 px, whichever maps show it,
  loading/<fileDataID>-small.webp  and a copy at most 640 px for phones and thumbnails
  emblems/<name>.webp      race icons (raceicon128-<race>-<female|male>) and faction emblems, by their atlas name
  poi/<element>.webp       the minimap icons the world map's legend and pins use (Dungeon, Raid, TaxiNode_Neutral, ...), by their atlas name
  logo/<name>.webp         the game's own WoW: Forever logo (logo-wow-forever-2x, or the 1x piece)
  checksums.json           size and sha256 of every file above; the upload script checks it, it is
                           not uploaded

<product>-<build>-<config>-private/    -> the PRIVATE bucket
  items.json               build stamp, shard size, item count, each shard's size and sha256
  items/<n>.json           item tooltip facts, 512 item ids per file
```

Options: `--list lists/raid-buffs.yaml` (the default) names the raid buff spells whose icons the raid
builder shows. `--items <file>` limits items to the ids in a file (a JSON array or one id per line);
without it every named item in the build is written to the private folder.

How it works, and what it will not do:

- **Talent icons.** `SpellMisc.SpellIconFileDataID` of each talent's shown spell. The BLP file is
  fetched from Blizzard's CDN the same way the DB2 tables are, and converted to WebP.
- **Item rows from the client's hotfix cache.** About 12,600 items in `Item` have no `ItemSparse` row in the CDN's
  files: the server sends those rows as hotfixes, and the client keeps them in `_forever_/Cache/ADB/enUS/DBCache.bin`.
  `npm run kb -- client-hotfixes <snapshot> --cache <DBCache.bin> --out <new snapshot>` reads `ItemSparse` of the
  snapshot's build from the CDN with that cache (only that table's entries; the cache's key rows are never read,
  nothing is decrypted) and writes a new snapshot with the rows for ids the file lacks in `Hotfix.ItemSparse`, the
  cache's build and checksum in its manifest. It refuses a cache or a CDN build other than the snapshot's.
  `client-assets` and `item-names` read those rows like the file's own; other commands see the file alone. A row the
  file has is never replaced; the command prints how many the cache changes (1,736 in 71139, none in name, quality or
  levels) and the file's encrypted sections (15, holding 89 `ItemSparse` records). Build 71139 gained 5,364 rows.
- **Item icons and tooltips.** `Item.IconFileDataID` for the icon, else, where it is 0, the item's base appearance's
  icon (`ItemModifiedAppearance` with modifier 0, `ItemAppearance.DefaultIconFileDataID`), as the client draws it;
  name, quality, item level,
  required level, binding, slot, armour or weapon kind, weapon speed, stat kinds, flavour text and
  sell price from `ItemSparse` and `Item`, the quest the item begins (`StartQuestID`, as `qs`) and the
  spell behind each Use, Equip and Chance on hit line (`ItemEffect.SpellID`, as `fs`, in the order of
  the lines in `fx`), and the stack size (`Stackable`, as `ss`, only above one). Build 1.60.1's `ItemSparse`
  has no `MaxDurability` or `Resistances` columns, so neither is recorded, and its socket columns are all 0
  in 71139. Older shards without `qs`, `fs` and `ss` still parse, and the reader drops keys it does not know,
  so a newer shard also reads on older site code. Stat amounts, armour and damage are worked out by the
  client from tables we do not read, so the tooltip shows `[?]` for them and says so: `+[?] Stamina`,
  `[?] Armor` on cloth to plate and shields, and `[?] - [?] Damage` with `([?] damage per second)` on
  weapons. Build 1.60.1's `ItemSparse` has no `MinDamage`/`MaxDamage` columns (WoWDBDefs layout
  6FCC3191, shared with retail 12.1.7); the client works damage out from the `ItemDamage*` tables (damage
  per second by item level, one column per quality, one table per weapon kind), the weapon speed and
  `ItemSparse.DmgVariance`. The snapshot now reads those tables, and each weapon's record keeps the
  inputs as `w` (`t` table, `dps`, `dv` variance, `ds` damage school); the site does not print numbers
  from them yet. Before it does, a maintainer checks a few weapons' `w` against the game's own tooltip
  (which table each weapon kind uses, and how min and max are rounded), and the item name rule's list
  of tooltip facts in `docs/DATA_POLICY.md` gains weapon damage. Which stat
  slots count is read from `StatPercentEditor` (a slot with a zero share is left out); that reading
  still has to be checked against a real snapshot.
- **Class, tree, profession and buff icons.** `ChrClasses.IconFileDataID`; each talent tree's
  `SkillLine.SpellIconFileID`; professions and secondary skills from `SkillLine` (categories 11 and
  9, top-level lines only); the raid buff list's spells from `SpellMisc`.
- **Relation spell and pet family icons.** `spellIcons` also holds the icon of every spell the
  committed client layer (`web/src/data/game-data/client-layer.json`) says an item is created by or
  used in, for the `/database` item pages, and of every spell that teaches a mount (`Mount.SourceSpellID`), for
  the mount pages; `familyIcons` holds `CreatureFamily.IconFileID` by pet family id. Spells and families are not
  items, so these are not gated on reports.
- **Every named spell's icon.** `spellIcons` also holds `SpellMisc.SpellIconFileDataID` of every spell the spell name
  rule names (`SpellName.Name_lang`, `kb/src/game-name-rule.ts`, the same set `game-names` writes to
  `spell-names.json`): each has a spell page, a row in the spell list and a hover card, so class spell lists, recipe
  spells and item Use lines show their icons too. A spell with no name or no icon row gets none.
- **Currency and companion pet icons.** `currencyIcons` holds `CurrencyTypes.InventoryIconFileID` by currency id
  and `petIcons` `BattlePetSpecies.IconFileDataID` by species id, for the currency and companion pet pages. A
  page shows one only when the manifest lists it, so a build uploaded before these keys shows none.
- **Map pictures.** `UiMapXMapArt` names each map's art, `UiMapArtTile` its tiles by row and column,
  `UiMapArtStyleLayer` the tile and picture size. The tiles of the base zoom layer are laid on their
  grid and cut to the picture, which covers exactly the rectangle `UiMapAssignment` gives the map, so
  it lines up with the zone outlines. Phased art is left out. A map with a missing, encrypted or
  unreadable tile is skipped and listed in `skippedMaps`, never drawn with a hole. Over the base art go
  all of the art's explored-area overlays (`WorldMapOverlay`, tiles in `WorldMapOverlayTile`): lakes,
  towns and roads, which the game draws once a player has explored the area. Without them a zone is a
  blank basin. An overlay with a missing or unreadable tile is left out (the base art shows there) and
  named in the run's notes. Files are named by their content: the bucket caches each for a year, so a
  redrawn picture reaches browsers only under a new name. The map page draws
  only the pictures in view, from their small copies until the reader zooms in.
- **Map legend icons.** The pieces the game's own map and minimap draw (`Dungeon`, `Raid`,
  `TaxiNode_Neutral`, `Innkeeper`, `Profession`, `QuestNormal`, `VignetteLoot`), cut out of the interface
  atlas like the emblems and listed in the manifest's `poi` by the map's legend category. The map page puts
  each on its legend row and on the pins that row switches, so the legend is the map. A category with no piece
  in the build keeps the site's glyph; vendors and other NPCs have none in the game either.
- **Loading screens.** `Map.LoadingScreenID` names each map's row in `LoadingScreens`; the widest
  picture the row names is used (`MainImageFileDataID`, else the 16:9, 16:10 and 4:3 files). Only
  continents, and dungeons and raids entered somewhere on a continent (the map layer's rule for
  entrances), are made. A picture shared by several maps is converted once. Lossy WebP, quality 80.
- **Race and faction emblems.** The client's race icons are named pieces of its interface atlas
  (`raceicon128-<race>-<female|male>`); the race name in the piece is ChrRaces' `ClientFileString`
  in lower case, except Undead (`Scourge`, piece `undead`). Only the races Blizzard has announced for
  WoW: Forever are extracted (`RACE_ATLAS` in `kb/src/assets/banners.ts`). The faction emblems are
  `AllianceEmblem` and `HordeEmblem`. Lossless, like the frame pieces.
- **The logo.** `logo-wow-forever-2x` (640 px), or `logo-wow-forever` (320 px) if the sharper piece
  is missing or unreadable, cut out of its atlas file like a frame piece. The manifest records the
  atlas element and file data id. If neither is in the build, the manifest's `logo` is null, the
  console says so, and the home page shows no launch banner. Nothing stands in for it.
- **Buff tooltips.** For the raid buff list's spells, `Spell.Description_lang` resolved the same way
  as the talent tooltips, into `spellTips`.
- **Tooltip text.** `Spell.Description_lang` with its `$` variables resolved from `SpellEffect`,
  `SpellDuration`, `SpellAuraOptions` and other spells' rows: `$s1`-`$s3`, `$m`, `$M`, `$d`, `$t`,
  `$o`, `$a`, `$x`, `$h`, `$n`, `${...}` arithmetic, `$/1000;s1`, plural `$l`, `$@spellname`, and
  `$<spellid>s1` references. What it cannot resolve (conditions on the player's auras, named
  variables, other spells' text, an effect value of 0 that the tables hold for a number that lives in
  a triggered spell) becomes the placeholder `[?]`, and the manifest lists the tokens. Nothing is
  guessed. The tooltip says so when it holds a placeholder.
- **Talent amounts per rank.** A multi-rank talent's spell stores one amount. The amount at each rank is in
  `TraitDefinitionEffectPoints`, which names a `Curve` for an effect of the definition's spell; the curve's
  `CurvePoint` rows give the effect's base points by rank (x the rank, y the amount). The game's talent window
  asks the client for the entry's text at a rank (`AppendInfo("GetTraitEntry", entryID, rank)` in
  `Blizzard_SharedTalentUI`), so each talent gets its description resolved with each rank's amounts, as
  `ranks` beside `description` in its manifest entry. Only a curve point at exactly the rank is used, and only
  the "set" operation (0); a talent where any rank misses one gets no `ranks`, and the calculator keeps its
  note that the amount per rank is not in the files. Build 71139: all 357 multi-rank talents have them
  (Wand Specialization: 13% and 25%). A snapshot extracted before `Curve` and `CurvePoint` were read gives none.
- **Frame art.** The client's own talent window pieces are named in its interface atlas tables
  (`UiTextureAtlasElement`, for example `talents-node-circle-green`); the extractor cuts each piece
  out of its atlas file. The per-spec backgrounds are named for the modern specs. Our Classic trees
  whose spec the client has no background for use the nearest one, and the manifest says which
  (`nearest: true`): Rogue Combat (Outlaw), Priest Shadow Magic (Shadow), Shaman Elemental Combat
  (Elemental), Druid Feral Combat (Feral).
- **Round or square.** Active talents get the round frame and passive ones the square frame, from the
  spell's passive attribute bit (`SpellMisc.Attributes`), not from a guess.
- **Encrypted or missing files** are counted in the manifest and the console and left out. No key is
  loaded and no listfile is used. A talent or item without an icon file shows without one.
- **Sizes.** Icons and map pictures are lossy WebP (quality 90 and 82); frame pieces stay lossless.
- Every record is labelled *found in game files, unconfirmed* and stamped with the build.

## Model pictures

A maintainer run, like `client-assets`, on a snapshot of the build the CDN serves (it needs the
`TextureFileData` table, read since 2026-11-25; extract again with `--refresh` if the snapshot is older):

```
cd web
npx tsx --tsconfig tsconfig.scripts.json scripts/render-ids.mts ../kb/data/render-ids   # the site's gates, as id lists
cd ../kb
npm run kb -- client-renders data/client/<product>-<build>-<config>.sqlite --npcs data/render-ids/npcs.txt --items data/render-ids/items.txt
```

**The gates.** `render-ids.mts` calls the site's own functions on the corpus, so the lists are exactly what the
pages show: `npcs.txt` holds every NPC on the NPC list (`npcRows`, `/database/npcs`), and `items.txt` every item
3 installs reported (`loadItemSeen`, the item lists' "Seen by players" set). It reads the live store with the R2
and Supabase variables set, else the upload files in `web/data/uploads`. `client-renders` draws nothing without
a list, and reads no file for an id that is not on one.

**What it draws.**

- **Creatures.** The display the client links to the NPC (`Creature.DisplayID`, else the first
  `CreatureXDisplayInfo` row). Most world NPCs have no such link in the client: the server sends it. So
  only a few NPCs get a picture for now, mostly companion pets. A display with `ExtendedDisplayInfoID` (a dressed
  humanoid) is left for later and counted. The model is `CreatureModelData.FileDataID`, the skins are
  `TextureVariationFileDataID` (texture types 11 to 13), and `CreatureDisplayInfoGeosetData` picks the geosets.
- **Items.** The base appearance (`ItemModifiedAppearance` with modifier 0) leads to `ItemDisplayInfo`. A display
  without `ModelResourcesID` is armour worn on the body; it is left for later and counted. The model is the
  first `ModelFileData` file of the resource (for a helmet made per race and gender, one for any race, else the
  human male one), and its texture is the `TextureFileData` file of `ModelMaterialResourcesID`.
- **Pose and look.** The model's skin (`.skin`, the first `SFID` file) gives the triangles. The bones are posed at
  the first frame of the stand animation, read from the M2 or its `.anim` file (`AFID`), so a model stored in a
  T-pose stands as in the game. Geoset 0 and each group's first variant show unless the display picks another.
  Opaque, alpha-key and alpha-blend batches are drawn. Additive glows, particles and ribbons are left out, and so is
  a batch whose transparency is zero at that frame. Our own software renderer (`kb/src/renders/`) draws at
  1024 px with a fixed camera (turned 35 degrees to the model's right, 10 degrees above) and simple light. Pillow scales the
  picture to 512 px and saves lossy WebP, quality 90, with a transparent background.
- **Encrypted or missing files.** If the model, its skin, its `.anim` file or a texture it uses is encrypted or not
  in the build, the display is counted and gets no picture. No key is loaded and no listfile is used.

**What it writes.** Under `--out` (default `kb/data/renders/`, gitignored):

```
renders/<hash>.webp               one picture per display, shared by every build
<product>-<build>-<config>/
  renders.json                    build stamp, renderer version, display id -> picture for creatures and items,
                                  NPC id -> display id and item id -> display id for the gated ids that got one,
                                  counts, and the first 200 skip reasons
  checksums.json                  size and sha256 of each picture renders.json names; not uploaded
```

A picture's name is the hash of everything that went into it: the content keys of its files, the texture and
geoset choice, the renderer version and the size. A new build whose files did not change reuses the picture
instead of drawing it again (`reused` in the counts), and the upload skips it. Bump `RENDERER_VERSION` in
`kb/src/client-renders.ts` when the same files would draw differently.

**Upload.** From `web/`, with the upload key in the environment as in step 6 below:

```
node scripts/upload-game-assets.mjs --renders ../kb/data/renders/<product>-<build>-<config> --dry-run
node scripts/upload-game-assets.mjs --renders ../kb/data/renders/<product>-<build>-<config>
```

It checks the folder against `checksums.json` and refuses anything but hash-named WebP files. It then asks the
public bucket which pictures it already holds, sends the others to `renders/` with a one-year immutable cache, and
sends `renders.json` to the build folder last. If the live folder is a re-extract (`-2`), add
`--folder=<that folder>`. The script refuses a folder of another build.

**On the site.** The item and NPC pages read `renders.json` from the build folder at the end of
`NEXT_PUBLIC_GAME_ASSETS_URL` (`web/src/lib/game-renders.ts`, kept an hour, a miss a minute) and take the picture
from `renders/` one level up. An item shows its model first in the side column when the page has its name and icon.
A named NPC shows its model as a linked thumbnail beside the title. If the model is missing and player screenshots
are enabled, the header can show an approved screenshot with its author's handle. Model images are lazy-loaded,
with the alt text "Model of <name>" and the same footer credit as icons. The social cards do not use the pictures.

**Next build.** Run `render-ids.mts` again (the gates grow as players report), then `client-renders`, and
compare the counts with the last run. A jump in `encrypted` or `failed` means Blizzard changed something.
## Player screenshots

Player screenshots (`docs/DATA_POLICY.md`, "Screenshots"; off until `EVERLOOT_SCREENSHOTS=1`) are pictures of the game
that players upload, not files our extractor reads, so none of the steps above apply to them. They contain Blizzard's
art all the same. *Decided 2026-11-25 by Carlos:* they are shown under the same fan-site terms as the other game art on
this page: on the site's pages only, never in the API, the MCP server or the data downloads, and credited. The gallery
names the uploader by handle, and under the pictures says the game art is Blizzard's, shown as fan-site use, and that
Everloot is not affiliated with Blizzard; the footer's "Game data and art © Blizzard Entertainment" is on those pages too. They live in their own private bucket (`SCREENSHOTS`), never in the asset bucket and never in git.

## Game versions: Live, PTR and Beta

The site knows its game versions in one list, `web/src/lib/game-version.ts`. The header label next to the
search ("Build 1.60.1") and the build line on `/methodology` read from it. Today only Beta exists; Live
arrives at launch on 2026-11-04, and Blizzard runs no PTR for Forever. The Beta build is not typed in: it
comes from the `build` in `web/src/data/game-data/client-layer.json`. `game-version.test.ts` fails if any
committed game-data layer (client layer, map, talents, digests, spell values, raid file) names a different
build, so a build bump cannot leave one layer behind.

**Adding a product or build** (Live at launch, or a PTR):

1. Let the build watch see the product (`kb/src/builds.ts`, `kb/changes/builds.json`) and add it to the
   ecosystem products in `kb/src/ecosystem.ts` (`FOREVER_PRODUCTS` holds `wowf` and the beta today).
2. Extract and upload it as above. It gets its own `<product>-<build>-<config>/` asset folder, so the
   older version keeps working.
3. In `game-version.ts`, fill in `product` and `build` for its entry and set `available: true`. The
   test then expects every layer to name the build of the version the site shows, so regenerate the
   layers from the new snapshot in the same change. Beta's entry reads its build from the layer today,
   so give it its own build as a fixed value there, or it would show the new build under its name.
4. In `web/src/data/build-versions.json`, set `served` to the version the layers now hold. The test
   fails while it names another one.

**Version addresses.** The unprefixed pages show the served version; their URLs do not change when it
does, and only they are in the sitemap. `/beta/...` and `/ptr/...` (the `prefixes` in
`build-versions.json`, rewritten in `web/next.config.js`) show the same pages when that version is the
served one, with the canonical tag on the unprefixed page. Any other version's prefix shows one noindex
page saying the site holds no snapshot of it (`web/src/app/game-version/[id]`); no page is filled in
from another version's files. Showing two versions' data at once needs a second snapshot, which the site
does not have yet (`docs/2026-10-22-lane-version-routing-closeout.md`). The header label is information
only; the menu does not switch anything.

## Owner steps for the buckets

Done for production on 2026-10-18: public bucket `everloot-assets` at `https://assets.everloot.app`
(CORS GET/HEAD from everloot.app and www), private bucket `everloot-game-data`, an upload token (read and
write on both) and a site token (read-only, private bucket only), build 70450 uploaded, and the five
variables set (since 2026-10-29 the four `GAME_DATA_*` Worker secrets and the asset URL repository variable,
step 7). The code never creates a bucket, touches DNS or changes an account;
repeat these steps for a new build or another deployment.

1. **Public bucket.** In the Cloudflare dashboard, R2, create a bucket, for example
   `everloot-game-assets`. Keep it separate from the uploads bucket. Give it a public address:
   either a custom domain (for example `assets.everloot.app`, which needs a DNS record in the
   Everloot zone) or the free `r2.dev` address while testing. On it, allow CORS `GET` from
   `https://everloot.app` (and `http://localhost:3000` for local work), header `*`: the talent
   calculator reads `manifest.json` in the browser. The other pages read it on the server.
2. **Private bucket.** Create a second bucket, for example `everloot-game-data`, with **no** public
   address and no CORS. It holds the item facts.
3. **Upload key.** Create an R2 API token with *Object Read & Write* on those two buckets only. Keep
   the key id and secret out of git and out of the Worker; they are only for the upload.
4. **Server read key.** Create a second R2 API token with *Object Read only* on the private bucket
   only. This one goes into the Worker's secrets (step 7).
5. **Snapshot.** On a maintainer machine with the game's build available from the CDN, run
   `client-extract --refresh` (above) once for the build, so the snapshot has the item, map art and
   atlas tables. Then, with an install of the same build that has been logged in (so its hotfix cache is
   current), add the cache's item rows into a new snapshot and use that one in steps 6 and 8:

   ```
   npm run kb -- client-hotfixes data/client/<product>-<build>-<config>.sqlite --cache "<install>/_forever_/Cache/ADB/enUS/DBCache.bin" --out data/client/hotfixes/<product>-<build>-<config>.sqlite
   ```

   Keep the output's file name: the asset and name folders are named after the build, read from the snapshot.
6. **Extract and upload, one command.** In `web/`, with the upload key in the environment (never on
   the command line):

   ```
   export ASSETS_S3_ENDPOINT=https://<account id>.r2.cloudflarestorage.com
   export ASSETS_BUCKET=everloot-game-assets
   export ASSETS_PRIVATE_BUCKET=everloot-game-data
   export ASSETS_ACCESS_KEY_ID=...
   export ASSETS_SECRET_ACCESS_KEY=...
   node scripts/upload-game-assets.mjs --snapshot ../kb/data/client/<product>-<build>-<config>.sqlite --dry-run
   node scripts/upload-game-assets.mjs --snapshot ../kb/data/client/<product>-<build>-<config>.sqlite
   ```

   `--snapshot` runs `client-assets` first and prints its counts: icons extracted, encrypted
   skipped, tooltips resolved and unresolved, items recorded, map pictures made and skipped, and
   any frame piece that was not available. Read them. To upload folders you already extracted, give
   the public folder instead (the private one is found beside it):
   `node scripts/upload-game-assets.mjs ../kb/data/assets/<product>-<build>-<config>`.
   `--skip-items` uploads without the item facts (item links then stay plain).

   The script checks each folder against its list (nothing missing, nothing extra, every hash, only
   images and the manifest for the public bucket, only `items.json` and `items/<n>.json` for the
   private one), refuses a private bucket that is the public one, uploads eight files at a time,
   tries a failed file again up to four times, and uploads `manifest.json` and `items.json` last.
   Both land under `<product>-<build>-<config>/`, so each build has its own folder and an older page
   keeps working.

   **Re-uploading.** Files go up with a one-year `immutable` cache, and the script never deletes
   anything. Uploading changed files into a folder that is already live does not refresh browsers or
   the CDN, and files from an earlier run stay. A changed extract goes to a new build folder (a new
   build gives one by itself); to change one in place, delete the folder in the dashboard and purge
   the cache first. Removing anything is done in the dashboard.
7. **Turn it on.** The site runs as the Cloudflare Worker `everloot-web` (`web/wrangler.jsonc`). Set:
   - `NEXT_PUBLIC_GAME_ASSETS_URL`: the public address plus the build folder, no trailing slash, for
     example `https://assets.everloot.app/wow_classic_beta-70450-84bea423`. Read at build time, so it is
     the GitHub repository variable of that name (read by `.github/workflows/deploy-worker.yml`), and the
     same line in the environment of a deploy by hand (`npm run cf:deploy` from `web/`).
   - For item tooltips, Worker secrets (`npx wrangler secret put`, never with a `NEXT_PUBLIC_` prefix): `GAME_DATA_S3_ENDPOINT`
     (`https://<account id>.r2.cloudflarestorage.com`), `GAME_DATA_BUCKET` (`everloot-game-data`),
     `GAME_DATA_ACCESS_KEY_ID` and `GAME_DATA_SECRET_ACCESS_KEY` (the read-only key from step 4).
     The server reads `<GAME_DATA_BUCKET>/<build folder>/items.json`, where the build folder is the
     last part of `NEXT_PUBLIC_GAME_ASSETS_URL`, and only for the same build as the manifest.

   Redeploy the Worker (rerun the latest "Deploy the site to Cloudflare Workers" run, or deploy by hand). Open `/`, `/tools/talents/hunter`, `/database/drops`, `/tools/raid`, `/map` and
   `/changes`: the icons, pictures, banners and the credit line appear. Pages read the manifest and item files again at most once an
   hour. To turn it off, clear the variables and redeploy.
8. **Item names.** The category lists and item pages name an item before players do wherever the game
   files or the Warcraft Wiki name it ([data policy](DATA_POLICY.md), "Item names from the game files
   and the Warcraft Wiki"). In `kb/`, with the snapshot and a knowledge base or release that holds the
   wiki dump:

   ```
   npm run kb -- item-names data/client/<product>-<build>-<config>.sqlite --wiki data/release/<release>.sqlite
   ```

   It adds both sources to the name ledger (`data/item-names/ledger.json`, which only grows and stays on
   this machine), prints the count per tier and the mismatches, and writes the names to show to
   `data/assets/<product>-<build>-<config>-names/item-names.json`. Check the counts and a sample of the
   names in a pull request (names read from the hotfix cache are marked `hotfix` in the ledger), then upload that
   one file to the private bucket from `web/`, with the same
   upload key in the environment:

   ```
   node scripts/upload-item-names.mjs ../kb/data/assets/<product>-<build>-<config>-names/item-names.json --dry-run
   node scripts/upload-item-names.mjs ../kb/data/assets/<product>-<build>-<config>-names/item-names.json
   ```

   It goes to `<private bucket>/<build folder>/item-names.json` with a five-minute cache, so a re-run
   replaces it. The server reads it with the read-only key from step 7, only for the build of the
   committed client layer. Without it, every unconfirmed item reads "Item N".

   The server looks in the folder at the end of `NEXT_PUBLIC_GAME_ASSETS_URL`. If that is a re-extract of
   the same build under another name (production's ends in `-2`), add `--folder=<that folder>`; the script
   refuses a folder of another build. Then open an item page, such as `/database/items/25`, to check the name.

   Quest titles, item set names and spell names follow the same path ([data policy](DATA_POLICY.md),
   "Quest titles from the game files and the Warcraft Wiki" and "Item set and spell names from the game
   files"):

   ```
   npm run kb -- game-names data/client/<product>-<build>-<config>.sqlite --wiki data/release/<release>.sqlite
   ```

   It prints the counts and writes `wiki-npc-names.json` (schema `everloot.wiki-npc-names/2`, normalized NPC names to wiki page paths)
   and `wiki-spell-names.json` (legacy infobox ids; inert on the current dump), plus `quest-names.json`, `item-set-names.json` and `spell-names.json` beside
   `item-names.json`. Upload each one with the same script, dry run first. Without them, the pages read
   "Quest N", "item set N" and "spell N".

   NPC names need one or two unanimous install reports matching a name from a wiki `npcbox` page,
   using its name field or page title and the item name normalization. Three agreeing installs take
   precedence; disagreement or no match keeps "NPC N". Pages label and link the wiki source, including
   the same name in metadata, cards and sitemap eligibility. Reporter identities are never shown.
   Upload the version 2 NPC file to the private folder for the active build with the same script;
   an old version 1 NPC catalog is rejected by the website until replaced.

   To see what is still unnamed and why, run the gap report with the same two files:

   ```
   npm run kb -- name-gaps data/client/<product>-<build>-<config>.sqlite --wiki data/release/<release>.sqlite --out data/name-gaps.md
   ```

   For items, quests, item sets and spells it gives every id the source of its name, or, for an id without
   one, what would fill it: the addon's uploads, or no source yet. It lists ids, never names, and writes no
   name file; keep it local.
9. **Next build.** Repeat steps 5 to 8 with the new build. Check the counts against the last run
   before uploading; a jump in `iconsEncrypted`, `tooltipsUnresolved`, `mapsSkipped` or
   `loadingScreensSkipped`, or `logoExtracted` falling to 0, means Blizzard changed something.

If Blizzard asks for any of it to be removed, delete the build folders from both buckets and clear
the variables. The pages fall back to text by themselves.

## What to check on the site

At 1440 and 390 px wide:

- **Talents.** The icons sit inside the frames, the spec background shows behind each tree, gold
  means full, green means a point can be added, grey means locked, multi-rank talents show
  `rank/max` at the corner, the connector arrows are gold once the talent above is full, the tooltip
  opens on hover, keyboard focus and a long press (Escape closes it), and the credit line is under the
  trees. A multi-rank talent's tooltip shows the amount of the rank held and, between its first and last
  rank, a Next rank line with the next amount. Each talent's accessible name still says its rank and whether it is locked, and its tooltip
  text is read by a screen reader without hovering.
- **Items.** On the drops, vendor and auction pages each item link has its icon in front; hovering
  or tabbing to the link opens the tooltip with the name in its quality colour; Escape closes it.
  An item page shows the tooltip card under the title, and a spell icon beside "Created by" and
  "Reagent for" when the item has those relations. A category page such as
  `/database/items/weapons/one-handed-swords` shows an icon only on rows players have reported. The
  credit line is at the bottom. No browser request ever goes to the private bucket.
- **Raid builder.** Class icons in the slots and the class picker, tree icons beside the tree names,
  buff icons in the coverage tables.
- **Map.** The zone pictures sit exactly inside the zone outlines; "Game map art" turns them off and
  "Zones" turns the outlines off. The continent picture shows, and a zone's own picture appears
  once you zoom in over it. The
  continent's loading screen is above the map, and each entrance in the list has its small picture.
- **Banners.** On `/`, `/tools/raid`, `/map` and `/changes` the loading screen fills its strip
  without stretching, at 390 px too. On `/` the logo is crisp, the game's name, launch line and "Not
  affiliated with or endorsed by Blizzard Entertainment" are readable over the picture, and the
  credit line is under the banner.
- **Spell tooltips.** In the raid builder, tabbing to a buff's name or hovering it opens its tooltip;
  Escape closes it. On `/changes`, a talent or buff a post names is a link with its icon and tooltip.
