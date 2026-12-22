-- Days in Blizzard's hotfix article (no other post is checked yet), for the mark under an item's price chart. Every row was opened and read on the
-- page it links to; the date is the one that page gives, and the label is our own list of the areas it covers, not
-- Blizzard's title or text. A post nobody opened and checked is left out. A mark dates a post; it never explains a price.
-- To add rows: open the post on Blizzard's site, take its date from there, then move `through` to the last day checked.
local HOTFIXES = "https://worldofwarcraft.blizzard.com/en-us/news/24315281"

Everloot.OfficialPosts = {
  from = "2026-11-05",
  through = "2026-12-18",
  posts = {
    { day = "2026-12-18", label = "hotfixes for camping, dungeons, mounts, items", url = HOTFIXES },
    { day = "2026-12-17", label = "hotfixes for herbs, recipes, enchanting, dungeons, holidays", url = HOTFIXES },
    { day = "2026-12-16", label = "hotfixes for raid tuning, items, quests", url = HOTFIXES },
    { day = "2026-12-15", label = "hotfixes for classes, dungeons", url = HOTFIXES },
    { day = "2026-12-14", label = "hotfixes for classes, raids, items, quests", url = HOTFIXES },
    { day = "2026-12-11", label = "hotfixes for classes, alchemy, enchanting, rewards", url = HOTFIXES },
    { day = "2026-12-10", label = "hotfixes for classes, dungeons, raids", url = HOTFIXES },
    { day = "2026-12-09", label = "hotfixes for dungeons, items, enchanting, quests", url = HOTFIXES },
    { day = "2026-12-08", label = "hotfixes for classes, items, engineering, tailoring, quests", url = HOTFIXES },
    { day = "2026-12-07", label = "hotfixes for classes, dungeons, items", url = HOTFIXES },
    { day = "2026-12-04", label = "hotfixes for classes, dungeons, quests", url = HOTFIXES },
    { day = "2026-12-03", label = "hotfixes for classes, dungeons, items, fishing, quests", url = HOTFIXES },
    { day = "2026-12-01", label = "hotfixes for classes, dungeons, PvP", url = HOTFIXES },
    { day = "2026-11-25", label = "hotfixes for classes, dungeons", url = HOTFIXES },
    { day = "2026-11-23", label = "hotfixes for classes, items, cooking, engineering, leatherworking", url = HOTFIXES },
    { day = "2026-11-20", label = "hotfixes for classes, dungeons, items, professions, quests", url = HOTFIXES },
    { day = "2026-11-19", label = "hotfixes for camping, classes, dungeons, items, quests", url = HOTFIXES },
    { day = "2026-11-17", label = "hotfixes for camping, dungeons, items, PvP, blacksmithing, herbalism, skinning", url = HOTFIXES },
    { day = "2026-11-16", label = "hotfixes for camping, classes, dungeons, items", url = HOTFIXES },
    { day = "2026-11-13", label = "hotfixes for classes, dungeons, NPCs", url = HOTFIXES },
    { day = "2026-11-11", label = "hotfixes for classes, items, professions", url = HOTFIXES },
    { day = "2026-11-10", label = "hotfixes for classes", url = HOTFIXES },
    { day = "2026-11-09", label = "hotfixes for classes, dungeons", url = HOTFIXES },
    { day = "2026-11-06", label = "hotfixes for classes, dungeons, items, leatherworking, quests", url = HOTFIXES },
    { day = "2026-11-05", label = "hotfixes for NPCs, items, PvP, quests", url = HOTFIXES },
  },
}
