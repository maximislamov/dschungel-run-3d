// Dschungel Run 3D – UI-Tests. Spiel läuft in iframes; Spielzeit wird deterministisch per __game.tick(vorrueck) gesteuert (kein rAF noetig, ?norender=1). Eigene Testschluessel, echter Spielstand bleibt unveraendert.
const TEST_PREFIX = 'jungleRun3dTest_', MY = TEST_PREFIX + 'qa';
const tkey = name => TEST_PREFIX + name;
const stage = document.getElementById('stage'), log = document.getElementById('log'), status = document.getElementById('status');
const out = [];
let passed = 0, failed = 0, section = '';
function render() { log.textContent = out.join('\n'); status.textContent = `${section} – ${passed} ok, ${failed} Fehler`; }
const ok = (cond, name) => { if (cond) { passed++; out.push('PASS ' + name); } else { failed++; out.push('FAIL ' + name); } render(); return !!cond; };
const info = s => { out.push('INFO ' + s); render(); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 8000, step = 40) {
  const t = performance.now();
  for (;;) {
    let v = null; try { v = fn(); } catch { v = null; }
    if (v) return v;
    if (performance.now() - t > ms) return null;
    await sleep(step);
  }
}
// Deterministische Spielzeit: __game.tick(dt) treibt Simulation+HUD synchron voran
const step = (F, sec, dt = 0.05) => { const n = Math.max(1, Math.round(sec / dt)); for (let i = 0; i < n; i++) F.g.tick(dt); };
function gameUntil(F, fn, maxSec = 10, dt = 0.05) {
  const n = Math.ceil(maxSec / dt);
  for (let i = 0; i < n; i++) { F.g.tick(dt); if (fn()) return true; }
  return false;
}
const flush = () => Promise.resolve();
// CSS-Uebergaenge abschliessen: in Headless-iframes laufen Animationen ohne rAF nicht weiter
const finishCss = F => { try { for (const a of F.doc.getAnimations()) { try { a.finish(); } catch { /* endlos */ } } } catch { /* ohne Web Animations */ } };

// ---------- echten Spielstand sichern ----------
const isReal = k => k.startsWith('jungleRun3d') && !k.startsWith(TEST_PREFIX);
const realSnap = {};
for (let n = 0; n < localStorage.length; n++) { const k = localStorage.key(n); if (isReal(k)) realSnap[k] = localStorage.getItem(k); }
const cleanMine = () => { for (const k of Object.keys(localStorage)) if (k.startsWith(MY)) localStorage.removeItem(k); };
cleanMine();

// ---------- iframes ----------
const frames = [], errors = [], external = [];
function hook(F) {
  let win, href = '';
  try { win = F.f.contentWindow; href = win.location.href; } catch { return; }
  if (!win || win.__qaHooked || !href.includes('index.html')) return;
  win.__qaHooked = true;
  F.hookBeforeGame = !win.__game;
  win.addEventListener('error', e => F.errs.push('error: ' + (e.message || (e.target && (e.target.src || e.target.href)) || 'unbekannt')), true);
  win.addEventListener('unhandledrejection', e => F.errs.push('rejection: ' + (e.reason && e.reason.stack || e.reason)));
  const ce = win.console.error.bind(win.console);
  win.console.error = (...a) => { F.errs.push('console.error: ' + a.map(String).join(' ')); ce(...a); };
}
async function open(src, w = 390, h = 844) {
  if (src.includes('index.html?')) src = src.replace('index.html?', 'index.html?lq=1&norender=1&');
  const f = document.createElement('iframe');
  f.style.width = w + 'px'; f.style.height = h + 'px';
  const F = { f, errs: [], src };
  const loaded = new Promise(r => f.addEventListener('load', r, { once: true }));
  let polling = true;
  const mc = new MessageChannel();
  mc.port1.onmessage = () => { if (!polling) return; hook(F); if (!F.f.contentWindow?.__qaHooked) mc.port2.postMessage(0); };
  mc.port2.postMessage(0);
  f.src = src;
  stage.append(f);
  await loaded;
  polling = false;
  mc.port1.close();
  hook(F);
  const win = f.contentWindow, doc = f.contentDocument;
  Object.assign(F, { win, doc, $: id => doc.getElementById(id), q: s => doc.querySelector(s), qa: s => [...doc.querySelectorAll(s)] });
  F.g = await until(() => win.__game, 20000);
  frames.push(F);
  if (F.g) step(F, 0.3);
  return F;
}
function close(F) {
  if (!F || !F.f.isConnected) return;
  try {
    for (const e of F.win.performance.getEntriesByType('resource')) { const u = new URL(e.name); if (/^https?:$/.test(u.protocol) && u.origin !== location.origin) external.push(e.name); }
  } catch { }
  for (const e of F.errs) errors.push(F.src + ': ' + e);
  F.f.remove();
}
const css = el => el.ownerDocument.defaultView.getComputedStyle(el);
const visible = el => !!el && !el.hidden && el.getClientRects().length > 0 && css(el).visibility !== 'hidden';
const screenOn = el => !!el && el.classList.contains('on') && el.getClientRects().length > 0;
const rect = el => el.getBoundingClientRect();
const inside = (el, w, h) => { const r = rect(el); return r.left >= -0.5 && r.top >= -0.5 && r.right <= w + 0.5 && r.bottom <= h + 0.5; };
const big = el => { const r = rect(el); return r.width >= 40 && r.height >= 40; };
const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
// Sichtbarer Bereich: Viewport ∩ alle clippenden/scrollenden Vorfahren (abgeschnittener Knopf = außerhalb)
function clipBox(el, w, h) {
  let b = { left: 0, top: 0, right: w, bottom: h };
  for (let p = el.parentElement; p && p !== el.ownerDocument.body; p = p.parentElement) {
    const c = css(p);
    if (c.overflowX === 'visible' && c.overflowY === 'visible') continue;
    const r = rect(p);
    b = { left: Math.max(b.left, r.left), top: Math.max(b.top, r.top), right: Math.min(b.right, r.right), bottom: Math.min(b.bottom, r.bottom) };
  }
  return b;
}
const shownIn = (el, w, h) => { const r = rect(el), b = clipBox(el, w, h); return r.left >= b.left - 0.5 && r.top >= b.top - 0.5 && r.right <= b.right + 0.5 && r.bottom <= b.bottom + 0.5; };
const overlaps = (a, b) => { const r = rect(a), s = rect(b); return Math.min(r.right, s.right) - Math.max(r.left, s.left) > 1 && Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > 1; };
const boxTxt = el => { const r = rect(el); return `${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)}`; };
// Gruppe [Name, Element]: alle sichtbaren vollständig im Viewport, keine zwei überlappen
function layoutGroup(label, list, w, h) {
  const shown = list.filter(([, el]) => visible(el));
  const outside = shown.filter(([, el]) => !shownIn(el, w, h)).map(([n, el]) => n + '@' + boxTxt(el));
  ok(shown.length > 0 && !outside.length, `${label}: ${shown.map(([n]) => n).join(', ')} vollständig im Viewport` + (outside.length ? ' – außerhalb: ' + outside.join(' ') : ''));
  const hits = [];
  for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) if (overlaps(shown[i][1], shown[j][1])) hits.push(`${shown[i][0]}×${shown[j][0]} (${boxTxt(shown[i][1])} / ${boxTxt(shown[j][1])})`);
  ok(!hits.length, `${label}: keine Überlappungen` + (hits.length ? ' – ' + hits.join(', ') : ''));
}

// Swipe ueber Pointer-Events auf dem Canvas simulieren (Handler sind synchron)
function pointer(F, el, type, x, y, id = 7) {
  el.dispatchEvent(new F.win.PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType: 'touch', isPrimary: id === 7, button: 0, buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1, clientX: x, clientY: y }));
}
function swipe(F, dx, dy) {
  const cv = F.$('scene');
  const r = rect(cv), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  pointer(F, cv, 'pointerdown', cx, cy);
  pointer(F, cv, 'pointermove', cx + dx, cy + dy);
  pointer(F, cv, 'pointerup', cx + dx, cy + dy);
  step(F, 0.06);
}
const clickBtn = async (F, sel) => { const b = F.q(sel); if (!b) return false; b.click(); await flush(); return true; };
// Hindernis-Varianten (logic.js obstacleVariant): Testhindernisse bekommen sie fest, sonst wuerfelt der Seed ab 60 m Tiere
const CLASSIC = { low: 'log', high: 'gate', block: 'totem' };
// Echter Absturz (Kollision in logic.js): Bahn leeren, Figur ruhig am Boden, Hindernis des Typs 3 m voraus in der eigenen Spur.
// F.deathSec = Dauer der Absturz-Sequenz (run.dead -> Game Over) in Spielzeit
function crashInto(F, type, variant = CLASSIC[type]) {
  const r = F.g.run;
  if (!r) return false;
  r.invuln = 99; r.obstacles.length = 0;
  gameUntil(F, () => !r.jumping && r.slide <= 0 && r.lane === r.targetLane, 3, 0.02);
  r.obstacles.length = 0;
  r.pickups.length = 0; // kein Schild-Power-up unterwegs
  r.invuln = 0; r.power.schild = 0;
  r.obstacles.push({ type, variant, lane: r.targetLane, z: r.distance + 3, hit: false, dead: false });
  let n = 0;
  const over = gameUntil(F, () => r.dead, 3, 0.02) && gameUntil(F, () => (n++, F.g.mode === 'over'), 4, 0.02);
  F.deathSec = n * 0.02;
  finishCss(F);
  return !!over && r.crashKind === type && (!('crashVariant' in r) || r.crashVariant === variant);
}
// Erste-Lauf-Hinweis: Hindernis des Typs 8 m voraus in die eigene Spur, ein Frame -> Hinweis sichtbar? (Text in F.hintText)
function hintFor(F, type, variant = CLASSIC[type]) {
  const r = F.g.run;
  if (!r || F.g.mode !== 'run') return false;
  r.invuln = 99;
  r.obstacles.length = 0;
  r.obstacles.push({ type, variant, lane: Math.round(r.targetLane), z: r.distance + 8, hit: false, dead: false });
  F.g.tick(0.02);
  const hb = F.$('hintBox');
  const shown = !!hb && visible(hb) && hb.classList.contains('t-' + type);
  F.hintText = hb ? norm(hb.textContent) : '';
  r.obstacles.length = 0;
  F.g.tick(0.02); // ohne Hindernis verschwindet der Hinweis wieder
  return shown;
}

