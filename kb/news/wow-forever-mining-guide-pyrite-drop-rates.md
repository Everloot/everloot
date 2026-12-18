---
slug: wow-forever-mining-guide-pyrite-drop-rates
title: "WoW: Forever Mining Guide: Pyrite Drop Rates from 663 Loots"
summary: "What 663 WoW: Forever mining loots gave: ore, stone, gems and the new Scarce Pyrite and Bauxite, plus where players mine and what Bountiful Harvest changes."
author: Everloot Team
published: 2026-12-17
updated: 2026-12-17
tags: [data-report, forever, mining]
sources:
  - title: "Blizzard: World of Warcraft: Forever Deep Dive Panel Recap (Bountiful Harvest)"
    url: https://news.blizzard.com/en-us/article/24303313/world-of-warcraft-forever-deep-dive-panel-recap
  - title: "Blizzard: WoW: Forever Hotfixes (running list, November 17 and 20 entries)"
    url: https://news.blizzard.com/en-us/article/24315281/wow-forever-hotfixes-december-16-2026
  - title: "Wowhead WoW: Forever database: Copper Vein, Tin Vein, Iron Deposit, Mithril Deposit (skill requirements)"
    url: https://www.wowhead.com/forever/object=1735
  - title: "Everloot: drop rates API (mining veins, data as of 2026-12-17 10:01 UTC)"
    url: https://everloot.app/api/rollups/drops
  - title: "Everloot: Mining gathering page (zones, trainers)"
    url: https://everloot.app/tools/professions/mining
status: published
hero:
  src: /news/heroes/wow-forever-mining-guide-pyrite-drop-rates/wow-forever-mining-guide-pyrite-drop-rates-clean.webp
  alt: "Everloot data chart: four ore veins, Copper, Tin, Iron and Mithril, each above a bar showing how often Pyrite came with a mining loot in WoW: Forever: 3.3% of 153 Copper loots, 1.6% of 129 Tin loots, 1.9% of 207 Iron loots and none in 174 Mithril loots, where Bauxite showed up in 1.7%. Headline: about 1 in 30 Copper loots had Pyrite. 663 loots, data as of December 17, 2026."
  thumb: /news/heroes/wow-forever-mining-guide-pyrite-drop-rates/wow-forever-mining-guide-pyrite-drop-rates-card.webp
  share: /news/heroes/wow-forever-mining-guide-pyrite-drop-rates/wow-forever-mining-guide-pyrite-drop-rates-share.png
---

**TL;DR:** [Pyrite](/database/items/249391), WoW: Forever's new Scarce mining material, showed up in 11 of 489 Copper, Tin and Iron loots (2.2%) recorded by Everloot players. Copper Veins did best at 3.3%, about 1 loot in 30. [Bauxite](/database/items/249425) appeared in 3 of 174 Mithril loots. Gems stay rare: Jade led with 4 of 207 Iron loots.

## How we counted

Every time you loot a vein, the addon records one loot window. Four vein types have passed 100 windows, the minimum we need before we publish a rate. Together they add up to 663. The numbers come from 5 to 7 installs per vein and are all marked "confirmed" in Everloot's [drop data](/database/drops). The 95% range is in brackets. Data is as of December 17, 2026, 10:01 UTC.

A window tells us whether an item was in the loot, not how many you got. So read "3.3%" as "Pyrite was in 3.3% of loots."

## Everloot data: what each vein gave

**[Copper Vein](/database/objects/1731)** (needs Mining 1): 153 loots, 7 installs

- [Copper Ore](/database/items/2770): every loot
- [Rough Stone](/database/items/2835): 74 of 153, 48% (41–56%)
- [Pyrite](/database/items/249391): 5, 3.3% (1.4–7.4%)
- [Malachite](/database/items/774): 2, 1.3%
- [Tigerseye](/database/items/818) and [Shadowgem](/database/items/1210): 1 each

**[Tin Vein](/database/objects/1732)** (needs Mining 65): 129 loots, 5 installs

- [Tin Ore](/database/items/2771): 128 of 129
- [Coarse Stone](/database/items/2836): 58, 45% (37–54%)
- [Pyrite](/database/items/249391): 2, 1.6% (0.4–5.5%)
- [Shadowgem](/database/items/1210) and [Lesser Moonstone](/database/items/1705): 1 each

**[Iron Deposit](/database/objects/1735)** (needs Mining 125): 207 loots, 7 installs

- [Iron Ore](/database/items/2772): every loot
- [Heavy Stone](/database/items/2838): 77, 37% (31–44%)
- [Pyrite](/database/items/249391) and [Jade](/database/items/1529): 4 each, 1.9% (0.8–4.9%)
- [Lesser Moonstone](/database/items/1705) and [Citrine](/database/items/3864): 1 each

**[Mithril Deposit](/database/objects/2040)** (needs Mining 175): 174 loots, 5 installs

