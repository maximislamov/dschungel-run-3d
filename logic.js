// Dschungel Run 3D - Spiellogik (rein, ohne DOM/three.js). Läuft auch in Node-freien Tests.
export const SAVE_KEY = 'jungleRun3d.v1';
export const SAVE_VERSION = 1;

// ---------- Welt / Laufen ----------
export const LANES = 3;
export const LANE_WIDTH = 2.2;          // Meter je Spur
export const SPEED_START = 10;          // m/s
export const SPEED_FAST = 26;           // ab hier bleiben Sprung- und Rutschdauer konstant
export const SPEED_GROWTH = 0.00625;    // m/s pro Meter -> 26 m/s ab 2560 m, dann asymptotisch Richtung SPEED_LIMIT
export const SPEED_LIMIT = 42;          // asymptotisch, kein harter Stopp
const FAST_DISTANCE = (SPEED_FAST - SPEED_START) / SPEED_GROWTH; // 2560 m
export const LANE_TIME = 0.15;          // Sekunden je Spur (2-Spur-Wechsel ~0.3 s)
// Generator-Zeitbudget (Fairness): Reaktion + Wischgeste nach dem Passieren der vorigen Reihe
export const REACT_TIME = 0.5;
export const LANE_PLAN_TIME = 0.2;      // je zu wechselnder Spur (Geste + Weg)
export const MIN_ROW_TIME = 0.65;       // Mindestabstand zweier Reihen in Sekunden (auch bei Höchsttempo)
export const COMBO_TIME = 0.1;          // Zuschlag: Spurwechsel UND Sprung/Rutschen
export const JUMP_PEAK = 1.6;
export const JUMP_TIME = 0.65;          // Flugdauer bei Starttempo
export const JUMP_TIME_FAST = 0.56;     // Flugdauer bei Höchsttempo (knackiger, Sprungweite bleibt beherrschbar)
export const GRAVITY = 8 * JUMP_PEAK / (JUMP_TIME * JUMP_TIME); // ~30.3 (Basis bei Starttempo)
export const JUMP_VY = GRAVITY * JUMP_TIME / 2;                 // ~9.8
export const FAST_FALL = -22;           // Swipe runter in der Luft
export const SLIDE_TIME = 0.7;          // Rutschdauer bei Starttempo
export const SLIDE_TIME_FAST = 0.6;     // bei Höchsttempo
export const JUMP_BUFFER = 0.16;        // Sprung kurz vor der Landung wird vorgemerkt
export const LOW_TOP = 0.95;            // LOW: Hindernis oben bei ~0.95 m -> Sprung nötig
export const LOW_CLEAR = 0.6;           // Füße über dieser Höhe = LOW frei (verzeihende Hitbox)
export const HIGH_GAP = 0.9;            // HIGH: Lücke unten ~0.9 m -> nur Rutschen
export const PLAYER_HEIGHT = 1.7;
export const PLAYER_HALF_Z = 0.3;       // halbe Körpertiefe für die Kollision
// Hitboxen: halfZ = halbe Tiefe (verzeihend kleiner als das Modell), laneTol = seitlicher Abstand in Spuren,
// ab dem man vorbei ist (BLOCK schmal ~0.85 m, LOW/HIGH ganze Spurbreite)
export const HITBOX = {
  low: { halfZ: 0.3, laneTol: 0.38 },
  high: { halfZ: 0.2, laneTol: 0.38 },
  block: { halfZ: 0.3, laneTol: 0.3 }
};
// Tier-Varianten der drei Arten: gleiche Regeln und Hitboxen, nur anderes Aussehen und anderer Absturz.
// Die erste Variante je Art ist die klassische (LOW Baumstamm, HIGH Tor, BLOCK Totem), s. obstacleVariant().
export const OBSTACLE_VARIANTS = { low: ['log', 'croc'], high: ['gate', 'plane', 'eagle'], block: ['totem', 'rhino'] };
export const VARIANT_NAMES = { log: 'Baumstamm', croc: 'Krokodil', gate: 'Tor', plane: 'Flugzeug', eagle: 'Adler', totem: 'Totem', rhino: 'Nashorn' };
export const ANIMAL_START = 60;         // Meter: davor nur klassische Hindernisse
export const BOUNCE_TIME = 0.4;         // Spurwechsel auf BLOCK, der näher als diese Zeit ist -> Abprallen
export const HIT_Z = 0.45;              // (alt) Kollisionsabstand vor Hindernis-Mitte, nur noch als Referenz
export const COIN_COLLECT = 0.62;
export const COIN_Y = 0.55;             // Höhe von Boden-Münzen
export const PICKUP_COLLECT = 0.9;
export const MAGNET_RANGE = 6;
export const SHIELD_INVULN = 1.2;       // kurze Unverwundbarkeit nach Schild-Treffer
export const OBSTACLE_AHEAD = 170;      // Generator-Vorschau in Metern
export const COIN_AHEAD = 140;
export const CLEAR_AHEAD = 42;          // Revive: Hindernisse vor dem Spieler entfernen (Minimum)
export const REVIVE_INVULN = 2;         // Revive: Sekunden Unverwundbarkeit (main.js setzt run.invuln = 2)
export const CLEAR_MARGIN = 2;          // Revive: Meter über die Unverwundbarkeits-Strecke hinaus freiräumen
export const MAX_FRAME_DT = 0.1;        // längere Frames (Ruckler) werden gekappt -> kurze Zeitlupe statt Sprung
export const MAX_SUBSTEP = 1 / 60;      // Unterschritte: max. 0.7 m je Schritt bei 42 m/s, kein Tunneln

// ---------- Power-ups ----------
export const POWERUPS = [
  { id: 'magnet', name: 'Magnet', short: 'Sammelt alle Münzen', color: '#ff9f1c' },
  { id: 'schild', name: 'Schild', short: 'Fängt einen Zusammenstoß ab', color: '#3d7be0' },
  { id: 'double', name: 'Doppelte Münzen', short: 'Münzen zählen doppelt', color: '#e0218a' }
];
const POWERUP_BY_ID = Object.create(null);
for (const p of POWERUPS) POWERUP_BY_ID[p.id] = p;
export const POWERUP_BASE = 8;          // Sekunden Basis
export const POWERUP_PER_LEVEL = 3;     // +3 s je Stufe
export const POWERUP_MAX_LEVEL = 5;
export const POWERUP_CHANCE = 0.05;     // (alt) je Reihe; jetzt distanzbasiert, s.u.
export const POWERUP_FIRST = [170, 260];   // erstes Power-up nach so vielen Metern
export const POWERUP_EVERY = [480, 780];   // danach alle so vielen Meter