// ---------- Start ----------
async function testStart() {
  const F = await open('index.html?nosave=1');
  ok(!!F.g, 'Start: Spiel startet (__game vorhanden)');
  ok(F.hookBeforeGame === true, 'Start: Fehler-Hooks vor dem Modulstart gesetzt');
  if (!F.g) return;
  const cv = F.$('scene');
  ok(F.$('fatal').hidden, 'Start: kein #fatal-Fehlerbildschirm');
  ok(visible(cv) && cv.width > 0 && cv.height > 0, 'Start: WebGL-Canvas sichtbar');
  ok(screenOn(F.$('menuScr')), 'Start: Startmenü sichtbar');
  ok(!!F.$('playBtn') && F.$('playBtn').getClientRects().length > 0, 'Start: LOS!-Button sichtbar');
  ok(/Highscore/.test(F.$('menuScr').textContent), 'Start: Highscore-Anzeige im Menü');
  ok(F.errs.length === 0, 'Start: keine Konsolenfehler ' + F.errs.slice(0, 3).join(' | '));
  close(F);
}

// ---------- Spielstart, Tutorial, Swipes ----------
async function testRun() {
  const F = await open('index.html?nosave=1&seed=11');
  const { g } = F;
  ok(!!g, 'Lauf: Spiel gestartet');
  if (!g) return;
  await clickBtn(F, '#playBtn');
  const tut = F.$('tutScr').classList.contains('on');
  ok(!!tut, 'Lauf: Tutorial beim ersten Mal');
  if (tut) await clickBtn(F, '#tutBtn');
  ok(g.mode === 'run', 'Lauf: Modus run');
  ok(F.$('runHud').classList.contains('on'), 'Lauf: Lauf-HUD sichtbar');
  ok(!!g.run && g.run.distance >= 0, 'Lauf: run-Objekt da');
  const dOk = gameUntil(F, () => g.run && g.run.distance > 2, 5);
  ok(!!dOk, 'Lauf: Distanz läuft (' + (g.run ? Math.floor(g.run.distance) : '?') + ' m)');
  ok(/\d/.test(F.$('dist').textContent), 'Lauf: Distanzanzeige ' + F.$('dist').textContent);
  // Swipes
  const lane0 = g.run.lane;
  swipe(F, -80, 0);
  ok(g.run.targetLane < lane0 - 0.5 || g.run.lane < lane0, 'Swipe links: Spurwechsel (lane ' + lane0.toFixed(2) + ' -> ' + g.run.lane.toFixed(2) + ')');
  step(F, 0.4);
  const laneL = g.run.lane;
  swipe(F, 80, 0);
  ok(g.run.targetLane > laneL - 0.01 || g.run.targetLane === 1 || g.run.lane > laneL - 0.2, 'Swipe rechts: Spurwechsel zurück');
  step(F, 0.4);
  // Springen
  swipe(F, 0, -80);
  const jumped = g.run.jumping || g.run.jumpY > 0.05;
  ok(!!jumped, 'Swipe hoch: Sprung');
  gameUntil(F, () => !g.run.jumping && g.run.jumpY === 0, 3);
  step(F, 0.2);
  // Rutschen
  swipe(F, 0, 80);
  const slid = g.run.slide > 0;
  ok(!!slid, 'Swipe runter: Rutschen');
  step(F, 1.1);
  // Pause
  await clickBtn(F, '#pauseBtn');
  ok(g.mode === 'pause', 'Pause: Menü nach Pause-Knopf');
  ok(F.$('pauseScr').classList.contains('on'), 'Pause: Pause-Screen sichtbar');
  const d0 = g.run.distance;
  step(F, 0.6);
  ok(Math.abs(g.run.distance - d0) < 0.5, 'Pause: Simulation steht still');
  await clickBtn(F, '#resumeBtn');
  const resumed = gameUntil(F, () => g.mode === 'run', 6);
  ok(!!resumed, 'Pause: Weiter nach Countdown');
  step(F, 0.3);
  ok(g.run.distance > d0, 'Pause: Lauf geht weiter');
  ok(F.errs.length === 0, 'Lauf: keine Konsolenfehler ' + F.errs.slice(0, 3).join(' | '));
  close(F);
}

// ---------- Crash -> Game Over -> Revive/Nochmal ----------
async function crashOnce(F) {
  const { g } = F;
  // BLOCK direkt vor die Figur setzen -> Kollision garantiert
  g.run.obstacles.push({ type: 'block', variant: 'totem', lane: 1, z: g.run.distance + 0.8, hit: false, dead: false });
  const dead = gameUntil(F, () => g.run.dead, 6);
  ok(!!dead, 'Absturz: run.dead gesetzt');
  const over = gameUntil(F, () => g.mode === 'over', 4);
  ok(!!over, 'Absturz: Game-Over-Screen');
}
async function testOver() {
  const F = await open('index.html?nosave=1&seed=5&autostart=1&coins=1000');
  const { g } = F;
  ok(!!g && g.mode === 'run', 'GameOver: Autostart landet im Lauf');
  if (!g) return;
  step(F, 0.4);
  const coinsBefore = g.profile.coins;
  g.run.coins = 7; // simulierte Sammel-Muenzen fuer den Bank-Test
  await crashOnce(F);
  ok(F.$('overScr').classList.contains('on'), 'GameOver: Screen sichtbar');
  ok(/Autsch!/.test(F.$('overTitle').textContent), 'GameOver: Titel "Autsch!" (' + norm(F.$('overTitle').textContent) + ')');
  ok(/\d/.test(F.$('oDist').textContent) && /m/.test(F.$('oDist').textContent), 'GameOver: Distanz ' + F.$('oDist').textContent);
  ok(/\d/.test(F.$('oHigh').textContent), 'GameOver: Highscore ' + F.$('oHigh').textContent);
  ok(g.profile.coins === coinsBefore + 7, 'GameOver: Münzen gutgeschrieben (' + coinsBefore + ' -> ' + g.profile.coins + ')');
  // Revive (1000+ Münzen -> 300)
  const rb = F.$('reviveBtn');
  ok(!!rb && !rb.hidden, 'GameOver: Revive-Button sichtbar');
  const cBefore = g.profile.coins;
  await clickBtn(F, '#reviveBtn');
  ok(g.mode === 'run' && g.run && !g.run.dead, 'Revive: Lauf läuft weiter');
  ok(g.profile.coins === cBefore - 300, 'Revive: 300 Münzen abgebucht');
  ok(g.run.invuln > 0, 'Revive: Unverwundbarkeit aktiv');
  // zweiter Absturz -> Nochmal (erst Unverwundbarkeit abwarten)
  gameUntil(F, () => g.run.invuln <= 0, 5);
  step(F, 0.3);
  await crashOnce(F);
  const rb2 = F.$('reviveBtn');
  ok(rb2 && !rb2.hidden && /600/.test(rb2.textContent), 'Revive: zweiter Versuch kostet 600 (' + (rb2 ? rb2.textContent : '?') + ')');
  await clickBtn(F, '#retryBtn');
  ok(g.mode === 'run' && g.run && g.run.distance < 5, 'Nochmal: neue Runde startet');
  ok(F.errs.length === 0, 'GameOver: keine Konsolenfehler ' + F.errs.slice(0, 3).join(' | '));
  close(F);
}

// ---------- Game Over: Titel + Tipp je Absturzart (crashKind) ----------
const TIPS = {
  low: 'Tipp: Über Baumstämme springst du – nach oben wischen.',
  high: 'Tipp: Unter Tore rutschst du – nach unten wischen.',
  block: 'Tipp: Totems weichst du aus – nach links oder rechts wischen.'
};
async function testOverTips() {
  const F = await open('index.html?nosave=1&autostart=1&seed=5&coins=1000');
  const { g } = F;
  ok(!!g && g.mode === 'run', 'Tipp: Lauf aktiv');
  if (!g) return;
  let st = null;
  const show = g.hud.showGameOver;
  g.hud.showGameOver = s => { st = s; return show(s); };
  const tipText = () => { const t = F.$('overTip'); return !t ? 'fehlt' : visible(t) ? norm(t.textContent) : 'versteckt'; };
  for (const kind of ['low', 'block', 'high']) {
    st = null;
    ok(crashInto(F, kind), `Tipp ${kind}: echter Absturz (crashKind ${g.run && g.run.crashKind})`);
    ok(!!st && st.crashKind === kind, `Tipp ${kind}: showGameOver bekommt crashKind (${st && st.crashKind})`);
    ok(/Autsch!/.test(F.$('overTitle').textContent), `Tipp ${kind}: Titel "Autsch!" (${norm(F.$('overTitle').textContent)})`);
    ok(tipText() === TIPS[kind], `Tipp ${kind}: #overTip sichtbar mit passendem Text (${tipText()})`);
    await clickBtn(F, '#retryBtn');
  }
  // ohne Kollision (dead direkt gesetzt): kein Absturzgrund -> Tipp versteckt
  st = null;
  g.run.dead = true; g.gameOver(); finishCss(F);
  ok(!!st && st.crashKind === null, `Tipp: ohne Kollision crashKind null (${st && st.crashKind})`);
  ok(!!F.$('overTip') && !visible(F.$('overTip')), `Tipp: #overTip versteckt ohne Absturzart (${tipText()})`);
  // Revive: alter Grund verfällt, der nächste Absturz bestimmt den Tipp
  await clickBtn(F, '#retryBtn');
  crashInto(F, 'low');
  await clickBtn(F, '#reviveBtn');
  ok(g.mode === 'run' && g.run.crashKind === null, 'Tipp: Revive löscht den alten Absturzgrund');
  st = null;
  ok(crashInto(F, 'block') && !!st && st.crashKind === 'block', `Tipp: nach Revive neuer Absturzgrund (${st && st.crashKind})`);
  ok(tipText() === TIPS.block, `Tipp: nach Revive passender Tipp (${tipText()})`);
  ok(F.errs.length === 0, 'Tipp: keine Konsolenfehler ' + F.errs.slice(0, 3).join(' | '));
  close(F);
}

