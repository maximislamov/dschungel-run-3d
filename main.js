// Dschungel Run 3D - Bootstrap, Spiel-Loop, Input, Sound, Speichern.
import * as L from './logic.js';
import { createWorld } from './world.js';
import { createHud } from './hud.js';

// ---------- URL-Parameter ----------
const Q = new URLSearchParams(location.search);
const NO_SAVE = Q.get('nosave') === '1';
const SAVE_NAME = Q.get('key') || L.SAVE_KEY;
const TEST_SEED = Q.has('seed') ? (parseInt(Q.get('seed'), 10) >>> 0) : null;
const TEST_COINS = Q.has('coins') ? Math.max(0, parseInt(Q.get('coins'), 10) || 0) : null;
const AUTOSTART = Q.get('autostart') === '1';
const WORLD_PARAM = Q.get('world') || '';
const SHOP_PARAM = Q.get('shop') === '1';
const OVER_PARAM = Q.get('over') === '1';
const BRUTAL_PARAM = Q.has('brutal') ? Q.get('brutal') === '1' : null; // Test/Screenshot: Modus erzwingen (1 = Brutal, 0 = Normal)

// ---------- Profil & Speichern ----------
function loadProfile() {
  if (NO_SAVE) return L.createProfile();
  let raw = null;
  try { raw = localStorage.getItem(SAVE_NAME); } catch { /* privat-Modus */ }
  if (!raw) return L.createProfile();
  const p = L.deserialize(raw);
  if (p) return p;
  // Defekt: Backup anlegen und frisch starten
  try { localStorage.setItem(SAVE_NAME + '_backup', raw); } catch { /* ignorieren */ }
  console.warn('[jungle-run] Speicherdaten defekt -> Backup unter ' + SAVE_NAME + '_backup');
  return L.createProfile();
}
function saveProfile() {
  if (NO_SAVE) return;
  try { localStorage.setItem(SAVE_NAME, L.serialize(profile)); } catch { /* voll/privat */ }
}
const profile = loadProfile();
if (TEST_COINS != null) profile.coins = TEST_COINS;
if (WORLD_PARAM && L.worldById(WORLD_PARAM)) {
  if (L.worldOwned(profile, WORLD_PARAM)) L.selectWorld(profile, WORLD_PARAM);
  else if (profile.coins >= L.worldCost(WORLD_PARAM)) { L.buyWorld(profile, WORLD_PARAM); L.selectWorld(profile, WORLD_PARAM); }
}
if (BRUTAL_PARAM != null) profile.brutal = BRUTAL_PARAM;

