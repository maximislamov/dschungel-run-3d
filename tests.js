import * as L from './logic.js';

let out = [];
let passed = 0, failed = 0;
const ok = (cond, name) => {
  if (cond) { passed++; out.push('PASS ' + name); } else { failed++; out.push('FAIL ' + name); }
};
const info = s => out.push('INFO ' + s);
const eq = (a, b, name) => ok(a === b, `${name} (erwartet ${JSON.stringify(b)}, ist ${JSON.stringify(a)})`);
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));

// Testlauf ohne Generator: Hindernisse/Münzen werden nicht erzeugt
function bareRun(seed = 7, speed = 10) {
  const run = L.createRun(L.createProfile(), { seed, speed });
  run.genZ = Infinity;
  run.coinZ = Infinity;
  return run;
}
function step(run, seconds, dt = 1 / 60) {
  const evs = [];
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) evs.push(...L.stepRun(run, dt));
  return evs;
}
function addObs(run, type, lane, ahead = 10) {
  run.obstacles.push({ type, lane, z: run.distance + ahead, hit: false, dead: false });
  return run.obstacles[run.obstacles.length - 1];
}
// Springen so timen, dass beim Überqueren der Sprung hoch ist
function jumpBefore(run, z, offset = 0.34) {
  const speed = run.speed || 10;
  while ((z - run.distance) / speed > offset) L.stepRun(run, 1 / 60);
  return L.runAction(run, 'jump');
}
function slideBefore(run, z, offset = 0.38) {
  const speed = run.speed || 10;
  while ((z - run.distance) / speed > offset) L.stepRun(run, 1 / 60);
  return L.runAction(run, 'duck');
}

// ---------------------------------------------------------------- API / Konstanten
function testApi() {
  eq(L.SAVE_KEY, 'jungleRun3d.v1', 'SAVE_KEY');
  eq(L.SAVE_VERSION, 1, 'SAVE_VERSION');
  eq(L.LANES, 3, 'LANES');
  eq(L.LANE_WIDTH, 2.2, 'LANE_WIDTH');
  eq(L.SPEED_START, 10, 'SPEED_START');
  eq(L.SPEED_FAST, 26, 'SPEED_FAST');
  eq(L.SPEED_LIMIT, 42, 'SPEED_LIMIT');
  ok(L.speedAt(0) === 10 && L.speedAt(2560) === 26 && L.speedAt(1600) === 20, 'speedAt 10/20/26 bei 0/1600/2560 m');
  ok(L.speedAt(3000) > 26 && L.speedAt(3000) < 42 && L.speedAt(1e9) < 42, 'speedAt danach asymptotisch Richtung 42');
  ok(L.speedAt(100) > 10 && L.speedAt(100) < 26, 'speedAt Mittelfeld');
  let mono = true;
  for (let d = 0; d < 4000; d += 97) if (L.speedAt(d + 1) < L.speedAt(d)) mono = false;
  ok(mono, 'speedAt monoton');
  eq(L.laneIndex(0), 0, 'laneIndex 0');
  eq(L.laneIndex(2), 2, 'laneIndex 2');
  eq(L.laneIndex(0.4), 0, 'laneIndex rundet');
  eq(L.laneIndex(1.6), 2, 'laneIndex rundet 2');
  eq(L.laneToX(0), -2.2, 'laneToX links');
  eq(L.laneToX(2), 2.2, 'laneToX rechts');
  eq(L.laneToX(1), 0, 'laneToX mitte');
  ok(L.GRAVITY > 25 && L.JUMP_VY > 9 && L.JUMP_VY < 11, 'Sprungphysik plausibel');
  ok(L.SKINS.length === 8 && L.SKINS[0].id === 'entdecker' && L.SKINS[0].cost === 0, 'SKINS 8, Entdecker gratis');
  ok(L.SKINS.map(s => s.cost).join() === '0,1000,2000,4000,7000,10000,16000,30000', 'SKIN-Preise');
  ok(L.WORLDS.length === 3 && L.WORLDS.map(w => w.cost).join() === '0,6000,15000', 'WORLDS + Preise');
  ok(L.UPGRADE_COSTS.join() === '600,1400,3000,6000,12000' && L.POWERUP_MAX_LEVEL === 5, 'Upgrade-Kosten/Max');
  eq(L.POWERUP_BASE, 8, 'POWERUP_BASE');
  eq(L.REVIVE_BASE, 300, 'REVIVE_BASE');
  eq(L.REVIVE_MAX, 2, 'REVIVE_MAX');
  const p = L.createProfile();
  ok(p.version === 1 && p.coins === 0 && p.highscore === 0 && p.skin === 'entdecker' && p.world === 'dschungel' && p.sound === true && p.tutorialDone === false && p.brutal === false, 'createProfile');
  ok(p.owned.join() === 'entdecker' && p.ownedWorlds.join() === 'dschungel' && p.upgrades.magnet === 0, 'createProfile owned/upgrades');
  const fns = ['createProfile', 'serialize', 'deserialize', 'skinById', 'skinOwned', 'skinCost', 'equipSkin', 'buySkin',
    'upgradeLevel', 'upgradeCost', 'buyUpgrade', 'powerupDuration', 'worldById', 'worldOwned', 'worldCost', 'buyWorld', 'selectWorld',
    'reviveCost', 'canRevive', 'spendRevive', 'createRun', 'stepRun', 'runAction', 'speedAt', 'laneIndex', 'laneToX',
    'clearAhead', 'runScore', 'bankRun', 'bankCoins', 'coinBlocked', 'clearDistance', 'reviveRun', 'obstacleVariant'];
  const missing = fns.filter(f => typeof L[f] !== 'function');
  ok(missing.length === 0, 'alle API-Funktionen vorhanden ' + missing.join(','));
}

// ---------------------------------------------------------------- Spurwechsel
function testLanes() {
  const run = bareRun();
  eq(L.runAction(run, 'left'), 'move', 'Spurwechsel links von Mitte');
  eq(run.targetLane, 0, 'targetLane 0');
  step(run, 0.1);
  ok(run.lane < 0.4 && run.lane > 0.05, 'lane zwischendrin ' + run.lane.toFixed(2));
  step(run, 0.1);
  ok(near(run.lane, 0), 'lane erreicht Ziel in ~0.15s (' + run.lane.toFixed(3) + ')');
  eq(L.runAction(run, 'left'), 'none', 'Spurwechsel am Rand links');
  eq(run.targetLane, 0, 'targetLane bleibt 0');
  eq(L.runAction(run, 'right'), 'move', 'Spurwechsel zurück');
  step(run, 0.2);
  ok(near(run.lane, 1), 'zurück in der Mitte');
  eq(L.runAction(run, 'right'), 'move', 'Spurwechsel rechts');
  step(run, 0.16);
  ok(near(run.lane, 2), 'rechte Spur erreicht');
  eq(L.runAction(run, 'right'), 'none', 'Spurwechsel am Rand rechts');
  // Zwei Spuren
  const r2 = bareRun(9);
  L.runAction(r2, 'left'); L.runAction(r2, 'left');
  eq(r2.targetLane, 0, 'zwei Schritte links');
  step(r2, 0.34);
  ok(near(r2.lane, 0), '2-Spur-Wechsel in ~0.3s (' + r2.lane.toFixed(3) + ')');
  // Abprallen an BLOCK
  const r3 = bareRun(11);
  addObs(r3, 'block', 2, 4); // BLOCK in rechter Spur, 4 m voraus (speed 10 -> 0.4 s, in Bounce-Fenster)
  L.stepRun(r3, 1 / 60); // distance ~0.17
  const res = L.runAction(r3, 'right');
  eq(res, 'bounce', 'BLOCK seitlich: bounce');
  eq(r3.targetLane, 1, 'targetLane bleibt bei bounce');
  ok(r3.shake > 0, 'shake gesetzt');
  // BLOCK weiter weg -> Wechsel erlaubt
  const r4 = bareRun(12);
  addObs(r4, 'block', 2, 30); // 3 s voraus -> kein Bounce
  eq(L.runAction(r4, 'right'), 'move', 'BLOCK in 30 m: Wechsel erlaubt');
  eq(r4.targetLane, 2, 'targetLane 2');
  // BLOCK hinter dem Spieler -> Wechsel erlaubt
  const r5 = bareRun(13);
  r5.obstacles.push({ type: 'block', lane: 2, z: -5, hit: true, dead: false });
  eq(L.runAction(r5, 'right'), 'move', 'BLOCK hinter uns: Wechsel erlaubt');
  // Spurwechsel während Sprung/Rutsche möglich
  const r6 = bareRun(14);
  L.runAction(r6, 'jump');
  eq(L.runAction(r6, 'left'), 'move', 'Spurwechsel in der Luft');
  const r7 = bareRun(15);
  L.runAction(r7, 'duck');
  ok(r7.slide > 0, 'Rutschen gestartet');
  eq(L.runAction(r7, 'right'), 'move', 'Spurwechsel im Rutschen');
}

// ---------------------------------------------------------------- Springen / Rutschen
function testActions() {
  const run = bareRun(21);
  eq(L.runAction(run, 'jump'), 'jump', 'Sprung starten');
  ok(run.jumping && run.jumpY === 0, 'jumping');
  let peak = 0, air = 0, wasAir = false;
  for (let i = 0; i < 90; i++) {
    L.stepRun(run, 1 / 60);
    if (run.jumping) { air++; peak = Math.max(peak, run.jumpY); wasAir = true; }
  }
  ok(peak > 1.45 && peak < 1.75, 'Sprung-Spitze ~1.6m (' + peak.toFixed(2) + ')');
  ok(air >= 36 && air <= 42, 'Luftzeit ~0.65s (' + (air / 60).toFixed(2) + 's)');
  ok(!run.jumping && run.jumpY === 0, 'gelandet');
  eq(L.runAction(run, 'jump'), 'jump', 'erneut springen');
  L.stepRun(run, 0.2);
  eq(L.runAction(run, 'jump'), 'none', 'Doppelsprung ignoriert');
  // Rutschen
  const r2 = bareRun(22);
  eq(L.runAction(r2, 'duck'), 'slide', 'Rutschen am Boden');
  ok(near(r2.slide, L.SLIDE_TIME), 'slide-Dauer 0.7');
  step(r2, 0.72);
  eq(r2.slide, 0, 'Rutschen endet');
  // Rutschen abbrechen + Springen
  const r3 = bareRun(23);
  L.runAction(r3, 'duck');
  L.stepRun(r3, 0.2);
  eq(L.runAction(r3, 'jump'), 'jump', 'Sprung bricht Rutschen ab');
  eq(r3.slide, 0, 'slide=0 nach Sprung');
  ok(r3.jumping, 'springt');
  // Runterwischen in der Luft -> schneller Sturz + Rutschen
  const r4 = bareRun(24);
  L.runAction(r4, 'jump');
  step(r4, 0.25); // jumpY hoch
  const yBefore = r4.jumpY;
  eq(L.runAction(r4, 'duck'), 'drop', 'Runter in der Luft');
  ok(r4.fastFall && r4.jumpV < -15, 'schneller Sturz');
  let landedAt = -1, slideOnLand = 0;
  for (let i = 0; i < 60; i++) {
    L.stepRun(r4, 1 / 60);
    if (!r4.jumping && landedAt < 0) { landedAt = i / 60; slideOnLand = r4.slide; }
  }
  ok(landedAt > 0 && landedAt < 0.45, 'schnell gelandet (' + landedAt.toFixed(2) + 's)');
  ok(slideOnLand > 0, 'Rutschen nach Sturz (' + slideOnLand.toFixed(2) + 's)');
  // Sprung-Hitbox: unter LOW_TOP -> kein frei
}

// ---------------------------------------------------------------- Kollisionen
function testCollisions() {
  // LOW: geradeaus -> Crash
  const r1 = bareRun(31);
  const o1 = addObs(r1, 'low', 1, 12);
  step(r1, 2.2);
  ok(r1.dead && r1.crashKind === 'low', 'LOW frontal: Crash');
  // LOW: Sprung -> frei
  const r2 = bareRun(32);
  const o2 = addObs(r2, 'low', 1, 12);
  jumpBefore(r2, o2.z);
  step(r2, 2.0);
  ok(!r2.dead, 'LOW mit Sprung: frei');
  // LOW: zu spät/zu früh -> Crash (am Boden)
  const r3 = bareRun(33);
  addObs(r3, 'low', 1, 12);
  step(r3, 2.2);
  ok(r3.dead, 'LOW am Boden: Crash');
  // LOW in anderer Spur -> frei
  const r4 = bareRun(34);
  addObs(r4, 'low', 0, 12);
  step(r4, 2.2);
  ok(!r4.dead, 'LOW in fremder Spur: frei');
  // HIGH: Rutschen -> frei
  const r5 = bareRun(35);
  const o5 = addObs(r5, 'high', 1, 12);
  slideBefore(r5, o5.z);
  step(r5, 2.0);
  ok(!r5.dead, 'HIGH mit Rutschen: frei');
  // HIGH: Sprung -> Crash (Sprung räumt HIGH nicht)
  const r6 = bareRun(36);
  const o6 = addObs(r6, 'high', 1, 12);
  jumpBefore(r6, o6.z);
  step(r6, 2.0);
  ok(r6.dead && r6.crashKind === 'high', 'HIGH mit Sprung: Crash');
  // HIGH: stehend -> Crash
  const r7 = bareRun(37);
  addObs(r7, 'high', 1, 12);
  step(r7, 2.2);
  ok(r7.dead, 'HIGH stehend: Crash');
  // BLOCK: frontal -> Crash
  const r8 = bareRun(38);
  addObs(r8, 'block', 1, 12);
  step(r8, 2.2);
  ok(r8.dead && r8.crashKind === 'block', 'BLOCK frontal: Crash');
  // BLOCK: Spurwechsel -> frei
  const r9 = bareRun(39);
  addObs(r9, 'block', 1, 12);
  L.runAction(r9, 'left');
  step(r9, 2.2);
  ok(!r9.dead, 'BLOCK mit Spurwechsel: frei');
  // BLOCK: Sprung -> Crash (nicht über BLOCK springen)
  const r10 = bareRun(40);
  const o10 = addObs(r10, 'block', 1, 12);
  jumpBefore(r10, o10.z);
  step(r10, 2.0);
  ok(r10.dead, 'BLOCK mit Sprung: Crash');
  // Unverwundbarkeit
  const r11 = bareRun(41);
  r11.invuln = 5;
  addObs(r11, 'block', 1, 12);
  step(r11, 2.2);
  ok(!r11.dead, 'Unverwundbar: BLOCK zieht vorbei');
  // Schild absorbiert einen Crash
  const r12 = bareRun(42);
  r12.power.schild = 5;
  addObs(r12, 'block', 1, 12);
  step(r12, 2.2);
  ok(!r12.dead && r12.power.schild === 0 && r12.invuln > 0, 'Schild absorbiert Crash');
  // Schild nur ein Crash
  const r13 = bareRun(43);
  r13.power.schild = 5;
  addObs(r13, 'block', 1, 10);
  addObs(r13, 'block', 1, 30); // außerhalb der 1,2 s Unverwundbarkeit -> tödlich
  step(r13, 3.0);
  ok(r13.dead, 'Schild nur ein Crash, zweiter Crash=tödlich');
  // Events
  const r14 = bareRun(44);
  addObs(r14, 'block', 1, 8);
  const evs = step(r14, 1.5);
  ok(evs.some(e => e.type === 'crash'), 'crash-Event gefeuert');
}

