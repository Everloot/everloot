/**
 * Places a chat sentence can name in any case, without "The": the public map's zones, continents, dungeon entrances and
 * flight points, then a few towns with none. A short copy, so the chat page does not load the map data; the test beside
 * it fails when the map gains a name this list lacks.
 */
export const PLACE_NAMES: readonly string[] = [
  "Aerie Peak", "Ahn'Qiraj Temple", "Alterac Mountains", "Arathi", "Arathi Highlands", "Ashenvale", "Astranaar",
  "Auberdine", "Azshara", "Badlands", "Barrens", "Blackfathom Deeps", "Blackrock Depths", "Blackrock Spire",
  "Blackwing Lair", "Blasted Lands", "Bloodvenom Post", "Booty Bay", "Brackenwall Village", "Burning Steppes",
  "Camp Mojache", "Camp Taurajo", "Cenarion Hold", "Chillwind Camp", "Crossroads", "Crown Guard Tower", "Darkshire",
  "Darkshore", "Darnassus", "Deadmines", "Deadwind Pass", "Desolace", "Dire Maul", "Dun Morogh", "Durotar",
  "Duskwood", "Dustwallow Marsh", "Eastern Kingdoms", "Eastern Plaguelands", "Eastwall Tower", "Elwynn",
  "Elwynn Forest", "Everlook", "Feathermoon", "Felwood", "Feralas", "Flame Crest", "Freewind Post", "Gadgetzan",
  "Gnomeregan", "Grom'gol", "Hammerfall", "Hillsbrad", "Hillsbrad Foothills", "Hinterlands", "Ironforge", "Kalimdor",
  "Kargath", "Lakeshire", "Light's Hope Chapel", "Loch Modan", "Maraudon", "Marshal's Refuge", "Menethil Harbor",
  "Molten Core", "Moonglade", "Morgan's Vigil", "Mulgore", "Nethergarde Keep", "Nighthaven", "Nijel's Point",
  "Northpass Tower", "Onyxia's Lair", "Orgrimmar", "Plaguewood Tower", "Ragefire Chasm", "Ratchet", "Razorfen Downs",
  "Razorfen Kraul", "Redridge", "Redridge Mountains", "Refuge Pointe", "Revantusk Village", "Ruins of Ahn'Qiraj",
  "Rut'theran Village", "Scarlet Monastery", "Scholomance", "Searing Gorge", "Sentinel Hill", "Sepulcher",
  "Shadowfang Keep", "Shadowprey Village", "Silithus", "Silverpine Forest", "Southshore", "Splintertree Post",
  "Stonard", "Stonetalon Mountains", "Stonetalon Peak", "Stormwind", "Stormwind City", "Stormwind Stockade",
  "Stranglethorn", "Stranglethorn Vale", "Stratholme", "Sun Rock Retreat", "Sunken Temple", "Swamp of Sorrows",
  "Talonbranch Glade", "Talrendis Point", "Tanaris", "Tarren Mill", "Teldrassil", "Thalanaar", "Thelsamar",
  "Theramore", "Thorium Point", "Thousand Needles", "Thunder Bluff", "Tirisfal", "Tirisfal Glades", "Uldaman",
  "Un'Goro Crater", "Undercity", "Valormok", "Wailing Caverns", "Western Plaguelands", "Westfall", "Wetlands",
  "Winterspring", "Zoram'gar Outpost", "Zul'Farrak", "Zul'Gurub",
  // Towns and landmarks without a flight point.
  "Ambermill", "Blackrock Mountain", "Bloodhoof Village", "Brill", "Dalaran", "Deathknell", "Dolanaar", "Goldshire",
  "Hearthglen", "Karazhan", "Kharanos", "Moonbrook", "Razor Hill", "Shadowglen", "Stonewatch", "Strahnbrad",
];