// ---------- Sound (WebAudio, synthetisiert) ----------
// iOS: AudioContext erst in einer Geste erzeugen/fortsetzen (pointerup/touchend/click).
// Nach Hintergrund/Anruf ist er "suspended"/"interrupted" -> bei der naechsten Geste erneut resume().
const sfx = (() => {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null, master = null, bus = null, ambBus = null, noiseBuf = null, silentDone = false;
  let amb = null, ambLevel = -1, birdT = 2.5, coinStep = 0, lastCoinT = -1e9, lastCoinSound = -1e9;
  const api = { force: false, errors: 0 };
  // Ambience je Welt: Rauschbett (Blaetter/Wind), Insekten (Bandpass + LFO), Vogel-Intervall [s]
  const AMB = {
    dschungel: { bed: 0.05, bedF: 650, ins: 0.018, insF: 5200, lfo: 9, bird: [1.6, 4.5] },
    abend: { bed: 0.04, bedF: 480, ins: 0.04, insF: 4300, lfo: 23, bird: [5, 11] },
    tempel: { bed: 0.065, bedF: 380, ins: 0.01, insF: 3600, lfo: 5, bird: [3, 7] }
  };
  function create() {
    if (ctx) return true;
    if (!AC) return false;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch { try { ctx = new AC(); } catch { ctx = null; return false; } }
    // iOS 17+: mit Musik anderer Apps mischen statt sie zu unterbrechen
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { /* egal */ }
    try {
      master = ctx.createGain();
      master.gain.value = profile.sound ? 1 : 0;
      let out = master;
      try {
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -12; comp.knee.value = 10; comp.ratio.value = 4;
        comp.attack.value = 0.003; comp.release.value = 0.15;
        master.connect(comp); out = comp;
      } catch { /* ohne Kompressor */ }
      out.connect(ctx.destination);
      bus = ctx.createGain(); bus.gain.value = 0.42; bus.connect(master);
      ambBus = ctx.createGain(); ambBus.gain.value = 0; ambBus.connect(master);
      const len = Math.floor(ctx.sampleRate * 1.5);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate); // einmal erzeugt, fuer alle Rausch-SFX
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch { api.errors++; ctx = null; return false; }
    return true;
  }
  const running = () => !!ctx && (ctx.state === 'running' || api.force);
  // Nur bei laufendem Kontext planen -> keine aufgestauten Sounds nach dem Fortsetzen
  const live = () => profile.sound && running();
  function unlock() {
    if (!create()) return;
    try {
      if (ctx.state !== 'running' && ctx.state !== 'closed' && !document.hidden) {
        const p = ctx.resume();
        if (p && p.catch) p.catch(() => {});
      }
      if (!silentDone) { // klassischer iOS-Unlock: stillen 1-Sample-Puffer in der Geste starten
        silentDone = true;
        const s = ctx.createBufferSource();
        s.buffer = ctx.createBuffer(1, 1, 22050);
        s.connect(ctx.destination); s.start(0);
      }
    } catch { api.errors++; }
  }
  function suspend() {
    if (!ctx || ctx.state !== 'running') return;
    try { const p = ctx.suspend(); if (p && p.catch) p.catch(() => {}); } catch { /* egal */ }
  }
  function resumeQuiet() { // ohne Geste (Tab wieder sichtbar) - darf scheitern, dann naechste Geste
    if (!ctx || ctx.state === 'running' || ctx.state === 'closed' || !profile.sound) return;
    try { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch { /* egal */ }
  }
  function panNode(pan, dest) {
    if (!pan || !ctx.createStereoPanner) return dest;
    const p = ctx.createStereoPanner(); p.pan.value = pan; p.connect(dest); return p;
  }
  function tone(f0, f1, dur, type = 'sine', vol = 0.3, delay = 0, o2 = {}) {
    if (!live()) return;
    try {
      const t = ctx.currentTime + delay + 0.005;
      const a = o2.attack || 0.006;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur);
      o.connect(g); g.connect(panNode(o2.pan, o2.bus || bus));
      o.start(t); o.stop(t + a + dur + 0.03);
    } catch { api.errors++; }
  }
  function noise(dur, vol = 0.3, delay = 0, o2 = {}) {
    if (!live()) return;
    try {
      const t = ctx.currentTime + delay + 0.005;
      const a = o2.attack || 0.004;
      const src = ctx.createBufferSource(); src.buffer = noiseBuf;
      const f = ctx.createBiquadFilter(); f.type = o2.filter || 'lowpass';
      f.frequency.setValueAtTime(o2.f0 || 900, t);
      if (o2.f1) f.frequency.exponentialRampToValueAtTime(o2.f1, t + dur);
      f.Q.value = o2.q || 0.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur);
      src.connect(f); f.connect(g); g.connect(panNode(o2.pan, o2.bus || bus));
      src.start(t, Math.random() * 1.2, dur + a + 0.05);
    } catch { api.errors++; }
  }
  // Muenzen: Pentatonik aufwaerts, solange schnell hintereinander gesammelt wird
  const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28];
  function coin() {
    const now = performance.now();
    coinStep = now - lastCoinT < 420 ? Math.min(PENTA.length - 1, coinStep + 1) : 0;
    lastCoinT = now;
    if (now - lastCoinSound < 32) return; // Magnet: nicht zehn Stimmen gleichzeitig
    lastCoinSound = now;
    const f = 1046.5 * Math.pow(2, PENTA[coinStep] / 12);
    tone(f, f, 0.12, 'sine', 0.26);
    tone(f * 1.5, f * 1.5, 0.14, 'triangle', 0.12, 0.04);
  }
  // ---------- Ambience: 2 Loop-Quellen + 1 LFO, Voegel aus dem Game-Loop geplant ----------
  function ambStart() {
    if (amb || !ctx || !noiseBuf) return;
    try {
      const w = AMB[profile.world] || AMB.dschungel;
      const bed = ctx.createBufferSource(); bed.buffer = noiseBuf; bed.loop = true;
      const bf = ctx.createBiquadFilter(); bf.type = 'lowpass'; bf.frequency.value = w.bedF; bf.Q.value = 0.3;
      const bg = ctx.createGain(); bg.gain.value = w.bed;
      bed.connect(bf); bf.connect(bg); bg.connect(ambBus);
      const ins = ctx.createBufferSource(); ins.buffer = noiseBuf; ins.loop = true;
      const inf = ctx.createBiquadFilter(); inf.type = 'bandpass'; inf.frequency.value = w.insF; inf.Q.value = 9;
      const ig = ctx.createGain(); ig.gain.value = w.ins;
      const lfo = ctx.createOscillator(); lfo.frequency.value = w.lfo;
      const lg = ctx.createGain(); lg.gain.value = w.ins * 0.9;
      lfo.connect(lg); lg.connect(ig.gain);
      ins.connect(inf); inf.connect(ig); ig.connect(ambBus);
      bed.start(); ins.start(0, 0.7); lfo.start();
      amb = { world: profile.world, nodes: [bed, ins, lfo], w };
    } catch { api.errors++; amb = null; }
  }
  function ambStop() {
    if (!amb) return;
    for (const n of amb.nodes) { try { n.stop(); } catch { /* schon gestoppt */ } }
    amb = null;
  }
  function chirp(w) {
    const pan = (Math.random() * 2 - 1) * 0.8;
    const base = 1900 + Math.random() * 1600;
    const n = 2 + Math.floor(Math.random() * 3);
    const o2 = { pan, bus: ambBus, attack: 0.01 };
    for (let i = 0; i < n; i++) {
      const up = Math.random() < 0.6;
      tone(base * (up ? 0.85 : 1.2), base * (up ? 1.25 : 0.8), 0.05 + Math.random() * 0.05, 'sine', 0.05, i * 0.11, o2);
    }
    if (w === AMB.tempel && Math.random() < 0.5) tone(1400, 620, 0.06, 'sine', 0.05, 0.5, o2); // Tropfen
  }
  // pro Frame: Pegel je Modus (Pause/Game Over gedaempft), Voegel planen
  function ambience(dt, m) {
    if (!ctx) return;
    const want = !profile.sound || document.hidden ? 0 : (m === 'run' || m === 'menu' || m === 'count') ? 1 : 0.35;
    if (want > 0 && running()) ambStart();
    if (amb && amb.world !== profile.world) { ambStop(); if (want > 0 && running()) ambStart(); }
    if (want !== ambLevel && ambBus) {
      ambLevel = want;
      try { ambBus.gain.setTargetAtTime(want * 0.9, ctx.currentTime, 0.4); } catch { /* egal */ }
    }
    if (amb && want > 0 && running()) {
      birdT -= dt;
      if (birdT <= 0) {
        const [a, b] = amb.w.bird;
        birdT = a + Math.random() * (b - a);
        chirp(amb.w);
      }
    }
  }
  // ---------- Tiere: Absturz (Normal/Brutal) und Anflug-Warnung ----------
  // Bausteine (d = Verzoegerung in s, k = Lautstaerke-Faktor)
  function snap(d, k = 1) { // Kiefer klappt zu
    noise(0.045, 0.4 * k, d, { filter: 'bandpass', f0: 2400, f1: 1100, q: 1.3, attack: 0.002 });
    tone(210, 70, 0.07, 'square', 0.18 * k, d);
  }
  function hiss(d, dur = 0.3, k = 1) { noise(dur, 0.13 * k, d, { filter: 'highpass', f0: 3600, attack: 0.05 }); } // Fauchen
  function snort(d, k = 1) { // Schnauben (zweimal)
    noise(0.12, 0.26 * k, d, { filter: 'bandpass', f0: 760, f1: 380, q: 2.4, attack: 0.01 });
    noise(0.2, 0.22 * k, d + 0.15, { filter: 'bandpass', f0: 880, f1: 300, q: 2.4, attack: 0.01 });
  }
  function stomp(d, k = 1) { tone(78, 40, 0.13, 'sine', 0.42 * k, d); noise(0.06, 0.1 * k, d, { f0: 400 }); } // Stampfen
  function screech(d, k = 1) { // Adlerschrei "kiii-eeer"
    tone(2000, 2900, 0.07, 'sawtooth', 0.05 * k, d, { attack: 0.01 });
    tone(2900, 1700, 0.42, 'sawtooth', 0.055 * k, d + 0.07);
    tone(3300, 1950, 0.38, 'triangle', 0.09 * k, d + 0.075);
    noise(0.36, 0.05 * k, d + 0.05, { filter: 'bandpass', f0: 3100, f1: 2000, q: 4 });
  }
  function flap(d, k = 1) { noise(0.14, 0.16 * k, d, { filter: 'bandpass', f0: 700, f1: 260, q: 1.2, attack: 0.04 }); } // Fluegelschlag
  function engine(d, k = 1) { // Motor-Whoosh, Tonhoehe faellt (Doppler)
    tone(170, 75, 0.6, 'sawtooth', 0.09 * k, d, { attack: 0.03 });
    tone(340, 150, 0.55, 'square', 0.035 * k, d, { attack: 0.03 });
    noise(0.22, 0.2 * k, d, { filter: 'bandpass', f0: 600, f1: 2400, q: 1, attack: 0.12 });
    noise(0.4, 0.18 * k, d + 0.24, { filter: 'bandpass', f0: 2400, f1: 500, q: 1 });
  }
  function grind(d, k = 1) { // Stein mahlt
    tone(56, 44, 0.5, 'square', 0.05 * k, d, { attack: 0.08 });
    for (let i = 0; i < 6; i++) noise(0.07, 0.16 * k, d + i * 0.075, { filter: 'bandpass', f0: 500 + Math.random() * 600, q: 3 });
  }
  function thud(d, k = 1) { tone(120, 45, 0.18, 'sine', 0.5 * k, d); noise(0.12, 0.2 * k, d, { f0: 600, f1: 150 }); } // Aufschlag
  function impact(vol = 0.55) { // Aufprall (bisheriger Crash-Klang)
    noise(0.5, vol, 0, { f0: 1800, f1: 180 });
    tone(160, 40, 0.42, 'sine', 0.55);
    tone(95, 45, 0.3, 'sawtooth', 0.12, 0.01);
  }
  function chomp(d, k = 1) { // knackiger Biss: Schlag + Knirschen
    tone(230, 65, 0.09, 'square', 0.2 * k, d);
    for (let i = 0; i < 4; i++) noise(0.035, 0.3 * k, d + 0.015 + i * 0.033, { filter: 'bandpass', f0: 1700 + Math.random() * 1700, q: 1.6, attack: 0.002 });
  }
  function splat(d, k = 1) { // nasses Klatschen
    noise(0.3, 0.38 * k, d, { filter: 'lowpass', f0: 2600, f1: 240, q: 2.2, attack: 0.003 });
    tone(330, 70, 0.17, 'sine', 0.28 * k, d + 0.01);
    noise(0.16, 0.1 * k, d + 0.1, { filter: 'bandpass', f0: 950, f1: 420, q: 5 });
  }
  // Normal: kurze Tier-Reaktion (Zeiten wie die Szenen in world.js: Krokodil schnappt bei ~0.15/0.41 s,
  // Nashorn wirft den Kopf und schnaubt bei ~0.4 s, Adler fliegt ueber dich hinweg, Totem bebt); Baumstamm/Tor ohne
  const ANIMAL = {
    croc(d) { snap(d + 0.1); hiss(d + 0.16); snap(d + 0.36, 0.7); },
    rhino(d) { stomp(d + 0.03); stomp(d + 0.19, 0.8); snort(d + 0.33); },
    eagle(d) { screech(d); flap(d + 0.12); flap(d + 0.3, 0.7); },
    plane(d) { engine(d); },
    totem(d) { grind(d); }
  };
  // Brutal: Angriff mit Biss/Knacken + nassem Klatschen + Tier-Ruf, im Takt der Szenen in world.js (view.deadT)
  const ATTACK = {
    croc() { // Maul auf (Fauchen), Zuschnappen ~0.25 s, Kauen, Todesrolle 0.8-1.45 s, letzter Happen ~1.6 s
      impact(0.3); hiss(0.02, 0.22, 1.2); chomp(0.23); splat(0.26); chomp(0.52, 0.55); splat(0.5, 0.4); splat(0.74, 0.35);
      for (let i = 0; i < 3; i++) { noise(0.16, 0.22, 0.85 + i * 0.2, { filter: 'bandpass', f0: 300, f1: 900, q: 1, attack: 0.05 }); tone(90, 50, 0.1, 'sine', 0.25, 0.95 + i * 0.2); }
      splat(1.55, 0.5); chomp(1.6, 0.8);
    },
    eagle() { // Krallen packen zu ~0.15 s, traegt dich davon: Fluegelschlaege werden leiser, ferner Schrei
      impact(0.3); screech(0.02); chomp(0.15, 0.5); splat(0.17);
      for (let i = 0; i < 5; i++) flap(0.3 + i * 0.37, 1 - i * 0.17);
      screech(0.95, 0.45);
    },
    plane() { // Propeller trifft (Hackgeraeusch), Motor, Aufschlag nach dem Salto ~0.96 s, Motor stottert (Rauch)
      impact(0.4); engine(0);
      for (let i = 0; i < 4; i++) noise(0.03, 0.3, i * 0.028, { filter: 'bandpass', f0: 1400, q: 1.5, attack: 0.002 });
      splat(0.03); thud(0.96); splat(0.97, 0.6);
      for (const t of [0.35, 0.5, 0.72, 0.95]) tone(70, 55, 0.05, 'square', 0.06, t);
    },
    rhino() { // Horn spiesst auf ~0.11 s, Aufschlag ~1.26 s, Schnauben + Stampfen
      impact(0.35); chomp(0.1, 0.8); splat(0.13); snort(0.78); thud(1.26); splat(1.27, 0.6); stomp(1.33); snort(1.53, 0.8);
    },
    totem() { // Maul geht auf (Mahlen), du fliegst hinein, Maul schlaegt zu ~0.6 s, Blut spritzt, Nachkauen
      grind(0); noise(0.42, 0.16, 0.12, { filter: 'bandpass', f0: 500, f1: 2200, q: 1.2, attack: 0.25 });
      chomp(0.58); thud(0.6, 1.1); splat(0.61); chomp(0.86, 0.5); splat(0.87, 0.35); chomp(1.08, 0.45); chomp(1.3, 0.4); splat(1.31, 0.3);
    }
  };
  // Absturz: Normal = Aufprall + kurze Tier-Reaktion (ohne Variante = wie bisher); Brutal = Angriff (Baumstamm/Tor: Aufprall + Blut)
  function crash(v, brutal) {
    if (brutal && ATTACK[v]) { ATTACK[v](); return; }
    impact();
    if (brutal) { splat(0.03); splat(0.36, 0.5); return; }
    if (ANIMAL[v]) ANIMAL[v](0.05);
  }
  // Anflug-Warnung (Flugzeug: Motor-Brummen, Adler: Schrei), leise, Panorama je Spur
  function approach(v, pan = 0) {
    if (v === 'plane') {
      tone(95, 135, 0.75, 'sawtooth', 0.07, 0, { pan, attack: 0.3 });
      tone(190, 270, 0.7, 'square', 0.025, 0, { pan, attack: 0.3 });
      noise(0.7, 0.12, 0, { filter: 'bandpass', f0: 420, f1: 1500, q: 1.1, attack: 0.35, pan });
    } else if (v === 'eagle') {
      tone(2300, 3000, 0.06, 'sawtooth', 0.03, 0, { pan, attack: 0.01 });
      tone(3000, 1900, 0.3, 'triangle', 0.06, 0.06, { pan });
      tone(2700, 1750, 0.3, 'sawtooth', 0.025, 0.065, { pan });
    }
  }
  function setMuted(muted) {
    if (!ctx) return;
    try { master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.03); } catch { /* egal */ }
    if (muted) ambStop();
  }
  // defineProperties statt Object.assign, damit die Getter live bleiben
  return Object.defineProperties(api, Object.getOwnPropertyDescriptors({
    unlock, suspend, resumeQuiet, setMuted, ambience,
    get state() { return ctx ? ctx.state : 'none'; },
    get coinStep() { return coinStep; },
    get ambienceOn() { return !!amb; },
    get ambLevel() { return ambLevel; },
    click() { tone(720, 560, 0.06, 'triangle', 0.3); },
    coin,
    jump() { tone(300, 720, 0.16, 'sine', 0.3); noise(0.12, 0.08, 0, { filter: 'bandpass', f0: 1200, f1: 3200, q: 1.2 }); },
    slide() { noise(0.24, 0.2, 0, { filter: 'bandpass', f0: 2000, f1: 450, q: 0.9 }); },
    drop() { tone(620, 170, 0.13, 'sine', 0.26); noise(0.1, 0.1, 0, { filter: 'bandpass', f0: 2600, f1: 700 }); },
    land(hard) { tone(150, 70, 0.08, 'sine', hard ? 0.34 : 0.2); noise(0.06, hard ? 0.16 : 0.08, 0, { f0: 500 }); },
    swish(dir) { noise(0.1, 0.09, 0, { filter: 'bandpass', f0: 900, f1: 2400, q: 1.4, pan: dir * 0.5 }); },
    bounce() { tone(230, 150, 0.12, 'square', 0.16); tone(120, 60, 0.1, 'sine', 0.3); },
    crash, // crash(variante, brutal); ohne Argumente = bisheriger Aufprall
    approach,
    animal(v, d = 0) { const a = ANIMAL[v]; if (a) a(d); },
    shield() { tone(520, 1040, 0.18, 'triangle', 0.32); tone(1040, 1560, 0.24, 'triangle', 0.24, 0.09); noise(0.2, 0.07, 0.02, { filter: 'highpass', f0: 5000 }); },
    power() { [523, 659, 784, 1046].forEach((f, i) => tone(f, f * 1.01, 0.13, 'triangle', 0.24, i * 0.065)); },
    buy() { tone(1318, 1318, 0.08, 'square', 0.12); tone(1760, 1760, 0.2, 'triangle', 0.24, 0.07); noise(0.16, 0.06, 0.07, { filter: 'highpass', f0: 6000 }); },
    bad() { tone(220, 130, 0.18, 'square', 0.14); },
    revive() { [392, 523, 659, 784].forEach((f, i) => tone(f, f * 1.02, 0.18, 'triangle', 0.24, i * 0.08)); },
    count() { tone(660, 660, 0.09, 'triangle', 0.28); },
    go() { tone(990, 990, 0.22, 'triangle', 0.3); tone(1320, 1320, 0.22, 'sine', 0.16, 0.02); }
  }));
})();