// ---------------------------------------------------------------- Power-ups
function testPowerups() {
  const p = L.createProfile();
  p.coins = 5000;
  eq(L.powerupDuration(p, 'magnet'), 8, 'Magnet Basis 8s');
  ok(L.buyUpgrade(p, 'magnet') && L.upgradeLevel(p, 'magnet') === 1, 'Upgrade kaufen');
  eq(L.powerupDuration(p, 'magnet'), 11, 'Magnet Stufe 1 -> 11s');
  p.coins = 1e6;
  for (let i = 0; i < 4; i++) L.buyUpgrade(p, 'magnet');
  eq(L.upgradeLevel(p, 'magnet'), 5, 'Magnet max 5');
  eq(L.powerupDuration(p, 'magnet'), 23, 'Magnet Stufe 5 -> 23s');
  ok(L.upgradeCost(p, 'magnet') === Infinity, 'Upgrade am Maximum');
  ok(!L.buyUpgrade(p, 'magnet'), 'kein Kauf über Maximum');
  // Double: Münze zählt doppelt
  const run = bareRun(51);
  run.power.double = 5;
  run.pickups.push({ kind: 'coin', lane: 1, z: run.distance + 5, y: 0.55, taken: false });
  const c0 = run.coins;
  step(run, 0.8);
  eq(run.coins, c0 + 2, 'Doppelte Münzen: +2');
  // Magnet: Münze aus fremder Spur wird eingesaugt
  const run2 = bareRun(52);
  run2.power.magnet = 5;
  run2.pickups.push({ kind: 'coin', lane: 0, z: run2.distance + 4, y: 0.55, taken: false });
  const evs = step(run2, 0.7);
  ok(run2.coins === 1 && evs.some(e => e.type === 'coin' && e.magnet), 'Magnet sammelt fremde Spur');
  // Ohne Magnet bleibt Münze liegen
  const run3 = bareRun(53);
  run3.pickups.push({ kind: 'coin', lane: 0, z: run3.distance + 4, y: 0.55, taken: false });
  step(run3, 0.7);
  eq(run3.coins, 0, 'ohne Magnet: keine fremde Münze');
  // Power-up Pickup aktivieren
  const run4 = bareRun(54);
  run4.pickups.push({ kind: 'power', power: 'schild', lane: 1, z: run4.distance + 5, y: 1.15, taken: false });
  const evs4 = step(run4, 0.8);
  ok(run4.power.schild > 0 && evs4.some(e => e.type === 'power' && e.power === 'schild'), 'Power-up Pickup aktiviert Schild');
  // Timer läuft ab
  step(run4, 9);
  ok(run4.power.schild === 0, 'Power-up Timer läuft ab');
}

// ---------------------------------------------------------------- Geschwindigkeit
function testSpeed() {
  const run = bareRun(61, 0); // fixedSpeed 0 -> nutzt speedAt? nein: fixedSpeed=0 ist falsy -> speedAt
  ok(near(run.speed, 10), 'Startgeschwindigkeit 10');
  // speedAt-basierter Anstieg
  const r2 = L.createRun(L.createProfile(), { seed: 62 });
  r2.genZ = Infinity; r2.coinZ = Infinity;
  const s0 = r2.speed;
  step(r2, 30);
  ok(r2.speed > s0 && r2.speed <= 26, 'Geschwindigkeit steigt beim Laufen (' + s0 + ' -> ' + r2.speed.toFixed(1) + ')');
  // kein harter Cap: nach 4000 m steigt das Tempo weiter (asymptotisch Richtung SPEED_LIMIT)
  const r3 = L.createRun(L.createProfile(), { seed: 63 });
  r3.genZ = Infinity; r3.coinZ = Infinity;
  r3.distance = 4000;
  step(r3, 1);
  ok(r3.speed > L.speedAt(4000) && r3.speed < L.SPEED_LIMIT, 'Tempo steigt nach 4000 m weiter');
  // fixedSpeed für Tests
  const r4 = bareRun(64, 26);
  step(r4, 1);
  eq(r4.speed, 26, 'fixedSpeed 26');
}

// ---------------------------------------------------------------- Shop
function testShop() {
  const p = L.createProfile();
  p.coins = 999;
  eq(L.buySkin(p, 'affe'), 'poor', 'Skin zu knapp (999 < 1000)');
  p.coins = 1000;
  eq(L.buySkin(p, 'affe'), 'ok', 'Skin kaufen (1000)');
  eq(p.coins, 0, 'Geld abgebucht');
  ok(p.owned.includes('affe'), 'Skin im Besitz');
  eq(L.buySkin(p, 'affe'), 'owned', 'kein Doppelkauf');
  eq(L.buySkin(p, 'gold'), 'poor', 'zu teuer -> poor');
  ok(L.equipSkin(p, 'affe') && p.skin === 'affe', 'Skin ausrüsten');
  ok(!L.equipSkin(p, 'ninja') && p.skin === 'affe', 'nicht besessener Skin nicht anlegbar');
  ok(!L.equipSkin(p, 'gibtsnicht'), 'ungültiger Skin');
  eq(L.skinCost('roboter'), 16000, 'skinCost');
  eq(L.skinCost('nix'), Infinity, 'skinCost ungültig');
  // Upgrades
  p.coins = 2000;
  ok(L.buyUpgrade(p, 'schild') && L.upgradeLevel(p, 'schild') === 1, 'Upgrade kaufen');
  eq(p.coins, 1400, 'Upgrade-Geld abgebucht');
  ok(L.buyUpgrade(p, 'double'), 'zweiter Upgrade kaufbar');
  eq(L.upgradeLevel(p, 'double'), 1, 'double Stufe 1');
  eq(p.coins, 800, 'Geld weiter abgebucht');
  // Welten
  eq(L.buyWorld(p, 'abend'), 'poor', 'Welt zu teuer');
  p.coins = 6000;
  eq(L.buyWorld(p, 'abend'), 'ok', 'Welt kaufen');
  ok(L.worldOwned(p, 'abend'), 'Welt besessen');
  eq(L.buyWorld(p, 'abend'), 'owned', 'Welt kein Doppelkauf');
  ok(L.selectWorld(p, 'abend') && p.world === 'abend', 'Welt wählen');
  ok(!L.selectWorld(p, 'tempel') && p.world === 'abend', 'unbesessene Welt nicht wählbar');
  p.coins = 20000;
  eq(L.buyWorld(p, 'tempel'), 'ok', 'Tempel kaufen');
  ok(L.selectWorld(p, 'tempel'), 'Tempel wählbar');
  // Unzureichend
  const poor = L.createProfile();
  poor.coins = 100;
  eq(L.buySkin(poor, 'affe'), 'poor', 'Skin ohne Geld');
  eq(L.buySkin(poor, 'entdecker'), 'owned', 'Gratis-Skin bereits besessen');
  ok(!L.buyUpgrade(poor, 'magnet'), 'Upgrade ohne Geld');
}

// ---------------------------------------------------------------- Revive / Wertung
function testReviveScore() {
  const p = L.createProfile();
  p.coins = 1000;
  eq(L.reviveCost(0), 300, 'Revive 1: 300');
  eq(L.reviveCost(1), 600, 'Revive 2: 600');
  ok(L.canRevive(p, 0), 'Revive möglich');
  eq(L.spendRevive(p, 0), 300, 'Revive bezahlt');
  eq(p.coins, 700, 'Revive-Geld abgebucht');
  ok(L.canRevive(p, 1), 'zweiter Revive möglich');
  ok(L.spendRevive(p, 1) === 600, 'zweiter Revive 600');
  ok(!L.canRevive(p, 2), 'max 2 Revives');
  const p2 = L.createProfile();
  p2.coins = 299;
  ok(!L.canRevive(p2, 0), 'zu wenig Geld -> kein Revive');
  ok(L.spendRevive(p2, 0) === null && p2.coins === 299, 'spendRevive ohne Geld');
  // clearAhead
  const run = bareRun(71);
  run.obstacles.push({ type: 'block', lane: 1, z: run.distance + 10, hit: false, dead: false });
  run.obstacles.push({ type: 'low', lane: 0, z: run.distance + 50, hit: false, dead: false });
  run.obstacles.push({ type: 'high', lane: 2, z: run.distance + 100, hit: false, dead: false });
  L.clearAhead(run, 42);
  eq(run.obstacles.length, 2, 'clearAhead entfernt nahe Hindernisse');
  ok(run.obstacles.every(o => o.z > run.distance + 42 || o.z < run.distance), 'nur voraus entfernt');
  // Score/Bank
  const run2 = bareRun(72);
  run2.distance = 123.9;
  run2.coins = 17;
  eq(L.runScore(run2), 140, 'Score = Distanz + Münzen');
  const prof = L.createProfile();
  const bank = L.bankRun(prof, run2);
  eq(prof.coins, 17, 'Münzen gebankt');
  eq(prof.highscore, 140, 'Highscore');
  ok(bank.newHigh, 'newHigh');
  run2.distance = 50; run2.coins = 0;
  const bank2 = L.bankRun(prof, run2);
  ok(!bank2.newHigh && prof.highscore === 140, 'niedrigerer Score: kein neuer Rekord');
}

// ---------------------------------------------------------------- Speichern
function testSave() {
  const p = L.createProfile();
  p.coins = 12345; p.highscore = 999; p.skin = 'ninja'; p.owned.push('affe', 'ninja', 'frosch');
  p.upgrades = { magnet: 3, schild: 5, double: 1 };
  p.world = 'abend'; p.ownedWorlds.push('abend'); p.sound = false; p.tutorialDone = true; p.brutal = true;
  const raw = L.serialize(p);
  const q = L.deserialize(raw);
  ok(q && q.coins === 12345 && q.highscore === 999 && q.skin === 'ninja' && q.world === 'abend', 'Roundtrip Werte');
  ok(q.owned.slice().sort().join() === p.owned.slice().sort().join() && q.ownedWorlds.join() === p.ownedWorlds.join(), 'Roundtrip owned');
  ok(q.upgrades.magnet === 3 && q.upgrades.schild === 5 && q.upgrades.double === 1 && q.sound === false && q.tutorialDone === true, 'Roundtrip upgrades/sound/tutorial');
  ok(q.brutal === true && JSON.parse(raw).brutal === true, 'Roundtrip Modus Brutal (brutal: true)');
  // Validierung
  ok(L.deserialize('{kaputt') === null, 'kaputter JSON -> null');
  ok(L.deserialize('{"version":99,"coins":5}') === null, 'falsche Version -> null');
  ok(L.deserialize('null') === null && L.deserialize('42') === null && L.deserialize('[]') === null, 'ungültige Typen -> null');
  const bad = JSON.parse(raw);
  bad.coins = -50; bad.highscore = -1; bad.upgrades.magnet = 99; bad.upgrades.schild = -3;
  bad.skin = 'keinSkin'; bad.world = 'keinWelt'; bad.owned = ['affe', 'bogus', 42]; bad.ownedWorlds = 'x';
  const q2 = L.deserialize(JSON.stringify(bad));
  ok(q2 && q2.coins === 0 && q2.highscore === 0 && q2.upgrades.magnet === 5 && q2.upgrades.schild === 0, 'Clamp: coins/upgrades');
  eq(q2.skin, 'entdecker', 'unbekannter Skin -> entdecker');
  eq(q2.world, 'dschungel', 'unbekannte Welt -> dschungel');
  ok(q2.owned.join() === 'entdecker,affe', 'owned gefiltert + entdecker');
  ok(q2.ownedWorlds.join() === 'dschungel', 'ownedWorlds invalid -> dschungel');
  // owned ohne entdecker -> ergänzt
  const bare = JSON.parse(raw); bare.owned = ['affe']; bare.skin = 'affe';
  const q3 = L.deserialize(JSON.stringify(bare));
  ok(q3.owned[0] === 'entdecker' && q3.skin === 'affe', 'entdecker auto-equip, Skin bleibt');
  // fehlende Felder -> Defaults
  const min = L.deserialize('{"version":1}');
  ok(min && min.coins === 0 && min.skin === 'entdecker' && min.world === 'dschungel' && min.sound === true && min.brutal === false, 'Minimal-Stand -> Defaults');
  // Besitz aus alten Spielständen bleibt trotz neuer Preise erhalten (Preise stehen nicht im Spielstand)
  const legacy = L.deserialize('{"version":1,"coins":500,"owned":["entdecker","affe"],"skin":"affe","ownedWorlds":["dschungel","abend"],"world":"abend","upgrades":{"magnet":2}}');
  ok(legacy && legacy.coins === 500 && legacy.skin === 'affe' && legacy.world === 'abend' && legacy.upgrades.magnet === 2, 'Alte Käufe bleiben trotz neuer Preise erhalten');
}

// ---------------------------------------------------------------- Generator: Kurs aufzeichnen
// Läuft unverwundbar durch den Kurs und protokolliert alle Reihen (auch leere), Münzen, Power-ups und Live-Zahlen.
function recordCourse(seed, speed, meters, dt = 1 / 30) {
  const run = L.createRun(L.createProfile(), { seed, speed: speed || undefined, log: true });
  run.invuln = 1e9;
  const coins = [], powers = [], seen = new Set();
  let coinViol = 0, maxCoins = 0;
  const maxObs = { low: 0, high: 0, block: 0 };
  let steps = 0;
  while (run.distance < meters && steps++ < 200000) {
    L.stepRun(run, typeof dt === 'function' ? dt() : dt);
    let live = 0;
    const cnt = { low: 0, high: 0, block: 0 };
    for (const o of run.obstacles) cnt[o.type]++;
    for (const k in cnt) maxObs[k] = Math.max(maxObs[k], cnt[k]);
    for (const p of run.pickups) {
      if (p.kind === 'coin') live++;
      if (seen.has(p)) continue;
      seen.add(p);
      if (p.kind === 'coin') {
        coins.push({ lane: p.lane, z: p.z, y: p.y });
        if (L.coinBlocked(run, p.lane, p.z, p.y)) coinViol++;
      } else powers.push({ lane: p.lane, z: p.z, power: p.power });
    }
    maxCoins = Math.max(maxCoins, live);
  }
  return { run, rows: run.rowLog, coins, powers, coinViol, maxCoins, maxObs };
}
const passable = lanes => [0, 1, 2].filter(l => lanes[l] !== 'block');
const actOf = t => (t === 'low' ? 'jump' : t === 'high' ? 'slide' : 'none');
// Unabhängiges (etwas großzügigeres) Testmodell: wie viel Zeit braucht ein Mensch mindestens?
function testNeed(tA, tB, k, v) {
  let t = 0.6;
  if (k > 0) t = Math.max(t, 0.45 + 0.15 * k + 0.05);
  if (actOf(tA) === 'jump' && actOf(tB) === 'jump') t = Math.max(t, L.jumpTimeAt(v) + 0.05);
  return t;
}