// ---------- Münzen nach Revive nur einmal gutschreiben ----------
async function testBank() {
  const F = await open('index.html?nosave=1&seed=5');
  const { g } = F;
  ok(!!g, 'Bank: Spiel gestartet');
  if (!g) return;
  g.profile.coins = 1000;
  g.startRun();
  g.run.coins = 100; g.run.dead = true; g.gameOver();
  ok(g.profile.coins === 1100, `Bank: Game Over schreibt 100 gut (${g.profile.coins}, erwartet 1100)`);
  g.revive();
  ok(g.mode === 'run' && g.profile.coins === 800, `Bank: Revive kostet 300 (${g.profile.coins}, erwartet 800)`);
  g.run.coins = 150; g.run.dead = true; g.gameOver();
  ok(g.profile.coins === 850, `Bank: 2. Game Over nach Revive schreibt nur den Rest (+50) gut (${g.profile.coins}, erwartet 850)`);
  // Revive -> Pause -> Menü: ebenfalls nur der Rest
  g.profile.coins = 1000;
  g.startRun();
  g.run.coins = 100; g.run.dead = true; g.gameOver();
  ok(g.profile.coins === 1100, `Bank: neue Runde, Game Over +100 (${g.profile.coins}, erwartet 1100)`);
  g.revive();
  g.run.coins = 130;
  g.pause(); g.quit();
  ok(g.mode === 'menu' && g.profile.coins === 830, `Bank: Revive -> Pause -> Menü schreibt nur den Rest (+30) gut (${g.profile.coins}, erwartet 830)`);
  ok(norm(F.$('mCoins').textContent) === norm(g.profile.coins.toLocaleString('de-DE')), `Bank: Menü zeigt ${norm(F.$('mCoins').textContent)} Münzen`);
  ok(F.errs.length === 0, 'Bank: keine Konsolenfehler ' + F.errs.slice(0, 3).join(' | '));
  close(F);
}

// ---------- Hintergrund: Münzen sofort banken, Game Over bucht nur den Rest ----------
async function testBankHidden() {
  const key = tkey('bankhid');
  localStorage.removeItem(key);
  const F = await open('index.html?autostart=1&seed=5&key=' + key);
  const { g } = F;
  ok(!!g && g.mode === 'run', 'BankHintergrund: Lauf aktiv');
  if (!g) return;
  const saved = () => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
  step(F, 0.5);
  const c0 = g.profile.coins;
  g.run.coins = 60;
  setHidden(F, true);
  ok(g.mode === 'pause', 'BankHintergrund: hidden -> Pause');
  ok(g.profile.coins === c0 + 60, `BankHintergrund: hidden bankt 60 sofort (${g.profile.coins})`);
  ok(saved() && saved().coins === c0 + 60, 'BankHintergrund: Guthaben persistiert');
  setHidden(F, false);
  g.resume();
  ok(gameUntil(F, () => g.mode === 'run', 5), 'BankHintergrund: Weiter nach Countdown');
  g.run.coins = 90;
  F.win.dispatchEvent(new F.win.Event('pagehide'));
  ok(g.mode === 'pause', 'BankHintergrund: pagehide -> Pause');
  ok(g.profile.coins === c0 + 90, `BankHintergrund: pagehide bankt nur den Delta +30 (${g.profile.coins})`);
  g.resume();
  ok(gameUntil(F, () => g.mode === 'run', 5), 'BankHintergrund: nochmal Weiter');
  g.run.coins = 120;
  await crashOnce(F);
  ok(g.mode === 'over', 'BankHintergrund: Game Over');
  ok(g.profile.coins === c0 + g.run.coins, `BankHintergrund: Game Over bucht nur den Rest, zusammen = gesammelt (${g.profile.coins} / ${g.run.coins})`);
  ok(g.profile.highscore === Math.floor(g.run.distance) + g.run.coins, 'BankHintergrund: Highscore = ganze Runde (Zwischenbank stört nicht)');
  // Revive über den Button: 300 dann 600
  g.profile.coins = 1000;
  await clickBtn(F, '#reviveBtn');
  ok(g.mode === 'run' && g.profile.coins === 700 && g.run.revives === 1, `BankHintergrund: Revive 1 kostet 300 (${g.profile.coins})`);
  gameUntil(F, () => g.run.invuln <= 0, 5);
  step(F, 0.3);
  await crashOnce(F);
  ok(g.mode === 'over', 'BankHintergrund: zweiter Absturz');
  const cB = g.profile.coins;
  await clickBtn(F, '#reviveBtn');
  ok(g.mode === 'run' && g.profile.coins === cB - 600 && g.run.revives === 2, `BankHintergrund: Revive 2 kostet 600 (${g.profile.coins})`);
  ok(F.errs.length === 0, 'BankHintergrund: keine Konsolenfehler ' + F.errs.slice(0, 3).join(' | '));
  close(F);
  localStorage.removeItem(key);
}

// ---------- Tutorial + Erste-Lauf-Hinweise: jeder Weg gleich, genau einmal erledigt ----------
async function testTutorial() {
  const key = MY + '_tut'; // MY-Präfix: wird am Ende auch von cleanMine() entfernt
  localStorage.removeItem(key);
  const saved = () => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
  // a) LOS! -> Anleitung -> "Los geht's!" (+ Doppeltipp), Absturz, Nochmal
  let F = await open('index.html?seed=11&key=' + key);
  let g = F.g;
  ok(!!g && g.mode === 'menu' && g.profile.tutorialDone === false && g.tutorialMarks === 0, 'Tutorial: frisches Profil im Menü, nicht markiert');
  if (!g) return;
  await clickBtn(F, '#playBtn');
  ok(g.tutorialOpen && F.$('tutScr').classList.contains('on') && g.mode === 'menu' && !g.run, 'Tutorial: LOS! zeigt zuerst die Anleitung');
  ok(!g.profile.tutorialDone && g.tutorialMarks === 0, 'Tutorial: Anzeigen allein markiert nichts');
  await clickBtn(F, '#playBtn');
  ok(g.mode === 'menu' && !g.run && g.tutorialOpen, 'Tutorial: LOS! bei offener Anleitung startet nicht daran vorbei');
  await clickBtn(F, '#tutBtn');
  const run1 = g.run;
  ok(g.mode === 'run' && !!run1 && !g.tutorialOpen && !F.$('tutScr').classList.contains('on'), 'Tutorial: "Los geht’s!" startet den ersten Lauf');
  await clickBtn(F, '#tutBtn'); // Doppeltipp
  g.play();
  ok(g.run === run1 && g.mode === 'run', 'Tutorial: Doppeltipp/LOS! starten den Lauf nicht neu');
  ok(g.tutorialMarks === 1 && g.profile.tutorialDone && saved()?.tutorialDone === true, `Tutorial: genau 1× erledigt + gespeichert (${g.tutorialMarks}×)`);
  ok(hintFor(F, 'low'), 'Hinweise: erster Lauf (Knopf) zeigt Sprung-Hinweis');
  ok(crashInto(F, 'block'), 'Tutorial: Absturz im ersten Lauf');
  await clickBtn(F, '#retryBtn');
  ok(g.mode === 'run' && g.run !== run1 && !g.tutorialOpen && g.tutorialMarks === 1, 'Tutorial: Nochmal ohne Anleitung, nicht erneut markiert');
  ok(hintFor(F, 'high'), 'Hinweise: nach Nochmal weiter aktiv');
  ok(F.errs.length === 0, 'Tutorial: keine Konsolenfehler ' + F.errs.slice(0, 3).join(' | '));
  close(F);
  // b) gespeichertes Profil (Tutorial erledigt): weder Anleitung noch Hinweise - per LOS! und per autostart
  F = await open('index.html?seed=11&key=' + key);
  g = F.g;
  if (g) {
    await clickBtn(F, '#playBtn');
    ok(g.mode === 'run' && !g.tutorialOpen && g.tutorialMarks === 0, 'Tutorial: erledigt -> LOS! startet direkt');
    ok(!hintFor(F, 'low'), 'Hinweise: nach erledigtem Tutorial keine mehr');
  }
  close(F);
  F = await open('index.html?autostart=1&seed=11&key=' + key);
  g = F.g;
  ok(!!g && g.mode === 'run' && g.tutorialMarks === 0 && !hintFor(F, 'block'), 'Tutorial: autostart mit erledigtem Tutorial: nicht erneut markiert, keine Hinweise');
  close(F);
  localStorage.removeItem(key);
  // c) Tastatur: Enter öffnet die Anleitung, Enter/Leertaste schließen sie wie der Knopf (auch mit Fokus auf LOS!)
  F = await open('index.html?nosave=1&seed=11');
  g = F.g;
  if (g) {
    const press = (k, el = F.win) => { const ev = new F.win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }); el.dispatchEvent(ev); return ev; };
    press('Enter');
    ok(g.tutorialOpen && g.mode === 'menu' && !g.run, 'Tastatur: Enter im Menü zeigt die Anleitung');
    const ev = press('Enter', F.$('playBtn'));
    ok(g.mode === 'run' && !g.tutorialOpen && g.tutorialMarks === 1 && g.profile.tutorialDone, 'Tastatur: Enter (Fokus auf LOS!) schließt die Anleitung und startet den Lauf');
    ok(ev.defaultPrevented, 'Tastatur: kein zusätzlicher nativer Klick auf den fokussierten Knopf');
    const runK = g.run;
    press(' ');
    ok(g.run === runK && g.tutorialMarks === 1, 'Tastatur: weitere Leertaste = Sprung, kein Neustart');
    ok(hintFor(F, 'block'), 'Hinweise: erster Lauf per Tastatur');
    close(F);
    F = await open('index.html?nosave=1&seed=11');
    g = F.g;
    press('Enter');
    press(' ');
    ok(g.mode === 'run' && g.tutorialMarks === 1 && hintFor(F, 'high'), 'Tastatur: Leertaste schließt die Anleitung ebenso (mit Hinweisen)');
  }
  close(F);
  // d) ?autostart=1 mit frischem Profil: Anleitung übersprungen, aber derselbe Weg (1× erledigt, Hinweise)
  F = await open('index.html?nosave=1&autostart=1&seed=11');
  g = F.g;
  ok(!!g && g.mode === 'run' && !g.tutorialOpen && g.tutorialMarks === 1 && g.profile.tutorialDone, 'Tutorial: autostart startet direkt, genau 1× erledigt');
  ok(!!g && hintFor(F, 'low'), 'Hinweise: erster Lauf per autostart');
  ok(!!g && g.audio.state === 'none', 'Tutorial: autostart legt ohne Geste keinen AudioContext an');
  close(F);
  // e) Nochmal bei noch nicht erledigtem Tutorial (Lauf intern über startRun begonnen) -> derselbe Weg
  F = await open('index.html?nosave=1&seed=11');
  g = F.g;
  if (g) {
    g.startRun();
    ok(crashInto(F, 'low') && !g.profile.tutorialDone && g.tutorialMarks === 0, 'Tutorial: interner Lauf -> Game Over, Tutorial noch offen');
    await clickBtn(F, '#retryBtn');
    ok(g.mode === 'run' && !g.tutorialOpen && g.tutorialMarks === 1 && g.profile.tutorialDone, 'Tutorial: Nochmal läuft über denselben Weg (1× erledigt)');
    ok(hintFor(F, 'high'), 'Hinweise: erster echter Lauf über Nochmal');
    ok(F.errs.length === 0, 'Tutorial (Tastatur/autostart/Nochmal): keine Konsolenfehler ' + F.errs.slice(0, 3).join(' | '));
  }
  close(F);
}