// ---------- Shop ----------
export const SKINS = [
  { id: 'entdecker', name: 'Entdecker', cost: 0, desc: 'Khaki-Farben und ein Hut' },
  { id: 'affe', name: 'Äffchen', cost: 1000, desc: 'Ohren und ein Schwänzchen' },
  { id: 'frosch', name: 'Frosch', cost: 2000, desc: 'Grün mit großen Augen' },
  { id: 'tiger', name: 'Tigerkind', cost: 4000, desc: 'Streifen und spitze Ohren' },
  { id: 'pirat', name: 'Pirat', cost: 7000, desc: 'Bandana, Augenklappe und Bart' },
  { id: 'ninja', name: 'Ninja', cost: 10000, desc: 'Schwarz mit rotem Stirnband' },
  { id: 'roboter', name: 'Roboter', cost: 16000, desc: 'Metall mit Antenne' },
  { id: 'gold', name: 'Goldener Entdecker', cost: 30000, desc: 'Goldene Rüstung' }
];
const SKIN_BY_ID = Object.create(null);
for (const s of SKINS) SKIN_BY_ID[s.id] = s;
export const UPGRADE_COSTS = [600, 1400, 3000, 6000, 12000];
export const WORLDS = [
  { id: 'dschungel', name: 'Dschungel', cost: 0, desc: 'Üppiger Regenwald' },
  { id: 'abend', name: 'Abenddämmerung', cost: 6000, desc: 'Orangener Himmel und Glühwürmchen' },
  { id: 'tempel', name: 'Tempelruinen', cost: 15000, desc: 'Steinerne Ruinen und Statuen' }
];
const WORLD_BY_ID = Object.create(null);
for (const w of WORLDS) WORLD_BY_ID[w.id] = w;

// ---------- Speichern ----------
export function createProfile() {
  return {
    version: SAVE_VERSION,
    coins: 0,
    highscore: 0,
    skin: 'entdecker',
    owned: ['entdecker'],
    ownedWorlds: ['dschungel'],
    upgrades: { magnet: 0, schild: 0, double: 0 },
    world: 'dschungel',
    sound: true,
    tutorialDone: false,
    brutal: false       // Modus: false = Normal (nur umfallen), true = Brutal (Angriffe mit Blut)
  };
}

const own = (o, k) => (o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const num = (v, min, max, def) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def);
const int = (v, min, max, def) => Math.floor(num(v, min, max, def));
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

export function serialize(p) {
  return JSON.stringify({
    version: SAVE_VERSION,
    coins: p.coins,
    highscore: p.highscore,
    skin: p.skin,
    owned: p.owned.slice(),
    ownedWorlds: (p.ownedWorlds || ['dschungel']).slice(),
    upgrades: { magnet: p.upgrades.magnet, schild: p.upgrades.schild, double: p.upgrades.double },
    world: p.world,
    sound: !!p.sound,
    tutorialDone: !!p.tutorialDone,
    brutal: !!p.brutal
  });
}