function testGenerator() {
  let totalRows = 0, coinViol = 0, gapMin = Infinity, gapMaxNonCalm = 0, gapMinTop = Infinity, shift2Min = Infinity;
  let bfsFail = [], worstFail = [], blocks3 = 0, maxCoins = 0, tinyGap = 0;
  const maxObs = { low: 0, high: 0, block: 0 };
  for (let seed = 1; seed <= 10; seed++) {
    for (const sp of [0, 15, 22, 26, 42]) {
      const s = seed * 104729 + (sp || 7);
      const C = recordCourse(s, sp, sp ? 2600 : 20000);
      coinViol += C.coinViol;
      maxCoins = Math.max(maxCoins, C.maxCoins);
      for (const k in maxObs) maxObs[k] = Math.max(maxObs[k], C.maxObs[k]);
      const rows = C.rows;
      totalRows += rows.length;
      let reach = new Set([1]); // BFS: erreichbare Spuren
      for (let i = 0; i < rows.length; i++) {
        const B = rows[i];
        if (B.lanes.filter(t => t === 'block').length >= 3) blocks3++;
        if (!passable(B.lanes).length) blocks3++;
        if (i === 0) { reach = new Set(passable(B.lanes)); continue; }
        const A = rows[i - 1];
        const gapZ = B.z - A.z;
        const gapT = gapZ / (sp || L.speedAt(B.z)); // unabhängig gerechnet: Endtempo (höchstes in der Lücke) -> konservativ
        if (gapZ < 4) tinyGap++;
        const nonEmpty = B.lanes.some(Boolean) && A.lanes.some(Boolean);
        if (nonEmpty) gapMin = Math.min(gapMin, gapZ);
        if (!B.calm) gapMaxNonCalm = Math.max(gapMaxNonCalm, gapT);
        if (sp === L.SPEED_LIMIT && nonEmpty) gapMinTop = Math.min(gapMinTop, gapT);
        // Worst case: von JEDER befahrbaren Spur der vorigen Reihe muss es weitergehen
        let worstNeed = 0;
        for (const a of passable(A.lanes)) {
          let best = Infinity, bestK = 0;
          for (const b of passable(B.lanes)) {
            const n = testNeed(A.lanes[a], B.lanes[b], Math.abs(a - b), B.v);
            if (n < best) { best = n; bestK = Math.abs(a - b); }
          }
          if (best > gapT + 1e-6) worstFail.push(`seed ${s} @${B.z.toFixed(0)} ${A.lanes}->${B.lanes} gap ${gapT.toFixed(2)}s`);
          if (bestK === 2) shift2Min = Math.min(shift2Min, gapT);
          worstNeed = Math.max(worstNeed, best);
        }
        // BFS über Spuren
        const nr = new Set();
        for (const a of reach) for (const b of passable(B.lanes)) if (testNeed(A.lanes[a], B.lanes[b], Math.abs(a - b), B.v) <= gapT + 1e-6) nr.add(b);
        reach = nr;
        if (!reach.size) { bfsFail.push(`seed ${s} @${B.z.toFixed(0)}`); reach = new Set(passable(B.lanes)); }
      }
    }
  }
  ok(totalRows > 1500, `Generator: ${totalRows} Reihen getestet`);
  ok(blocks3 === 0, 'nie 3 BLOCKs / immer eine befahrbare Spur (' + blocks3 + ')');
  ok(tinyGap === 0, 'keine winzigen Abstände (<4 m)');
  ok(coinViol === 0, `Münzen nie in Hindernissen (${coinViol} Verstöße)`);
  ok(bfsFail.length === 0, 'BFS: Kurs immer durchgängig passierbar ' + bfsFail.slice(0, 3).join(' | '));
  ok(worstFail.length === 0, 'Worst case: von jeder befahrbaren Spur erreichbar ' + worstFail.slice(0, 3).join(' | '));
  info(`Reihen-Abstände: min ${gapMin.toFixed(1)} m, min bei 42 m/s ${gapMinTop.toFixed(2)} s, max (ohne Ruhe) ${gapMaxNonCalm.toFixed(2)} s, 2-Spur-Wechsel min ${shift2Min.toFixed(2)} s`);
  ok(gapMinTop >= 0.65 - 1e-6, 'Mindestabstand bei Höchsttempo >= 0.65 s (' + gapMinTop.toFixed(2) + ')');
  ok(shift2Min >= 1.1 - 1e-6, 'erzwungener 2-Spur-Wechsel hat >= 1.1 s (' + shift2Min.toFixed(2) + ')');
  ok(gapMaxNonCalm < 3.2, 'keine riesigen Lücken außer Ruhestrecken');
  info(`Live max: ${maxCoins} Münzen, Hindernisse low ${maxObs.low} / high ${maxObs.high} / block ${maxObs.block}`);
  ok(maxCoins <= 130, 'gleichzeitig <= 130 Münzen (world.js COIN_CAP 140)');
  ok(maxObs.low <= 40 && maxObs.high <= 40 && maxObs.block <= 40, 'gleichzeitig <= 40 Hindernisse je Art (world.js OBS_CAP 42)');
}

// Schwierigkeitskurve, Abwechslung, Ruhestrecken
function testDifficulty() {
  let earlyHigh = 0, earlyHeavy = 0, earlyRows = 0, sameConsec = 0, calmMiss = 0;
  const patterns = new Set(), sigs = new Set();
  const lateTypes = { low: 0, high: 0, block: 0 };
  let earlyGapSum = 0, earlyGapN = 0, lateGapSum = 0, lateGapN = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const C = recordCourse(seed * 7919, 0, 4000);
    const rows = C.rows;
    let lastSig = '', lastCalm = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const sig = r.lanes.join();
      const n = r.lanes.filter(Boolean).length;
      if (r.z < 200) {
        earlyRows++;
        if (r.lanes.includes('high')) earlyHigh++;
        if (n > 2 || r.lanes.filter(t => t === 'block').length > 1) earlyHeavy++;
      }
      if (n && sig === lastSig) sameConsec++;
      if (n) { lastSig = sig; sigs.add(sig); }
      patterns.add(r.pattern);
      if (r.calm) {
        if (r.z - lastCalm > 1000 && lastCalm > 0) calmMiss++;
        lastCalm = r.z;
      }
      if (i > 0 && n) {
        const g = (r.z - rows[i - 1].z) / r.v;
        if (r.z < 400) { earlyGapSum += g; earlyGapN++; }
        if (r.z > 3000 && !r.calm) { lateGapSum += g; lateGapN++; }
      }
      if (r.z > 2500) for (const t of r.lanes) if (t) lateTypes[t]++;
    }
    if (lastCalm === 0) calmMiss++;
  }
  ok(earlyRows > 20 && earlyHigh === 0, `erste 200 m: kein HIGH (${earlyHigh} in ${earlyRows} Reihen)`);
  ok(earlyHeavy === 0, 'erste 200 m: max. 2 Hindernisse, keine BLOCK-Wand');
  ok(sameConsec === 0, 'keine identische Reihe direkt hintereinander (' + sameConsec + ')');
  ok(sigs.size >= 25, 'viele verschiedene Reihenbilder (' + sigs.size + ')');
  const want = ['single', 'double', 'wallLow', 'gate', 'wallHigh', 'hurdles', 'mix3', 'stagger', 'blockMix', 'jumpShift', 'slideShift', 'calm'];
  const miss = want.filter(p => !patterns.has(p));
  ok(miss.length === 0, 'alle Muster kommen vor ' + miss.join(','));
  ok(calmMiss === 0, 'Ruhestrecken mit Münzen regelmäßig (max. 1000 m Abstand)');
  const eg = earlyGapSum / earlyGapN, lg = lateGapSum / lateGapN;
  info(`Ø Reihenabstand: Start ${eg.toFixed(2)} s, ab 3000 m ${lg.toFixed(2)} s; Typen spät: ${JSON.stringify(lateTypes)}`);
  ok(eg > lg + 0.4, 'Start deutlich luftiger als später');
  ok(lg >= 0.85 && lg <= 1.4, 'spätes Tempo fordernd, aber fair (Ø ' + lg.toFixed(2) + ' s)');
  ok(lateTypes.high > 0 && lateTypes.low > 0 && lateTypes.block > 0, 'spät alle drei Hindernisarten');
}

// Münzen: erreichbar, keine Köder vor BLOCKs, Muster, Dichte
function testCoins() {
  let tooHigh = 0, floating = 0, lure = 0, total = 0, arcs = 0, under = 0, zig = 0, meters = 0;
  for (let seed = 1; seed <= 8; seed++) {
    for (const sp of [0, 26]) {
      const C = recordCourse(seed * 31 + sp, sp, 3000);
      meters += 3000;
      const obs = [];
      for (const r of C.rows) for (let l = 0; l < 3; l++) if (r.lanes[l]) obs.push({ type: r.lanes[l], lane: l, z: r.z, v: r.v });
      total += C.coins.length;
      let prev = null;
      for (const c of C.coins) {
        const v = sp || L.speedAt(c.z);
        const jt = L.jumpTimeAt(v);
        if (c.y > 1.6 + 1.15) tooHigh++;
        if (c.y > 1.15) {
          // hoch hängende Münzen nur als Bogen über einem LOW in derselben Spur
          const low = obs.find(o => o.type === 'low' && o.lane === c.lane && Math.abs(o.z - c.z) <= v * jt / 2);
          if (!low) floating++; else arcs++;
        } else {
          const blk = obs.find(o => o.type === 'block' && o.lane === c.lane && o.z - c.z > 0 && o.z - c.z < 0.3 * v);
          if (blk) lure++;
          if (obs.some(o => o.type === 'high' && o.lane === c.lane && Math.abs(o.z - c.z) < 0.5)) under++;
        }
        if (prev && prev.lane !== c.lane && Math.abs(prev.z - c.z) < 4) zig++;
        prev = c;
      }
    }
  }
  info(`Münzen: ${total} erzeugt auf ${meters} m (${(total / meters).toFixed(2)}/m), Bögen ${arcs}, unter HIGH ${under}, Zickzack-Wechsel ${zig}`);
  ok(tooHigh === 0, 'keine Münze höher als erreichbar');
  ok(floating === 0, 'hohe Münzen nur als Bogen über LOW (' + floating + ')');
  ok(lure === 0, 'keine Boden-Münze direkt vor einem BLOCK in derselben Spur (' + lure + ')');
  ok(arcs > 100 && under > 30 && zig > 100, 'Münzmuster: Bögen, Linien unter HIGH, Zickzack');
  ok(total / meters > 0.3 && total / meters < 0.75, 'Münzdichte im Rahmen');
}

// Power-ups: Abstand, Platzierung, Abwechslung
function testPowerPlacement() {
  let n = 0, badLane = 0, tooClose = 0, sameType = 0, firstBad = 0;
  for (let seed = 1; seed <= 10; seed++) {
    for (const sp of [0, 26]) {
      const C = recordCourse(seed * 977 + sp, sp, 5000);
      const P = C.powers;
      n += P.length;
      if (!P.length || P[0].z < L.POWERUP_FIRST[0] || P[0].z > 700) firstBad++;
      for (let i = 0; i < P.length; i++) {
        const p = P[i];
        const v = sp || L.speedAt(p.z);
        if (i > 0 && p.z - P[i - 1].z < L.POWERUP_EVERY[0] - 1) tooClose++;
        if (i > 0 && p.power === P[i - 1].power) sameType++;
        // kein Hindernis in dieser Spur kurz davor oder danach
        for (const r of C.rows) {
          if (!r.lanes[p.lane]) continue;
          const dz = r.z - p.z;
          if (dz > -0.3 * v && dz < 0.45 * v) badLane++;
        }
      }
    }
  }
  info(`Power-ups: ${n} auf ${20 * 5} km (alle ~${Math.round(100000 / n)} m)`);
  ok(n >= 100 && n <= 260, 'Power-up-Häufigkeit im Rahmen (' + n + ')');
  ok(firstBad === 0, 'erstes Power-up früh im Lauf');
  ok(tooClose === 0, 'Power-ups mit Mindestabstand');
  ok(sameType === 0, 'nie zweimal derselbe Typ hintereinander');
  ok(badLane === 0, 'Power-up nie direkt vor/hinter einem Hindernis in seiner Spur (' + badLane + ')');
}

// ---------------------------------------------------------------- Bot: Passierbarkeit mit menschlichen Grenzen
// Der Bot reagiert auf die nächste Reihe erst `react` Sekunden NACHDEM er die vorige passiert hat,
// wischt höchstens eine Spur pro Frame und timt Sprung/Rutschen wie ein Mensch (Sprung-Gipfel am Hindernis).
function rowsAhead(run) {
  const m = new Map();
  for (const o of run.obstacles) {
    if (o.dead) continue;
    if (!m.has(o.z)) m.set(o.z, [null, null, null]);
    const r = m.get(o.z);
    if (o.type === 'block' || !r[o.lane]) r[o.lane] = o.type;
  }
  return [...m.entries()].sort((a, b) => a[0] - b[0]);
}
function makeBot(opts = {}) {
  return { react: opts.react != null ? opts.react : L.REACT_TIME - 0.1, coins: !!opts.coins, passZ: -Infinity, passT: -1 };
}
function botThink(run, bot) {
  const rows = rowsAhead(run);
  for (const [z] of rows) if (z + 0.7 < run.distance && z > bot.passZ) { bot.passZ = z; bot.passT = run.elapsed; }
  const next = rows.find(([z]) => z + 0.7 >= run.distance);
  if (!next) return;
  if (run.elapsed < bot.passT + bot.react) return; // noch mit der vorigen Reihe beschäftigt
  const [rz, lanes] = next;
  const v = Math.max(1, run.speed);
  const tArr = (rz - run.distance) / v;
  let best = null;
  for (let l = 0; l < 3; l++) {
    if (lanes[l] === 'block') continue;
    const act = actOf(lanes[l]);
    let cost = Math.abs(l - run.targetLane) * (bot.coins ? 1.2 : 10) + (act === 'none' ? 0 : act === 'jump' ? 0.6 : 0.9);
    if (bot.coins) {
      let c = 0;
      for (const p of run.pickups) if (p.kind === 'coin' && p.lane === l && p.z > run.distance && p.z < rz + 2) c++;
      cost -= 0.3 * Math.min(c, 8);
    }
    if (!best || cost < best.cost) best = { lane: l, act, cost };
  }
  if (!best) return;
  if (run.targetLane !== best.lane) { L.runAction(run, best.lane < run.targetLane ? 'left' : 'right'); return; }
  if (best.act === 'jump') {
    if (tArr <= L.jumpTimeAt(v) / 2 + 0.02) L.runAction(run, 'jump'); // in der Luft: wird kurz vor Landung vorgemerkt
  } else if (best.act === 'slide') {
    if (run.jumping) { if (tArr <= 0.3) L.runAction(run, 'duck'); }
    else if (tArr <= L.slideTimeAt(v) * 0.5 && run.slide < tArr + 0.1) L.runAction(run, 'duck');
  }
}
function botRun(seed, speed, meters, opts = {}) {
  const run = L.createRun(L.createProfile(), { seed, speed: speed || undefined });
  const bot = makeBot(opts);
  const dtf = opts.dt || (() => 1 / 30);
  let steps = 0, coins = 0, powers = 0, shields = 0, bounces = 0;
  const marks = {};
  while (run.distance < meters && !run.dead && steps++ < 300000) {
    botThink(run, bot);
    const evs = L.stepRun(run, dtf());
    for (const e of evs) {
      if (e.type === 'coin') coins += e.value;
      if (e.type === 'power') powers++;
      if (e.type === 'shield') shields++;
      if (e.type === 'bounce') bounces++;
    }
    for (const mk of opts.marks || []) if (marks[mk] == null && run.distance >= mk) marks[mk] = run.coins;
  }
  return { run, coins, powers, shields, bounces, marks };
}