- [Mithril Ore](/database/items/3858): 173 of 174
- [Solid Stone](/database/items/7912): 60, 34% (28–42%)
- [Black Vitriol](/database/items/9262): 4, 2.3% (0.9–5.8%)
- [Bauxite](/database/items/249425): 3, 1.7% (0.6–4.9%)
- [Citrine](/database/items/3864) and [Aquamarine](/database/items/7909): 1 each

Skill requirements are from Wowhead's WoW: Forever database.

## What the numbers say

- **Pyrite is a low-level find.** We saw it on Copper, Tin and Iron, but not once in 174 Mithril loots. Copper had the best rate in our sample. The ranges overlap, though, so don't skip Tin or Iron to chase it.
- **Stone gets rarer as you climb.** In this sample, Rough Stone came with about half of Copper loots. Solid Stone came with about a third of Mithril loots.
- **Don't farm for gems.** No gem showed up in more than 4 loots on any vein. If you need a specific one, check the auction house first.
- **Bauxite waits for higher veins.** We saw it on Mithril (3 of 174) and once on a Gold Vein, never on Copper, Tin or Iron. Gold has only 24 loots, so no rate there yet.

## What Pyrite is for

Everloot reads recipes from the game files (build 1.60.1.71346, unconfirmed until players report them). Fifteen of them call for Pyrite:

- **Tailoring, 9 recipes:** Shining and Filigreed Shining gear, from [Shining Boots](/database/spells/1257375) (1 Pyrite) to [Shining Leggings](/database/spells/1257424) (8). The [Shining Gown](/database/spells/1257411) takes 6.
- **Enchanting, 4:** including [Enchant Weapon - Insight](/database/spells/1248757) (4 Pyrite).
- **Alchemy, 1:** [Sulfuric Acid](/database/spells/1249633) (2 Pyrite).
- **Engineering, 1:** the [9-60 Battery Pack](/database/spells/1293088) (1 Pyrite).

None of the fifteen are Blacksmithing recipes. A tailor who wants all nine needs 36 Pyrite.

## Bountiful Harvest and Scarce materials

Pyrite and Bauxite are Scarce materials. Blizzard named the Legacy talent that helps:

> "In Professions, players can find the legacy talent “Bountiful Harvest” to increase the materials gathered from mining, herbalism, or skinning."

That's from the [Deep Dive panel recap](https://news.blizzard.com/en-us/article/24303313/world-of-warcraft-forever-deep-dive-panel-recap). Everloot's [Legacy perk planner](/tools/legacy) reads the game files as 20% more likely to find Scarce materials per rank, up to 100% at rank 5 (unconfirmed). Our rates above don't separate players with and without it.

## Where Everloot players mine

The [Mining page](/tools/professions/mining) lists a zone once 3 installs place an ore spot there:

- [Hillsbrad Foothills](/database/zones/1424-hillsbrad-foothills) (7 installs): Copper, Tin and Iron, the most agreement so far
- [The Barrens](/database/zones/1413-the-barrens) and [Durotar](/database/zones/1411-durotar) (5 installs each): Copper
- [Thousand Needles](/database/zones/1441-thousand-needles) (5 installs): Tin and Iron
- [Desolace](/database/zones/1443-desolace) (4 installs): Iron
- [Redridge Mountains](/database/zones/1433-redridge-mountains) (3 installs): Copper

Pyrite has turned up in all of these except Redridge. No zone has enough Mithril reports to list yet.

## What Blizzard changed for miners

From the [running hotfix list](https://news.blizzard.com/en-us/article/24315281/wow-forever-hotfixes-december-16-2026):

- **November 17:** miners can track Spectral Iron Ore, and it spawns more often. Rockpiles for the quest "Step One: Rock" now show under Find Minerals while you're on it.
- **November 20:** Toron Rockhoof's forge and anvil in the Summit of Eternity now work for smelting and blacksmithing.

## What we don't know yet

- **Higher veins.** [Silver](/database/objects/1733) (35 loots), [Gold](/database/objects/1734) (24), [Small Thorium](/database/objects/324) (58) and [Rich Thorium](/database/objects/175404) (53) are all under 100, so no rates yet. That includes [Pitchblende](/database/items/249426).
- **Quantity.** We can't tell how many ore or Pyrite you get per loot.
- **Respawn times.** Uploads don't record them.

## Related

- [WoW: Forever disenchanting guide](/news/wow-forever-disenchanting-guide-green-armor)
- [WoW: Forever fishing guide: catch rates](/news/wow-forever-fishing-guide-catch-rates)
- [Most played class and race: December census](/news/wow-forever-most-played-class-race-census)

**Help the DB grow:** install the [Everloot addon](/addon) and mine with it on. Every loot adds to these numbers, and Silver, Gold and Thorium rates unlock at 100 loots each.
