-- Zones where three or more installs found ore or herbs, from Everloot's public gathering pages. Generated: do
-- not edit. Regenerate with: python scripts/build-gather-zones.py <mining.html> <herbalism.html>
-- Data from Everloot (https://everloot.app), CC BY-SA 4.0. Zones only: no position is in this file.
-- map: the zone's map id. installs: how many agree. skill: the lowest gathering skill seen there, not a
-- requirement; missing when unknown. nodes: kinds of node. items: the ores or herbs that came out of them; an
-- empty list means not known yet. ores, herbs: the items the suggested farms may name.
local E = Everloot
E.GATHER_ZONES = {
  asOf = "2026-12-28",
  minInstalls = 3,
  zones = {
    { map = 1411, kind = "ore", installs = 5, nodes = { 1731 }, items = { 2770, 249391 } },
    { map = 1413, kind = "ore", installs = 5, nodes = { 1731, 3763 }, items = { 2770, 249391 } },
    { map = 1424, kind = "ore", installs = 8, skill = 44, nodes = { 1731, 1732, 1735 }, items = { 2770, 2771, 2772, 249391 } },
    { map = 1433, kind = "ore", installs = 3, nodes = { 2055 }, items = {} },
    { map = 1441, kind = "ore", installs = 6, nodes = { 1732, 1735 }, items = { 2771, 2772, 249391 } },
    { map = 1443, kind = "ore", installs = 4, nodes = { 1735 }, items = { 2772, 249391 } },
  },
  ores = {
    2770, 2771, 2772, 2775, 2776, 3858, 7911, 10620, 11370, 18562, 249391,
  },
  herbs = {
    765, 785, 2447, 2449, 2450, 2452, 2453, 3355, 3356, 3357, 3358, 3369, 3818, 3819, 3820, 3821, 4625, 8153,
    8831, 8836, 8838, 8839, 8845, 8846, 13463, 13464, 13465, 13466, 13467, 13468, 19726, 19727, 234012, 248821,
    248822, 248823, 249274, 249399, 249424, 251647, 251650, 268415, 268416, 268417, 268418,
  },
}