function testBot() {
  // Hitch-Simulation: meist 60 fps, gelegentlich lange Frames (iOS-Ruckler)
  let hs = 12345;
  const hitchDt = () => { hs = (hs * 1103515245 + 12345) & 0x7fffffff; const r = hs / 0x7fffffff; return r < 0.03 ? 0.25 : r < 0.1 ? 0.07 : r < 0.5 ? 1 / 60 : 1 / 120 + r * 0.02; };
  const configs = [
    { speed: 0, seeds: 12, meters: 5000, label: 'natürlich' },
    { speed: 26, seeds: 8, meters: 3500, label: 'Tempo 26' },
    { speed: 20, seeds: 4, meters: 3000, label: 'Tempo 20' },
    { speed: 15, seeds: 4, meters: 3000, label: 'Tempo 15' },
    { speed: 0, seeds: 6, meters: 4000, label: 'Ruckler', dt: hitchDt },
    { speed: 26, seeds: 4, meters: 3000, label: 'Ruckler 26', dt: hitchDt },
    { speed: 0, seeds: 6, meters: 4000, label: 'Münz-Bot', coins: true },
    { speed: 0, seeds: 6, meters: 4000, label: 'Reaktion 0.5 s', react: L.REACT_TIME },
    { speed: 26, seeds: 4, meters: 3000, label: 'Reaktion 0.5 s @26', react: L.REACT_TIME },
    { speed: 0, seeds: 3, meters: 25000, label: 'Langstrecke', react: L.REACT_TIME },
    { speed: 42, seeds: 3, meters: 5000, label: 'Tempo 42', react: L.REACT_TIME }
  ];
  let deaths = 0, totalDist = 0, coinsGot = 0, powerGot = 0, incomplete = 0;
  const fails = [];
  for (const cfg of configs) {
    for (let seed = 1; seed <= cfg.seeds; seed++) {
      const s = seed * 31337 + cfg.speed * 17 + (cfg.dt ? 5 : 0) + (cfg.coins ? 9 : 0);
      const R = botRun(s + (cfg.react ? 3 : 0), cfg.speed, cfg.meters, { dt: cfg.dt, coins: cfg.coins, react: cfg.react });
      totalDist += R.run.distance;
      coinsGot += R.coins; powerGot += R.powers;
      if (R.run.distance < cfg.meters - 1 && !R.run.dead) {
        incomplete++;
        fails.push(`${cfg.label} seed=${s} nur ${R.run.distance.toFixed(0)}/${cfg.meters} m (Schritt-Limit?)`);
      }
      if (R.run.dead || R.shields) {
        deaths++;
        fails.push(`${cfg.label} seed=${s} @${R.run.distance.toFixed(0)}m(${R.run.crashKind || 'schild'})`);
      }
    }
  }
  info(`Bot: ${deaths} Tode, ${totalDist.toFixed(0)} m gesamt, ${coinsGot} Münzen, ${powerGot} Power-ups`);
  ok(deaths === 0 && incomplete === 0, 'Bot (Reaktion ' + (L.REACT_TIME - 0.1).toFixed(2) + ' s) überlebt alle Seeds/Tempi/Ruckler und erreicht jedes Ziel ' + fails.slice(0, 4).join(' | '));
  ok(coinsGot > 5000, 'Bot sammelt Münzen (' + coinsGot + ')');
  ok(powerGot > 20, 'Power-ups wurden eingesammelt (' + powerGot + ')');
}

// Wirtschaft: Münzen pro Lauf (Münz-Bot ~ guter Spieler, Ausweich-Bot ~ Gelegenheitsspieler)
function testEconomy() {
  const marks = [500, 1000, 2000, 4000];
  const sum = { coin: {}, plain: {} };
  const N = 8;
  for (let seed = 1; seed <= N; seed++) {
    for (const kind of ['coin', 'plain']) {
      const R = botRun(seed * 4242 + 1, 0, 4001, { coins: kind === 'coin', marks });
      for (const mk of marks) sum[kind][mk] = (sum[kind][mk] || 0) + (R.marks[mk] || 0) / N;
    }
  }
  const fmt = k => marks.map(mk => `${mk} m: ${Math.round(sum[k][mk])}`).join(', ');
  info('Münzen je Lauf (Münz-Bot): ' + fmt('coin'));
  info('Münzen je Lauf (Ausweich-Bot): ' + fmt('plain'));
  const per1000 = (sum.coin[1000] + sum.plain[1000]) / 2;
  ok(per1000 >= 200 && per1000 <= 400, 'Bots: ca. 200-400 Münzen für einen 1000-m-Lauf (' + Math.round(per1000) + '), Mensch ~60-70 % davon');
  const all = L.SKINS.reduce((a, s) => a + s.cost, 0) + 3 * L.UPGRADE_COSTS.reduce((a, b) => a + b, 0) + L.WORLDS.reduce((a, w) => a + w.cost, 0);
  const per2000 = sum.coin[2000];
  info(`Shop gesamt ${all} Münzen = ~${Math.round(all / per2000)} Läufe à 2000 m (Münz-Bot)`);
  ok(all / per2000 > 80, 'Alles freischalten dauert viele Stunden');
}

// ---------------------------------------------------------------- Fairness: Hitboxen, Timing-Fenster, Toleranzen
// Sprung/Rutschen t0 Sekunden vor Ankunft am Hindernis auslösen; liefert true wenn überlebt
function tryTiming(type, v, t0, action) {
  const run = bareRun(900, v);
  const o = addObs(run, type, 1, v * 1.2);
  while (!run.dead && (o.z - run.distance) / v > t0) L.stepRun(run, 1 / 240);
  L.runAction(run, action);
  step(run, 1.0, 1 / 120);
  return !run.dead;
}
function windowWidth(type, v, action) {
  let w = 0;
  for (let t0 = 0; t0 <= 1.0; t0 += 0.01) if (tryTiming(type, v, t0, action)) w += 0.01;
  return w;
}
function testFairness() {
  // Tempo-Skalierung
  ok(near(L.jumpTimeAt(10), 0.65) && near(L.jumpTimeAt(26), 0.56) && L.jumpTimeAt(18) < 0.65 && L.jumpTimeAt(18) > 0.56, 'Flugzeit 0.65 s -> 0.56 s mit Tempo');
  ok(near(L.slideTimeAt(10), 0.7) && near(L.slideTimeAt(26), 0.6), 'Rutschdauer 0.7 s -> 0.6 s mit Tempo');
  const r26 = bareRun(901, 26);
  L.runAction(r26, 'jump');
  let air = 0;
  for (let i = 0; i < 120 && (r26.jumping || i === 0); i++) { L.stepRun(r26, 1 / 120); if (r26.jumping) air++; }
  ok(Math.abs(air / 120 - 0.56) < 0.02, 'Luftzeit bei 26 m/s ~0.56 s (' + (air / 120).toFixed(3) + ')');
  // Zeitfenster bei allen Tempi
  let minJ = 9, minS = 9, highJumpOk = 0;
  const rep = [];
  for (const v of [10, 14, 18, 22, 26]) {
    const wj = windowWidth('low', v, 'jump');
    const ws = windowWidth('high', v, 'duck');
    minJ = Math.min(minJ, wj); minS = Math.min(minS, ws);
    rep.push(`${v}: Sprung ${wj.toFixed(2)} s / Rutschen ${ws.toFixed(2)} s`);
    for (let t0 = 0; t0 <= 0.8; t0 += 0.04) if (tryTiming('high', v, t0, 'jump')) highJumpOk++;
  }
  info('Timing-Fenster ' + rep.join(', '));
  ok(minJ >= 0.3, 'LOW per Sprung bei jedem Tempo mit >= 0.3 s Timing-Fenster (' + minJ.toFixed(2) + ')');
  ok(minS >= 0.4, 'HIGH per Rutschen bei jedem Tempo mit >= 0.4 s Timing-Fenster (' + minS.toFixed(2) + ')');
  ok(highJumpOk === 0, 'Springen unter HIGH trifft immer');
  // Spurwechsel-Toleranz (Coyote): spätester rettender Wechsel weg von einem BLOCK
  for (const v of [10, 26]) {
    let latest = null;
    for (let t0 = 0.3; t0 >= 0; t0 -= 0.005) {
      const run = bareRun(902, v);
      const o = addObs(run, 'block', 1, v * 0.8);
      while (!run.dead && (o.z - run.distance) / v > t0) L.stepRun(run, 1 / 240);
      L.runAction(run, 'left');
      step(run, 0.6, 1 / 120);
      if (!run.dead) latest = t0; else break;
    }
    info(`Spätester Ausweich-Wechsel vor BLOCK bei ${v} m/s: ${latest == null ? '-' : (latest * 1000).toFixed(0)} ms vor der Mitte`);
    ok(latest != null && latest <= 0.11 && latest >= 0.03, `Coyote-Toleranz beim Ausweichen (${v} m/s)`);
  }
  // Abprallen: nahe -> bounce, weiter weg -> Wechsel erlaubt
  const b1 = bareRun(903, 20);
  addObs(b1, 'block', 2, 20 * 0.3);
  eq(L.runAction(b1, 'right'), 'bounce', 'BLOCK 0.3 s voraus in Zielspur: Abprallen');
  const b2 = bareRun(904, 20);
  addObs(b2, 'block', 2, 20 * 0.55);
  eq(L.runAction(b2, 'right'), 'move', 'BLOCK 0.55 s voraus: Wechsel erlaubt (man kann noch ausweichen)');
  const b3 = bareRun(905, 20);
  addObs(b3, 'block', 2, -0.4); // direkt neben uns
  eq(L.runAction(b3, 'right'), 'bounce', 'BLOCK direkt daneben: Abprallen');
  // seitlich in einen BLOCK hineinlaufen (Wechsel erlaubt, BLOCK erscheint) -> abprallen statt Absturz
  const b4 = bareRun(906, 10);
  L.runAction(b4, 'left'); step(b4, 0.2);            // Spur 0
  eq(L.runAction(b4, 'right'), 'move', 'Wechsel Richtung Mitte');
  L.stepRun(b4, 1 / 60);
  addObs(b4, 'block', 1, 0.5);
  const evb = step(b4, 0.5);
  ok(!b4.dead && evb.some(e => e.type === 'bounce') && b4.targetLane === 0, 'seitlich in BLOCK: Abprallen zurück, kein Absturz');
  // 2-Spur-Wechsel an einem BLOCK vorbei, der 0.5 s voraus in der mittleren Spur steht
  const b5 = bareRun(907, 22);
  L.runAction(b5, 'right'); step(b5, 0.2);
  addObs(b5, 'block', 1, 22 * 0.5);
  addObs(b5, 'block', 2, 22 * 0.5);
  const m1 = L.runAction(b5, 'left'); L.stepRun(b5, 1 / 60);
  const m2 = L.runAction(b5, 'left');
  step(b5, 1.0);
  ok(m1 === 'move' && m2 === 'move' && !b5.dead && near(b5.lane, 0), '2-Spur-Wechsel an BLOCK vorbei möglich');
  // Sprungpuffer: kurz vor der Landung vormerken
  const j1 = bareRun(908, 15);
  L.runAction(j1, 'jump');
  step(j1, 0.15);
  eq(L.runAction(j1, 'jump'), 'none', 'Sprung früh in der Luft: ignoriert');
  while (j1.jumping && !(j1.jumpV < 0 && j1.jumpY < 0.5)) L.stepRun(j1, 1 / 120);
  eq(L.runAction(j1, 'jump'), 'queued', 'Sprung kurz vor Landung: vorgemerkt');
  const evj = step(j1, 0.2, 1 / 120);
  ok(j1.jumping && evj.some(e => e.type === 'jump' && e.buffered), 'vorgemerkter Sprung startet bei der Landung');
  // Schneller Sturz zählt unter HIGH als Ducken
  const f1 = bareRun(909, 12);
  const fo = addObs(f1, 'high', 1, 12 * 0.6);
  L.runAction(f1, 'jump');
  while ((fo.z - f1.distance) / 12 > 0.15) L.stepRun(f1, 1 / 120);
  L.runAction(f1, 'duck');
  step(f1, 0.8);
  ok(!f1.dead, 'Sprung + Runterwischen direkt vor HIGH: durchgerutscht');
  // Seitlich an LOW vorbei (in Nachbarspur)
  const s1 = bareRun(910, 18);
  addObs(s1, 'low', 0, 18 * 0.5);
  step(s1, 1);
  ok(!s1.dead, 'LOW in Nachbarspur: frei');
}