// ---------- Welt & HUD ----------
const canvas = document.getElementById('scene');
const world = createWorld(canvas);
let mode = 'menu';           // menu | run | pause | over | count
let run = null;
let deadT = 0;
let totalT = 0;
let hitStop = 0;             // Sekunden "Einfrieren" nach Treffer (Juice)
let previewAngle = 0.6;
const shopPreview = { active: false };
// Absturz-Sequenz bis zum Game-Over-Screen: Normal = umfallen (wie bisher), Brutal = Tier-Angriff mit Blut
// (world.js spielt sie ueber view.deadT ab)
const DEATH_T = 0.85, DEATH_T_BRUTAL = 1.9;
const deathTime = () => (profile.brutal ? DEATH_T_BRUTAL : DEATH_T);
const IMPACT_AT = { croc: 0.26, eagle: 0.17, rhino: 0.12, totem: 0.6 }; // Sekunden bis zum ersten Treffer in world.js
// Hindernis-Variante (Tier oder Klassiker); fehlt obstacleVariant in logic.js -> Klassiker je Typ
const CLASSIC = { low: 'log', high: 'gate', block: 'totem' };
function variantOf(o) {
  if (!o) return null;
  if (typeof L.obstacleVariant === 'function') { try { return L.obstacleVariant(run, o) || CLASSIC[o.type] || null; } catch { /* Fallback */ } }
  return o.variant || CLASSIC[o.type] || null;
}

