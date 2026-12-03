"""This contract covers rank spells that the Forever trainer exports did not mark as steps."""
import json
import runpy
import sqlite3
import unittest
from pathlib import Path
from unittest.mock import patch


class RankDataTest(unittest.TestCase):
    def test_rank_spell_uses_its_client_tier_and_exact_trainer_observation(self):
        module = runpy.run_path(str(Path(__file__).with_name("build-profession-guide-data.py")))
        compile_ranks = module["profession_ranks"]
        db = sqlite3.connect(":memory:")
        db.execute("create table client_rows (id integer, tbl text, raw text)")
        rows = []
        for skill, spells in ((171, [1, 2, 3, 4]), (202, [11, 12, 13, 14])):
            rows.append(("SkillRaceClassInfo", {"SkillID": skill, "SkillTierID": 41}))
            for rank, spell in enumerate(spells, 1):
                rows.append(("SpellEffect", {"SpellID": spell, "Effect": 118, "EffectMiscValue": [skill], "EffectBasePointsF": rank}))
        db.executemany("insert into client_rows values (?, ?, ?)", (
            (index, name, json.dumps(record)) for index, (name, record) in enumerate(rows)
        ))
        meals = {str(rank): {str(cap): 1} for rank, cap in enumerate((75, 150, 225, 300), 1)}
        sources = {
            "game_rules": {"171": meals, "202": {key: meals[key] for key in ("1", "2", "3")}},
            "trainers": {"52": {"services": {
                "13": {"skill": "Engineering", "skillRank": 125, "level": 20, "cost": 5000},
                "14": {"skill": "Engineering", "skillRank": 200, "level": 35, "cost": 50000},
            }}},
        }
        quests = {qid: ["spell", spell, 71139, "2026-11-26", 35, []]
            for qid, spell in ((6610, 18260), (6607, 18248), (6622, 10846), (6624, 10846))}
        with patch.dict(compile_ranks.__globals__, {
            "source_rows": lambda _folder, _build, name, **kwargs: (sources[name], "2026-11-26"),
            "EG_BUILDS": (71139,),
        }):
            stops = compile_ranks(db, None, {171: "Alchemy", 202: "Engineering"}, quests)[202]
        self.assertEqual(stops[-2]["source"]["npcIds"], [52])
        self.assertEqual(stops[-2]["source"]["minimumSkill"], 125)
        self.assertEqual(stops[-1]["nextCap"], 300)
        self.assertEqual(stops[-1]["source"]["minimumLevel"], 35)


if __name__ == "__main__":
    unittest.main()