// ---------------------------------------------------------------- Robustheit: Ruckler, Sub-Steps, Determinismus
function testRobust() {
  const r1 = bareRun(920, 20);
  L.stepRun(r1, 5);
  ok(r1.distance <= 20 * L.MAX_FRAME_DT + 1e-9 && r1.distance > 0, 'Riesen-dt wird gekappt (' + r1.distance.toFixed(2) + ' m)');
  // Kein Tunneln: 0.1-s-Frames bei 26 m/s (2.6 m pro Frame) treffen trotzdem
  for (const type of ['block', 'low', 'high']) {
    const r = bareRun(921, 26);
    addObs(r, type, 1, 13.3);
    for (let i = 0; i < 20 && !r.dead; i++) L.stepRun(r, 0.1);
    ok(r.dead && r.crashKind === type, `kein Tunneln durch ${type} bei 0.1-s-Frames`);
  }
  // ... aber richtig reagiert klappt auch mit groben Frames
  const r2 = bareRun(922, 26);
  const o2 = addObs(r2, 'low', 1, 20);
  while ((o2.z - r2.distance) / 26 > 0.32) L.stepRun(r2, 0.1);
  L.runAction(r2, 'jump');
  for (let i = 0; i < 10; i++) L.stepRun(r2, 0.1);
  ok(!r2.dead, 'Sprung über LOW mit 0.1-s-Frames');
  // Münzen werden auch bei groben Frames eingesammelt
  const r3 = bareRun(923, 26);
  for (let k = 0; k < 10; k++) r3.pickups.push({ kind: 'coin', lane: 1, z: 10 + k * L.coinSpacing(26), y: L.COIN_Y, taken: false });
  for (let i = 0; i < 20; i++) L.stepRun(r3, 0.1);
  eq(r3.coins, 10, 'alle Münzen trotz 0.1-s-Frames');
  // Sub-Steps: 1 Frame à 0.1 s == 6 Frames à 1/60 s
  const a = bareRun(924, 18), b = bareRun(924, 18);
  L.runAction(a, 'jump'); L.runAction(b, 'jump');
  L.stepRun(a, 0.1);
  for (let i = 0; i < 6; i++) L.stepRun(b, 0.1 / 6);
  ok(near(a.distance, b.distance, 1e-9) && near(a.jumpY, b.jumpY, 1e-9), 'Sub-Steps: grobe und feine Frames identisch');
  // Determinismus: gleicher Seed -> gleicher Kurs, unabhängig von der Framerate
  let hs = 777;
  const hitch = () => { hs = (hs * 1103515245 + 12345) & 0x7fffffff; return hs / 0x7fffffff < 0.05 ? 0.25 : 1 / 60 + (hs % 7) / 400; };
  const sig = C => JSON.stringify(C.rows.map(r => [r.z.toFixed(4), r.lanes])) + JSON.stringify(C.coins.map(c => [c.lane, c.z.toFixed(4), c.y.toFixed(3)])) + JSON.stringify(C.powers);
  const c1 = recordCourse(4711, 0, 2500, 1 / 60);
  const c2 = recordCourse(4711, 0, 2500, 1 / 23);
  const c3 = recordCourse(4711, 0, 2500, hitch);
  const c4 = recordCourse(4712, 0, 2500, 1 / 60);
  ok(sig(c1) === sig(c2) && sig(c1) === sig(c3), 'gleicher Seed = identischer Kurs bei 60/23 fps und Rucklern');
  ok(sig(c1) !== sig(c4), 'anderer Seed = anderer Kurs');
  // Schild: Hindernis zerbricht, kurze Unverwundbarkeit, danach wieder verwundbar
  const s = bareRun(925, 20);
  s.power.schild = 5;
  const so = addObs(s, 'block', 1, 10);
  addObs(s, 'low', 1, 10 + 20 * 0.7); // innerhalb der Unverwundbarkeit
  const evs = step(s, 1.4);
  ok(!s.dead && so.dead && evs.some(e => e.type === 'shield') && s.power.schild === 0, 'Schild: Hindernis zerbricht');
  ok(near(L.SHIELD_INVULN, 1.2) && s.invuln < L.SHIELD_INVULN, 'Schild: kurze Unverwundbarkeit, zweites Hindernis zieht vorbei');
  addObs(s, 'block', 1, 20 * 1.5);
  step(s, 2);
  ok(s.dead, 'nach Ablauf wieder verwundbar');
  // Power-up einsammeln, auch mitten im Sprung
  const pj = bareRun(926, 15);
  pj.pickups.push({ kind: 'power', power: 'magnet', lane: 1, z: 15 * 0.33, y: 1.15, taken: false });
  L.runAction(pj, 'jump');
  step(pj, 0.6);
  ok(pj.power.magnet > 0, 'Power-up auch im Sprung erreichbar');
}


// Neue Hilfsfunktionen des Generators: Zeitbudget je Übergang
function testTiming() {
  const fns = ['jumpTimeAt', 'slideTimeAt', 'coinSpacing', 'rowGapTime', 'transitionTime', 'passableLanes', 'laneAction', 'difficultyAt'];
  ok(fns.every(f => typeof L[f] === 'function'), 'neue Generator-API vorhanden');
  const E = [null, null, null];
  ok(near(L.rowGapTime(E, ['low', null, null], 26), 0.65), 'einzelnes Hindernis: 0.65 s Mindestabstand');
  ok(near(L.rowGapTime(['block', 'block', null], [null, 'block', 'block'], 26), 1.1), 'Lücke springt 2 Spuren: 1.1 s');
  ok(near(L.rowGapTime(['block', 'block', null], [null, null, 'block'], 26), 0.8), '1-Spur-Wechsel: 0.8 s');
  ok(near(L.rowGapTime(['block', 'block', null], ['low', 'block', 'block'], 26), 1.2), '2-Spur-Wechsel + Sprung: 1.2 s');
  ok(near(L.rowGapTime(['low', 'low', 'low'], ['low', 'low', 'low'], 10), 0.8), 'Sprung -> Sprung bei 10 m/s: Flugzeit + 0.15 s');
  ok(near(L.rowGapTime(['high', 'high', 'high'], ['low', 'low', 'low'], 10), 0.675), 'Rutschen -> Sprung: halbe Flugzeit + 0.35 s');
  ok(L.passableLanes(['block', 'low', 'block']).join() === '1' && L.laneAction('high') === 'slide' && L.laneAction('block') === null, 'passableLanes/laneAction');
  const marks = [2000, 3200, 5000, 10000, 25000, 100000, 1e6, 1e9];
  ok(L.difficultyAt(0) === 0 && L.difficultyAt(1000) > 0.3 && marks.every((z, i) => !i || (L.difficultyAt(z) > L.difficultyAt(marks[i - 1]) && L.speedAt(z) > L.speedAt(marks[i - 1]) && L.speedAt(z) < L.SPEED_LIMIT)), 'Tempo und Schwierigkeit steigen auch auf langen Strecken');
  ok(L.coinSpacing(26) > L.coinSpacing(10), 'Münzabstand wächst mit Tempo');
}

// ---------------------------------------------------------------- Revive im Lauf
function testReviveRun() {
  const p = L.createProfile();
  p.coins = 1000;
  const run = L.createRun(p, { seed: 5, speed: 12 });
  // Crash erzeugen
  run.obstacles.push({ type: 'block', lane: 1, z: run.distance + 8, hit: false, dead: false });
  run.genZ = Infinity; run.coinZ = Infinity;
  let crashed = false;
  for (let i = 0; i < 400 && !crashed; i++) { L.stepRun(run, 1 / 60); crashed = run.dead; }
  ok(crashed, 'Lauf endet mit Crash');
  // Revive
  ok(L.canRevive(p, run.revives), 'Revive bezahlbar');
  const cost = L.spendRevive(p, run.revives);
  ok(cost === 300 && p.coins === 700, 'Revive kostet 300');
  L.clearAhead(run);
  run.dead = false;
  run.invuln = 2;
  run.revives++;
  // weiterlaufen
  let alive = 0;
  for (let i = 0; i < 300; i++) { L.stepRun(run, 1 / 60); if (!run.dead) alive++; }
  ok(alive === 300, 'nach Revive läuft der Lauf weiter');
  ok(run.distance > 0, 'Distanz bleibt');
  // zweiter Revive teurer
  run.obstacles.push({ type: 'block', lane: 1, z: run.distance + 8, hit: false, dead: false });
  for (let i = 0; i < 400 && !run.dead; i++) L.stepRun(run, 1 / 60);
  ok(run.dead, 'erneut Crash');
  ok(L.canRevive(p, run.revives) && L.reviveCost(run.revives) === 600, 'zweiter Revive kostet 600');
}

export function runAll(only) {
  out = []; passed = 0; failed = 0;
  const tests = [testApi, testLanes, testActions, testCollisions, testPowerups, testSpeed, testShop, testReviveScore, testSave,
    testTiming, testFairness, testRobust, testGenerator, testDifficulty, testCoins, testPowerPlacement, testBot, testEconomy, testReviveRun,
    testBankRevive, testBankCoins, testReviveLifecycle, testReviveCourse, testSaveFields, testVariants];
  for (const t of tests) {
    if (only && !only.split(',').includes(t.name)) continue;
    try { t(); } catch (e) { failed++; out.push(`FAIL ${t.name} wirft: ${e && e.stack || e}`); }
  }
  const summary = `RESULT: ${passed} passed, ${failed} failed`;
  out.push(summary);
  return { lines: out, summary, passed, failed };
}

// ---------------------------------------------------------------- Revive-Lebenszyklus (Bank, Zustand, Bahn)
// Referenz-Ablauf eines Revives in Einzelschritten (Revive-Vertrag; main.js ruft reviveRun)
function mainRevive(p, run) {
  if (!L.spendRevive(p, run.revives)) return false;
  run.revives++;
  run.dead = false;
  run.invuln = 2;
  run.shake = 0;
  L.clearAhead(run);
  return true;
}
// echter Absturz: BLOCK direkt vor der Figur in ihrer Spur
function crashNow(run) {
  run.invuln = 0;
  run.power.schild = 0;
  run.targetLane = L.laneIndex(run.lane);
  run.lane = run.targetLane;
  run.obstacles.push({ type: 'block', lane: run.lane, z: run.distance + 0.5, hit: false, dead: false });
  for (let i = 0; i < 120 && !run.dead; i++) L.stepRun(run, 1 / 60);
  return run.dead;
}
// unverwundbar bis `meters` laufen (Kurs wird dabei erzeugt)
function runTo(run, meters, dt = 1 / 30) {
  const inv = run.invuln;
  run.invuln = 1e9;
  while (run.distance < meters) L.stepRun(run, dt);
  run.invuln = inv;
}

function testBankRevive() {
  eq(L.createRun(L.createProfile(), { seed: 1 }).banked, 0, 'createRun: banked = 0');
  // Nachstellung aus dem echten Spiel: 1000 -> Crash mit 100 -> 1100 -> Revive -> 800 -> 150 gesamt -> 850
  const p = L.createProfile();
  p.coins = 1000;
  const run = bareRun(81);
  run.coins = 100;
  const b1 = L.bankRun(p, run);
  ok(p.coins === 1100 && b1.added === 100 && run.banked === 100, 'Bank beim 1. Game Over: +100 -> 1100 (' + p.coins + ')');
  ok(L.spendRevive(p, run.revives) === 300 && p.coins === 800, 'Revive: -300 -> 800');
  run.revives++;
  run.coins = 150;
  const b2 = L.bankRun(p, run);
  ok(p.coins === 850 && b2.added === 50 && run.banked === 150, 'Bank beim 2. Game Over: nur die neuen 50 -> 850 (' + p.coins + ')');
  const b3 = L.bankRun(p, run);
  ok(p.coins === 850 && b3.added === 0, 'nochmal banken ohne neue Münzen: +0');
  ok(b3.score === b2.score && b3.score === L.runScore(run) && !b3.newHigh, 'nochmal banken: gleicher Score, kein neuer Rekord');
  // Beenden nach Revive bucht nur den Rest
  const q = L.createProfile();
  q.coins = 1000;
  const rq = bareRun(82);
  rq.coins = 100;
  L.bankRun(q, rq);
  L.spendRevive(q, rq.revives); rq.revives++;
  rq.coins = 130;
  const bq = L.bankRun(q, rq); // quit() bei laufender Runde
  ok(q.coins === 830 && bq.added === 30, 'Beenden nach Revive: nur der Rest (+30 -> 830, ist ' + q.coins + ')');
  // Highscore: Score immer = ganze Runde (Distanz + alle Münzen), auch nach Revive
  const h = L.createProfile();
  h.highscore = 300;
  const rh = bareRun(83);
  rh.distance = 250.7; rh.coins = 20;
  const h1 = L.bankRun(h, rh);
  ok(!h1.newHigh && h1.score === 270 && h.highscore === 300, '1. Crash unter Rekord: kein neuer Rekord');
  rh.distance = 400.2; rh.coins = 35;
  const h2 = L.bankRun(h, rh);
  ok(h2.newHigh && h2.score === 435 && h.highscore === 435 && h2.added === 15, 'nach Revive: Score der ganzen Runde zählt (435), neuer Rekord');
  rh.distance = 520; rh.coins = 35;
  const h3 = L.bankRun(h, rh);
  ok(h3.newHigh && h.highscore === 555 && h3.added === 0, 'weiter nach 2. Revive: Rekord steigt mit, keine Münzen doppelt');
  // robust: alte Lauf-Objekte ohne banked, kaputte Werte, sinkende run.coins
  const o = L.createProfile();
  const old = { distance: 10, coins: 40 };
  ok(L.bankRun(o, old).added === 40 && L.bankRun(o, old).added === 0 && o.coins === 40, 'Lauf ohne banked-Feld: einmal gutgeschrieben');
  const bad = { distance: 5, coins: NaN, banked: 0 };
  ok(L.bankRun(o, bad).added === 0 && o.coins === 40 && Number.isFinite(o.coins), 'NaN-Münzen: +0, Profil bleibt gültig');
  const down = { distance: 5, coins: 10, banked: 25 };
  ok(L.bankRun(o, down).added === 0 && o.coins === 40 && down.banked === 25, 'weniger Münzen als gebucht: nie negativ, nie doppelt');

  // echter Ablauf mit Simulation: sammeln -> Crash -> Bank -> Revive -> ... -> Beenden
  const pr = L.createProfile();
  pr.coins = 1000;
  const r = L.createRun(pr, { seed: 4242 });
  let got = 0, added = 0, spent = 0, highs = 0;
  const collect = meters => {
    const end = r.distance + meters;
    r.invuln = 1e9; r.power.magnet = 1e9; // Magnet: sammelt alles in Reichweite
    while (!r.dead && r.distance < end) for (const e of L.stepRun(r, 1 / 60)) if (e.type === 'coin') got += e.value;
  };
  const bank = () => { const b = L.bankRun(pr, r); added += b.added; if (b.newHigh) highs++; return b; };
  collect(350);
  ok(crashNow(r), 'Lauf mit Simulation: Absturz 1');
  const g1 = bank();
  ok(got > 30 && g1.added === got && pr.coins === 1000 + got, `Game Over 1: alle ${got} gesammelten Münzen gutgeschrieben`);
  ok(mainRevive(pr, r), 'Revive 1 (300)'); spent += 300;
  const got1 = got;
  collect(350);
  ok(got > got1 && crashNow(r), 'nach Revive weiter gesammelt, Absturz 2');
  const g2 = bank();
  ok(g2.added === got - got1, 'Game Over 2: nur die seit dem Revive gesammelten Münzen (' + g2.added + ')');
  ok(mainRevive(pr, r), 'Revive 2 (600)'); spent += 600;
  collect(250);
  const g3 = bank(); // Beenden über das Pausenmenü
  ok(added === got && r.coins === got && r.banked === got, `Summe aller Buchungen = gesammelte Münzen (${added} / ${got})`);
  eq(pr.coins, 1000 + got - spent, 'Kontostand = Start + gesammelt - Revives');
  ok(highs === 3 && pr.highscore === L.runScore(r) && g3.score === Math.floor(r.distance) + got, 'Highscore = Score der ganzen Runde (' + pr.highscore + ')');
  const back = L.deserialize(L.serialize(pr));
  ok(back && back.coins === pr.coins && back.highscore === pr.highscore, 'Speichern nach Revive-Runde: Münzen/Highscore exakt');
  ok(!('banked' in JSON.parse(L.serialize(pr))), 'banked ist Laufzustand, nicht im Spielstand');
}