const hud = createHud({
  L,
  getProfile: () => profile,
  getRun: () => run,
  getMode: () => mode,
  onShopOpen: () => { shopPreview.active = true; wake(); },
  onShopClose: () => { shopPreview.active = false; hud.previewSkin = null; wake(); },
  onCoinsChanged: () => {},
  actions: {
    play,
    pause,
    resume,
    quit,
    retry,
    revive,
    tutorialDone,
    toggleSound,
    setBrutal,
    menuWorld,
    previewSkin: id => { hud.previewSkin = id; wake(); },
    equipSkin: id => {
      if (L.equipSkin(profile, id)) { sfx.buy(); saveProfile(); hud.refreshMenu(); }
    },
    buySkin: id => {
      const r = L.buySkin(profile, id);
      if (r === 'ok') { sfx.buy(); hud.toast('Skin gekauft!'); saveProfile(); }
      else if (r === 'poor') { sfx.bad(); hud.toast('Nicht genug Münzen!'); }
      hud.renderShop();
    },
    buyUpgrade: id => {
      if (L.buyUpgrade(profile, id)) { sfx.buy(); hud.toast('Upgrade gekauft!'); saveProfile(); hud.renderShop(); }
      else { sfx.bad(); hud.toast('Nicht genug Münzen!'); }
    },
    buyWorld: id => {
      const r = L.buyWorld(profile, id);
      if (r === 'ok') { sfx.buy(); hud.toast('Welt freigeschaltet!'); saveProfile(); hud.renderShop(); hud.refreshMenu(); }
      else if (r === 'poor') { sfx.bad(); hud.toast('Nicht genug Münzen!'); }
      else hud.renderShop();
    },
    selectWorld: id => {
      if (L.selectWorld(profile, id)) { sfx.click(); saveProfile(); hud.refreshMenu(); }
      hud.renderShop();
    }
  }
});