// ---------- Shop ----------
async function testShop() {
  const F = await open('index.html?nosave=1&coins=30000&autostart=1');
  const { g } = F;
  ok(!!g, 'Shop: Spiel gestartet');
  if (!g) return;
  g.quit(); await flush();
  await clickBtn(F, '#shopBtn');
  ok(g.hud.getMode() === 'shop', 'Shop: geöffnet');
  ok(F.$('shopScr').classList.contains('on'), 'Shop: Screen sichtbar');
  ok(/30[.,]?000|30000/.test(F.$('sCoins').textContent), 'Shop: Münzenanzeige ' + F.$('sCoins').textContent);
  // Skin kaufen (Äffchen 1000)
  const c0 = g.profile.coins;
  const card = F.q('[data-skin="affe"]');
  ok(!!card, 'Shop: Äffchen-Karte da');
  await clickBtn(F, '[data-skin="affe"]');
  ok(g.profile.owned.includes('affe'), 'Shop: Skin gekauft');
  ok(g.profile.coins === c0 - 1000, 'Shop: 1000 abgebucht (' + c0 + ' -> ' + g.profile.coins + ')');
  // erneut antippen -> anlegen
  await clickBtn(F, '[data-skin="affe"]');
  ok(g.profile.skin === 'affe', 'Shop: Skin angelegt');
  // Upgrade kaufen (Upgrades-Tab)
  await clickBtn(F, '.tab[data-tab="upgrades"]');
  const c1 = g.profile.coins;
  await clickBtn(F, '[data-up="magnet"]');
  ok(g.profile.upgrades.magnet === 1, 'Shop: Magnet Stufe 1');
  ok(g.profile.coins === c1 - 600, 'Shop: 600 abgebucht');
  // Welt kaufen + wählen
  await clickBtn(F, '.tab[data-tab="worlds"]');
  await clickBtn(F, '[data-wbuy="abend"]');
  ok(g.profile.ownedWorlds.includes('abend'), 'Shop: Welt Abenddämmerung gekauft');
  await clickBtn(F, '[data-wsel="abend"]');
  step(F, 0.2);
  ok(g.profile.world === 'abend', 'Shop: Welt gewählt');
  ok(g.world.theme === 'abend', 'Shop: 3D-Welt umgeschaltet (' + g.world.theme + ')');
  await clickBtn(F, '#shopClose');
  ok(g.hud.getMode() !== 'shop', 'Shop: geschlossen');
  ok(F.errs.length === 0, 'Shop: keine Konsolenfehler ' + F.errs.slice(0, 3).join(' | '));
  close(F);
}

// ---------- Speichern ----------
async function testSave() {
  const key = tkey('save1');
  localStorage.removeItem(key);
  const F = await open('index.html?key=' + key);
  const { g } = F;
  ok(!!g, 'Speichern: Spiel gestartet');
  if (!g) return;
  g.profile.coins = 1234;
  g.profile.owned.push('affe');
  g.profile.skin = 'affe';
  g.profile.upgrades.magnet = 2;
  g.profile.tutorialDone = true;
  g.saveProfile();
  close(F);
  const F2 = await open('index.html?key=' + key);
  const g2 = F2.g;
  ok(!!g2, 'Speichern: erneut gestartet');
  if (g2) {
    ok(g2.profile.coins === 1234, 'Speichern: Münzen bleiben (' + g2.profile.coins + ')');
    ok(g2.profile.skin === 'affe', 'Speichern: Skin bleibt ' + g2.profile.skin);
    ok(g2.profile.upgrades.magnet === 2, 'Speichern: Upgrade-Stufe bleibt');
    ok(g2.profile.tutorialDone === true, 'Speichern: Tutorial-Flag bleibt');
  }
  ok(F2.errs.length === 0, 'Speichern: keine Konsolenfehler');
  close(F2);
  localStorage.removeItem(key);
}

// ---------- Kaputter Spielstand ----------
async function testCorrupt() {
  const key = tkey('corrupt');
  localStorage.setItem(key, '{{{kaputt');
  const F = await open('index.html?key=' + key);
  const { g } = F;
  ok(!!g, 'Kaputt: Spiel startet trotz defektem Save');
  if (g) ok(g.profile.coins === 0 && g.profile.highscore === 0, 'Kaputt: frisches Profil');
  ok(localStorage.getItem(key + '_backup') === '{{{kaputt', 'Kaputt: Backup unter _backup');
  ok(F.errs.length === 0, 'Kaputt: keine Konsolenfehler ' + F.errs.slice(0, 3).join(' | '));
  close(F);
  localStorage.removeItem(key); localStorage.removeItem(key + '_backup');
}

// ---------- Layouts ----------
async function testLayout(w, h) {
  const F = await open('index.html?nosave=1&autostart=1&seed=3&coins=900', w, h);
  const { g } = F;
  const T = `Layout ${w}×${h}`;
  ok(!!g && g.mode === 'run', `${T}: Lauf aktiv`);
  if (!g) return;
  step(F, 0.3);
  finishCss(F);
  const els = ['#distBox', '#pauseBtn', '#coins'];
  for (const sel of els) {
    const el = F.q(sel);
    ok(!!el && visible(el) && inside(el, w, h), `${T}: ${sel} im Viewport`);
  }
  const pb = F.$('pauseBtn');
  ok(pb && big(pb), `${T}: Pause-Knopf ≥40px`);
  // Lauf-HUD im Vollausbau: Rekord-Marke, drei Power-ups, Hinweis (erster Lauf), längster Hinweistext ("Nashorn: Zur Seite wischen!")
  g.profile.highscore = 99999;
  Object.assign(g.run.power, { magnet: 6, schild: 9, double: 3 });
  g.run.invuln = 99;
  g.run.obstacles.length = 0;
  g.run.obstacles.push({ type: 'block', variant: 'rhino', lane: Math.round(g.run.targetLane), z: g.run.distance + 10, hit: false, dead: false });
  step(F, 0.1);
  finishCss(F);
  const chips = F.qa('.puchip');
  ok(chips.length === 3 && visible(F.$('hudBest')) && visible(F.$('hintBox')), `${T}: Rekord-Marke, Hinweis und ${chips.length}/3 Power-ups sichtbar`);
  const pr = F.q('.power-row');
  ok(!pr || pr.getBoundingClientRect().top > h * 0.5, `${T}: Power-Leiste unten`);
  layoutGroup(`${T} Lauf-HUD`, [['Distanz', F.$('distBox')], ['Rekord', F.$('hudBest')], ['Münzen', F.$('coinBox')], ['Pause', pb], ['Hinweis', F.$('hintBox')], ...chips.map((c, i) => ['Power' + (i + 1), c])], w, h);
  // Pause
  g.pause(); finishCss(F);
  layoutGroup(`${T} Pause`, [['Weiter', F.$('resumeBtn')], ['Ton', F.$('pSoundBtn')], ['Menü', F.$('quitBtn')]], w, h);
  // Game Over in der höchsten Variante: Rekord, Weiterlaufen + Guthaben, Tipp
  g.resume(); gameUntil(F, () => g.mode === 'run', 4);
  g.profile.highscore = 0;
  ok(crashInto(F, 'low'), `${T}: Game Over nach Absturz`);
  layoutGroup(`${T} Game Over`, [['Titel', F.$('overTitle')], ['Rekord', F.$('overRecord')], ...F.qa('.over-stats .ostat').map((el, i) => ['Wert' + (i + 1), el]),
    ['Weiterlaufen', F.$('reviveBtn')], ['Guthaben', F.$('reviveNote')], ['Tipp', F.$('overTip')], ['Nochmal', F.$('retryBtn')], ['Shop', F.$('overShopBtn')], ['Menü', F.$('overMenuBtn')]], w, h);
  // Game Over im Modus Brutal mit dem längsten Titel (Adler: "Weggeschleppt!") und Tier-Tipp
  await clickBtn(F, '#retryBtn');
  g.setBrutal(true);
  ok(crashInto(F, 'high', 'eagle'), `${T}: Game Over (Brutal, Adler)`);
  layoutGroup(`${T} Game Over Brutal`, [['Titel', F.$('overTitle')], ...F.qa('.over-stats .ostat').map((el, i) => ['Wert' + (i + 1), el]),
    ['Weiterlaufen', F.$('reviveBtn')], ['Guthaben', F.$('reviveNote')], ['Tipp', F.$('overTip')], ['Nochmal', F.$('retryBtn')], ['Shop', F.$('overShopBtn')], ['Menü', F.$('overMenuBtn')]], w, h);
  g.setBrutal(false);
  // Menü (mit Modus-Schalter Normal/Brutal)
  g.quit(); step(F, 0.1); finishCss(F);
  const mc = modeCtl(F);
  layoutGroup(`${T} Menü`, [['Titel', F.q('.game-title')], ...F.qa('.menu-stats .stat-pill').map((el, i) => ['Wert' + (i + 1), el]),
    ...(mc ? (mc.toggle ? [['Modus', mc.toggle]] : [['Normal', mc.normal], ['Brutal', mc.brutal]]) : []),
    ['LOS!', F.$('playBtn')], ['Shop', F.$('shopBtn')], ['Ton', F.$('soundBtn')], ...F.qa('#worldRow [data-world]').map(b => ['Welt ' + b.dataset.world, b])], w, h);
  ok(!!mc && (mc.toggle ? big(mc.toggle) : big(mc.normal) && big(mc.brutal)), `${T}: Modus-Knöpfe ≥40px` + (mc && mc.normal ? ` (${Math.round(rect(mc.normal).width)}×${Math.round(rect(mc.normal).height)})` : ''));
  // Shop: volle Preisbreite (5-stellig) passt ohne Abschneiden/Überlaufen auf kleinen und großen Geräten
  await clickBtn(F, '#shopBtn');
  finishCss(F);
  const fitsPrice = (el, amount) => {
    if (!el || el.textContent.replace(/\D/g, '') !== amount) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.left >= -1 && r.right <= w + 1 && el.scrollWidth <= el.clientWidth + 1;
  };
  ok(fitsPrice(F.q('[data-skin="gold"] .price'), '30000'), `${T}: Gold-Preis passt`);
  await clickBtn(F, '.tab[data-tab="worlds"]');
  finishCss(F);
  ok(fitsPrice(F.q('[data-wbuy="tempel"]'), '15000'), `${T}: Tempel-Preis passt`);
  ok(F.errs.length === 0, `${T}: keine Konsolenfehler ` + F.errs.slice(0, 2).join(' | '));
  close(F);
}