export function deserialize(raw) {
  let d;
  try { d = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
  if (!isObj(d) || own(d, 'version') !== SAVE_VERSION) return null;
  const p = createProfile();
  p.coins = int(own(d, 'coins'), 0, 1e9, 0);
  p.highscore = int(own(d, 'highscore'), 0, 1e9, 0);
  const ownedRaw = Array.isArray(own(d, 'owned')) ? d.owned : [];
  p.owned = SKINS.map(s => s.id).filter(id => ownedRaw.includes(id));
  if (!p.owned.includes('entdecker')) p.owned.unshift('entdecker');
  const up = isObj(own(d, 'upgrades')) ? d.upgrades : {};
  for (const u of POWERUPS) p.upgrades[u.id] = int(own(up, u.id), 0, POWERUP_MAX_LEVEL, 0);
  const skin = own(d, 'skin');
  p.skin = p.owned.includes(skin) ? skin : 'entdecker';
  const owRaw = Array.isArray(own(d, 'ownedWorlds')) ? d.ownedWorlds : [];
  p.ownedWorlds = WORLDS.map(w => w.id).filter(id => owRaw.includes(id));
  if (!p.ownedWorlds.includes('dschungel')) p.ownedWorlds.unshift('dschungel');
  const world = own(d, 'world');
  p.world = p.ownedWorlds.includes(world) ? world : 'dschungel';
  p.sound = own(d, 'sound') !== false;
  p.tutorialDone = own(d, 'tutorialDone') === true;
  p.brutal = own(d, 'brutal') === true; // alte Staende ohne Feld -> Normal
  return p;
}

// ---------- Skins ----------
export function skinById(id) { return SKIN_BY_ID[id] || null; }
export function skinOwned(p, id) { return !!p && p.owned.includes(id); }
export function skinCost(id) { const s = SKIN_BY_ID[id]; return s ? s.cost : Infinity; }
export function equipSkin(p, id) {
  if (!skinOwned(p, id)) return false;
  p.skin = id;
  return true;
}
export function buySkin(p, id) {
  const s = SKIN_BY_ID[id];
  if (!s) return 'invalid';
  if (p.owned.includes(id)) return 'owned';
  if (p.coins < s.cost) return 'poor';
  p.coins -= s.cost;
  p.owned.push(id);
  return 'ok';
}

// ---------- Upgrades ----------
export function upgradeLevel(p, id) {
  const u = POWERUP_BY_ID[id];
  return u && p && p.upgrades ? (p.upgrades[id] | 0) : 0;
}
export function upgradeCost(p, id) {
  if (!POWERUP_BY_ID[id]) return Infinity;
  const lv = upgradeLevel(p, id);
  return lv >= POWERUP_MAX_LEVEL ? Infinity : UPGRADE_COSTS[lv];
}
export function buyUpgrade(p, id) {
  const cost = upgradeCost(p, id);
  if (!Number.isFinite(cost) || p.coins < cost) return false;
  p.coins -= cost;
  p.upgrades[id]++;
  return true;
}
export function powerupDuration(p, id) {
  return POWERUP_BASE + POWERUP_PER_LEVEL * upgradeLevel(p, id);
}

// ---------- Welten ----------
export function worldById(id) { return WORLD_BY_ID[id] || null; }
export function worldOwned(p, id) {
  const ow = p && Array.isArray(p.ownedWorlds) ? p.ownedWorlds : ['dschungel'];
  return ow.includes(id);
}
export function worldCost(id) { const w = WORLD_BY_ID[id]; return w ? w.cost : Infinity; }
export function buyWorld(p, id) {
  const w = WORLD_BY_ID[id];
  if (!w) return 'invalid';
  if (worldOwned(p, id)) return 'owned';
  if (p.coins < w.cost) return 'poor';
  p.coins -= w.cost;
  p.ownedWorlds = p.ownedWorlds || ['dschungel'];
  p.ownedWorlds.push(id);
  return 'ok';
}
export function selectWorld(p, id) {
  if (!worldOwned(p, id)) return false;
  p.world = id;
  return true;
}

// ---------- Revive ----------
export const REVIVE_BASE = 300;
export const REVIVE_MAX = 2;
export function reviveCost(revivesUsed) { return REVIVE_BASE * Math.pow(2, Math.max(0, revivesUsed | 0)); }
export function canRevive(p, revivesUsed) {
  return (revivesUsed | 0) < REVIVE_MAX && p.coins >= reviveCost(revivesUsed);
}
export function spendRevive(p, revivesUsed) {
  if (!canRevive(p, revivesUsed)) return null;
  const cost = reviveCost(revivesUsed);
  p.coins -= cost;
  return cost;
}

// ---------- Laufrunde ----------
function mulberryNext(s) {
  s = (s + 0x6D2B79F5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [(t ^ (t >>> 14)) >>> 0, s];
}
function rnd(run) {
  const [v, s] = mulberryNext(run.rngS | 0);
  run.rngS = s;
  return v / 4294967296;
}
const irand = (run, n) => Math.floor(rnd(run) * n);
const pick = (run, arr) => arr[Math.floor(rnd(run) * arr.length)];
const clamp01 = x => Math.max(0, Math.min(1, x));
const lerp = (a, b, t) => a + (b - a) * t;

export function speedAt(distance) {
  const z = Math.max(0, distance);
  if (z <= FAST_DISTANCE) return SPEED_START + z * SPEED_GROWTH;
  const extra = (z - FAST_DISTANCE) * SPEED_GROWTH;
  const range = SPEED_LIMIT - SPEED_FAST;
  return SPEED_FAST + range * extra / (range + extra);
}
export const laneIndex = lane => Math.max(0, Math.min(LANES - 1, Math.round(lane)));
export const laneToX = lane => (lane - (LANES - 1) / 2) * LANE_WIDTH;

// Sprung-/Rutschdauer skaliert leicht mit dem Tempo (10 m/s -> 0.65 s / 0.7 s, ab 26 m/s konstant 0.56 s / 0.6 s)
const speedK = speed => clamp01((speed - SPEED_START) / (SPEED_FAST - SPEED_START));
export function jumpTimeAt(speed) { return lerp(JUMP_TIME, JUMP_TIME_FAST, speedK(speed)); }
export function slideTimeAt(speed) { return lerp(SLIDE_TIME, SLIDE_TIME_FAST, speedK(speed)); }
// Münzabstand in Metern: bei hohem Tempo etwas weiter, damit Münzen/Sekunde nicht explodieren
export function coinSpacing(speed) { return 1.1 + 0.03 * speed; }

export function createRun(profile, opts = {}) {
  const seed = Number.isInteger(opts.seed) ? opts.seed >>> 0 : (Math.random() * 4294967296) >>> 0;
  const run = {
    profile: profile || createProfile(),
    seed,
    rngS: seed | 0,
    distance: 0,
    elapsed: 0,
    speed: SPEED_START,
    fixedSpeed: Number.isFinite(opts.speed) ? opts.speed : 0,
    lane: 1,
    targetLane: 1,
    jumpY: 0,
    jumpV: 0,
    jumpG: GRAVITY,
    jumping: false,
    fastFall: false,
    jumpBuf: 0,
    slide: 0,
    invuln: 0,
    shake: 0,
    bounced: false,
    power: { magnet: 0, schild: 0, double: 0 },
    revives: 0,
    coins: 0,
    banked: 0,          // davon schon dem Profil gutgeschrieben (bankRun bucht nur die Differenz)
    dead: false,
    crashKind: null,
    crashVariant: null, // beim Absturz: Variante ('croc', 'rhino', ...), Spur und z des Hindernisses
    crashLane: null,
    crashZ: null,
    obstacles: [],
    pickups: [],
    genZ: 0,
    coinZ: 16,          // Infinity = keine Münzen erzeugen (Tests)
    lastRow: null,
    // Generator-Zustand
    queue: [],
    planLane: 1,
    lastPattern: null,
    lastSig: '',
    rows: 0,
    nextCalmZ: 0,
    nextPowerZ: 0,
    lastPower: null,
    coinsSpawned: 0,
    rowLog: opts.log ? [] : null   // nur Tests: Protokoll aller Reihen
  };
  run.nextCalmZ = 380 + rnd(run) * 120;
  run.nextPowerZ = POWERUP_FIRST[0] + rnd(run) * (POWERUP_FIRST[1] - POWERUP_FIRST[0]);
  return run;
}

// ---------- Generator ----------
// Reihe = [Spur0, Spur1, Spur2] mit null | 'low' | 'high' | 'block'
const EMPTY_ROW = [null, null, null];
export function laneAction(type) {
  return type === 'block' ? null : type === 'low' ? 'jump' : type === 'high' ? 'slide' : 'none';
}
export function passableLanes(lanes) { return [0, 1, 2].filter(l => lanes[l] !== 'block'); }

// Mindestzeit zwischen zwei Reihen für den Weg Spur a (Typ fromType) -> Spur b (Typ toType)
export function transitionTime(fromType, toType, shift, speed) {
  const aF = laneAction(fromType), aT = laneAction(toType);
  let t = MIN_ROW_TIME;
  if (shift > 0) t = Math.max(t, REACT_TIME + shift * LANE_PLAN_TIME + 0.1 + (aT !== 'none' ? COMBO_TIME : 0));
  // Zwei Wischer: Die Mittelspur muss vor dem Abprallfenster noch erreichbar sein, auch bei 30 fps.
  if (shift === 2) t += 0.1;
  if (aT !== 'none') t = Math.max(t, REACT_TIME + 0.15);
  if (aF === 'jump' && aT === 'jump') t = Math.max(t, jumpTimeAt(speed) + 0.15);   // landen + neu springen
  if (aF === 'slide' && aT === 'jump') t = Math.max(t, jumpTimeAt(speed) / 2 + 0.35);
  return t;
}
// Worst case über alle befahrbaren Spuren der vorigen Reihe: jede dort gewählte Spur muss reichen
export function rowGapTime(prevLanes, nextLanes, speed) {
  let worst = MIN_ROW_TIME;
  for (const a of passableLanes(prevLanes)) {
    let best = Infinity;
    for (const b of passableLanes(nextLanes)) best = Math.min(best, transitionTime(prevLanes[a], nextLanes[b], Math.abs(a - b), speed));
    worst = Math.max(worst, best);
  }
  return worst;
}

export function difficultyAt(z) {
  if (z <= 2000) return clamp01((z - 150) / 1850);
  const extra = z - 2000;
  return 1 + 0.3 * extra / (extra + 4000);
}

function randType(run, z) {
  const r = rnd(run);
  if (z < 200) return r < 0.55 ? 'low' : 'block';            // sanfter Start: noch kein HIGH
  const hw = 0.32 * Math.min(1, 0.3 + (z - 200) / 300);       // HIGH wird langsam häufiger
  const lw = 0.38, bw = 0.3, sum = lw + hw + bw;
  return r < lw / sum ? 'low' : r < (lw + hw) / sum ? 'high' : 'block';
}
const ROW = (lanes, extra) => Object.assign({ lanes }, extra || {});

// Muster: min = ab Meter, w = Gewicht abhängig von Schwierigkeit d (0..1, darüber hinaus wachsend)
const PATTERNS = [
  { id: 'single', min: 0, w: d => 3.2 - 2.4 * d, make(run, z) {
    const lanes = EMPTY_ROW.slice();
    lanes[irand(run, 3)] = randType(run, z);
    return [ROW(lanes)];
  } },
  { id: 'double', min: 60, w: d => 1.3 + 0.3 * d, make(run, z) {
    const a = irand(run, 3);
    const b = (a + 1 + irand(run, 2)) % 3;
    const lanes = EMPTY_ROW.slice();
    lanes[a] = randType(run, z); lanes[b] = randType(run, z);
    if (z < 250 && lanes[a] === 'block' && lanes[b] === 'block') lanes[b] = 'low';
    return [ROW(lanes)];
  } },
  { id: 'wallLow', min: 200, w: () => 0.7, make() {
    return [ROW(['low', 'low', 'low'])];
  } },
  { id: 'gate', min: 250, w: d => 0.8 + 0.8 * d, make(run, z) {
    const g = irand(run, 3);
    const lanes = ['block', 'block', 'block'];
    const r = rnd(run);
    lanes[g] = z < 600 || r < 0.5 ? null : r < 0.75 ? 'low' : 'high';
    return [ROW(lanes)];
  } },
  { id: 'wallHigh', min: 450, w: () => 0.6, make() {
    return [ROW(['high', 'high', 'high'])];
  } },
  { id: 'hurdles', min: 600, w: () => 0.6, make(run, z) {
    // Rhythmus: 2-3 Stamm-Reihen kurz hintereinander, jede anders (mal mit einem BLOCK)
    const n = 2 + (difficultyAt(z) > 0.4 && rnd(run) < 0.5 ? 1 : 0);
    const rows = [];
    let prevB = -2;
    for (let i = 0; i < n; i++) {
      const lanes = ['low', 'low', 'low'];
      let b = rnd(run) < 0.6 ? irand(run, 3) : -1; // -1 = nur Stämme
      if (b === prevB) b = b < 0 ? irand(run, 3) : -1;
      if (b >= 0) lanes[b] = 'block';
      prevB = b;
      rows.push(ROW(lanes, { tight: i > 0 }));
    }
    return rows;
  } },
  { id: 'mix3', min: 650, w: () => 0.8, make(run) {
    const lanes = [0, 1, 2].map(() => (rnd(run) < 0.5 ? 'low' : 'high'));
    if (lanes[0] === lanes[1] && lanes[1] === lanes[2]) lanes[irand(run, 3)] = lanes[0] === 'low' ? 'high' : 'low';
    return [ROW(lanes)];
  } },
  { id: 'stagger', min: 700, w: d => 0.6 + d + 3 * Math.max(0, d - 1), make(run, z) {
    // versetzte BLOCK-Wände mit je einer Lücke (Slalom)
    const d = difficultyAt(z);
    const n = 2 + (rnd(run) < 0.4 + 0.3 * d ? 1 : 0);
    let g = irand(run, 3);
    const rows = [];
    for (let i = 0; i < n; i++) {
      if (i > 0) {
        if (g !== 1 && d > 0.45 && rnd(run) < 0.35) g = 2 - g;            // Lücke springt über zwei Spuren
        else if (g === 1) g = rnd(run) < 0.5 ? 0 : 2;
        else g = 1;
      }
      const lanes = ['block', 'block', 'block'];
      lanes[g] = rnd(run) < 0.25 * d ? 'low' : null;
      rows.push(ROW(lanes, { tight: i > 0 }));
    }
    return rows;
  } },
  { id: 'blockMix', min: 800, w: d => 1 + 3 * Math.max(0, d - 1), make(run) {
    // BLOCK + HIGH/LOW gemischt, keine ganz freie Spur
    const lanes = [0, 1, 2].map(() => (rnd(run) < 0.5 ? 'low' : 'high'));
    const nb = rnd(run) < 0.5 ? 1 : 2;
    const free = irand(run, 3);
    if (nb === 1) lanes[(free + 1 + irand(run, 2)) % 3] = 'block';
    else for (let l = 0; l < 3; l++) if (l !== free) lanes[l] = 'block';
    return [ROW(lanes)];
  } },
  { id: 'jumpShift', min: 900, w: () => 0.8, make(run) {
    // Stamm überall, direkt danach Wand mit Lücke am Rand: springen + Spur wechseln
    const g = rnd(run) < 0.5 ? 0 : 2;
    const wall = ['block', 'block', 'block'];
    wall[g] = null;
    return [ROW(['low', 'low', 'low']), ROW(wall, { tight: true })];
  } },
  { id: 'slideShift', min: 1000, w: () => 0.7, make(run, z) {
    const g = irand(run, 3);
    const wall = ['block', 'block', 'block'];
    wall[g] = difficultyAt(z) > 0.5 && rnd(run) < 0.3 ? 'low' : null;
    return [ROW(['high', 'high', 'high']), ROW(wall, { tight: true })];
  } },
  { id: 'rest', min: 0, w: d => 0.5 - 0.25 * d, make() {
    return [ROW(EMPTY_ROW.slice(), { rest: true })];
  } }
];

function planPattern(run, z) {
  if (run.lastRow && !run.lastRow.empty && z >= run.nextCalmZ) {
    // ruhige Strecke mit Münz-Belohnung
    run.nextCalmZ = z + 520 + rnd(run) * 300;
    run.lastPattern = 'calm';
    const late = Math.max(0, difficultyAt(z) - 1);
    run.queue.push(ROW(EMPTY_ROW.slice(), { calm: 2.4 + rnd(run) - 2 * late }));
    return;
  }
  const d = difficultyAt(z);
  const first = !run.lastRow;
  const avail = PATTERNS.filter(p => z >= p.min &&
    !(first && p.id !== 'single') &&
    !(p.id === run.lastPattern && (p.id !== 'single' || z >= 200)) &&
    !(p.id === 'rest' && run.lastRow && run.lastRow.empty));
  let rows = null, chosen = null;
  for (let att = 0; att < 6 && !rows; att++) {
    let sum = 0;
    for (const p of avail) sum += Math.max(0, p.w(d));
    let r = rnd(run) * sum;
    chosen = avail[avail.length - 1];
    for (const p of avail) { r -= Math.max(0, p.w(d)); if (r <= 0) { chosen = p; break; } }
    rows = chosen.make(run, z);
    // keine gleich aussehende Reihe direkt hintereinander
    if (rows[0].lanes.join() === run.lastSig && !rows[0].rest) rows = null;
  }
  if (!rows) rows = [ROW(['low', null, null])];
  run.lastPattern = chosen ? chosen.id : 'single';
  for (const r of rows) run.queue.push(r);
}

function genRow(run) {
  const first = !run.lastRow;
  const prevZ = first ? 0 : run.lastRow.z;
  const prevLanes = first ? EMPTY_ROW : run.lastRow.lanes;
  if (!run.queue.length) planPattern(run, prevZ);
  const spec = run.queue.shift();
  const lanes = spec.lanes;
  let z, gapT, v;
  if (first) {
    v = run.fixedSpeed || speedAt(0);
    z = 40 + rnd(run) * 6;
    gapT = z / v;
  } else {
    const v0 = run.fixedSpeed || speedAt(prevZ);
    const req = rowGapTime(prevLanes, lanes, v0);
    const difficulty = difficultyAt(prevZ);
    const d = Math.min(1, difficulty);
    const late = (difficulty - d) / 0.3;
    if (spec.calm) gapT = Math.max(req, spec.calm);
    else if (spec.tight) gapT = req + (1 - d) * 0.2 + rnd(run) * 0.08;
    else gapT = req + (lerp(0.75, 0.12, d) + rnd(run) * lerp(0.55, 0.35, d)) * (1 - 0.8 * late) + (spec.rest ? 0.3 + rnd(run) * 0.4 : 0);
    // Selbst bei maximalem Tempo liegt die nächste Reihe nicht weiter entfernt.
    v = run.fixedSpeed || speedAt(prevZ + SPEED_LIMIT * gapT);
    z = prevZ + v * gapT;
  }
  const empty = lanes.every(t => !t);
  for (let l = 0; l < 3; l++) if (lanes[l]) run.obstacles.push({ type: lanes[l], lane: l, z, hit: false, dead: false });

  // Planspur (Idealweg) für Münzen/Power-ups
  const p = run.planLane;
  const pType = prevLanes[p];
  let m = p, bestS = Infinity;
  for (const b of passableLanes(lanes)) {
    const k = Math.abs(b - p);
    if (transitionTime(pType, lanes[b], k, v) > gapT + 1e-9) continue;
    const s = k * 0.6 + (lanes[b] === 'low' ? 0.25 : lanes[b] === 'high' ? 0.45 : 0) + rnd(run) * 0.7;
    if (s < bestS) { bestS = s; m = b; }
  }
  if (lanes[m] === 'block') m = passableLanes(lanes)[0];
  const A = { z: prevZ, lanes: prevLanes };
  const B = { z, lanes };
  if (!first) placePower(run, A, B, m, v, gapT);
  if (Number.isFinite(run.coinZ)) {
    m = segmentCoins(run, A, B, p, m, v, spec, first);
    run.coinZ = z;
  }
  run.planLane = m;
  run.lastRow = { z, lanes: lanes.slice(), safe: passableLanes(lanes), empty, gapZ: z - prevZ, gapT, calm: !!spec.calm };
  if (!empty) run.lastSig = lanes.join();
  run.genZ = z;
  run.rows++;
  if (run.rowLog) run.rowLog.push({ z, lanes: lanes.slice(), gapT, v, pattern: run.lastPattern, tight: !!spec.tight, calm: !!spec.calm, plan: m });
}

// Power-up: distanzbasiert, nur auf einer Spur ohne Hindernis in der nächsten Reihe und mit Zeit davor/danach
function placePower(run, A, B, m, v, gapT) {
  if (B.z < run.nextPowerZ || gapT < 0.85) return;
  let lane = B.lanes[m] == null ? m : -1;
  if (lane < 0) {
    const free = [0, 1, 2].filter(l => B.lanes[l] == null && A.lanes[l] !== 'block');
    if (!free.length) return; // nächste Reihe probieren
    lane = pick(run, free);
  }
  const lo = Math.max(run.nextPowerZ, A.z + Math.max(0.35 * v, 2)), hi = B.z - Math.max(0.5 * v, 4);
  if (hi <= lo) return;
  const pz = lo + (hi - lo) * (0.3 + rnd(run) * 0.4);
  const opts = POWERUPS.map(x => x.id).filter(id => id !== run.lastPower);
  const power = pick(run, opts);
  run.lastPower = power;
  run.pickups.push({ kind: 'power', power, lane, z: pz, y: 1.15, taken: false });
  run.nextPowerZ = pz + POWERUP_EVERY[0] + rnd(run) * (POWERUP_EVERY[1] - POWERUP_EVERY[0]);
}

// Münzen entlang des Idealwegs: Linien, Zickzack zur sicheren Spur, Bögen über LOW, Linien unter HIGH
function segmentCoins(run, A, B, p, m, v, spec, first) {
  const sp = coinSpacing(v);
  const jt = jumpTimeAt(v);
  if (spec.calm) {
    // Belohnung: Schlangenlinie über die Spuren
    let lane = p;
    let z = A.z + Math.max(0.35 * v, 3);
    const end = B.z - 0.3 * v;
    let segEnd = z + v * (0.55 + rnd(run) * 0.3);
    let n = 0;
    while (z < end && n < 44) {
      if (z >= segEnd) {
        lane = lane === 0 ? 1 : lane === 2 ? 1 : (rnd(run) < 0.5 ? 0 : 2);
        segEnd = z + v * (0.55 + rnd(run) * 0.3);
        z += sp * 0.6; // kleine Lücke beim Wechsel
      }
      if (pushCoin(run, lane, z, COIN_Y)) n++;
      z += sp;
    }
    return lane;
  }
  const tA = A.lanes[p], tB = B.lanes[m];
  const arcHalf = 0.8 * v * jt / 2;
  const wantArc = tB === 'low' && rnd(run) < 0.7;
  const wantUnder = tB === 'high' && rnd(run) < 0.55;
  const wantLine = first || rnd(run) < 0.55;
  if (wantLine) {
    // Start: nach der vorigen Reihe (nach der Landung, falls dort gesprungen wurde)
    let start = first ? 6 : A.z + (tA === 'low' ? Math.max(1.4, 0.45 * v * jt) : Math.max(1.4, 0.22 * v));
    const end = tB === 'low' ? (wantArc ? B.z - arcHalf - sp * 0.8 : B.z - 0.45 * v * jt)
      : tB === 'high' ? (wantUnder ? B.z - 2.2 * sp : B.z - 1.2) : B.z - 0.2;
    if (m !== p) {
      const k = Math.abs(m - p);
      const shiftZ = A.z + v * (0.3 + 0.17 * k);
      // ein bis zwei Münzen in der alten Spur, dann Zickzack zur sicheren Spur
      let z = start, c = 0;
      while (z < shiftZ - sp * 0.5 && c < 2) { pushCoin(run, p, z, COIN_Y); z += sp; c++; }
      if (k === 2) { const zm = Math.max(z, shiftZ - sp * 0.3); pushCoin(run, 1, zm, COIN_Y); z = zm + sp; }
      start = Math.max(z, shiftZ);
    }
    if (end - start > 13 * sp) start = end - 13 * sp; // lieber zum Hindernis hinführen
    for (let z = start; z <= end + 1e-6; z += sp) pushCoin(run, m, z, COIN_Y);
  }
  if (wantArc) {
    const n = Math.max(2, Math.min(4, Math.round(arcHalf / sp)));
    for (let k = -n; k <= n; k++) {
      const dz = (k / n) * arcHalf;
      const u = dz / (v * jt / 2); // -0.8 .. 0.8
      pushCoin(run, m, B.z + dz, 0.35 + JUMP_PEAK * (1 - u * u));
    }
  }
  if (wantUnder) {
    for (let k = -2; k <= 2; k++) pushCoin(run, m, B.z + k * sp, COIN_Y);
  }
  return m;
}

// Münze nur setzen, wenn sie in keinem Hindernis steckt
export function coinBlocked(run, lane, z, y) {
  for (const o of run.obstacles) {
    if (o.dead || o.lane !== lane) continue;
    if (Math.abs(o.z - z) > 0.95) continue;
    if (o.type === 'block') return true;
    if (o.type === 'low' && y < LOW_TOP + 0.25) return true;
    if (o.type === 'high' && y > HIGH_GAP - 0.15 && y < 2.6) return true;
  }
  return false;
}
function pushCoin(run, lane, z, y) {
  if (coinBlocked(run, lane, z, y)) return false;
  // nicht direkt auf ein Power-up
  for (let i = run.pickups.length - 1; i >= 0 && i >= run.pickups.length - 60; i--) {
    const q = run.pickups[i];
    if (q.kind === 'power' && q.lane === lane && Math.abs(q.z - z) < 1.6) return false;
  }
  run.pickups.push({ kind: 'coin', lane, z, y, taken: false });
  run.coinsSpawned++;
  return true;
}

// ---------- Aktionen ----------
function blockBeside(run, lane, speed) {
  const reach = HITBOX.block.halfZ + PLAYER_HALF_Z;
  const danger = speed * BOUNCE_TIME + reach;
  for (const o of run.obstacles) {
    if (o.dead || o.type !== 'block' || o.lane !== lane) continue;
    const rel = o.z - run.distance;
    if (rel > -reach && rel < danger) return o;
  }
  return null;
}
function startJump(run, speed) {
  const jt = jumpTimeAt(speed);
  run.jumpG = 8 * JUMP_PEAK / (jt * jt);
  run.jumpV = run.jumpG * jt / 2;
  run.jumping = true;
  run.jumpY = Math.max(0, run.jumpY);
  run.slide = 0;
  run.fastFall = false;
  run.jumpBuf = 0;
}
// Zeit bis zur Landung im aktuellen Sprung
function timeToLand(run) {
  const g = run.jumpG || GRAVITY;
  const v = run.jumpV, y = Math.max(0, run.jumpY);
  return (v + Math.sqrt(v * v + 2 * g * y)) / g;
}

export function runAction(run, action) {
  if (!run || run.dead) return 'deny';
  const speed = run.fixedSpeed || speedAt(run.distance);
  if (action === 'left' || action === 'right') {
    const dir = action === 'left' ? -1 : 1;
    const nt = Math.max(0, Math.min(LANES - 1, run.targetLane + dir));
    if (nt === run.targetLane) return 'none';
    // Abprallen: BLOCK in der Zielspur neben uns oder zu nah voraus
    if (blockBeside(run, nt, speed)) {
      run.targetLane = laneIndex(run.lane);
      run.shake = 0.35;
      run.bounced = true;
      return 'bounce';
    }
    run.targetLane = nt;
    return 'move';
  }
  if (action === 'jump') {
    if (run.jumping) {
      // kurz vor der Landung (oder im schnellen Sturz): vormerken, direkt nach dem Aufsetzen springen
      if (run.fastFall || (run.jumpV < 0 && timeToLand(run) <= JUMP_BUFFER)) { run.jumpBuf = JUMP_BUFFER; return 'queued'; }
      return 'none';
    }
    startJump(run, speed);
    return 'jump';
  }
  if (action === 'duck') {
    if (run.jumping) {
      // schneller Sturz + Rutschen bei der Landung
      run.jumpV = Math.min(run.jumpV, FAST_FALL);
      run.fastFall = true;
      run.jumpBuf = 0;
      return 'drop';
    }
    run.slide = slideTimeAt(speed);
    return 'slide';
  }
  return 'deny';
}

// Revive: so weit wird freigeräumt – mindestens CLEAR_AHEAD und die ganze Strecke, die man in der
// Revive-Unverwundbarkeit zurücklegt (sonst läuft man ab ~21 m/s sichtbar durch Hindernisse hindurch)
export function clearDistance(run) {
  const v = run.fixedSpeed || speedAt(run.distance);
  const t = Math.max(REVIVE_INVULN, run.invuln > 0 ? run.invuln : 0);
  return Math.min(OBSTACLE_AHEAD, Math.max(CLEAR_AHEAD, v * t + CLEAR_MARGIN));
}
// Hindernisse direkt vor dem Spieler entfernen (Revive); Power-ups in der Zone bleiben liegen – der
// Spieler hat bezahlt, nur die Bahn muss frei sein.
// Münzbögen über entfernten Stämmen sinken auf den Boden, statt über nichts zu schweben.
// Nach dem Weiterlaufen (main.js: dead=false, invuln, dann clearAhead) werden Absturz-Reste gelöscht.
export function clearAhead(run, meters) {
  const px = run.distance;
  const m = Number.isFinite(meters) ? meters : clearDistance(run);
  const inZone = z => z > px - 1 && z < px + m;
  run.obstacles = run.obstacles.filter(o => !inZone(o.z));
  for (let i = run.pickups.length - 1; i >= 0; i--) {
    const c = run.pickups[i];
    if (c.kind !== 'coin' || c.taken || !(c.y > COIN_Y + 1e-6) || c.z <= px - 1 || c.z >= px + m + 10) continue;
    const v = run.fixedSpeed || speedAt(c.z);
    const r = 0.5 * v * jumpTimeAt(v) + 0.5; // Bogen reicht höchstens 0.4 * v * Flugzeit um seinen Stamm
    if (run.obstacles.some(o => !o.dead && o.type === 'low' && o.lane === c.lane && Math.abs(o.z - c.z) <= r)) continue;
    if (coinBlocked(run, c.lane, c.z, COIN_Y)) run.pickups.splice(i, 1);
    else c.y = COIN_Y;
  }
  if (!run.dead && (run.crashKind || run.crashVariant)) {
    run.crashKind = run.crashVariant = run.crashLane = run.crashZ = null;
    run.jumpBuf = 0; // kurz vor dem Absturz vorgemerkter Sprung löst nach dem Revive nicht mehr aus
  }
}
// Weiterlaufen in einem Schritt: bezahlen, Zustand zurücksetzen, Bahn freiräumen. Liefert die Kosten
// oder null (nicht tot / Limit erreicht / zu wenig Münzen). Alternative zu den Einzelschritten in main.js.
export function reviveRun(p, run) {
  if (!run || !run.dead) return null;
  const cost = spendRevive(p, run.revives);
  if (cost == null) return null;
  run.revives = (run.revives | 0) + 1;
  run.dead = false;
  run.invuln = Math.max(run.invuln > 0 ? run.invuln : 0, REVIVE_INVULN);
  run.shake = 0;
  clearAhead(run);
  return cost;
}

// ---------- Hindernis-Varianten (Tiere) ----------
// Eigener 32-bit-Hash (MurmurHash3-Mischung) statt rnd(): liest und veraendert run.rngS nicht, der Kurs bleibt
// also bitgleich, egal ob, wann und wie oft jemand die Variante abfragt.
function hashMix(h, k) {
  k = Math.imul(k, 0xcc9e2d51); k = (k << 15) | (k >>> 17); k = Math.imul(k, 0x1b873593);
  h ^= k; h = (h << 13) | (h >>> 19);
  return (Math.imul(h, 5) + 0xe6546b64) | 0;
}
function hashFinal(h) {
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
const VARIANT_TYPES = ['low', 'high', 'block'];
// Variante eines Hindernisses: deterministisch aus (Seed, z in cm, Spur, Art), gemerkt in o.variant.
// Ein gueltiges o.variant (z. B. aus Testszenen) bleibt; vor ANIMAL_START immer klassisch, ohne run klassisch
// (dann nicht gemerkt). Anteile ab ANIMAL_START: Krokodil 40 %, Flugzeug 25 % + Adler 25 %, Nashorn 40 %.
export function obstacleVariant(run, o) {
  if (!o) return null;
  const ti = VARIANT_TYPES.indexOf(o.type);
  if (ti < 0) return o.type;
  const vs = OBSTACLE_VARIANTS[o.type];
  if (vs.includes(o.variant)) return o.variant;
  if (!run) return vs[0];
  if (!(o.z >= ANIMAL_START)) return (o.variant = vs[0]);
  let h = hashMix(0x4a523344, run.seed | 0);
  h = hashMix(h, Math.round(o.z * 100));
  h = hashMix(h, o.lane | 0);
  const u = hashFinal(hashMix(h, ti) ^ 16) / 4294967296;
  o.variant = ti === 0 ? (u < 0.4 ? 'croc' : 'log') : ti === 1 ? (u < 0.25 ? 'plane' : u < 0.5 ? 'eagle' : 'gate') : (u < 0.4 ? 'rhino' : 'totem');
  return o.variant;
}

// ---------- Kollision ----------
function crashOrShield(run, o, events) {
  if (run.invuln > 0) { o.hit = true; return; } // unverwundbar: Hindernis zieht vorbei
  if (run.power.schild > 0) {
    run.power.schild = 0;
    run.invuln = SHIELD_INVULN;
    run.shake = 0.45;
    o.dead = true; // Hindernis zerbricht
    o.hit = true;
    events.push({ type: 'shield', lane: o.lane, z: o.z, kind: o.type, variant: obstacleVariant(run, o) });
    return;
  }
  o.hit = true;
  run.dead = true;
  run.crashKind = o.type;
  run.crashVariant = obstacleVariant(run, o); // Tier/Variante, Spur und z fuer die Absturz-Szene (world.js, hud.js)
  run.crashLane = o.lane;
  run.crashZ = o.z;
  run.shake = 0.6;
  events.push({ type: 'crash', lane: o.lane, z: o.z, kind: o.type, variant: run.crashVariant });
}

function resolveObstacle(run, o, events) {
  const hb = HITBOX[o.type];
  if (!hb) return;
  const dl = Math.abs(run.lane - o.lane);
  if (dl >= hb.laneTol) return; // seitlich vorbei (verzeihend beim Spurwechsel)
  if (o.type === 'low') {
    if (run.jumpY >= LOW_CLEAR) return;
  } else if (o.type === 'high') {
    if ((run.slide > 0 || run.fastFall) && run.jumpY < HIGH_GAP) return;
  } else if (o.type === 'block') {
    // seitlich hineingelaufen (noch nicht in der Spur): abprallen statt Absturz
    if (run.targetLane === o.lane && dl > 0.12) {
      run.targetLane = o.lane + (run.lane > o.lane ? 1 : -1);
      run.shake = 0.35;
      run.bounced = true;
      o.hit = true;
      events.push({ type: 'bounce', lane: o.lane, z: o.z, variant: obstacleVariant(run, o) });
      return;
    }
  }
  crashOrShield(run, o, events);
}

function collectable(run, p) {
  // Höhe: Münze in [jumpY-0.45, jumpY+1.15] über den Füßen
  return run.jumpY - 0.45 <= p.y && p.y <= run.jumpY + 1.15;
}

// ---------- Simulation ----------
export function stepRun(run, dt) {
  const events = [];
  if (!run || run.dead || !(dt > 0)) return events;
  dt = Math.min(dt, MAX_FRAME_DT);
  const n = Math.max(1, Math.ceil(dt / MAX_SUBSTEP - 1e-6));
  const h = dt / n;
  for (let i = 0; i < n && !run.dead; i++) substep(run, h, events);
  return events;
}

function substep(run, dt, events) {
  run.elapsed += dt;
  const speed = run.fixedSpeed || speedAt(run.distance);
  run.speed = speed;
  const prevPx = run.distance;
  run.distance += speed * dt;
  const px = run.distance;

  // Spurwechsel (linear, ~LANE_TIME je Spur)
  const dl = run.targetLane - run.lane;
  const stepL = dt / LANE_TIME;
  if (Math.abs(dl) <= stepL) run.lane = run.targetLane;
  else run.lane += Math.sign(dl) * stepL;

  // Springen / Fallen (exakte Integration bei konstanter Schwerkraft)
  if (run.jumping) {
    const g = run.jumpG || GRAVITY;
    run.jumpY += run.jumpV * dt - 0.5 * g * dt * dt;
    run.jumpV -= g * dt;
    if (run.jumpY <= 0) {
      run.jumpY = 0;
      run.jumping = false;
      run.jumpV = 0;
      const ff = run.fastFall;
      run.fastFall = false;
      if (run.jumpBuf > 0) {
        startJump(run, speed);
        events.push({ type: 'jump', buffered: true });
      } else if (ff) run.slide = slideTimeAt(speed);
    }
  }
  run.jumpBuf = Math.max(0, run.jumpBuf - dt);
  if (run.slide > 0) run.slide = Math.max(0, run.slide - dt);
  run.invuln = Math.max(0, run.invuln - dt);
  run.shake = Math.max(0, run.shake - dt);

  // Power-up-Timer
  for (const k of Object.keys(run.power)) run.power[k] = Math.max(0, run.power[k] - dt);

  // Generieren (nur von Positionen abhängig -> gleicher Seed = gleicher Kurs, egal welche Framerate)
  let guard = 0;
  while (run.genZ < px + OBSTACLE_AHEAD && guard++ < 64) genRow(run);

  // Hindernisse: Kollision über die ganze Überlappung (gefegt zwischen prevPx und px)
  for (let i = run.obstacles.length - 1; i >= 0; i--) {
    const o = run.obstacles[i];
    const rel = o.z - px;
    if (o.dead || rel < -2.5) { run.obstacles.splice(i, 1); continue; }
    if (o.hit) continue;
    const reach = (HITBOX[o.type] ? HITBOX[o.type].halfZ : 0.3) + PLAYER_HALF_Z;
    if (o.z - reach <= px && o.z + reach >= prevPx) {
      resolveObstacle(run, o, events);
      if (run.dead) return;
    }
    if (o.z + reach < px) o.hit = true; // vollständig passiert
  }

  // Einsammeln (gefegt, damit auch große Schritte nichts überspringen)
  const li = laneIndex(run.lane);
  for (let i = run.pickups.length - 1; i >= 0; i--) {
    const p = run.pickups[i];
    const rel = p.z - px;
    if (p.taken || rel < -2) { run.pickups.splice(i, 1); continue; }
    let got = false;
    if (p.kind === 'power') {
      if (p.lane === li && p.z >= prevPx - PICKUP_COLLECT && rel <= PICKUP_COLLECT && collectable(run, p)) {
        p.taken = true;
        run.power[p.power] = powerupDuration(run.profile, p.power);
        events.push({ type: 'power', power: p.power, left: run.power[p.power] });
        got = true;
      }
    } else if (rel <= MAGNET_RANGE && rel >= -1.2 && run.power.magnet > 0) {
      p.taken = true;
      const v = run.power.double > 0 ? 2 : 1;
      run.coins += v;
      events.push({ type: 'coin', value: v, lane: p.lane, z: p.z, magnet: true });
      got = true;
    } else if (p.lane === li && p.z >= prevPx - COIN_COLLECT && rel <= COIN_COLLECT && collectable(run, p)) {
      p.taken = true;
      const v = run.power.double > 0 ? 2 : 1;
      run.coins += v;
      events.push({ type: 'coin', value: v, lane: p.lane, z: p.z });
      got = true;
    }
    if (got) run.pickups.splice(i, 1);
  }
}

// ---------- Wertung / Bank ---------
export function runScore(run) {
  return Math.floor(run.distance) + run.coins;
}
// Münzen der Runde gutschreiben, ohne den Highscore anzufassen – Zwischensicherung, z. B. wenn die App
// in den Hintergrund geht (iOS beendet Safari-Tabs dort oft und der laufende Ertrag ginge verloren).
// Bucht nur die Differenz zu run.banked; bankRun beim Game Over schreibt den Rest erneut.
export function bankCoins(p, run) {
  const coins = Number.isFinite(run.coins) ? Math.max(0, run.coins) : 0;
  const prev = Number.isFinite(run.banked) ? Math.max(0, run.banked) : 0;
  const added = Math.max(0, coins - prev);
  p.coins += added;
  run.banked = Math.max(prev, coins);
  return added;
}
// Münzen der Runde gutschreiben + Score/Highscore. Darf mehrfach aufgerufen werden (Game Over, Revive,
// erneutes Game Over, Beenden): gebucht wird nur, was seit dem letzten Aufruf dazukam (run.banked).
// Score = ganze Runde.
export function bankRun(p, run) {
  const added = bankCoins(p, run);
  const score = runScore(run);
  const newHigh = score > p.highscore;
  if (newHigh) p.highscore = score;
  return { added, score, newHigh };
}