// ---------- Spielsteuerung ----------
function setMode(m) {
  mode = m;
  hud.setMode(m); // hud.js kennt 'count' (Lauf-HUD gedimmt)
  if (m !== 'run') clearBuffer();
  wake();
}
function startRun() {
  run = L.createRun(profile, { seed: TEST_SEED != null ? TEST_SEED : undefined });
  deadT = 0;
  hitStop = 0;
  resetPointers();
  setMode('run');
  hud.setCountdown(null);
  previewAngle += 0.4;
  if (OVER_PARAM) {
    // Screenshot-Hilfe: BLOCK direkt voraus -> kurzer Crash
    run.obstacles.push({ type: 'block', lane: 1, z: 12, hit: false, dead: false });
  }
}
// ---------- Tutorial + erster Lauf: ein Weg fuer alle ----------
// Jeder Laufstart (LOS!, Leertaste/Enter, Nochmal, ?autostart=1/?over=1) geht ueber beginRun().
// Ist das Tutorial noch offen (erster echter Lauf des Profils) oder das Overlay sichtbar, laeuft
// er ueber finishTutorial() -> tutorialDone(): markiert das Tutorial genau einmal, schaltet die
// Hindernis-Hinweise ein (hud.startHints()) und startet den Lauf.
// (?autostart=1/?over=1 ueberspringen nur das Overlay, nicht die Hinweise.)
let tutOpen = false;         // Tutorial-Overlay sichtbar (nur main.js oeffnet/schliesst es)
let tutMarks = 0;            // Anzahl "Tutorial erledigt"-Markierungen (Test: genau 1)
function showTutorial(on) {
  tutOpen = !!on;
  hud.showTutorial(tutOpen);
}
function play() {
  if (mode !== 'menu' || tutOpen) return; // Doppeltipp/Taste+Klick: nur ein Start; offenes Tutorial -> dessen Knopf
  sfx.unlock();
  sfx.click();
  if (!profile.tutorialDone) { showTutorial(true); return; } // erst die Wisch-Anleitung
  beginRun();
}
function beginRun() {
  if (profile.tutorialDone && !tutOpen) { startRun(); return; }
  finishTutorial();
}
function finishTutorial() {
  tutorialDone();
}
function tutorialDone() {
  // Ziel von #tutBtn. Doppeltipp oder Taste + Klick: nach dem ersten Aufruf ohne Wirkung.
  const first = !profile.tutorialDone;
  if (!first && !tutOpen) return;
  if (first) {
    profile.tutorialDone = true;
    tutMarks++;
    saveProfile();
  }
  showTutorial(false);
  sfx.click();
  hud.startHints();
  startRun();
}
function pause() {
  if (mode !== 'run' && mode !== 'count') return;
  if (mode === 'run' && run && run.dead) return; // Absturz-Sequenz: kein Pause-Menue ("Weiter" waere sinnlos)
  const wasRun = mode === 'run';
  setMode('pause');
  hud.setCountdown(null);
  resetPointers();
  if (wasRun) sfx.click();
}
const COUNT_STEP = 0.65;     // Sekunden je Countdown-Zahl
let countT = 0, countN = 4;
function resume() {
  if (mode !== 'pause') return;
  sfx.unlock();
  setMode('count');
  countT = 0; countN = 3;
  hud.setCountdown(3);
  sfx.count();
}
function quit() {
  if (run && !run.dead && mode !== 'menu') {
    L.bankRun(profile, run);
    saveProfile();
    hud.refreshMenu();
  }
  run = null;
  setMode('menu');
  hud.setCountdown(null);
  showTutorial(false);
  hud.refreshMenu();
  sfx.click();
}
function retry() { sfx.click(); beginRun(); }
function gameOver() {
  const b = L.bankRun(profile, run);
  saveProfile();
  hud.refreshMenu();
  const st = {
    distance: run.distance,
    coins: run.coins,
    highscore: profile.highscore,
    newHigh: b.newHigh,
    score: b.score,
    crashKind: run.crashKind || null, // 'low' | 'high' | 'block' | null -> Tipp im Game-Over-Screen
    crashVariant: run.crashVariant || null, // 'log' | 'croc' | 'gate' | 'plane' | 'eagle' | 'totem' | 'rhino' | null
    brutal: !!profile.brutal,         // Titel/Text je Modus (z. B. "Gefressen!" nur in Brutal)
    canRevive: L.canRevive(profile, run.revives),
    reviveCost: L.reviveCost(run.revives),
    reviveAffordable: profile.coins >= L.reviveCost(run.revives)
  };
  mode = 'over';
  clearBuffer();
  hud.showGameOver(st);
  wake();
}
function revive() {
  if (!run || mode !== 'over') return;
  if (L.reviveRun(profile, run) == null) { sfx.bad(); return; }
  deadT = 0;
  hitStop = 0;
  resetPointers();
  setMode('run');
  sfx.revive();
  hud.toast('Weiterlauf! 2 s Unverwundbarkeit');
  saveProfile();
}
function toggleSound() {
  profile.sound = !profile.sound;
  saveProfile();
  hud.refreshMenu();
  if (profile.sound) { sfx.unlock(); sfx.setMuted(false); sfx.click(); }
  else sfx.setMuted(true);
}
// Menue-Einstellung "Modus: Normal | Brutal" (profile.brutal, gespeichert). Tiere gibt es in beiden Modi;
// Brutal: Angriffe mit Blut (world.js liest view.brutal), Blut-Overlay (hud.bloodSplat), laengere Sequenz
function setBrutal(on) {
  profile.brutal = !!on;
  saveProfile();
  hud.refreshMenu();
  sfx.click();
  wake();
}
function menuWorld(id) {
  const w = L.worldById(id);
  if (!w) return;
  if (L.worldOwned(profile, id)) {
    if (L.selectWorld(profile, id)) { sfx.click(); saveProfile(); hud.refreshMenu(); }
  } else if (profile.coins >= w.cost) {
    if (L.buyWorld(profile, id) === 'ok') {
      L.selectWorld(profile, id);
      sfx.buy();
      hud.toast(w.name + ' freigeschaltet!');
      saveProfile();
      hud.refreshMenu();
    }
  } else {
    sfx.bad();
    hud.toast('Nicht genug Münzen – ' + Math.floor(w.cost).toLocaleString('de-DE') + ' nötig');
  }
  wake();
}