// ---------- Welt im Gameplay ----------
async function testWorlds() {
  for (const [wid, wname] of [['abend', 'Abend'], ['tempel', 'Tempel']]) {
    const F = await open(`index.html?nosave=1&autostart=1&seed=9&coins=20000&world=${wid}`, 390, 844);
    const { g } = F;
    ok(!!g && g.world && g.world.theme === wid, `Welt ${wname}: Theme ${wid} aktiv (${g.world ? g.world.theme : '?'})`);
    step(F, 0.3);
    ok(g.run && g.run.speed > 0, `Welt ${wname}: Lauf aktiv`);
    ok(F.errs.length === 0, `Welt ${wname}: keine Konsolenfehler ` + F.errs.slice(0, 2).join(' | '));
    close(F);
  }
}

// ---------- Steuerung: Schwelle, Flick, Richtung, Puffer, Mehrfach-Wischen, Multi-Touch ----------
async function testControls() {
  const F = await open('index.html?nosave=1&autostart=1&seed=21', 390, 844);
  const { g } = F;
  ok(!!g && g.mode === 'run', 'Steuerung: Lauf aktiv');
  if (!g) return;
  const cv = F.$('scene');
  const r = rect(cv), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const P = (type, dx, dy, id = 7, el = cv) => pointer(F, el, type, cx + dx, cy + dy, id);
  const calm = () => { g.run.obstacles.length = 0; g.run.invuln = 99; };
  const settle = (lane = 1) => {
    calm(); step(F, 0.3);
    gameUntil(F, () => !g.run.jumping && g.run.slide <= 0 && g.run.lane === g.run.targetLane, 3);
    calm(); g.run.lane = lane; g.run.targetLane = lane; step(F, 0.02); calm();
  };
  const thr = g.input.threshold();
  ok(thr >= 18 && thr <= 36, 'Steuerung: Schwelle iPhone ' + thr.toFixed(1) + ' px');

  // Tippen: keine Aktion
  settle();
  P('pointerdown', 0, 0); P('pointerup', 0, 0);
  ok(g.run.targetLane === 1 && !g.run.jumping && g.run.slide <= 0 && g.mode === 'run', 'Steuerung: Tippen löst nichts aus');

  // Unter der Schwelle (langsam) nichts, Auslösung schon in pointermove
  settle();
  P('pointerdown', 0, 0); await sleep(150);
  P('pointermove', thr * 0.4, 0);
  ok(g.run.targetLane === 1, 'Steuerung: langsamer Zug unter Schwelle löst nicht aus');
  P('pointermove', thr * 1.2, 0);
  ok(g.run.targetLane === 2, 'Steuerung: Spurwechsel schon in pointermove (vor pointerup)');
  P('pointerup', thr * 1.2, 0);
  ok(g.run.targetLane === 2, 'Steuerung: pointerup löst nicht doppelt aus');

  // Flick: kurz + schnell löst aus, kurz + langsam nicht
  settle();
  P('pointerdown', 0, 0); P('pointermove', -thr * 0.65, 0);
  ok(g.run.targetLane === 0, 'Steuerung: schneller kurzer Flick löst aus');
  P('pointerup', -thr * 0.65, 0);
  settle();
  P('pointerdown', 0, 0); await sleep(220);
  P('pointermove', -thr * 0.6, 0); P('pointerup', -thr * 0.6, 0);
  ok(g.run.targetLane === 1, 'Steuerung: langsamer kurzer Zug (0.6× Schwelle) bleibt folgenlos');

  // Richtung: dominante Achse mit Toleranz
  settle();
  P('pointerdown', 0, 0); P('pointermove', -thr * 1.8, -thr * 0.6); P('pointerup', -thr * 1.8, -thr * 0.6);
  ok(g.run.targetLane === 0 && !g.run.jumping, 'Steuerung: flach-diagonal (18°) = Spurwechsel, kein Sprung');
  settle();
  P('pointerdown', 0, 0); P('pointermove', thr * 0.5, -thr * 1.6); P('pointerup', thr * 0.5, -thr * 1.6);
  ok(g.run.targetLane === 1 && g.run.jumping, 'Steuerung: steil-diagonal = Sprung, keine Spur');

  // Ein Touch = eine Aktion: nach dem Ausloesen wird der Rest desselben Wischs ignoriert
  settle(2);
  P('pointerdown', 0, 0); P('pointermove', -thr * 1.5, 0);
  ok(g.run.targetLane === 1, 'Steuerung: Touch-Wisch links');
  P('pointermove', -thr * 3.5, 0);
  ok(g.run.targetLane === 1, 'Steuerung: Weiterziehen im selben Touch ohne Wirkung');
  P('pointermove', -thr * 3.5, -thr * 1.3);
  ok(!g.run.jumping && g.run.targetLane === 1, 'Steuerung: ein Touch = eine Aktion (danach hoch ignoriert)');
  P('pointerup', -thr * 3.5, -thr * 1.3);
  ok(!g.run.jumping && g.run.targetLane === 1, 'Steuerung: pointerup nach Aktion ohne Wirkung');

  // Der Fall vom Geraet: Hochwischen mit Seiten -> nur Sprung; Spurwechsel = neuer Touch
  settle();
  P('pointerdown', 0, 0); P('pointermove', 0, -thr * 1.5);
  ok(g.run.jumping && g.run.targetLane === 1, 'Steuerung: Hochwischen = nur Sprung');
  P('pointermove', thr * 2, -thr * 1.5);
  ok(g.run.targetLane === 1, 'Steuerung: Drift nach rechts im selben Touch ignoriert');
  P('pointermove', -thr * 2, -thr * 1.5);
  ok(g.run.targetLane === 1, 'Steuerung: Drift nach links im selben Touch ignoriert');
  P('pointerup', -thr * 2, -thr * 1.5);
  P('pointerdown', 0, 0); P('pointermove', -thr * 1.5, 0); P('pointerup', -thr * 1.5, 0);
  ok(g.run.targetLane === 0 && g.run.jumping, 'Steuerung: neuer Touch wechselt die Spur (in der Luft)');

  // Gegenbewegung im selben Touch wird ignoriert; neuer Touch = neue Aktion
  settle();
  P('pointerdown', 0, 0); P('pointermove', thr * 1.5, 0);
  ok(g.run.targetLane === 2, 'Steuerung: Touch-Wisch rechts');
  P('pointermove', -thr * 0.3, 0);
  ok(g.run.targetLane === 2, 'Steuerung: Gegenbewegung im selben Touch ignoriert');
  P('pointerup', -thr * 0.3, 0);
  P('pointerdown', 0, 0); P('pointermove', -thr * 1.5, 0); P('pointerup', -thr * 1.5, 0);
  ok(g.run.targetLane === 1, 'Steuerung: neuer Touch (links)');

  // Spurwechsel während laufendem Wechsel wird angenommen (2 Spuren)
  settle(2);
  P('pointerdown', 0, 0); P('pointermove', -thr * 1.5, 0); P('pointerup', -thr * 1.5, 0);
  step(F, 0.05);
  await sleep(100);
  const midLane = g.run.lane;
  P('pointerdown', 0, 0); P('pointermove', -thr * 1.5, 0); P('pointerup', -thr * 1.5, 0);
  ok(midLane > 1 && midLane < 2 && g.run.targetLane === 0, 'Steuerung: Wechsel während Wechsel (lane ' + midLane.toFixed(2) + ' -> Ziel ' + g.run.targetLane + ')');

  // Zwei schnelle, getrennte Wische (Finger abgehoben, neue Pointer-ID) = zwei Aktionen
  settle(0);
  for (const id of [21, 22]) {
    P('pointerdown', 0, 0, id); P('pointermove', thr * 1.5, 0, id); P('pointerup', thr * 1.5, 0, id);
  }
  ok(g.run.targetLane === 2, 'Steuerung: zwei schnelle getrennte Wischer mit neuer Pointer-ID wechseln zwei Spuren');

  // Eingabepuffer: Sprung kurz vor der Landung wird nachgeholt
  settle();
  g.doAction('jump');
  gameUntil(F, () => g.run.jumpV < 0 && g.run.jumpY < 0.45, 2, 0.01);
  P('pointerdown', 0, 0); P('pointermove', 0, -thr * 1.5); P('pointerup', 0, -thr * 1.5);
  ok(g.input.buffered === 'jump', 'Puffer: Sprung in der Luft vorgemerkt');
  gameUntil(F, () => !g.input.buffered, 0.4, 0.01);
  ok(g.run.jumping && g.run.jumpV > 0 && g.run.jumpY < 1, 'Puffer: Sprung direkt nach der Landung ausgeführt');
  // zu früh gewischt -> verfällt nach ~150 ms
  settle();
  g.doAction('jump');
  step(F, 0.05, 0.01);
  P('pointerdown', 0, 0); P('pointermove', 0, -thr * 1.5); P('pointerup', 0, -thr * 1.5);
  step(F, 0.2, 0.01);
  ok(!g.input.buffered, 'Puffer: zu frühe Eingabe verfällt (' + g.input.bufferTime + ' s)');
  gameUntil(F, () => !g.run.jumping, 2, 0.01);
  step(F, 0.05, 0.01);
  ok(!g.run.jumping, 'Puffer: kein ungewollter zweiter Sprung');

  // Multi-Touch: zwei Finger, verschiedene Richtungen -> beide Aktionen
  settle();
  P('pointerdown', -60, 0, 11); P('pointerdown', 60, 0, 12);
  P('pointermove', -60 - thr * 1.5, 0, 11);
  P('pointermove', 60, -thr * 1.5, 12);
  ok(g.run.targetLane === 0 && g.run.jumping, 'Multi-Touch: Finger 1 links + Finger 2 hoch');
  P('pointerup', -60 - thr * 1.5, 0, 11); P('pointerup', 60, -thr * 1.5, 12);
  // zwei Finger, gleiche Richtung gleichzeitig -> nur ein Wechsel
  settle(0);
  P('pointerdown', -40, 0, 11); P('pointerdown', 40, 0, 12);
  P('pointermove', -40 + thr * 1.5, 0, 11); P('pointermove', 40 + thr * 1.5, 0, 12);
  ok(g.run.targetLane === 1, 'Multi-Touch: gleiche Aktion zweier Finger nur einmal');
  P('pointerup', -40 + thr * 1.5, 0, 11); P('pointerup', 40 + thr * 1.5, 0, 12);
  ok(g.input.pointers === 0, 'Multi-Touch: alle Pointer freigegeben');

  // Wisch, der auf einem HUD-Knopf beginnt, wird ignoriert
  settle();
  const pb = F.$('pauseBtn'), pr = rect(pb), bx = pr.left + pr.width / 2, by = pr.top + pr.height / 2;
  pointer(F, pb, 'pointerdown', bx, by);
  pointer(F, pb, 'pointermove', bx - thr * 3, by);
  pointer(F, pb, 'pointermove', bx - thr * 3, by + thr * 3);
  pointer(F, pb, 'pointerup', bx - thr * 3, by + thr * 3);
  ok(g.run.targetLane === 1 && g.run.slide <= 0 && g.mode === 'run', 'Steuerung: Wisch ab Pause-Knopf ignoriert');

  // pointercancel verwirft den Touch
  settle();
  P('pointerdown', 0, 0); P('pointermove', thr * 0.4, 0); P('pointercancel', thr * 0.4, 0);
  P('pointermove', thr * 2, 0); P('pointerup', thr * 2, 0);
  ok(g.run.targetLane === 1 && g.input.pointers === 0, 'Steuerung: pointercancel -> keine Aktion');

  // iOS: Scroll/Zoom-Gesten auf dem Spielfeld unterbunden
  try {
    const t = new F.win.Touch({ identifier: 3, target: cv, clientX: cx, clientY: cy });
    const tm = new F.win.TouchEvent('touchmove', { bubbles: true, cancelable: true, touches: [t], targetTouches: [t], changedTouches: [t] });
    cv.dispatchEvent(tm);
    ok(tm.defaultPrevented, 'iOS: touchmove im Lauf preventDefault');
    const ts = new F.win.TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t], targetTouches: [t], changedTouches: [t] });
    cv.dispatchEvent(ts);
    ok(ts.defaultPrevented, 'iOS: touchstart auf Canvas preventDefault (kein Doppeltipp-Zoom)');
  } catch (e) { info('TouchEvent nicht konstruierbar: ' + e.message); }
  const gs = new F.win.Event('gesturestart', { bubbles: true, cancelable: true });
  F.doc.dispatchEvent(gs);
  ok(gs.defaultPrevented, 'iOS: gesturestart (Pinch-Zoom) preventDefault');

  // Tastatur nutzt denselben Puffer
  settle();
  F.win.dispatchEvent(new F.win.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
  ok(g.run.jumping, 'Tastatur: Pfeil hoch springt');
  F.win.dispatchEvent(new F.win.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
  ok(g.run.targetLane === 0, 'Tastatur: Pfeil links in der Luft');
  ok(F.errs.length === 0, 'Steuerung: keine Konsolenfehler ' + F.errs.slice(0, 3).join(' | '));
  close(F);

  // iPad: Schwelle groesser, aber begrenzt
  const T = await open('index.html?nosave=1&autostart=1&seed=21', 820, 1180);
  if (T.g) {
    const t2 = T.g.input.threshold();
    ok(t2 >= thr && t2 <= 36, 'Steuerung: Schwelle iPad ' + t2.toFixed(1) + ' px (≥ iPhone, ≤ 36)');
  }
  close(T);
}

// ---------- Lebenszyklus: Hintergrund, Drehen, Loop ----------
function setHidden(F, hidden) {
  if (hidden) {
    Object.defineProperty(F.doc, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(F.doc, 'visibilityState', { configurable: true, get: () => 'hidden' });
  } else { delete F.doc.hidden; delete F.doc.visibilityState; }
  F.doc.dispatchEvent(new F.win.Event('visibilitychange'));
}
async function testLifecycle() {
  const key = tkey('life');
  localStorage.removeItem(key);
  const F = await open('index.html?autostart=1&seed=4&key=' + key);
  const { g } = F;
  ok(!!g && g.mode === 'run', 'Lebenszyklus: Lauf aktiv');
  if (!g) return;
  g.run.invuln = 99;
  ok(g.loop.frameCap() === 0, 'Loop: im Lauf volle Bildrate');
  setHidden(F, true);
  ok(g.mode === 'pause', 'Hintergrund: visibilitychange -> Pause');
  ok(!g.loop.wanted(), 'Loop: im Hintergrund kein rAF gewünscht');
  setHidden(F, false);
  ok(g.mode === 'pause', 'Hintergrund: nach Rückkehr weiter pausiert (bis "Weiter")');
  ok(!g.loop.wanted(), 'Loop: in Pause angehalten (Akku)');
  const d0 = g.run.distance;
  step(F, 0.5);
  ok(Math.abs(g.run.distance - d0) < 1e-6, 'Pause: keine Simulation');
  g.resume();
  ok(g.mode === 'count', 'Weiter: Countdown läuft');
  step(F, 0.3);
  setHidden(F, true);
  ok(g.mode === 'pause' && !F.$('countScr').classList.contains('on'), 'Hintergrund im Countdown -> zurück in Pause');
  setHidden(F, false);
  g.resume();
  const back = gameUntil(F, () => g.mode === 'run', 4);
  ok(back && g.run.distance - d0 < g.run.speed * 0.06, 'Countdown: erst nach 3-2-1 wieder im Lauf, ohne Strecke zu verlieren');
  // blur / pagehide / Drehen
  F.win.dispatchEvent(new F.win.Event('blur'));
  ok(g.mode === 'pause', 'Fokusverlust (blur) -> Pause');
  g.resume(); gameUntil(F, () => g.mode === 'run', 4);
  localStorage.removeItem(key);
  F.win.dispatchEvent(new F.win.Event('pagehide'));
  ok(g.mode === 'pause' && !!localStorage.getItem(key), 'pagehide -> Pause + gespeichert');
  g.resume(); gameUntil(F, () => g.mode === 'run', 4);
  F.win.dispatchEvent(new F.win.Event('orientationchange'));
  ok(g.mode === 'pause', 'Drehen (orientationchange) im Lauf -> Pause');
  g.resume(); gameUntil(F, () => g.mode === 'run', 4);
  // dt-Begrenzung + Teilschritte
  g.run.obstacles.length = 0;
  const d1 = g.run.distance;
  g.tick(5);
  ok(g.run.distance - d1 < g.run.speed * 0.12, 'Loop: großer Zeitsprung wird begrenzt (' + (g.run.distance - d1).toFixed(2) + ' m)');
  const d2 = g.run.distance;
  g.tick(0.1);
  ok(g.run.distance - d2 > g.run.speed * 0.09, 'Loop: 100-ms-Frame wird voll simuliert (Teilschritte)');
  // Hit-Stop beim Absturz
  g.run.invuln = 0;
  g.run.power.schild = 0;
  g.run.obstacles.push({ type: 'block', variant: 'totem', lane: 1, z: g.run.distance + 0.6, hit: false, dead: false });
  g.run.targetLane = 1; g.run.lane = 1;
  gameUntil(F, () => g.run.dead, 2, 0.02);
  ok(g.run.dead && g.hitStop > 0, 'Juice: Hit-Stop nach Absturz (' + g.hitStop.toFixed(3) + ' s)');
  ok(gameUntil(F, () => g.mode === 'over', 3), 'Absturz: Game Over trotz Hit-Stop');
  ok(g.loop.frameCap() > 0, 'Loop: Game Over mit reduzierter Bildrate');
  g.quit();
  ok(g.loop.frameCap() > 0 && g.loop.wanted(), 'Loop: Menü animiert mit reduzierter Bildrate');
  ok(F.errs.length === 0, 'Lebenszyklus: keine Konsolenfehler ' + F.errs.slice(0, 3).join(' | '));
  close(F);
  localStorage.removeItem(key);
}

// ---------- Audio: Unlock, SFX, Münz-Tonleiter, Ambience, Stumm ----------
async function testAudio() {
  const key = tkey('audio');
  localStorage.removeItem(key);
  const F = await open('index.html?key=' + key);
  const { g } = F;
  ok(!!g, 'Audio: Spiel gestartet');
  if (!g) return;
  const a = g.audio;
  ok(a.state === 'none', 'Audio: kein AudioContext vor der ersten Geste');
  const cv = F.$('scene');
  let threw = null;
  try {
    pointer(F, cv, 'pointerdown', 50, 50); pointer(F, cv, 'pointerup', 50, 50);
    try { cv.dispatchEvent(new F.win.TouchEvent('touchend', { bubbles: true })); } catch { /* ohne TouchEvent */ }
    cv.dispatchEvent(new F.win.MouseEvent('click', { bubbles: true }));
    a.unlock(); a.unlock();
  } catch (e) { threw = e; }
  ok(!threw, 'Audio: Unlock-Pfad (pointerup/touchend/click) wirft nicht ' + (threw ? threw.message : ''));
  ok(['running', 'suspended', 'interrupted'].includes(a.state), 'Audio: Kontext angelegt (' + a.state + ')');
  a.force = true; // Klangerzeugung auch ohne echten Nutzer-Gestus durchlaufen
  threw = null;
  try {
    for (const n of ['click', 'jump', 'slide', 'drop', 'land', 'bounce', 'crash', 'shield', 'power', 'buy', 'bad', 'revive', 'count', 'go']) a[n]();
    a.swish(-1); a.land(true);
  } catch (e) { threw = e; }
  ok(!threw && a.errors === 0, 'Audio: alle SFX synthetisierbar ' + (threw ? threw.message : 'Fehler ' + a.errors));
  // Tiere: Absturz je Variante in Normal und Brutal, Anflug-Warnung, Tier-Rufe
  threw = null;
  try {
    for (const v of ['log', 'croc', 'gate', 'plane', 'eagle', 'totem', 'rhino', null]) { a.crash(v, false); a.crash(v, true); }
    a.approach('plane', -0.45); a.approach('eagle', 0.45); a.approach('gate');
    for (const v of ['croc', 'rhino', 'eagle', 'plane', 'totem', 'log']) a.animal(v, 0.05);
  } catch (e) { threw = e; }
  ok(!threw && a.errors === 0, 'Audio: Tier-Klänge (Absturz Normal/Brutal je Variante, Anflug, Rufe) synthetisierbar ' + (threw ? threw.message : 'Fehler ' + a.errors));
  for (let i = 0; i < 5; i++) a.coin();
  ok(a.coinStep === 4, 'Audio: Münz-Ton steigt bei schneller Folge (Stufe ' + a.coinStep + ')');
  await sleep(500);
  a.coin();
  ok(a.coinStep === 0, 'Audio: Münz-Tonleiter beginnt nach Pause von vorn');
  step(F, 0.2);
  ok(a.ambienceOn && a.ambLevel > 0, 'Audio: Dschungel-Ambience im Menü');
  g.toggleSound();
  step(F, 0.2);
  ok(g.profile.sound === false && !a.ambienceOn && a.ambLevel === 0, 'Audio: Stumm stoppt Ambience');
  threw = null;
  try { a.coin(); a.crash(); a.crash('croc', true); a.approach('plane'); } catch (e) { threw = e; }
  ok(!threw, 'Audio: SFX im Stumm-Modus still und fehlerfrei');
  setHidden(F, true); setHidden(F, false);
  ok(F.errs.length === 0, 'Audio: keine Konsolenfehler ' + F.errs.slice(0, 3).join(' | '));
  close(F);
  const F2 = await open('index.html?key=' + key);
  ok(F2.g && F2.g.profile.sound === false, 'Audio: Stumm bleibt nach Neustart gespeichert');
  close(F2);
  localStorage.removeItem(key);
}

// ---------- Tiere + Modus Normal/Brutal ----------
// Brutal-Titel je Tier (Normal: immer "Autsch!"); Tipp/Hinweis nennt das Hindernis
const BRUTAL_TITLE = { croc: 'Gefressen!', plane: 'Erwischt!', eagle: 'Weggeschleppt!', rhino: 'Aufgespießt!', totem: 'Verschlungen!' };
const NAME_RE = { log: /Baumst[aä]mm/, croc: /Krokodil/, gate: /Tor/, plane: /Flugzeug/, eagle: /Adler/, totem: /Totem/, rhino: /Nash[oö]rn/ };
// Menü-Schalter "Modus: Normal | Brutal" (hud.js): zwei Knöpfe (data-brutal="0|1", data-mode oder Text) oder ein Umschalter
function modeCtl(F) {
  const find = root => {
    if (!root) return null;
    const els = [...root.querySelectorAll('button, [role="button"], [role="radio"], [role="switch"], input[type="checkbox"]')];
    const label = el => norm([el.textContent, el.getAttribute('aria-label'), el.title].filter(Boolean).join(' '));
    const is = (el, on) => el.dataset.brutal === (on ? '1' : '0') || el.dataset.brutal === String(on) || el.dataset.mode === (on ? 'brutal' : 'normal') || (on ? /^brutal$/i : /^normal$/i).test(label(el));
    const normal = els.find(el => is(el, false)), brutal = els.find(el => is(el, true));
    if (normal && brutal) return { normal, brutal, set: on => (on ? brutal : normal).click() };
    const toggle = els.find(el => 'brutal' in el.dataset || /brutal/i.test(label(el) + ' ' + el.id));
    return toggle ? { toggle, set: on => { if (!!F.g.profile.brutal !== on) toggle.click(); } } : null;
  };
  return find(F.$('menuScr')) || find(F.doc.body);
}
const pressed = el => !!el && (el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-checked') === 'true' || el.checked === true || /(^|\s)(on|sel|selected|active|cur|current)(\s|$)/.test(el.className));
async function testBrutal() {
  const key = MY + '_brutal';
  localStorage.removeItem(key);
  const saved = () => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
  // a) Menü-Schalter: Standard Normal, Brutal wählen, gespeichert, nach Neustart aktiv, zurück auf Normal
  let F = await open('index.html?seed=7&key=' + key);
  let g = F.g;
  ok(!!g && g.profile.brutal === false && g.brutal === false, 'Modus: Standard ist Normal (profile.brutal false)');
  if (!g) return;
  let view = null;
  const spyView = G => { const up = G.world.update; G.world.update = (dt, v) => { view = v; return up.call(G.world, dt, v); }; };
  spyView(g);
  let mc = modeCtl(F);
  ok(!!mc, 'Modus: Menü-Schalter Normal/Brutal vorhanden' + (mc ? (mc.toggle ? ' (Umschalter)' : ' (2 Knöpfe)') : ' – fehlt (hud.js)'));
  if (mc && mc.normal) ok(pressed(mc.normal) && !pressed(mc.brutal), 'Modus: Normal ist im Menü markiert');
  if (mc) mc.set(true);
  else g.setBrutal(true); // ohne Schalter wenigstens die Verdrahtung in main.js prüfen
  await flush(); step(F, 0.05);
  ok(g.profile.brutal === true && g.brutal === true, 'Modus: ' + (mc ? 'Klick auf Brutal' : 'setBrutal(true)') + ' setzt profile.brutal und __game.brutal');
  ok(!!view && view.brutal === true, 'Modus: Welt bekommt view.brutal = true');
  ok(saved() && saved().brutal === true, 'Modus: Brutal gespeichert');
  mc = modeCtl(F);
  if (mc && mc.brutal) ok(pressed(mc.brutal) && !pressed(mc.normal), 'Modus: Brutal ist im Menü markiert');
  ok(F.errs.length === 0, 'Modus: keine Konsolenfehler ' + F.errs.slice(0, 3).join(' | '));
  close(F);
  F = await open('index.html?seed=7&key=' + key);
  g = F.g;
  if (g) {
    ok(g.profile.brutal === true && g.brutal === true, 'Modus: Brutal bleibt nach Neustart (gleicher ?key)');
    mc = modeCtl(F);
    if (mc && mc.brutal) ok(pressed(mc.brutal), 'Modus: Menü zeigt nach Neustart Brutal');
    view = null; spyView(g);
    if (mc) { mc.set(false); await flush(); }
    else g.setBrutal(false);
    step(F, 0.05);
    ok(g.profile.brutal === false && g.brutal === false && !!view && view.brutal === false && saved() && saved().brutal === false, 'Modus: zurück auf Normal (Profil, Welt, gespeichert)');
  }
  close(F);
  localStorage.removeItem(key);
  F = await open('index.html?nosave=1&brutal=1');
  ok(!!F.g && F.g.brutal === true, 'Modus: ?brutal=1 erzwingt Brutal (Test/Screenshot)');
  close(F);

  // b) Absturz je Tier: Titel, Tipp, Blut-Overlay nur in Brutal, Dauer der Absturz-Sequenz
  F = await open('index.html?nosave=1&autostart=1&seed=5&coins=1000');
  g = F.g;
  ok(!!g && g.mode === 'run', 'Tiere: Lauf aktiv');
  if (!g) return;
  let st = null, splats = 0;
  const show = g.hud.showGameOver;
  g.hud.showGameOver = s => { st = s; return show(s); };
  const bs = g.hud.bloodSplat;
  ok(typeof bs === 'function', 'Blut: hud.bloodSplat() vorhanden (hud.js)');
  g.hud.bloodSplat = (...a) => { splats++; return typeof bs === 'function' ? bs.apply(g.hud, a) : undefined; };
  view = null; spyView(g);
  const title = () => norm(F.$('overTitle').textContent);
  const tip = () => { const t = F.$('overTip'); return t && visible(t) ? norm(t.textContent) : ''; };
  for (const brutal of [false, true]) {
    g.setBrutal(brutal);
    const M = brutal ? 'Brutal' : 'Normal', want = brutal ? 1.9 : 0.85;
    for (const [type, v] of [['low', 'croc'], ['high', 'plane'], ['high', 'eagle'], ['block', 'rhino'], ['block', 'totem'], ['low', 'log'], ['high', 'gate']]) {
      st = null; splats = 0;
      const crashed = crashInto(F, type, v);
      ok(crashed && !!st && st.crashKind === type && st.crashVariant === v && st.brutal === brutal, `${M} ${v}: Absturz, showGameOver bekommt crashKind/crashVariant/brutal (${st && [st.crashKind, st.crashVariant, st.brutal].join('/')})`);
      const tt = (brutal && BRUTAL_TITLE[v]) || 'Autsch!';
      ok(title() === tt, `${M} ${v}: Titel "${tt}" (${title()})`);
      ok(NAME_RE[v].test(tip()), `${M} ${v}: Tipp nennt das Hindernis (${tip()})`);
      ok(brutal ? splats === 1 : splats === 0, `${M} ${v}: Blut-Overlay ${brutal ? 'einmal' : 'nie'} (${splats}× bloodSplat)`);
      ok(Math.abs(F.deathSec - want) < 0.1 && !!view && view.brutal === brutal && view.deadT >= want - 0.05, `${M} ${v}: Absturz-Sequenz ~${want} s bis Game Over (${F.deathSec.toFixed(2)} s, view.deadT ${view && view.deadT.toFixed(2)})`);
      await clickBtn(F, '#retryBtn');
    }
  }
  // Blut-Overlay passt zum ersten 3D-Treffer: Totem schnappt erst bei ~0.6 s zu
  {
    const r = g.run, fx = F.$('bloodFx');
    r.obstacles.length = 0; r.pickups.length = 0;
    r.obstacles.push({ type: 'block', variant: 'totem', lane: r.targetLane, z: r.distance + 3, hit: false, dead: false });
    gameUntil(F, () => r.dead, 2, 0.02);
    step(F, 0.35, 0.02);
    ok(r.crashVariant === 'totem' && !fx.childElementCount, 'Totem: kein Blut vor dem Zuschnappen');
    step(F, 0.35, 0.02);
    ok(fx.classList.contains('on') && fx.querySelector('.spl'), 'Totem: Spritzer beim Zuschnappen');
    gameUntil(F, () => g.mode === 'over', 2);
    ok(!fx.childElementCount && !fx.classList.contains('on'), 'Game Over entfernt den Effekt');
    await clickBtn(F, '#retryBtn');
  }
  // Während der (langen) Absturz-Sequenz: Pause-Knopf ohne Wirkung; Hintergrund schließt sofort ab und bucht den Lauf
  {
    const r = g.run;
    r.invuln = 99; r.obstacles.length = 0;
    gameUntil(F, () => !r.jumping && r.slide <= 0 && r.lane === r.targetLane, 3, 0.02);
    r.obstacles.length = 0; r.pickups.length = 0; r.invuln = 0; r.power.schild = 0;
    r.obstacles.push({ type: 'low', variant: 'croc', lane: r.targetLane, z: r.distance + 3, hit: false, dead: false });
    gameUntil(F, () => r.dead, 3, 0.02);
    step(F, 0.4, 0.02);
    await clickBtn(F, '#pauseBtn');
    ok(r.dead && g.mode === 'run' && !F.$('pauseScr').classList.contains('on'), 'Absturz-Sequenz: Pause-Knopf ohne Wirkung');
    r.coins += 25;
    const due = r.coins - (r.banked || 0), c0 = g.profile.coins;
    setHidden(F, true);
    ok(g.mode === 'over' && g.profile.coins === c0 + due, `Absturz-Sequenz: Hintergrund -> sofort Game Over, Lauf gebucht (+${g.profile.coins - c0} von ${due})`);
    setHidden(F, false);
    finishCss(F);
    await clickBtn(F, '#retryBtn');
  }
  // Revive löscht die Variante; nach Brutal-Absturz weiter wie gewohnt
  ok(crashInto(F, 'high', 'eagle') && g.run.crashVariant === 'eagle', 'Tiere: Absturz am Adler (Brutal)');
  await clickBtn(F, '#reviveBtn');
  ok(g.mode === 'run' && !g.run.dead && g.run.crashVariant == null, 'Tiere: Revive löscht crashVariant');
  g.setBrutal(false);
  // c) Anflug-Warnung: Flugzeug/Adler ~25 m voraus je einmal, klassisches Tor still
  const cueAt = (variant, lane) => {
    const r = g.run;
    r.invuln = 99; r.obstacles.length = 0;
    const o = { type: 'high', variant, lane, z: r.distance + 40, hit: false, dead: false };
    r.obstacles.push(o);
    const c0 = g.approachCues.length;
    let dAt = null;
    gameUntil(F, () => { if (dAt == null && g.approachCues.length > c0) dAt = o.z - g.run.distance; return g.run.distance > o.z + 1; }, 6, 0.02);
    return { dAt, n: g.approachCues.length - c0, last: g.approachCues.slice(-1)[0] };
  };
  step(F, 0.6);
  let c = cueAt('plane', 0);
  ok(c.n === 1 && c.last === 'plane' && c.dAt <= 25.01 && c.dAt > 20, `Anflug: Flugzeug ~25 m voraus genau einmal angekündigt (${c.n}×, ${c.dAt != null ? c.dAt.toFixed(1) : '-'} m)`);
  step(F, 0.6);
  c = cueAt('eagle', 2);
  ok(c.n === 1 && c.last === 'eagle', `Anflug: Adler-Schrei genau einmal (${c.n}× ${c.last})`);
  step(F, 0.6);
  c = cueAt('gate', 1);
  ok(c.n === 0, `Anflug: Tor ohne Warnung (${c.n}×)`);
  // Schild zerbricht ein Tier: Effekt bekommt Art + Variante
  let fxArgs = null;
  const fx = g.world.fx;
  g.world.fx = (...a) => { if (a[0] === 'shield') fxArgs = a; return fx.apply(g.world, a); };
  const r = g.run;
  r.invuln = 99; r.obstacles.length = 0;
  gameUntil(F, () => !r.jumping && r.slide <= 0 && r.lane === r.targetLane, 3, 0.02);
  r.obstacles.length = 0; r.invuln = 0; r.power.schild = 5;
  r.obstacles.push({ type: 'low', variant: 'croc', lane: r.targetLane, z: r.distance + 3, hit: false, dead: false });
  gameUntil(F, () => !!fxArgs, 2, 0.02);
  ok(!!fxArgs && fxArgs[4] === 'low' && fxArgs[5] === 'croc' && !r.dead, `Schild: Bruch-Effekt bekommt Art + Variante (${fxArgs ? fxArgs.slice(4).join('/') : 'kein fx'})`);
  ok(F.errs.length === 0, 'Tiere: keine Konsolenfehler ' + F.errs.slice(0, 3).join(' | '));
  close(F);

  // d) Erste-Lauf-Hinweise nennen das Tier
  F = await open('index.html?nosave=1&autostart=1&seed=11');
  g = F.g;
  if (g) {
    ok(hintFor(F, 'low', 'croc') && NAME_RE.croc.test(F.hintText) && /Hoch wischen/i.test(F.hintText), `Hinweis: Krokodil – hoch wischen (${F.hintText})`);
    ok(hintFor(F, 'high', 'plane') && NAME_RE.plane.test(F.hintText) && /Runter wischen/i.test(F.hintText), `Hinweis: Flugzeug – runter wischen (${F.hintText})`);
    ok(hintFor(F, 'high', 'eagle') && NAME_RE.eagle.test(F.hintText), `Hinweis: Adler (${F.hintText})`);
    ok(hintFor(F, 'block', 'rhino') && NAME_RE.rhino.test(F.hintText) && /Seite/i.test(F.hintText), `Hinweis: Nashorn – zur Seite wischen (${F.hintText})`);
    ok(hintFor(F, 'low') && NAME_RE.log.test(F.hintText), `Hinweis: Baumstamm bleibt (${F.hintText})`);
    ok(F.errs.length === 0, 'Hinweise Tiere: keine Konsolenfehler ' + F.errs.slice(0, 3).join(' | '));
  }
  close(F);
}

// ---------- Ablauf ----------
const ONLY = new URLSearchParams(location.search).get('only');
const tests = [
  ['Start', testStart], ['Lauf', testRun], ['Tutorial', testTutorial], ['GameOver', testOver], ['GameOver-Tipps', testOverTips], ['Bank', testBank], ['BankHintergrund', testBankHidden], ['Shop', testShop],
  ['Speichern', testSave], ['Kaputt', testCorrupt],
  ['Layout 390×844', () => testLayout(390, 844)], ['Layout 844×390', () => testLayout(844, 390)],
  ['Layout 375×667', () => testLayout(375, 667)], ['Layout 667×375', () => testLayout(667, 375)],
  ['Layout 820×1180', () => testLayout(820, 1180)], ['Layout 1180×820', () => testLayout(1180, 820)],
  ['Welten', testWorlds], ['Steuerung', testControls], ['Lebenszyklus', testLifecycle], ['Audio', testAudio], ['Tiere/Brutal', testBrutal]
].filter(t => !ONLY || t[0].toLowerCase().includes(ONLY.toLowerCase()));
for (const [n, t] of tests) {
  section = n; render();
  try { await t(); } catch (e) { failed++; out.push(`FAIL ${n} wirft: ${e && e.stack || e}`); render(); }
  for (const F of frames) close(F);
  frames.length = 0;
}
section = 'Abschluss';
cleanMine();
ok(!Object.keys(localStorage).some(k => k.startsWith(MY)), 'Testschlüssel gelöscht');
let changed = [];
for (let n = 0; n < localStorage.length; n++) { const k = localStorage.key(n); if (isReal(k) && !(k in realSnap)) changed.push(k); }
for (const k of Object.keys(realSnap)) if (localStorage.getItem(k) !== realSnap[k]) changed.push(k);
for (const k of changed) { if (k in realSnap) localStorage.setItem(k, realSnap[k]); else localStorage.removeItem(k); }
const same = Object.keys(realSnap).every(k => localStorage.getItem(k) === realSnap[k]);
ok(!changed.length && same, 'echter Spielstand unverändert (' + Object.keys(realSnap).join(', ') + ')' + (changed.length ? ' – wiederhergestellt: ' + changed.join(',') : ''));
for (const e of performance.getEntriesByType('resource')) { const u = new URL(e.name); if (/^https?:$/.test(u.protocol) && u.origin !== location.origin) external.push(e.name); }
ok(!external.length, 'keine externen Requests ' + external.slice(0, 3).join(' '));
ok(!errors.length, 'keine Konsolenfehler ' + errors.slice(0, 5).join(' | '));
const res = `RESULT: ${passed} passed, ${failed} failed`;
out.push(res);
log.textContent = out.join('\n');
status.textContent = res;
document.title = res;
