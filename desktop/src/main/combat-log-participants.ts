import { isCombatLogPlayerGuid, type CombatLogParticipant, type CombatLogSpellSummary } from "../shared/combat-log";

const MAX_PARTICIPANTS = 99;
const MAX_SPELLS_PER_FIGHT = 2048;
const MAX_SPELLS_PER_PLAYER = 256;
const MAX_OWN_SUMMONS = 128;

// Log-layout flags are relative to the logger. Keep GUIDs internal and require explicit group evidence.
// https://wowcoach.gg/docs/combat-log/line-format
const commonFields = /^([^,\s"]+),("(?:[^"\r\n]|"")*"|nil),(0x[0-9a-f]{1,8}),((?:0x[0-9a-f]{1,8})|0),([^,\s"]+),("(?:[^"\r\n]|"")*"|nil),(0x[0-9a-f]{1,8}),(?:0x[0-9a-f]{1,8}|0)(?:,(.*))?$/i;
const damages = new Set(["RANGE_DAMAGE", "SPELL_DAMAGE", "SPELL_PERIODIC_DAMAGE", "SWING_DAMAGE", "DAMAGE_SHIELD", "ENVIRONMENTAL_DAMAGE"]);
const heals = new Set(["SPELL_HEAL", "SPELL_PERIODIC_HEAL"]);
const utility = new Map<string, "casts" | "interrupts" | "dispels">([
  ["SPELL_CAST_SUCCESS", "casts"], ["SPELL_INTERRUPT", "interrupts"], ["SPELL_DISPEL", "dispels"], ["SPELL_STOLEN", "dispels"],
]);

/** The log's own, friendly, player-controlled player. Pet and party flags do not qualify. */
export function loggingPlayerGuids(fields: string): string[] {
  const common = commonFields.exec(fields);
  if (!common) return [];
  return [[common[1], common[3]], [common[5], common[7]]].flatMap(([guid, flags]) =>
    isCombatLogPlayerGuid(guid) && (Number(flags) & 0xffff) === 0x511 ? [guid.toUpperCase()] : []);
}

type Amount = "damageDone" | "damageTaken" | "healingDone";
type Side = CombatLogParticipant["side"];
type Participant = Omit<CombatLogParticipant, "spells"> & {
  spells: Map<number, CombatLogSpellSummary>;
  unreadable: Set<Amount>;
  eventCount: number;
};

function name(value: string): string | null {
  if (!value.startsWith('"') || !value.endsWith('"') || value.length > 258) return null;
  const text = value.slice(1, -1).replaceAll('""', '"');
  return text && !isCombatLogPlayerGuid(text) && !/[\u0000-\u001f\u007f]/.test(text) ? text : null;
}

function integer(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const result = Number(value);
  return Number.isSafeInteger(result) ? result : null;
}

function columns(fields: string): string[] {
  const values: string[] = [];
  const field = /("(?:[^"\r\n]|"")*"|[^",\r\n]*)(,|$)/y;
  while (values.length < 34) {
    const match = field.exec(fields);
    if (!match) return [];
    values.push(match[1]);
    if (!match[2]) return values;
  }
  return [];
}

function damageAmount(event: string, fields: string[]): number | null {
  // Forever v22 damage follows 19 advanced fields, after the three spell fields if present.
  // https://sam-dumont.github.io/wow-mcp/self-host/contract/#wow-combatlog
  const swing = event === "SWING_DAMAGE";
  const environmental = event === "ENVIRONMENTAL_DAMAGE";
  if (fields.length !== (swing ? 29 : environmental ? 30 : 33)) return null;
  const index = swing ? 19 : environmental ? 20 : 22;
  const amount = integer(fields[index]);
  const overkill = fields[index + 2] === "-1" ? 0 : integer(fields[index + 2]);
  return amount !== null && overkill !== null && overkill <= amount ? amount - overkill : null;
}

function healingAmount(fields: string[]): number | null {
  // The fixture from a Forever reader documents 3 spell fields, 19 advanced fields, and five healing fields.
  // https://github.com/sam-dumont/wow-mcp/blob/main/tests/test_fight_detail.py
  if (fields.length !== 27) return null;
  const amount = integer(fields[23]);
  const overheal = integer(fields[24]);
  return amount !== null && overheal !== null && overheal <= amount ? amount - overheal : null;
}

function recordAmount(actor: Participant, key: Amount, amount: number | null): void {
  if (actor.unreadable.has(key)) return;
  const total = amount === null ? null : (actor[key] ?? 0) + amount;
  if (total === null || !Number.isSafeInteger(total)) {
    actor.unreadable.add(key);
    actor[key] = null;
  } else actor[key] = total;
}

export function combatLogParticipants(selectedGuid: string, arena: boolean) {
  const selectedKey = selectedGuid.toUpperCase();
  const actors = new Map<string, Participant>();
  let spellCount = 0;
  let detailLimited = false;
  const ownSummons = new Set<string>();
  let petDamage: number | null | undefined;
  let lastOwnCast: number | undefined;
  let ownCastGapMs: number | undefined;
  let untimedOwnCast = false;

  function addPetDamage(amount: number | null) {
    if (petDamage === null) return;
    const total = amount === null ? null : (petDamage ?? 0) + amount;
    petDamage = total !== null && Number.isSafeInteger(total) ? total : null;
  }

  function ownedUnit(guid: string, flags: string) {
    const bits = Number(flags) & 0xffff;
    return guid.length <= 96 && /^(?:pet|creature)-[a-z0-9-]+$/i.test(guid) && (bits === 0x1111 || bits === 0x2111);
  }

  function observe(guid: string, side: Side, displayName: string | null) {
    const key = guid.toUpperCase();
    const previous = actors.get(key);
    if (previous) {
      previous.name ??= displayName;
      if (side === "group" || previous.side === "unknown") previous.side = side;
      return previous;
    }
    const selected = key === selectedKey;
    if (actors.size >= (selected || actors.has(selectedKey) ? MAX_PARTICIPANTS : MAX_PARTICIPANTS - 1)) {
      detailLimited = true;
      return;
    }
    const actor: Participant = {
      name: displayName, selected, side, damageDone: null, damageTaken: null, healingDone: null,
      casts: 0, interrupts: 0, dispels: 0, buffs: 0, debuffs: 0, deaths: 0, killingBlows: 0,
      spells: new Map(), unreadable: new Set(), eventCount: 0,
    };
    actors.set(key, actor);
    return actor;
  }

  function actorFrom(guid: string, flags: string, displayName: string) {
    if (!isCombatLogPlayerGuid(guid)) return;
    const bits = Number(flags);
    const affiliation = bits & 0x0f;
    const key = guid.toUpperCase();
    if (key === selectedKey || affiliation === 0x02 || affiliation === 0x04) return observe(guid, "group", name(displayName));
    if (arena && affiliation === 0x08 && (bits & 0xf0) === 0x40) return observe(guid, "opponent", name(displayName));
    // Match actors already admitted by group or combatant metadata even when a later action omits their side.
    if (actors.has(key)) return observe(guid, "unknown", name(displayName));
  }

  function spell(actor: Participant, id: number, label: string | null) {
    const present = actor.spells.get(id);
    if (present) {
      present.name ??= label;
      return present;
    }
    if (spellCount >= MAX_SPELLS_PER_FIGHT || actor.spells.size >= MAX_SPELLS_PER_PLAYER) {
      detailLimited = true;
      return;
    }
    const row = { spellId: id, name: label, damage: 0, hits: 0, healing: 0, casts: 0, interrupts: 0, dispels: 0, buffs: 0, debuffs: 0 };
    actor.spells.set(id, row);
    spellCount++;
    return row;
  }

  function push(event: string, fields: string, at?: number | null) {
    if (event === "COMBATANT_INFO") {
      const guid = fields.slice(0, fields.indexOf(","));
      if (isCombatLogPlayerGuid(guid)) observe(guid, guid.toUpperCase() === selectedKey ? "group" : "unknown", null);
      return;
    }
    const damage = damages.has(event);
    const healing = heals.has(event);
    const counter = utility.get(event);
    const aura = event === "SPELL_AURA_APPLIED";
    const death = event === "UNIT_DIED";
    const kill = event === "PARTY_KILL";
    const summon = event === "SPELL_SUMMON";
    if (!damage && !healing && !counter && !aura && !death && !kill && !summon) return;
    const units = commonFields.exec(fields);
    if (!units) {
      // A truncated hit can invalidate a known player's outgoing total without losing everyone else's totals.
      if (damage || healing) {
        const first = fields.slice(0, fields.indexOf(","));
        const actor = actors.get(first.toUpperCase());
        if (actor) recordAmount(actor, damage ? "damageDone" : "healingDone", null);
        if (damage && ownSummons.has(first.toUpperCase())) addPetDamage(null);
      }
      return;
    }

    const [, srcGuid, srcName, srcFlags, , dstGuid, dstName, dstFlags, payload = ""] = units;
    if (summon) {
      if (!ownedUnit(dstGuid, dstFlags)) return;
      const unit = dstGuid.toUpperCase();
      if (srcGuid.toUpperCase() !== selectedKey || (Number(srcFlags) & 0xffff) !== 0x511) ownSummons.delete(unit);
      else if (ownSummons.size < MAX_OWN_SUMMONS && integer(columns(payload)[0])) ownSummons.add(unit);
      return;
    }
    const source = actorFrom(srcGuid, srcFlags, srcName);
    const target = actorFrom(dstGuid, dstFlags, dstName);
    const candidatePet = damage && event !== "ENVIRONMENTAL_DAMAGE" && ownedUnit(srcGuid, srcFlags);
    if (!source && !target && !candidatePet) return;
    if (death) { if (target) target.deaths++; return; }
    if (kill) {
      if (source && source !== target && (!arena || isCombatLogPlayerGuid(dstGuid))) source.killingBlows++;
      return;
    }

    const fieldsAfterUnits = columns(payload);
    const id = event === "SWING_DAMAGE" ? 0 : integer(fieldsAfterUnits[0]);
    const label = id === 0 ? null : name(fieldsAfterUnits[1] ?? "");
    if (damage) {
      const amount = damageAmount(event, fieldsAfterUnits);
      if (candidatePet) {
        const unit = srcGuid.toUpperCase();
        const advancedStart = event === "SWING_DAMAGE" ? 0 : 3;
        const sourceBlock = amount !== null && fieldsAfterUnits[advancedStart]?.toUpperCase() === unit;
        const owner = sourceBlock ? fieldsAfterUnits[advancedStart + 1]?.toUpperCase() : undefined;
        // A target's advanced block can identify its owner, so accept only a block explicitly about the source.
        if (owner === selectedKey || (ownSummons.has(unit) && !isCombatLogPlayerGuid(owner))) addPetDamage(id === null ? null : amount);
      }
      if (target) recordAmount(target, "damageTaken", amount);
      if (!source) return;
      if (payload) source.eventCount++;
      recordAmount(source, "damageDone", id === null ? null : amount);
      if (id === null || amount === null) return;
      const row = spell(source, id, label);
      if (row) {
        if (!Number.isSafeInteger(row.damage + amount)) { detailLimited = true; return; }
        row.damage += amount;
        row.hits++;
      }
    } else if (healing && source) {
      if (payload) source.eventCount++;
      const amount = healingAmount(fieldsAfterUnits);
      recordAmount(source, "healingDone", id && amount !== null ? amount : null);
      if (!id || amount === null) return;
      const row = spell(source, id, label);
      if (row) {
        if (!Number.isSafeInteger(row.healing + amount)) { detailLimited = true; return; }
        row.healing += amount;
      }
    } else if (source && id) {
      const counterKey = counter ?? (fieldsAfterUnits[3] === "BUFF" ? "buffs" : fieldsAfterUnits[3] === "DEBUFF" ? "debuffs" : null);
      if (!counterKey || ((counter === "interrupts" || counter === "dispels") && !integer(fieldsAfterUnits[3]))) return;
      source[counterKey]++;
      if (counterKey === "casts" && source.selected) {
        if (at == null || (lastOwnCast !== undefined && at < lastOwnCast)) untimedOwnCast = true;
        else {
          if (lastOwnCast !== undefined) ownCastGapMs = Math.max(ownCastGapMs ?? 0, at - lastOwnCast);
          lastOwnCast = at;
        }
      }
      const row = spell(source, id, label);
      if (row) row[counterKey]++;
    }
  }

  function pushObservedPlayerDamage(event: string, fields: string): boolean {
    if (!damages.has(event) || event === "ENVIRONMENTAL_DAMAGE") return false;
    const units = commonFields.exec(fields);
    if (!units) return false;
    const [, srcGuid, , srcFlags, , dstGuid, , dstFlags, payload = ""] = units;
    if (!isCombatLogPlayerGuid(srcGuid) || !isCombatLogPlayerGuid(dstGuid)) return false;

    const sourceSelected = srcGuid.toUpperCase() === selectedKey;
    const targetSelected = dstGuid.toUpperCase() === selectedKey;
    if (sourceSelected === targetSelected) return false;
    const own = Number(sourceSelected ? srcFlags : dstFlags) & 0xffff;
    const other = Number(sourceSelected ? dstFlags : srcFlags) & 0xffff;
    // The lower bits identify the unit, ignoring target and other UI markers. Require Mine + Friendly
    // + player control + player type on the selected GUID and Outsider + Hostile + the same type on the other.
    if (own !== 0x511 || other !== 0x548) return false;

    const suffix = columns(payload);
    if ((event !== "SWING_DAMAGE" && !integer(suffix[0])) || damageAmount(event, suffix) === null) return false;
    push(event, fields);
    return true;
  }

  function summary() {
    const selected = actors.get(selectedKey);
    if (!selected) return;
    const sideOrder = { group: 0, opponent: 1, unknown: 2 };
    const participants = [...actors.values()].map(({ spells, unreadable: _unreadable, eventCount: _eventCount, ...actor }) => ({
      ...actor,
      spells: [...spells.values()].sort((a, b) => b.damage - a.damage || b.healing - a.healing || b.casts - a.casts || a.spellId - b.spellId),
    })).sort((a, b) => Number(b.selected) - Number(a.selected) || sideOrder[a.side] - sideOrder[b.side] ||
      (b.damageDone ?? -1) - (a.damageDone ?? -1) || (b.healingDone ?? -1) - (a.healingDone ?? -1));
    return { participants, detailLimited, selected, petDamage, ownCastGapMs: untimedOwnCast ? undefined : ownCastGapMs };
  }

  return { push, pushObservedPlayerDamage, summary };
}