// ---------- Events aus der Simulation ----------
function handleEvents(events) {
  for (const e of events) {
    if (e.type === 'coin') {
      sfx.coin();
      world.fx('coin', L.laneToX(e.lane), 1.1, e.z);
    } else if (e.type === 'crash') {
      const brutal = !!profile.brutal;
      const v = e.variant || (run && run.crashVariant) || CLASSIC[e.kind] || null;
      hitStop = Math.max(hitStop, brutal ? 0.15 : 0.12);
      sfx.crash(v, brutal);
      world.fx('crash', L.laneToX(e.lane), 1.2, e.z);
      try { if (navigator.vibrate && navigator.userActivation && navigator.userActivation.hasBeenActive) navigator.vibrate(brutal ? [50, 40, 90] : 40); } catch { /* egal */ }
    } else if (e.type === 'shield') {
      hitStop = Math.max(hitStop, 0.08);
      sfx.shield();
      world.fx('shield', L.laneToX(e.lane), 1.2, e.z, e.kind, e.variant || CLASSIC[e.kind]);
      hud.toast('Schild hat dich gerettet!');
    } else if (e.type === 'jump') {
      sfx.jump(); // vorgemerkter Sprung beim Aufsetzen
    } else if (e.type === 'bounce') {
      hitStop = Math.max(hitStop, 0.045);
      sfx.bounce();
    } else if (e.type === 'power') {
      sfx.power();
      world.fx('power', L.laneToX(run ? run.lane : 1), 1.4, run ? run.distance : 0);
      const names = { magnet: 'Magnet', schild: 'Schild', double: 'Doppelte Münzen' };
      hud.toast(names[e.power] + ' aktiv!');
    }
  }
}

// ---------- Aktionen + Eingabepuffer ----------
// Sprung kurz vor der Landung: logic.js merkt ihn vor (runAction -> 'queued', run.jumpBuf,
// Event {type:'jump', buffered:true} beim Aufsetzen). Fehlt das in logic.js (aeltere Version),
// puffert main.js selbst BUFFER_S lang. Spurwechsel waehrend eines laufenden Wechsels nimmt
// logic.js direkt an (Ziel-Spur +-1), Rutschen in der Luft = schneller Sturz.
const LOGIC_BUFFER = typeof L.JUMP_BUFFER === 'number';
const BUFFER_S = LOGIC_BUFFER ? L.JUMP_BUFFER : 0.15;
let buffered = null;         // { action, left } (nur Fallback ohne Logik-Puffer)
function clearBuffer() { buffered = null; }
const canSteer = () => mode === 'run' && !!run && !run.dead;
function feedback(action, r) {
  if (r === 'jump') sfx.jump();
  else if (r === 'slide') sfx.slide();
  else if (r === 'drop') sfx.drop();
  else if (r === 'move') sfx.swish(action === 'left' ? -1 : 1);
  else if (r === 'bounce') { sfx.bounce(); hitStop = Math.max(hitStop, 0.045); }
}
function doAction(action) {
  if (!canSteer()) return 'deny';
  const r = L.runAction(run, action);
  feedback(action, r);
  if (!LOGIC_BUFFER && r === 'none' && action === 'jump' && run.jumping) buffered = { action, left: BUFFER_S };
  else if (action === 'duck' || (action === buffered?.action && r !== 'none')) buffered = null;
  return r;
}
function runBuffer(h) {
  if (!buffered || !canSteer()) { buffered = null; return; }
  const b = buffered;
  if (b.action === 'jump' && !run.jumping) {
    buffered = null;
    feedback('jump', L.runAction(run, 'jump'));
    return;
  }
  b.left -= h;
  if (b.left <= 0) buffered = null;
}
function bufferedAction() {
  if (run && !run.dead && run.jumpBuf > 0) return 'jump';
  return buffered ? buffered.action : null;
}

// ---------- Input: Wischen ----------
// - Ausloesen schon in pointermove, sobald die Schwelle (oder ein schneller Flick) erreicht ist
// - Schwelle in CSS-px relativ zur kurzen Bildschirmseite (iPhone ~22 px, iPad ~30 px);
//   CSS-px sind bereits DPR-unabhaengig
// - dominante Achse mit Toleranz: horizontal bis 40 Grad, knappe Diagonalen warten kurz
// - EIN Touch = EINE Aktion: nach dem Ausloesen werden alle weiteren Bewegungen desselben
//   Fingers ignoriert, bis er abgehoben wird; Aktionen kombinieren = Finger abheben und neu wischen
// - jeder Pointer separat (Multi-Touch): ein zweiter Finger ist ein neuer Touch mit eigener Aktion;
//   gleiche Aktion zweier Finger <80 ms = einmal
// - Start auf Knopf/Overlay wird ignoriert; pointercancel verwirft den Pointer
const pointers = new Map();
const NO_SWIPE_SEL = 'button, a, input, select, textarea, label, [role="button"], [data-noswipe]';
const FLICK_SPEED = 0.45;    // px/ms
const FLICK_FRAC = 0.55;     // Flick braucht mind. 55 % der Schwelle
const AMBIG_LO = 0.7, AMBIG_HI = 1.0, H_RATIO = 0.84; // ay/ax: < 0.84 -> horizontal (40 Grad)
let lastGlobal = { action: null, t: -1e9, id: null };
function swipeThreshold() {
  const vv = window.visualViewport;
  const w = (vv && vv.width) || window.innerWidth || 390;
  const h = (vv && vv.height) || window.innerHeight || 844;
  return Math.max(20, Math.min(34, 14 + Math.min(w, h) * 0.02));
}
function swipeAllowedFrom(t) {
  if (!t || !t.closest) return true;
  if (t.closest(NO_SWIPE_SEL)) return false;
  const scr = t.closest('.screen');
  return !(scr && scr.classList.contains('on') && !scr.classList.contains('count'));
}
function resetPointers() { pointers.clear(); }
function classify(dx, dy, final) {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (ax < 1e-6 && ay < 1e-6) return null;
  const r = ay / Math.max(1e-6, ax);
  if (!final && r > AMBIG_LO && r < AMBIG_HI) return null; // knapp diagonal: weiter beobachten
  if (r < H_RATIO) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'jump' : 'duck';
}
function speedOf(p, now) {
  // Geschwindigkeit ueber die letzten ~70 ms
  let base = p.samples[0];
  for (const s of p.samples) { if (now - s.t <= 70) { base = s; break; } }
  if (base === p.samples[p.samples.length - 1] && p.samples.length > 1) base = p.samples[p.samples.length - 2];
  return Math.hypot(p.x - base.x, p.y - base.y) / Math.max(8, now - base.t);
}
function trySwipe(p, now, final) {
  if (p.count > 0) return; // ein Touch = eine Aktion; der Rest des Wischs zaehlt nicht
  const thr = swipeThreshold();
  const dx = p.x - p.ax, dy = p.y - p.ay;
  const dist = Math.hypot(dx, dy);
  if (dist < thr * FLICK_FRAC * 0.9) return;
  const dir = classify(dx, dy, final || dist >= thr * 1.6);
  if (!dir) return;
  const need = final ? thr * 0.7 : thr;
  const flick = !final && dist >= thr * FLICK_FRAC && speedOf(p, now) >= FLICK_SPEED;
  if (dist < need && !flick) return;
  p.count++;
  // zwei Finger, gleiche Aktion, fast gleichzeitig -> nur einmal
  if (lastGlobal.action === dir && lastGlobal.id !== p.id && now - lastGlobal.t < 80) return;
  lastGlobal = { action: dir, t: now, id: p.id };
  doAction(dir);
}
function onDown(e) {
  wake();
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (pointers.size >= 3) return;
  if (!pointers.size) lastGlobal.action = null; // Abheben beendet die Multi-Touch-Gruppe
  const now = performance.now();
  const ignore = !swipeAllowedFrom(e.target);
  pointers.set(e.pointerId, {
    id: e.pointerId, type: e.pointerType, ignore,
    x: e.clientX, y: e.clientY, ax: e.clientX, ay: e.clientY,
    samples: [{ x: e.clientX, y: e.clientY, t: now }], count: 0
  });
}
function onMove(e) {
  const p = pointers.get(e.pointerId);
  if (!p || p.ignore) return;
  if (p.type === 'mouse' && !(e.buttons & 1)) { pointers.delete(e.pointerId); return; }
  if (p.count) return;
  const now = performance.now();
  p.x = e.clientX; p.y = e.clientY;
  p.samples.push({ x: p.x, y: p.y, t: now });
  while (p.samples.length > 2 && now - p.samples[1].t > 70) p.samples.shift();
  if (p.samples.length > 12) p.samples.shift();
  if (!canSteer()) { p.ax = p.x; p.ay = p.y; return; } // z. B. Countdown: Finger liegt, kein Altwischen
  trySwipe(p, now, false);
}
function onUp(e) {
  const p = pointers.get(e.pointerId);
  pointers.delete(e.pointerId);
  sfx.unlock(); // iOS: pointerup/touchend zaehlen als Nutzergeste
  if (!p || p.ignore || !canSteer()) return;
  if (e.clientX != null) { p.x = e.clientX; p.y = e.clientY; }
  trySwipe(p, performance.now(), true); // kurzer Wisch, der vor der Schwelle endet
}
function onCancel(e) { pointers.delete(e.pointerId); }
window.addEventListener('pointerdown', onDown, { passive: true });
window.addEventListener('pointermove', onMove, { passive: true });
window.addEventListener('pointerup', onUp, { passive: true });
window.addEventListener('pointercancel', onCancel, { passive: true });