// ---------------------------------------------------------------- bankCoins: Zwischensicherung ohne Highscore
function testBankCoins() {
  const p = L.createProfile();
  p.coins = 500;
  const r = bareRun(201);
  r.distance = 100;
  r.coins = 40;
  eq(L.bankCoins(p, r), 40, 'bankCoins: Delta +40');
  eq(p.coins, 540, 'bankCoins: Profil +40');
  eq(r.banked, 40, 'bankCoins: banked = 40');
  eq(p.highscore, 0, 'bankCoins: Highscore unberührt (Score 140 > 0, trotzdem kein Rekord)');
  eq(L.bankCoins(p, r), 0, 'bankCoins: wiederholt -> +0 (idempotent)');
  eq(p.coins, 540, 'bankCoins: Profil bleibt 540');
  // bankCoins zwischendurch, bankRun beim Game Over: nur der Rest, Score/Highscore unverändert
  r.coins = 100;
  const b = L.bankRun(p, r);
  eq(b.added, 60, 'bankCoins+bankRun: nur der neue Delta (+60)');
  eq(p.coins, 600, 'bankCoins+bankRun: Profil 600');
  eq(b.score, 200, 'bankCoins+bankRun: Score = ganze Runde (200)');
  ok(b.newHigh && p.highscore === 200, 'bankCoins+bankRun: späterer Game Over meldet neuen Rekord');
  // Rekord bleibt stehen, wenn der zwischengesicherte Stand schon hoch war
  const h = L.createProfile();
  h.highscore = 1000;
  const rh = bareRun(202);
  rh.distance = 900; rh.coins = 50; // Score 950 < 1000
  eq(L.bankCoins(h, rh), 50, 'bankCoins: +50 trotz Rekord');
  eq(h.highscore, 1000, 'bankCoins: Highscore bleibt 1000');
  const hb = L.bankRun(h, rh);
  ok(!hb.newHigh && h.highscore === 1000, 'bankRun danach: immer noch kein Rekord');
  eq(hb.added, 0, 'bankRun danach: Delta 0 (alles schon gebucht)');
  // Guards wie bankRun: NaN/negative/kaputte banked-Werte
  const bad = { distance: 5, coins: NaN, banked: 0 };
  eq(L.bankCoins(p, bad), 0, 'bankCoins: NaN-Münzen -> +0');
  const down = { distance: 5, coins: 10, banked: 25 };
  eq(L.bankCoins(p, down), 0, 'bankCoins: weniger als gebucht -> +0');
  eq(down.banked, 25, 'bankCoins: banked bleibt 25');
}

function testReviveLifecycle() {
  // Zustand nach dem Weiterlaufen: Crash in der Luft mit vorgemerktem Sprung
  const p = L.createProfile();
  p.coins = 5000;
  const r = bareRun(91, 15);
  L.runAction(r, 'jump');
  while (r.jumping && !(r.jumpV < 0 && r.jumpY < 0.5)) L.stepRun(r, 1 / 120);
  eq(L.runAction(r, 'jump'), 'queued', 'Sprung kurz vor dem Absturz vorgemerkt');
  r.obstacles.push({ type: 'block', lane: 1, z: r.distance + 0.5, hit: false, dead: false });
  L.stepRun(r, 1 / 120);
  ok(r.dead && r.crashKind === 'block' && r.jumping && r.jumpBuf > 0, 'Absturz in der Luft mit vorgemerktem Sprung');
  const d0 = r.distance, e0 = r.elapsed;
  ok(L.stepRun(r, 0.5).length === 0 && r.distance === d0 && r.elapsed === e0, 'tot: Simulation steht');
  eq(L.runAction(r, 'left'), 'deny', 'tot: keine Steuerung');
  ok(mainRevive(p, r), 'Revive (main.js-Ablauf)');
  ok(!r.dead && r.crashKind === null && r.jumpBuf === 0 && r.invuln === 2 && r.revives === 1, 'nach Revive: lebt, crashKind + Sprungpuffer gelöscht, 2 s unverwundbar');
  ok(r.obstacles.length === 0, 'Crash-Hindernis entfernt');
  const ev = step(r, 0.4, 1 / 120);
  ok(!r.jumping && !ev.some(e => e.type === 'jump'), 'gelandet ohne alten Auto-Sprung');
  ok(r.distance > d0 + 5 && near(r.speed, 15), 'Lauf geht mit gleichem Tempo weiter');
  eq(L.runAction(r, 'left'), 'move', 'Steuerung nach Revive aktiv');
  // Power-up-Timer: frieren im Tod ein, laufen nach dem Revive mit dem Rest weiter
  const t = bareRun(93, 12);
  t.power.magnet = 5; t.power.double = 3;
  addObs(t, 'block', 1, 6);
  while (!t.dead) L.stepRun(t, 1 / 60);
  const m0 = t.power.magnet, x0 = t.power.double;
  ok(m0 > 4 && x0 > 2 && t.power.schild === 0, 'tödlicher Crash nur ohne Schild, Timer laufen bis dahin');
  L.stepRun(t, 0.5);
  mainRevive(p, t);
  ok(t.power.magnet === m0 && t.power.double === x0, 'Power-up-Timer nach Revive unverändert (Rest bleibt)');
  step(t, 1);
  ok(near(t.power.magnet, m0 - 1, 1e-3) && near(t.power.double, x0 - 1, 1e-3), 'Timer laufen nach Revive normal weiter');
  step(t, 5);
  ok(t.power.magnet === 0 && t.power.double === 0, 'Timer laufen ab');
  // Tempo nach Revive: kein Reset, weiter nach Distanz
  const sp = L.createRun(L.createProfile(), { seed: 95 });
  runTo(sp, 2000);
  const v0 = sp.speed;
  ok(crashNow(sp), 'Absturz bei 2000 m');
  sp.profile.coins = 1000;
  mainRevive(sp.profile, sp);
  L.stepRun(sp, 1 / 60);
  ok(sp.speed >= v0 && near(sp.speed, L.speedAt(sp.distance), 1e-3) && sp.speed > 19, 'Tempo nach Revive = Tempo der Distanz (' + v0.toFixed(1) + ' -> ' + sp.speed.toFixed(1) + ' m/s)');

  // Freiräumen reicht über die ganze Unverwundbarkeit
  eq(L.REVIVE_INVULN, 2, 'REVIVE_INVULN 2 s');
  eq(L.clearDistance(bareRun(96, 10)), L.CLEAR_AHEAD, 'clearDistance bei 10 m/s = 42 m');
  const c26 = bareRun(97, 26);
  ok(L.clearDistance(c26) >= 26 * 2 + 0.6 && L.clearDistance(c26) <= 60, 'clearDistance bei 26 m/s deckt 2 s ab (' + L.clearDistance(c26) + ' m)');
  c26.invuln = 3;
  ok(L.clearDistance(c26) >= 26 * 3, 'längere Unverwundbarkeit -> weiter freiräumen');
  c26.invuln = 1e9;
  eq(L.clearDistance(c26), L.OBSTACLE_AHEAD, 'clearDistance gedeckelt');
  const g26 = bareRun(99, 26);
  ok(crashNow(g26), 'Absturz bei 26 m/s');
  addObs(g26, 'low', 0, 48);   // früher stehen geblieben: 2 s Unverwundbarkeit = 52 m > 42 m
  addObs(g26, 'high', 2, 55);
  mainRevive(p, g26);
  ok(!g26.obstacles.some(o => o.type === 'low') && g26.obstacles.some(o => o.type === 'high'), 'Revive bei 26 m/s: Reihe 48 m voraus entfernt, 55 m bleibt');
  let ghost = 0;
  while (g26.invuln > 0) { const prev = g26.distance; L.stepRun(g26, 1 / 120); for (const o of g26.obstacles) if (o.z - 0.6 <= g26.distance && o.z + 0.6 >= prev) ghost++; }
  ok(ghost === 0 && !g26.dead, 'bei 26 m/s kein Durchlaufen von Hindernissen während der Unverwundbarkeit');
  // Münzen/Power-ups an entfernten Hindernissen
  const a = bareRun(92, 10);
  a.distance = 100;
  const lowIn = { type: 'low', lane: 0, z: 120, hit: false, dead: false };
  const lowOut = { type: 'low', lane: 2, z: 143.5, hit: false, dead: false };   // knapp hinter der Zone (bis 142)
  const lowEdge = { type: 'low', lane: 1, z: 139.5, hit: false, dead: false };  // in der Zone, BLOCK direkt dahinter
  const blk = { type: 'block', lane: 1, z: 142.8, hit: false, dead: false };
  a.obstacles.push(lowIn, lowOut, lowEdge, blk);
  const arc = (lane, z0) => { for (let k = -2; k <= 2; k++) a.pickups.push({ kind: 'coin', lane, z: z0 + k * 1.3, y: 0.35 + 1.6 * (1 - (k / 2.5) ** 2), taken: false }); };
  arc(0, lowIn.z); arc(2, lowOut.z); arc(1, lowEdge.z);
  a.pickups.push({ kind: 'coin', lane: 1, z: 110, y: L.COIN_Y, taken: false });
  a.pickups.push({ kind: 'power', power: 'magnet', lane: 1, z: 130, y: 1.15, taken: false }, { kind: 'power', power: 'double', lane: 1, z: 160, y: 1.15, taken: false });
  a.jumpBuf = 0.1;
  L.clearAhead(a, 42);
  const coinsIn = l => a.pickups.filter(c => c.kind === 'coin' && c.lane === l);
  ok(!a.obstacles.includes(lowIn) && !a.obstacles.includes(lowEdge) && a.obstacles.includes(lowOut) && a.obstacles.includes(blk), 'Zone geräumt, Hindernisse dahinter bleiben');
  ok(coinsIn(0).length === 5 && coinsIn(0).every(c => c.y === L.COIN_Y), 'Münzbogen über entferntem LOW sinkt auf den Boden (keine verlorenen Münzen)');
  ok(coinsIn(2).length === 5 && coinsIn(2).every(c => c.y > 0.9), 'Bogen über verbliebenem LOW bleibt (auch der Teil in der Zone)');
  ok(coinsIn(1).length === 5 && coinsIn(1).every(c => !L.coinBlocked(a, c.lane, c.z, c.y)) && coinsIn(1).some(c => c.z === 110), 'verwaiste Münze, die im BLOCK stecken würde, wird entfernt; Boden-Münze bleibt');
  ok(a.pickups.some(c => c.power === 'magnet') && a.pickups.some(c => c.power === 'double'), 'Power-ups bleiben nach Revive liegen (in der Zone und dahinter)');
  ok(a.jumpBuf === 0.1 && a.crashKind === null, 'clearAhead ohne vorherigen Absturz lässt den Spielerzustand in Ruhe');

  // Revive-Kosten und Limit
  eq(L.reviveCost(0), 300, 'Revive-Kosten 1: 300');
  eq(L.reviveCost(1), 600, 'Revive-Kosten 2: 600 (verdoppelt)');
  eq(L.reviveCost(-3), 300, 'negativer Zähler -> 300');
  const rich = L.createProfile();
  rich.coins = 1e6;
  ok(!L.canRevive(rich, 2) && L.spendRevive(rich, 2) === null && rich.coins === 1e6, 'max. 2 Revives, auch mit genug Münzen');
  // reviveRun: alles in einem Schritt, gleiches Ergebnis wie der main.js-Ablauf
  const rp = L.createProfile();
  rp.coins = 950;
  const rr = bareRun(94, 14);
  eq(L.reviveRun(rp, rr), null, 'reviveRun: nur nach Absturz');
  ok(crashNow(rr), 'reviveRun: Absturz 1');
  ok(L.reviveRun(rp, rr) === 300 && rp.coins === 650 && rr.revives === 1 && !rr.dead && rr.invuln === 2 && rr.crashKind === null && rr.shake === 0, 'reviveRun 1: 300, lebt, 2 s unverwundbar');
  step(rr, 2.1);
  ok(crashNow(rr), 'reviveRun: Absturz 2');
  ok(L.reviveRun(rp, rr) === 600 && rp.coins === 50 && rr.revives === 2, 'reviveRun 2: 600');
  step(rr, 2.1);
  ok(crashNow(rr), 'reviveRun: Absturz 3');
  rp.coins = 1e5;
  ok(L.reviveRun(rp, rr) === null && rr.dead && rp.coins === 1e5 && rr.revives === 2, 'kein 3. Revive, nichts abgebucht');
  const pp = L.createProfile();
  pp.coins = 299;
  const rpoor = bareRun(98, 14);
  crashNow(rpoor);
  ok(L.reviveRun(pp, rpoor) === null && rpoor.dead && pp.coins === 299, 'zu wenig Münzen: kein Revive, nichts abgebucht');
  const twin = () => { const x = L.createRun(L.createProfile(), { seed: 777 }); runTo(x, 1500); crashNow(x); x.profile.coins = 1000; return x; };
  const tA = twin(), tB = twin();
  mainRevive(tA.profile, tA);
  L.reviveRun(tB.profile, tB);
  const sig = x => JSON.stringify([x.obstacles, x.pickups, x.dead, x.invuln, x.crashKind, x.jumpBuf, x.revives, x.profile.coins]);
  ok(sig(tA) === sig(tB), 'reviveRun == main.js-Ablauf (gleicher Zustand)');
}

// Revive auf erzeugten Kursen: Unverwundbarkeit läuft nie durch Hindernisse, keine schwebenden/steckenden Münzen,
// danach bleibt der Kurs für den Bot passierbar
function testReviveCourse() {
  let revs = 0, touched = 0, orphan = 0, blocked = 0, lost = 0, botDeaths = 0;
  const fails = [];
  for (let seed = 1; seed <= 5; seed++) {
    for (const [sp, at] of [[0, 700], [0, 2600], [26, 900]]) {
      const run = L.createRun(L.createProfile(), { seed: seed * 1009 + at, speed: sp || undefined });
      runTo(run, at);
      if (!crashNow(run)) continue;
      run.profile.coins = 1000;
      const coins0 = run.pickups.filter(c => c.kind === 'coin').length;
      mainRevive(run.profile, run);
      revs++;
      lost += coins0 - run.pickups.filter(c => c.kind === 'coin').length;
      const px = run.distance;
      for (const c of run.pickups) {
        if (c.kind !== 'coin' || c.z < px - 1 || c.z > px + 90) continue;
        if (L.coinBlocked(run, c.lane, c.z, c.y)) blocked++;
        const v = sp || L.speedAt(c.z);
        if (c.y > L.COIN_Y + 1e-6 && !run.obstacles.some(o => o.type === 'low' && o.lane === c.lane && Math.abs(o.z - c.z) <= v * L.jumpTimeAt(v) / 2)) orphan++;
      }
      // Bot fährt weiter; solange unverwundbar, überlappt die Figur kein einziges Hindernis (egal welche Spur)
      const ahead = run.obstacles.filter(o => o.z > px);
      const bot = makeBot();
      const end = run.distance + 1100;
      let guard = 0, shields = 0;
      while (!run.dead && run.distance < end && guard++ < 100000) {
        botThink(run, bot);
        const prev = run.distance, inv = run.invuln > 0;
        for (const e of L.stepRun(run, 1 / 30)) if (e.type === 'shield') shields++;
        if (inv) for (const o of ahead) if (o.z - 0.6 <= run.distance && o.z + 0.6 >= prev) touched++;
      }
      if (run.dead || shields) { botDeaths++; fails.push(`seed ${seed * 1009 + at} v${sp} @${run.distance.toFixed(0)} (${run.crashKind || 'schild'})`); }
    }
  }
  ok(revs >= 12, 'Revive-Kurse getestet (' + revs + ')');
  ok(touched === 0, 'Unverwundbarkeit nach Revive läuft nie durch Hindernisse (' + touched + ')');
  ok(orphan === 0, 'keine schwebenden Münzbögen ohne Stamm nach Revive (' + orphan + ')');
  ok(blocked === 0, 'keine Münze steckt nach Revive in einem Hindernis (' + blocked + ')');
  ok(lost === 0, 'Revive löscht keine Münzen (' + lost + ')');
  ok(botDeaths === 0, 'Bot überlebt nach Revive (Kurs bleibt passierbar) ' + fails.slice(0, 3).join(' | '));
}