// ---------- iOS: kein Scrollen/Zoomen/Lupe/Kontextmenue ----------
function scrollableAncestor(t) {
  for (let el = t; el && el.nodeType === 1 && el !== document.body; el = el.parentElement) {
    const oy = getComputedStyle(el).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1) return el;
  }
  return null;
}
document.addEventListener('touchstart', e => {
  // Auf dem Spielfeld: Doppeltipp-Zoom, Lupe, Text-Auswahl unterbinden (Knoepfe bleiben klickbar)
  if (e.target === canvas && e.cancelable) e.preventDefault();
}, { passive: false });
document.addEventListener('touchmove', e => {
  if (!e.cancelable) return;
  if (mode === 'run' || mode === 'count' || e.touches.length > 1 || !scrollableAncestor(e.target)) e.preventDefault();
}, { passive: false });
document.addEventListener('touchend', () => sfx.unlock(), { passive: true });
for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, e => e.preventDefault(), { passive: false });
document.addEventListener('dblclick', e => e.preventDefault(), { passive: false });
document.addEventListener('contextmenu', e => { if (!e.target.closest || !e.target.closest('input, textarea')) e.preventDefault(); });
// nur echte Klicks: Skript-Klicks (el.click() aus Code) sind keine Geste und wuerden den iOS-Unlock verbrauchen
window.addEventListener('click', e => { if (e.isTrusted) sfx.unlock(); }, { passive: true, capture: true });

// ---------- Tastatur ----------
window.addEventListener('keydown', e => {
  if (e.repeat) return;
  sfx.unlock();
  wake();
  const k = e.key;
  if (k === 'Escape' || k === 'p' || k === 'P') {
    if (hud.getMode() === 'shop') return; // hud.js schliesst den Shop selbst
    if (mode === 'run') pause();
    else if (mode === 'pause') resume();
    else if (mode === 'over') quit();
    return;
  }
  if (hud.getMode() === 'shop') return;
  const onBtn = e.target && e.target.closest && e.target.closest('button');
  if (mode === 'run' && run && !run.dead) {
    let action = null;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') action = 'left';
    else if (k === 'ArrowRight' || k === 'd' || k === 'D') action = 'right';
    else if (k === 'ArrowUp' || k === 'w' || k === 'W' || k === ' ') action = 'jump';
    else if (k === 'ArrowDown' || k === 's' || k === 'S') action = 'duck';
    if (action) {
      e.preventDefault();
      if (onBtn) e.target.blur();
      doAction(action);
    }
  } else if (k === ' ' || k === 'Enter') {
    // Tutorial offen: Taste wirkt wie "Los geht's!" (gleicher Weg inkl. Hinweise), egal wo der Fokus liegt;
    // preventDefault verhindert den zusaetzlichen nativen Klick auf einen fokussierten Knopf
    if (tutOpen) { e.preventDefault(); beginRun(); }
    else if (!onBtn && mode === 'menu') { e.preventDefault(); play(); }
  }
});

// ---------- Auto-Pause, Hintergrund, Drehen ----------
function autoPause() {
  if (mode === 'run' || mode === 'count') pause();
  resetPointers();
}
function onHidden() {
  autoPause();
  if (mode === 'run' && run && run.dead) gameOver(); // Absturz-Sequenz im Hintergrund: sofort abschliessen (bucht Lauf + Highscore)
  else if (run && !run.dead) L.bankCoins(profile, run); // iOS killt Hintergrund-Tabs: Rundenmünzen sichern
  saveProfile();
  sfx.suspend();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) onHidden();
  else { sfx.resumeQuiet(); last = 0; wake(); }
});
window.addEventListener('blur', autoPause);
window.addEventListener('pagehide', onHidden);
document.addEventListener('freeze', onHidden);
window.addEventListener('pageshow', () => { sfx.resumeQuiet(); last = 0; wake(); });
window.addEventListener('beforeunload', saveProfile);
function relayout() {
  try { world.resize(); } catch { /* world nicht bereit */ }
  wake();
}
let orient = window.innerWidth > window.innerHeight;
function onOrientation() {
  resetPointers();
  for (const ms of [0, 120, 350, 700]) setTimeout(relayout, ms); // iOS meldet Masse verzoegert
  const now = window.innerWidth > window.innerHeight;
  if (mode === 'run' || mode === 'count') pause(); // nach dem Drehen erst per Weiter (3-2-1)
  orient = now;
}
window.addEventListener('orientationchange', onOrientation);
if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', onOrientation);
window.addEventListener('resize', () => {
  const now = window.innerWidth > window.innerHeight;
  if (now !== orient) onOrientation(); else relayout();
});
if (window.visualViewport) window.visualViewport.addEventListener('resize', relayout);

// ---------- Game-Loop ----------
const MAX_DT = 0.1;          // groessere Luecken (Ruckler) -> Zeitlupe statt Teleport
const SUB_DT = 1 / 60;       // Simulation in Teilschritten <= 1/60 s
function simulate(dt) {
  const n = Math.max(1, Math.ceil(dt / SUB_DT - 1e-6));
  const h = dt / n;
  for (let i = 0; i < n && mode === 'run' && run; i++) {
    if (run.dead) {
      const impact = IMPACT_AT[run.crashVariant] || 0;
      if (profile.brutal && deadT <= impact && deadT + h > impact) hud.bloodSplat();
      deadT += h;
      run.shake = Math.max(0, run.shake - h); // Kamera beruhigt sich nach dem Absturz
      if (deadT > deathTime()) { gameOver(); break; }
      continue;
    }
    const jumpingBefore = run.jumping;
    const fastFall = run.fastFall;
    const events = L.stepRun(run, h);
    handleEvents(events);
    if (run.dead) continue;
    if (jumpingBefore && !run.jumping) sfx.land(fastFall);
    runBuffer(h);
  }
}
// Anflug-Warnung: Flugzeug/Adler ~25 m voraus (jede Spur) -> je Hindernis genau ein Klang,
// mehrere Flieger kurz hintereinander (z. B. in einer Reihe) nur einmal
const APPROACH_M = 25;
const cued = new WeakSet();
const cueLog = [];           // Test: zuletzt angekuendigte Varianten
let lastCueT = -1e9;
function approachCues() {
  const px = run.distance;
  for (const o of run.obstacles) {
    if (o.type !== 'high' || o.dead || cued.has(o)) continue;
    const d = o.z - px;
    if (d <= 0 || d > APPROACH_M) continue;
    cued.add(o);
    const v = variantOf(o);
    if (v !== 'plane' && v !== 'eagle') continue;
    if (totalT - lastCueT < 0.45) continue;
    lastCueT = totalT;
    cueLog.push(v);
    if (cueLog.length > 40) cueLog.shift();
    sfx.approach(v, Math.max(-0.6, Math.min(0.6, L.laneToX(o.lane) / L.LANE_WIDTH * 0.45)));
  }
}
function tick(dt) {
  if (!(dt > 0)) dt = 1 / 60;
  if (dt > 0.5) dt = 1 / 60;  // nach langer Unterbrechung (Hintergrund) nicht nachholen
  if (dt > MAX_DT) dt = MAX_DT;
  totalT += dt;

  // Hit-Stop: Simulation + Welt kurz einfrieren, Countdown/Tod laufen in Echtzeit weiter
  let simDt = dt;
  if (hitStop > 0) {
    const f = Math.min(hitStop, dt);
    hitStop -= f;
    simDt = dt - f;
  }

  // Countdown nach Pause
  if (mode === 'count') {
    countT += dt;
    const n = 3 - Math.floor(countT / COUNT_STEP);
    if (n > 0) {
      if (n !== countN) { countN = n; hud.setCountdown(n); sfx.count(); }
    } else {
      hud.setCountdown(0);
      sfx.go();
      setMode('run');
    }
  }

  // Simulation
  if (mode === 'run' && run) {
    if (run.dead) simulate(dt); // Todes-Timer in Echtzeit
    else if (simDt > 0) simulate(simDt);
    if (mode === 'run' && run && !run.dead) approachCues();
  }

  hud.frame();
  sfx.ambience(dt, mode);

  // Shop-Vorschau: Kamera langsam kreisen lassen
  if (shopPreview.active) previewAngle += dt * 0.45;

  // 3D-Welt
  const view = {
    mode: mode === 'menu' ? 'menu' : (shopPreview.active ? 'preview' : 'run'),
    run,
    profile,
    skin: hud.previewSkin || profile.skin,
    time: totalT,
    deadT,
    brutal: !!profile.brutal,   // Modus Brutal: Tier-Angriffe mit Blut (Normal: nur umfallen)
    previewAngle
  };
  world.update(run && !run.dead && mode === 'run' ? simDt : dt, view);
}

// rAF nur so viel wie noetig: Lauf/Countdown volle Rate, Menue/Shop/Game Over ~30 fps,
// Pause: ein Frame, dann Stillstand (Akku). wake() startet den Loop wieder.
let rafId = 0, last = 0, accum = 0;
function loopWanted() {
  if (document.hidden) return false;
  if (shopPreview.active) return true;
  return mode !== 'pause';
}
function frameCap() {
  return (mode === 'run' || mode === 'count') ? 0 : 1 / 31;
}
function frame(now) {
  rafId = 0;
  let dt = last ? (now - last) / 1000 : 1 / 60;
  last = now;
  if (dt < 0) dt = 0;
  const cap = frameCap();
  if (cap) {
    accum += dt;
    if (accum < cap) { if (loopWanted()) schedule(); else last = 0; return; }
    dt = accum; accum = 0;
  } else accum = 0;
  tick(dt);
  if (loopWanted()) schedule();
  else last = 0;
}
function schedule() { if (!rafId) rafId = requestAnimationFrame(frame); }
function wake() { if (!rafId && !document.hidden) { last = 0; schedule(); } }

// ---------- Start ----------
hud.refreshMenu();
// Test-/Screenshot-Modus: direkt in den Lauf, ohne Overlay - aber ueber denselben Weg wie jeder
// Laufstart (frisches Profil: Tutorial genau einmal erledigt, Hinweise an)
if (AUTOSTART || OVER_PARAM) beginRun();
if (SHOP_PARAM) hud.openShop('menu');
schedule();

// ---------- Test-Schnittstelle ----------
window.__game = {
  L, profile, hud, world,
  get run() { return run; },
  get mode() { return mode; },
  get deadT() { return deadT; },
  get hitStop() { return hitStop; },
  get tutorialOpen() { return tutOpen; },
  get tutorialMarks() { return tutMarks; },
  get brutal() { return !!profile.brutal; },
  get approachCues() { return cueLog.slice(); },
  tick,
  startRun, beginRun, finishTutorial, play, pause, resume, quit, retry, revive, gameOver, tutorialDone, toggleSound, setBrutal, menuWorld,
  deathTime, variantOf,
  saveProfile,
  doAction,
  audio: sfx,
  input: {
    threshold: swipeThreshold,
    get buffered() { return bufferedAction(); },
    get pointers() { return pointers.size; },
    bufferTime: BUFFER_S
  },
  loop: {
    get running() { return !!rafId; },
    wanted: loopWanted,
    frameCap
  },
  setMode: m => { setMode(m); }
};