// ---------------------------------------------------------------- Spielstand: jedes Feld validiert
function testSaveFields() {
  const base = JSON.parse(L.serialize(L.createProfile()));
  const load = patch => L.deserialize(JSON.stringify(Object.assign({}, base, patch)));
  const skinIds = L.SKINS.map(s => s.id), worldIds = L.WORLDS.map(w => w.id);
  const uniq = a => new Set(a).size === a.length;
  const valid = q => !!q && q.version === L.SAVE_VERSION &&
    Number.isInteger(q.coins) && q.coins >= 0 && q.coins <= 1e9 && Number.isInteger(q.highscore) && q.highscore >= 0 && q.highscore <= 1e9 &&
    Array.isArray(q.owned) && q.owned[0] === 'entdecker' && q.owned.every(id => skinIds.includes(id)) && uniq(q.owned) && q.owned.includes(q.skin) &&
    Object.keys(q.upgrades).sort().join() === 'double,magnet,schild' && Object.values(q.upgrades).every(v => Number.isInteger(v) && v >= 0 && v <= L.POWERUP_MAX_LEVEL) &&
    Array.isArray(q.ownedWorlds) && q.ownedWorlds[0] === 'dschungel' && q.ownedWorlds.every(id => worldIds.includes(id)) && uniq(q.ownedWorlds) && q.ownedWorlds.includes(q.world) &&
    typeof q.sound === 'boolean' && typeof q.tutorialDone === 'boolean' && typeof q.brutal === 'boolean';
  // Münzen / Highscore
  for (const f of ['coins', 'highscore']) {
    const cases = [[123, 123], [-5, 0], [1.7, 1], ['500', 0], [null, 0], [true, 0], [[], 0], [{}, 0], [2e9, 1e9]];
    const bad = cases.filter(([v, want]) => { const q = load({ [f]: v }); return !valid(q) || q[f] !== want; });
    ok(bad.length === 0, `${f}: Ganzzahl 0..1e9, Unsinn -> 0 ` + bad.map(c => JSON.stringify(c[0])).join(','));
  }
  // Skins
  eq(load({ owned: ['affe', 'affe', 'gold', 42, null, 'x', '__proto__'] }).owned.join(), 'entdecker,affe,gold', 'owned: gefiltert, ohne Duplikate, Entdecker vorn');
  ok(['affe', {}, null, 7].every(v => load({ owned: v }).owned.join() === 'entdecker'), 'owned kein Array -> nur Entdecker');
  eq(load({ owned: ['affe'], skin: 'affe' }).skin, 'affe', 'skin: besessen -> bleibt');
  ok(['ninja', 7, null, 'constructor', '__proto__'].every(v => load({ owned: ['affe'], skin: v }).skin === 'entdecker'), 'skin: nicht besessen/ungültig -> Entdecker');
  // Upgrades
  const u1 = load({ upgrades: { magnet: 2.9, schild: '3', double: -1, foo: 4 } }).upgrades;
  ok(u1.magnet === 2 && u1.schild === 0 && u1.double === 0 && !('foo' in u1), 'upgrades: abgerundet, Unsinn -> 0, fremde Schlüssel weg');
  ok([[], null, 'x', 5].every(v => { const u = load({ upgrades: v }).upgrades; return u.magnet === 0 && u.schild === 0 && u.double === 0; }), 'upgrades kein Objekt -> alles 0');
  const u2 = load({ upgrades: { magnet: 99, schild: 5 } }).upgrades;
  ok(u2.magnet === 5 && u2.schild === 5 && u2.double === 0, 'upgrades: gedeckelt auf 5, fehlende -> 0');
  // Welten
  eq(load({ ownedWorlds: ['tempel', 'tempel', 'mars', 7] }).ownedWorlds.join(), 'dschungel,tempel', 'ownedWorlds: gefiltert, Dschungel vorn');
  eq(load({ ownedWorlds: 'abend' }).ownedWorlds.join(), 'dschungel', 'ownedWorlds kein Array -> Dschungel');
  eq(load({ ownedWorlds: ['abend'], world: 'abend' }).world, 'abend', 'world: besessen -> bleibt');
  ok(['tempel', 5, null].every(v => load({ ownedWorlds: ['abend'], world: v }).world === 'dschungel'), 'world: nicht besessen/ungültig -> Dschungel');
  // Ton / Tutorial
  ok(load({ sound: false }).sound === false && load({ sound: true }).sound === true && ['false', 0, null].every(v => load({ sound: v }).sound === true), 'sound: nur false schaltet aus');
  const noFlags = Object.assign({}, base); delete noFlags.sound; delete noFlags.tutorialDone;
  const nf = L.deserialize(JSON.stringify(noFlags));
  ok(nf.sound === true && nf.tutorialDone === false, 'sound/tutorialDone fehlen -> an / nicht erledigt');
  ok(load({ tutorialDone: true }).tutorialDone === true && ['true', 1, {}].every(v => load({ tutorialDone: v }).tutorialDone === false), 'tutorialDone: nur true zählt');
  // Modus Brutal: wie tutorialDone zaehlt nur true, fehlt (alter Stand) -> Normal
  ok(L.createProfile().brutal === false && base.brutal === false, 'brutal: Standard Normal (false), wird mitgespeichert');
  ok(load({ brutal: true }).brutal === true && load({ brutal: false }).brutal === false, 'brutal: true/false bleiben');
  ok(['yes', 'true', 1, 0, {}, [], null].every(v => load({ brutal: v }).brutal === false), 'brutal: Unsinn (yes, 1, ...) -> Normal');
  const noB = Object.assign({}, base); delete noB.brutal;
  ok(L.deserialize(JSON.stringify(noB)).brutal === false, 'brutal fehlt -> Normal');
  const old = L.deserialize('{"version":1,"coins":77,"highscore":12,"skin":"entdecker","owned":["entdecker"],"ownedWorlds":["dschungel"],"upgrades":{"magnet":1,"schild":0,"double":0},"world":"dschungel","sound":false,"tutorialDone":true}');
  ok(!!old && old.brutal === false && old.coins === 77 && old.upgrades.magnet === 1 && old.sound === false && old.tutorialDone === true && JSON.parse(L.serialize(old)).brutal === false,
    'alter Stand ohne brutal (SAVE_VERSION 1): lädt als Normal, Rest bleibt');
  // Version, fremde Felder, __proto__
  ok(['1', 2, 0, null].every(v => load({ version: v }) === null), 'falsche/fehlende Version -> null');
  ok(!('hack' in load({ hack: 1 })), 'fremde Felder werden nicht übernommen');
  const pr = L.deserialize('{"version":1,"__proto__":{"coins":5},"coins":3,"upgrades":{"__proto__":{"magnet":5}}}');
  ok(pr && pr.coins === 3 && pr.upgrades.magnet === 0 && ({}).coins === undefined, '__proto__ im Stand: wirkungslos');
  // Zufalls-Stände: immer gültig (oder null bei falscher Version), Laden ist ein Fixpunkt
  let seed = 99, invalid = 0, nonFix = 0, nulls = 0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pickR = arr => arr[Math.floor(rnd() * arr.length)];
  const junk = [null, true, false, 0, -1, 1.5, 3, 7, 1e10, '', 'x', 'affe', 'abend', [], ['affe', 'tempel'], {}, { magnet: 4 }];
  for (let i = 0; i < 400; i++) {
    const d = { version: rnd() < 0.9 ? 1 : pickR([2, '1', null]) };
    for (const k of ['coins', 'highscore', 'skin', 'owned', 'ownedWorlds', 'upgrades', 'world', 'sound', 'tutorialDone', 'brutal']) {
      const r0 = rnd();
      if (r0 < 0.15) continue; // Feld fehlt
      d[k] = r0 < 0.5 ? pickR(junk) : k === 'owned' ? skinIds.filter(() => rnd() < 0.5) : k === 'ownedWorlds' ? worldIds.filter(() => rnd() < 0.5)
        : k === 'skin' ? pickR(skinIds) : k === 'world' ? pickR(worldIds) : k === 'upgrades' ? { magnet: Math.floor(rnd() * 8) - 1, schild: rnd() * 6, double: pickR(junk) }
        : k === 'sound' || k === 'tutorialDone' || k === 'brutal' ? rnd() < 0.5 : Math.floor(rnd() * 1e6);
    }
    const q = L.deserialize(JSON.stringify(d));
    if (q === null) { nulls++; if (d.version === 1) invalid++; continue; }
    if (!valid(q)) invalid++;
    const s1 = L.serialize(q);
    if (L.serialize(L.deserialize(s1)) !== s1) nonFix++;
  }
  ok(invalid === 0, 'Zufalls-Stände: Ergebnis immer gültig (' + invalid + ' ungültig, ' + nulls + ' x null wegen Version)');
  ok(nonFix === 0, 'Speichern -> Laden ist ein Fixpunkt (' + nonFix + ')');
}

// ---------------------------------------------------------------- Tier-Varianten (Krokodil, Flugzeug, Adler, Nashorn)
// Kurs unverwundbar abfahren und jedes erzeugte Hindernis genau einmal sammeln; query = Varianten sofort abfragen
function courseObstacles(seed, meters, opts = {}) {
  const run = L.createRun(L.createProfile(), { seed, speed: opts.speed, log: true });
  run.invuln = 1e9;
  const seen = new Set(), list = [];
  let steps = 0;
  while (run.distance < meters && steps++ < 400000) {
    L.stepRun(run, opts.dt || 1 / 30);
    for (const o of run.obstacles) {
      if (!seen.has(o)) { seen.add(o); list.push(o); }
      if (opts.query) L.obstacleVariant(run, o);
    }
  }
  return { run, list };
}
const CLASSIC = { low: 'log', high: 'gate', block: 'totem' };
const freshObs = (type, lane, z) => ({ type, lane, z, hit: false, dead: false });
// erste Stelle ab `from`, an der die berechnete Variante `pred` erfuellt
function findVariantZ(run, type, lane, pred, from) {
  for (let z = from; z < from + 3000; z += 0.73) if (pred(L.obstacleVariant(run, freshObs(type, lane, z)))) return z;
  return NaN;
}

function testVariants() {
  // API
  eq(JSON.stringify(L.OBSTACLE_VARIANTS), '{"low":["log","croc"],"high":["gate","plane","eagle"],"block":["totem","rhino"]}', 'OBSTACLE_VARIANTS');
  eq(JSON.stringify(L.VARIANT_NAMES), JSON.stringify({ log: 'Baumstamm', croc: 'Krokodil', gate: 'Tor', plane: 'Flugzeug', eagle: 'Adler', totem: 'Totem', rhino: 'Nashorn' }), 'VARIANT_NAMES');
  eq(L.ANIMAL_START, 60, 'ANIMAL_START');
  ok(typeof L.obstacleVariant === 'function', 'obstacleVariant vorhanden');
  const r5 = L.createRun(L.createProfile(), { seed: 5 });
  const n0 = L.createRun(L.createProfile(), { seed: 1 });
  ok(n0.crashKind === null && n0.crashVariant === null && n0.crashLane === null && n0.crashZ === null, 'neuer Lauf: crashKind/crashVariant/crashLane/crashZ null');
  // Rueckfaelle: ohne run klassisch (nicht gemerkt), unbekannte Art -> Art, kein Hindernis -> null
  const nr = freshObs('low', 1, 500);
  ok(L.obstacleVariant(null, nr) === 'log' && nr.variant === undefined && L.obstacleVariant(undefined, freshObs('high', 0, 900)) === 'gate' &&
    L.obstacleVariant(null, freshObs('block', 2, 900)) === 'totem', 'ohne run: klassische Variante, nicht gemerkt');
  ok(['foo', '__proto__', 'constructor', 'toString'].every(t => L.obstacleVariant(r5, freshObs(t, 1, 500)) === t) && L.obstacleVariant(r5, null) === null,
    'unbekannte Art -> Art zurück, null -> null');
  // vor ANIMAL_START immer klassisch (viele Seeds, alle Spuren/Arten, Randwerte)
  let early = 0, earlyBad = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const r = L.createRun(L.createProfile(), { seed: seed * 7 });
    for (const z of [0, 5, 17.3, 33.3, 41, 59.99, 59.999999, -3, NaN, undefined, null]) for (let lane = 0; lane < 3; lane++) for (const type of ['low', 'high', 'block']) {
      early++;
      if (L.obstacleVariant(r, freshObs(type, lane, z)) !== CLASSIC[type]) earlyBad++;
    }
    for (let z = 0; z < 60; z += 0.73) for (let lane = 0; lane < 3; lane++) for (const type of ['low', 'high', 'block']) {
      early++;
      if (L.obstacleVariant(r, freshObs(type, lane, z)) !== CLASSIC[type]) earlyBad++;
    }
  }
  ok(earlyBad === 0, `vor 60 m immer klassisch (${early} Fälle, ${earlyBad} falsch)`);
  let genEarly = 0, genEarlyBad = 0, earlyAnimals = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const C = courseObstacles(seed * 7919, 120);
    for (const o of C.list) {
      const v = L.obstacleVariant(C.run, o);
      if (o.z < L.ANIMAL_START) { genEarly++; if (v !== CLASSIC[o.type]) genEarlyBad++; } else if (o.z < 300 && v !== CLASSIC[o.type]) earlyAnimals++;
    }
  }
  ok(genEarly > 30 && genEarlyBad === 0, `erzeugte Kurse: alle ${genEarly} Hindernisse vor 60 m klassisch (${genEarlyBad} Tiere)`);
  ok(earlyAnimals > 30, `ab 60 m kommen Tiere (${earlyAnimals} in 60-300 m über 60 Seeds)`);
  // Determinismus: gleicher Seed -> gleiche Varianten (auch bei anderer Framerate), anderer Seed -> andere
  const vsig = C => C.list.map(o => o.type[0] + o.lane + ':' + L.obstacleVariant(C.run, o)).join(',');
  const d1 = courseObstacles(4711, 1500), d2 = courseObstacles(4711, 1500, { dt: 1 / 144 }), d3 = courseObstacles(4712, 1500);
  ok(d1.list.length > 80 && vsig(d1) === vsig(d2), `gleicher Seed = gleiche Varianten, auch bei 144 statt 30 fps (${d1.list.length} Hindernisse)`);
  ok(vsig(d1) !== vsig(d3), 'anderer Seed = andere Varianten-Folge');
  const rA = L.createRun(L.createProfile(), { seed: 4711 }), rB = L.createRun(L.createProfile(), { seed: 4712 });
  const late = d1.list.filter(o => o.z >= L.ANIMAL_START);
  ok(late.every(o => L.obstacleVariant(rA, freshObs(o.type, o.lane, o.z)) === o.variant), 'Variante = reine Funktion von Seed, z, Spur, Art (frische Kopie, neuer Lauf)');
  const diff = late.filter(o => L.obstacleVariant(rB, freshObs(o.type, o.lane, o.z)) !== o.variant).length;
  ok(diff > late.length * 0.3, `gleiche Positionen, anderer Seed: ${diff}/${late.length} Varianten anders`);
  // Merken in o.variant
  const rc = L.createRun(L.createProfile(), { seed: 9 });
  const cached = freshObs('high', 1, 777.77);
  const cv = L.obstacleVariant(rc, cached);
  ok(L.OBSTACLE_VARIANTS.high.includes(cv) && cached.variant === cv && Object.keys(cached).join() === 'type,lane,z,hit,dead,variant', 'Variante wird in o.variant gemerkt (sonst nichts verändert)');
  rc.seed = 10;
  ok(L.obstacleVariant(rc, cached) === cv, 'gemerkte Variante bleibt (auch wenn sich der Hash ändern würde)');
  // Vorgabe: gueltiges o.variant bleibt (auch vor 60 m und ohne run), ungueltiges wird ersetzt
  const zg = findVariantZ(r5, 'high', 2, v => v === 'gate', 300);
  const pe = Object.assign(freshObs('high', 2, zg), { variant: 'eagle' });
  ok(zg > 0 && L.obstacleVariant(r5, pe) === 'eagle' && pe.variant === 'eagle', 'gültige Vorgabe schlägt den Hash (Tor-Stelle bleibt Adler)');
  ok(L.obstacleVariant(r5, Object.assign(freshObs('low', 1, 10), { variant: 'croc' })) === 'croc' &&
    L.obstacleVariant(null, Object.assign(freshObs('block', 0, 900), { variant: 'rhino' })) === 'rhino', 'gültige Vorgabe gilt auch vor 60 m und ohne run');
  const inval = ['croc', 'rhino', 'totem', 'banana', '', 42, null, {}].map(v => Object.assign(freshObs('high', 2, zg), { variant: v }));
  ok(inval.every(o => L.obstacleVariant(r5, o) === 'gate' && o.variant === 'gate'), 'ungültige Vorgabe wird durch die berechnete ersetzt (und gemerkt)');
  ok(L.obstacleVariant(r5, Object.assign(freshObs('block', 1, 20), { variant: 'croc' })) === 'totem', 'ungültige Vorgabe vor 60 m -> klassisch');
  // obstacleVariant liest/aendert run.rngS nicht: Kurs mit und ohne Abfragen bitgleich
  const rs = L.createRun(L.createProfile(), { seed: 31 });
  const s0 = rs.rngS;
  for (let i = 0; i < 600; i++) L.obstacleVariant(rs, freshObs(['low', 'high', 'block'][i % 3], i % 3, 30 + i * 3.1));
  ok(rs.rngS === s0, 'obstacleVariant ändert run.rngS nicht');
  const qa = courseObstacles(2024, 6000, { query: true }), qb = courseObstacles(2024, 6000);
  const osig = C => JSON.stringify(C.list.map(o => [o.type, o.lane, o.z]));
  ok(qa.list.length > 300 && osig(qa) === osig(qb) && JSON.stringify(qa.run.rowLog) === JSON.stringify(qb.run.rowLog) && qa.run.rngS === qb.run.rngS &&
    qa.run.coinsSpawned === qb.run.coinsSpawned && JSON.stringify(qa.run.pickups) === JSON.stringify(qb.run.pickups),
    `Kurs mit/ohne obstacleVariant bei jedem Schritt bitgleich (${qa.list.length} Hindernisse, Reihen, Münzen, rngS)`);
  ok(qa.list.every((o, i) => o.variant === L.obstacleVariant(qb.run, qb.list[i])), 'Varianten unabhängig vom Zeitpunkt der Abfrage');
  // Anteile ueber einen langen Kurs (20 km): Krokodil ~40 %, Flugzeug ~25 %, Adler ~25 %, Nashorn ~40 %
  const K = courseObstacles(4242, 20000, { dt: 1 / 15 });
  const cnt = {}, tot = { low: 0, high: 0, block: 0 };
  for (const o of K.list) {
    if (o.z < L.ANIMAL_START) continue;
    tot[o.type]++;
    const v = L.obstacleVariant(K.run, o);
    cnt[v] = (cnt[v] || 0) + 1;
  }
  const pc = (v, t) => 100 * (cnt[v] || 0) / Math.max(1, tot[t]);
  const sh = { croc: pc('croc', 'low'), plane: pc('plane', 'high'), eagle: pc('eagle', 'high'), rhino: pc('rhino', 'block') };
  const want = { croc: 40, plane: 25, eagle: 25, rhino: 40 };
  const off = Object.keys(want).filter(k => !(Math.abs(sh[k] - want[k]) <= 10));
  ok(tot.low > 300 && tot.high > 200 && tot.block > 300, `20 km: genug Hindernisse (LOW ${tot.low}, HIGH ${tot.high}, BLOCK ${tot.block})`);
  ok(off.length === 0, 'Tier-Anteile im Zielband ±10 Punkte (' + Object.keys(want).map(k => `${k} ${sh[k].toFixed(1)} %`).join(', ') + ')' + (off.length ? ' daneben: ' + off.join(',') : ''));
  const missing = Object.values(L.OBSTACLE_VARIANTS).flat().filter(v => !cnt[v]);
  ok(missing.length === 0, 'alle 7 Varianten kommen vor (' + Object.values(L.OBSTACLE_VARIANTS).flat().map(v => `${v} ${cnt[v] || 0}`).join(', ') + ')');
  info(`Tier-Varianten (20 km, Seed 4242, ab 60 m): Krokodil ${sh.croc.toFixed(1)} % von ${tot.low} LOW, Flugzeug ${sh.plane.toFixed(1)} % + Adler ${sh.eagle.toFixed(1)} % von ${tot.high} HIGH, Nashorn ${sh.rhino.toFixed(1)} % von ${tot.block} BLOCK`);
  // Hash-Guete: viele Seeds/Positionen -> Anteile eng am Ziel, Nachbarspuren derselben Reihe unabhaengig
  const big = { croc: 0, plane: 0, eagle: 0, rhino: 0 };
  let nBig = 0, pair = 0, rowsBig = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const r = L.createRun(L.createProfile(), { seed: seed * 104729 });
    for (let k = 0; k < 250; k++) {
      const z = 60 + k * 13.37 + seed * 0.11;
      const lows = [0, 1, 2].map(l => L.obstacleVariant(r, freshObs('low', l, z)));
      for (let l = 0; l < 3; l++) {
        nBig++;
        if (lows[l] === 'croc') big.croc++;
        const hv = L.obstacleVariant(r, freshObs('high', l, z));
        if (hv === 'plane') big.plane++; else if (hv === 'eagle') big.eagle++;
        if (L.obstacleVariant(r, freshObs('block', l, z)) === 'rhino') big.rhino++;
      }
      rowsBig++;
      if (lows[0] === 'croc' && lows[1] === 'croc') pair++;
    }
  }
  const offBig = Object.keys(want).filter(k => !(Math.abs(100 * big[k] / nBig - want[k]) <= 2));
  ok(offBig.length === 0, `Hash: Anteile über ${nBig} Positionen je Art auf ±2 Punkte genau (` + Object.keys(want).map(k => `${k} ${(100 * big[k] / nBig).toFixed(1)} %`).join(', ') + ')');
  ok(Math.abs(pair / rowsBig - 0.16) <= 0.02, `Hash: Nachbarspuren unabhängig (Krokodil+Krokodil ${(100 * pair / rowsBig).toFixed(1)} %, erwartet 16 %)`);
  let same = 0, badRet = 0;
  for (let i = 0; i < 6000; i++) {
    const z = 60 + i * 3.3, l = i % 3;
    const lv = L.obstacleVariant(r5, freshObs('low', l, z)), hv = L.obstacleVariant(r5, freshObs('high', l, z)), bv = L.obstacleVariant(r5, freshObs('block', l, z));
    if ((lv === 'croc') === (bv === 'rhino')) same++;
    if (!L.OBSTACLE_VARIANTS.low.includes(lv) || !L.OBSTACLE_VARIANTS.high.includes(hv) || !L.OBSTACLE_VARIANTS.block.includes(bv)) badRet++;
  }
  ok(Math.abs(same / 6000 - 0.52) <= 0.04, `Hash: Art fließt ein (Krokodil/Nashorn an gleicher Stelle unabhängig, Übereinstimmung ${(100 * same / 6000).toFixed(1)} %, erwartet 52 %)`);
  for (const z of [1e5, 2.2e7, 1e9, 1e12]) for (const t of ['low', 'high', 'block']) if (!L.OBSTACLE_VARIANTS[t].includes(L.obstacleVariant(r5, freshObs(t, 2, z)))) badRet++;
  ok(badRet === 0, 'immer eine gültige Variante der eigenen Art (auch bei riesigen z) ' + (badRet || ''));

  // Absturz in ein Krokodil direkt voraus: Art, Variante, Spur, z an Lauf und Event
  const cr = bareRun(71, 10);
  const croc = Object.assign(addObs(cr, 'low', 1, 6), { variant: 'croc' });
  const cev = step(cr, 1.0).filter(e => e.type === 'crash');
  ok(cr.dead && cr.crashKind === 'low' && cr.crashVariant === 'croc', 'Krokodil voraus: Absturz mit crashKind low + crashVariant croc');
  ok(cr.crashLane === 1 && cr.crashZ === croc.z, 'crashLane/crashZ = Spur und z des Krokodils');
  ok(cev.length === 1 && cev[0].kind === 'low' && cev[0].variant === 'croc' && cev[0].lane === 1 && cev[0].z === croc.z, 'crash-Event mit kind low + variant croc');
  // jede Variante frontal (verschiedene Spuren)
  const badV = [];
  let vi = 0;
  for (const type of ['low', 'high', 'block']) for (const v of L.OBSTACLE_VARIANTS[type]) {
    const lane = vi++ % 3;
    const r = bareRun(72 + vi, 10);
    r.lane = r.targetLane = lane;
    const o = Object.assign(addObs(r, type, lane, 6), { variant: v });
    const e = step(r, 1.0).find(x => x.type === 'crash');
    if (!(r.dead && r.crashKind === type && r.crashVariant === v && r.crashLane === lane && r.crashZ === o.z && e && e.kind === type && e.variant === v && e.lane === lane)) badV.push(v);
  }
  ok(badV.length === 0, 'Absturz je Variante (alle 7): crashKind/crashVariant/crashLane/crashZ + crash-Event' + (badV.length ? ' falsch: ' + badV.join(',') : ''));
  // ohne Vorgabe ab 60 m: crashVariant = berechnete Variante
  const hr = bareRun(80, 10);
  hr.distance = 500;
  const zc = findVariantZ(hr, 'low', 1, v => v === 'croc', 505);
  const ho = freshObs('low', 1, zc);
  hr.obstacles.push(ho);
  const hev = step(hr, 4.0).find(e => e.type === 'crash');
  ok(zc > 0 && hr.dead && hr.crashVariant === 'croc' && ho.variant === 'croc' && !!hev && hev.variant === 'croc' && hr.crashZ === zc, 'Absturz ohne Vorgabe (500 m): crashVariant aus dem Hash (Krokodil)');
  // Schild: shield-Event traegt die Variante, kein Absturzgrund
  const sr = bareRun(81, 10);
  sr.power.schild = 5;
  sr.lane = sr.targetLane = 0;
  const eo = Object.assign(addObs(sr, 'high', 0, 6), { variant: 'eagle' });
  const sev = step(sr, 1.0).find(e => e.type === 'shield');
  ok(!sr.dead && !!sev && sev.kind === 'high' && sev.variant === 'eagle' && sev.lane === 0 && sev.z === eo.z, 'Schild-Treffer: shield-Event mit kind high + variant eagle');
  ok(sr.crashKind === null && sr.crashVariant === null && sr.crashLane === null && sr.crashZ === null, 'Schild-Treffer setzt keinen Absturzgrund');
  const s2 = bareRun(82, 10);
  s2.distance = 300;
  s2.power.schild = 5;
  const sb = addObs(s2, 'block', 1, 6);
  const sev2 = step(s2, 1.0).find(e => e.type === 'shield');
  ok(!!sev2 && L.OBSTACLE_VARIANTS.block.includes(sev2.variant) && sev2.variant === L.obstacleVariant(s2, freshObs('block', 1, sb.z)), 'Schild ohne Vorgabe: variant = berechnete Variante (' + (sev2 && sev2.variant) + ')');
  // seitlich ins Nashorn: bounce-Event traegt die Variante
  const bb = bareRun(83, 10);
  L.runAction(bb, 'left'); step(bb, 0.2);
  L.runAction(bb, 'right'); L.stepRun(bb, 1 / 60);
  Object.assign(addObs(bb, 'block', 1, 0.5), { variant: 'rhino' });
  const bev = step(bb, 0.5).find(e => e.type === 'bounce');
  ok(!bb.dead && !!bev && bev.variant === 'rhino' && bev.lane === 1, 'Abprallen am Nashorn: bounce-Event mit variant rhino');
  // Revive loescht crashVariant/crashLane/crashZ (wie crashKind), danach neuer Absturzgrund
  const p = L.createProfile();
  p.coins = 1000;
  const rv = bareRun(84, 10);
  Object.assign(addObs(rv, 'low', 1, 6), { variant: 'croc' });
  step(rv, 1.0);
  ok(rv.dead && rv.crashVariant === 'croc' && rv.crashLane === 1 && rv.crashZ > 0, 'vor dem Revive: Absturzgrund Krokodil');
  ok(L.reviveRun(p, rv) === 300 && !rv.dead && rv.crashKind === null && rv.crashVariant === null && rv.crashLane === null && rv.crashZ === null,
    'reviveRun löscht crashKind/crashVariant/crashLane/crashZ');
  step(rv, 2.1);
  rv.lane = rv.targetLane = 0;
  Object.assign(addObs(rv, 'block', 0, 6), { variant: 'rhino' });
  step(rv, 1.0);
  ok(rv.dead && rv.crashKind === 'block' && rv.crashVariant === 'rhino' && rv.crashLane === 0, 'nach dem Revive: neuer Absturzgrund Nashorn (Spur 0)');
  ok(mainRevive(p, rv) && rv.crashKind === null && rv.crashVariant === null && rv.crashLane === null && rv.crashZ === null, 'Revive in Einzelschritten (clearAhead) löscht die Absturzfelder (auch bei Spur 0)');
}
