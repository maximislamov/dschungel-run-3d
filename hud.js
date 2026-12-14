// Dschungel Run 3D - HUD & Menüs (DOM). Spiellogik in logic.js, 3D in world.js.
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const txt = (el, v) => { if (el && el._t !== v) { el._t = v; el.textContent = v; } };
const cls = (el, c, on) => { on = !!on; if (el && el.classList.contains(c) !== on) el.classList.toggle(c, on); };
const RM = (() => { try { return matchMedia('(prefers-reduced-motion: reduce)'); } catch { return { matches: false }; } })();
const anim = (el, frames, opts) => { if (el && el.animate && !RM.matches) { try { el.animate(frames, opts); } catch { /* alte Browser */ } } };

const COIN_SVG = '<svg class="ic coin" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="#e3a21a"/><circle cx="12" cy="11.2" r="9.2" fill="#ffd34e"/><circle cx="12" cy="11.2" r="6.4" fill="none" stroke="#e3a21a" stroke-width="1.6"/><path d="M10.6 8.2h2.6v6.4" fill="none" stroke="#b77a06" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const I = (d, extra = '') => `<svg viewBox="0 0 24 24" aria-hidden="true"${extra}>${d}</svg>`;
const ICONS = {
  play: I('<path d="M8 4.8v14.4c0 .8.9 1.3 1.6.9l11.3-7.2c.6-.4.6-1.3 0-1.7L9.6 3.9C8.9 3.5 8 4 8 4.8z" fill="currentColor"/>'),
  pause: I('<rect x="6" y="4.5" width="4.2" height="15" rx="1.6" fill="currentColor"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.6" fill="currentColor"/>'),
  shop: I('<path d="M4 9.5 5.5 4h13L20 9.5a2.7 2.7 0 0 1-5.3.6 2.7 2.7 0 0 1-5.4 0A2.7 2.7 0 0 1 4 9.5zM5.5 12.5V20h13v-7.5M10 20v-4.5h4V20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>'),
  home: I('<path d="M4 11.2 12 4l8 7.2V20h-5.4v-5.2H9.4V20H4z" fill="currentColor"/>'),
  retry: I('<path d="M4.6 8.2A8 8 0 1 1 4 14M4.4 3.6v4.8h4.8" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'),
  heart: I('<path d="M12 20.5C6 16 3 12.8 3 9.3 3 6.6 5.1 4.5 7.8 4.5c1.7 0 3.2.9 4.2 2.3 1-1.4 2.5-2.3 4.2-2.3 2.7 0 4.8 2.1 4.8 4.8 0 3.5-3 6.7-9 11.2z" fill="currentColor"/>'),
  lock: I('<rect x="5" y="10.5" width="14" height="10" rx="2.5" fill="currentColor"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" fill="none" stroke="currentColor" stroke-width="2.4"/>'),
  check: I('<path d="M5 12.5 10 17.5 19 7" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>'),
  sound: I('<path d="M3.5 9.3v5.4h3.8L12 19.2V4.8L7.3 9.3z" fill="currentColor"/><path d="M15.2 8.8a4.6 4.6 0 0 1 0 6.4M17.8 6.3a8.2 8.2 0 0 1 0 11.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'),
  mute: I('<path d="M3.5 9.3v5.4h3.8L12 19.2V4.8L7.3 9.3z" fill="currentColor"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'),
  up: I('<path d="M12 19V6M6 11.5 12 5.5l6 6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'),
  down: I('<path d="M12 5v13M6 12.5 12 18.5l6-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'),
  lr: I('<path d="M3.5 12h17M8 7.5 3.5 12 8 16.5M16 7.5l4.5 4.5-4.5 4.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'),
  back: I('<path d="M15 5 8 12l7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'),
  leaf: I('<path d="M4 20C4 10 10 4 20 4c0 10-6 16-16 16z" fill="currentColor"/><path d="M4 20 14 10" stroke="rgba(0,0,0,.25)" stroke-width="1.6" stroke-linecap="round"/>'),
  trophy: I('<path d="M7 4h10v4a5 5 0 0 1-10 0zM7 6H4.5a2.5 2.5 0 0 0 2.6 3.4M17 6h2.5a2.5 2.5 0 0 1-2.6 3.4M12 13v3.5M8.5 20h7l-.8-3.5H9.3z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>'),
  finger: I('<path d="M9.5 11.5V5a1.6 1.6 0 0 1 3.2 0v5.2l4.1.7c1.3.2 2.2 1.4 2 2.7l-.7 4.4a3.2 3.2 0 0 1-3.2 2.7h-3.6c-1 0-2-.5-2.6-1.3L5.6 15.4a1.5 1.5 0 0 1 2.2-2z" fill="#fff" stroke="#1d3d22" stroke-width="1.4" stroke-linejoin="round"/>'),
  drop: I('<path d="M12 2.6c-.4 0-.7.2-.9.6C9.3 6.5 5.4 11.2 5.4 15a6.6 6.6 0 0 0 13.2 0c0-3.8-3.9-8.5-5.7-11.8-.2-.4-.5-.6-.9-.6z" fill="currentColor"/><path d="M8.9 15.3a3.2 3.2 0 0 0 2.6 3.1" fill="none" stroke="rgba(255,255,255,.6)" stroke-width="1.7" stroke-linecap="round"/>')
};
// Hindernis-Varianten (Tiere). Namen/Arten kommen aus logic.js (VARIANT_NAMES, OBSTACLE_VARIANTS);
// diese Tabellen sind nur der Rueckfall fuer eine aeltere logic.js. Klassiker je Art: Baumstamm, Tor, Totem.
const CLASSIC = { low: 'log', high: 'gate', block: 'totem' };
const V_NAMES = { log: 'Baumstamm', croc: 'Krokodil', gate: 'Tor', plane: 'Flugzeug', eagle: 'Adler', totem: 'Totem', rhino: 'Nashorn' };
const V_TYPES = { low: ['log', 'croc'], high: ['gate', 'plane', 'eagle'], block: ['totem', 'rhino'] };
// Power-up-Symbole (eigene SVGs: auf allen Geräten gleich, keine Emoji-Abhängigkeit)
const PU_ICON = {
  magnet: I('<path d="M6 4.5v7a6 6 0 0 0 12 0v-7h-4v7a2 2 0 0 1-4 0v-7z" fill="#ff5a4e" stroke="#7a1c14" stroke-width="1.2" stroke-linejoin="round"/><path d="M6 4.5h4v3H6zM14 4.5h4v3h-4z" fill="#e8eef2" stroke="#7a1c14" stroke-width="1.2"/>'),
  schild: I('<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z" fill="#4d8ff0" stroke="#173a7a" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 6.2v11.6c-2.7-1-4.6-3.5-4.6-6.4V8z" fill="#9cc4ff"/>'),
  double: I('<circle cx="12" cy="12" r="9.5" fill="#ffd34e" stroke="#b77a06" stroke-width="1.4"/><text x="12" y="16.2" text-anchor="middle" font-size="11" font-weight="900" font-family="system-ui,sans-serif" fill="#7a3d00">2×</text>')
};
const PU_LABEL = { magnet: 'Magnet', schild: 'Schild', double: '2× Münzen' };
// Lange Namen weich trennen (schmale Welt-Kacheln)
const SOFT = { 'Abenddämmerung': 'Abend\u00addämmerung', 'Tempelruinen': 'Tempel\u00adruinen', 'Goldener Entdecker': 'Goldener Ent\u00addecker' };
const soft = s => SOFT[s] || s;

// Mini-Porträts der Skins (Farben wie in world.js)
const EYES = '<circle cx="17" cy="18.6" r="1.25" fill="#1d1d1d"/><circle cx="23" cy="18.6" r="1.25" fill="#1d1d1d"/>';
const SKIN_AV = {
  entdecker: { b: '#c9b184', h: '#e8b88a', pre: '', post: EYES + '<path d="M8.5 13.4h23l-3.2-2.4H11.7z" fill="#7a5c33"/><path d="M13.4 11.6c0-4.2 3-6.6 6.6-6.6s6.6 2.4 6.6 6.6z" fill="#8f6f42"/>' },
  affe: { b: '#8a5a2b', h: '#9a6a38', pre: '<circle cx="10.8" cy="17" r="3.8" fill="#7a4e24"/><circle cx="29.2" cy="17" r="3.8" fill="#7a4e24"/>', post: '<ellipse cx="20" cy="20.5" rx="5.6" ry="4.6" fill="#d8b48a"/>' + EYES },
  frosch: { b: '#4cae4c', h: '#55bd55', pre: '', post: '<circle cx="15" cy="11.5" r="3.8" fill="#55bd55"/><circle cx="25" cy="11.5" r="3.8" fill="#55bd55"/><circle cx="15" cy="11.2" r="2.4" fill="#fff"/><circle cx="25" cy="11.2" r="2.4" fill="#fff"/><circle cx="15.4" cy="11.4" r="1.2" fill="#111"/><circle cx="25.4" cy="11.4" r="1.2" fill="#111"/><path d="M16 21.5q4 2.4 8 0" fill="none" stroke="#2a6e2a" stroke-width="1.3" stroke-linecap="round"/>' },
  tiger: { b: '#e08a2e', h: '#e89a3e', pre: '<path d="M11 15l1.2-7 5 4.2zM29 15l-1.2-7-5 4.2z" fill="#d07a24"/>', post: EYES + '<path d="M20 9.8v3.2M16.2 10.8l.9 2.4M23.8 10.8l-.9 2.4M12 17.5h2.6M28 17.5h-2.6" stroke="#3a2410" stroke-width="1.4" stroke-linecap="round"/><ellipse cx="20" cy="21.6" rx="3.4" ry="2.2" fill="#f6dcb6"/>' },
  pirat: { b: '#b03030', h: '#e8b88a', pre: '', post: '<path d="M11.4 15.6c.4-4.6 4-7 8.6-7s8.2 2.4 8.6 7z" fill="#c0392b"/><circle cx="30" cy="14.8" r="1.8" fill="#c0392b"/><circle cx="17" cy="18.6" r="1.25" fill="#1d1d1d"/><path d="M21.2 16.4h3.8v3.4h-3.8z" fill="#111"/><path d="M12 17.2l16-1.2" stroke="#111" stroke-width=".9"/><path d="M14 22.5q6 5.6 12 0v2.6q-6 4-12 0z" fill="#4a3520"/>' },
  ninja: { b: '#2b2b33', h: '#2b2b33', pre: '', post: '<rect x="12.6" y="16.4" width="14.8" height="4.4" rx="2.2" fill="#e8b88a"/>' + EYES + '<path d="M11.6 13.8h16.8v2.2H11.6z" fill="#d0342c"/><path d="M28 14.6l4.6-2.2-1 3.6 3 .6-4.4 1.4z" fill="#d0342c"/>' },
  roboter: { b: '#8a94a0', h: '#b8c2cc', pre: '', post: '<rect x="11.6" y="10.5" width="16.8" height="15" rx="3.4" fill="#b8c2cc" stroke="#6c7682" stroke-width="1"/><rect x="13.6" y="15" width="12.8" height="4.4" rx="2.2" fill="#35c4ff"/><path d="M20 10.5V6.4" stroke="#6c7682" stroke-width="1.4"/><circle cx="20" cy="5.6" r="1.8" fill="#ff5a4e"/>', noHead: true },
  gold: { b: '#d4af37', h: '#e8c860', pre: '', post: EYES + '<path d="M12.6 12.6 13.4 6l3.6 3.4L20 4.8l3 4.6L26.6 6l.8 6.6z" fill="#ffd34e" stroke="#a67c1a" stroke-width="1" stroke-linejoin="round"/>' }
};
function avatar(id) {
  const v = SKIN_AV[id] || SKIN_AV.entdecker;
  return `<svg class="sk-av" viewBox="0 0 40 40" aria-hidden="true"><path d="M7 40c0-8.4 5.6-13.6 13-13.6S33 31.6 33 40z" fill="${v.b}"/>${v.pre}${v.noHead ? '' : `<circle cx="20" cy="18" r="8.6" fill="${v.h}"/>`}${v.post}</svg>`;
}

// Blutspritzer fuer bloodSplat() (Modus Brutal): SVG-Klecks mit Spritzarmen, Tropfen und nassem Glanz,
// jedes Mal etwas anders. Weich gerundet (Comic-Stil wie die Low-Poly-Welt), keine Koerperteile.
const f1 = v => v.toFixed(1);
function splatSVG(rnd) {
  const n = 30, TAU = Math.PI * 2, rs = [], p1 = rnd() * TAU, p2 = rnd() * TAU;
  const dot = (a, r, s) => `<circle cx="${f1(50 + Math.cos(a) * r)}" cy="${f1(50 + Math.sin(a) * r)}" r="${f1(s)}"/>`;
  // rundlicher Klecks mit weichem Rauschen ...
  for (let i = 0; i < n; i++) { const a = i / n * TAU; rs.push(24 + Math.sin(a * 3 + p1) * 2.6 + Math.sin(a * 5 + p2) * 1.6 + rnd() * 1.8); }
  // ... Spritzarme (einzelne Punkte weit nach aussen) mit abgerissenem Tropfen davor, dazu feine Spritzer
  let drops = '';
  for (let j = 0, k = 5 + (rnd() * 4 | 0); j < k; j++) {
    const i = rnd() * n | 0, len = 34 + rnd() * 14;
    rs[i] = Math.max(rs[i], len);
    if (rnd() < 0.8) drops += dot(i / n * TAU, len * 0.75 + 10 + rnd() * 7, 1.4 + rnd() * 2.4);
  }
  for (let j = 0, k = 3 + (rnd() * 4 | 0); j < k; j++) drops += dot(rnd() * TAU, 33 + rnd() * 14, 0.8 + rnd() * 1.6);
  const pts = rs.map((r, i) => [50 + Math.cos(i / n * TAU) * r, 50 + Math.sin(i / n * TAU) * r]);
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const m0 = mid(pts[n - 1], pts[0]);
  let d = `M${f1(m0[0])} ${f1(m0[1])}`;
  for (let i = 0; i < n; i++) { const p = pts[i], m = mid(p, pts[(i + 1) % n]); d += `Q${f1(p[0])} ${f1(p[1])} ${f1(m[0])} ${f1(m[1])}`; }
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><g fill="#6a0710"><path d="${d}"/>${drops}</g><path d="${d}" fill="#a5121c" transform="translate(9 7) scale(.8)"/><ellipse cx="40" cy="37" rx="7.5" ry="4.2" fill="#fff" opacity=".2" transform="rotate(-28 40 37)"/></svg>`;
}
// Platz in % des Bildschirms, Groesse in vmin: grosse Kleckse an Ecken und Raendern, kleine Tropfen verteilt,
// die Mitte (Figur und Angriff) bleibt weitgehend frei
const SPLATS = [[5, 7, 46], [95, 15, 34], [8, 90, 38], [93, 86, 50], [1, 50, 24], [99, 55, 22], [58, 3, 20]];
const DRIPS = [[6, 9], [12, 4], [94, 17], [57, 5]];
function splatsHTML(rnd) {
  const one = (x, y, s, c) => `<div class="${c}" style="left:${f1(x)}%;top:${f1(y)}%;width:${f1(s)}vmin;height:${f1(s)}vmin;--r:${rnd() * 360 | 0}deg;--d:${rnd() * 70 | 0}ms">${splatSVG(rnd)}</div>`;
  let h = '';
  for (const [x, y, s] of SPLATS) h += one(x + (rnd() - 0.5) * 6, y + (rnd() - 0.5) * 6, s * (0.85 + rnd() * 0.3), 'spl');
  for (let i = 0; i < 7; i++) h += one(16 + rnd() * 68, 12 + rnd() * 72, 3 + rnd() * 6, 'spl small');
  for (const [x, y] of DRIPS) h += `<i class="drip" style="left:${f1(x + (rnd() - 0.5) * 4)}%;top:${f1(y)}%;height:${f1(9 + rnd() * 14)}vmin;--d:${80 + rnd() * 160 | 0}ms"></i>`;
  return h;
}

export function createHud(G) {
  const { L } = G;
  const fmt = n => Math.floor(Number(n) || 0).toLocaleString('de-DE');
  const hud = $('hud');
  const root = document.documentElement;

  // ---------- Statik aufbauen ----------
  $('runHud').innerHTML = `
    <div class="hud-top">
      <div class="hud-tl">
        <div id="distBox" class="pill dist"><span id="dist" class="num">0</span><span class="unit">m</span></div>
        <div id="hudBest" class="hud-best" hidden></div>
      </div>
      <div class="hud-tr">
        <div class="coin-wrap">
          <div id="coinBox" class="pill coinbox">${COIN_SVG}<span id="coins" class="num">0</span></div>
          <div id="coinPop" class="coin-pop" aria-hidden="true"></div>
        </div>
        <button id="pauseBtn" class="round-btn" type="button" aria-label="Pause">${ICONS.pause}</button>
      </div>
    </div>
    <div id="hintBox" class="hint" aria-live="polite" hidden></div>
    <div id="powerRow" class="power-row"></div>`;

  $('menuScr').innerHTML = `
    <div class="menu-wrap">
      <header class="menu-top">
        <h1 class="game-title" aria-label="Dschungel Run 3D">
          <span class="t1">DSCHUNGEL</span>
          <span class="t2"><i class="lf l">${ICONS.leaf}</i><span>RUN 3D</span><i class="lf r">${ICONS.leaf}</i></span>
        </h1>
        <div class="menu-stats">
          <div class="stat-pill"><span class="lbl">${ICONS.trophy}Highscore</span><b id="mHigh" class="num">0</b></div>
          <div class="stat-pill coins"><span class="lbl">Münzen</span><b class="num">${COIN_SVG}<span id="mCoins">0</span></b></div>
        </div>
        <div id="modePick" class="mode-pick" role="group" aria-labelledby="modeLbl">
          <span id="modeLbl" class="mode-lbl">Modus</span>
          <div class="seg">
            <button id="modeNormal" class="seg-btn" data-brutal="0" type="button" aria-pressed="true" title="Normal: ohne Blut – ein Treffer wirft dich nur um"><b>Normal</b><small>ohne Blut</small></button>
            <button id="modeBrutal" class="seg-btn red" data-brutal="1" type="button" aria-pressed="false" title="Brutal: mit Blut – Tiere und Totems fressen dich"><b>${ICONS.drop}Brutal</b><small>mit Blut</small></button>
          </div>
        </div>
      </header>
      <div class="menu-gap" aria-hidden="true"></div>
      <section class="menu-bottom">
        <button id="playBtn" class="btn big primary play" type="button"><span class="play-ic">${ICONS.play}</span>LOS!</button>
        <div class="menu-row">
          <button id="shopBtn" class="btn wood" type="button">${ICONS.shop}<span>Shop</span></button>
          <button id="soundBtn" class="btn sound" type="button" aria-label="Ton an/aus"></button>
        </div>
        <div class="world-pick">
          <div class="sec-title">Welt wählen</div>
          <div class="world-row" id="worldRow" role="group" aria-label="Welt wählen"></div>
        </div>
      </section>
      <div class="howto">
        <span class="howto-title">So spielst du – wischen:</span>
        <span class="howto-item"><span class="hh">${ICONS.lr}</span>Spur</span>
        <span class="howto-item"><span class="hh">${ICONS.up}</span>Springen</span>
        <span class="howto-item"><span class="hh">${ICONS.down}</span>Rutschen</span>
      </div>
    </div>`;

  $('pauseScr').innerHTML = `
    <div class="panel pause" role="dialog" aria-labelledby="pauseTitle">
      <h2 id="pauseTitle"><i class="h-leaf">${ICONS.leaf}</i>Pause</h2>
      <div class="pause-stats"><span><b id="pDist" class="num">0</b> m</span><span class="dot"></span><span>${COIN_SVG}<b id="pCoins" class="num">0</b></span></div>
      <button id="resumeBtn" class="btn big primary" type="button">${ICONS.play}<span>Weiter</span></button>
      <div class="btn-row">
        <button id="pSoundBtn" class="btn sound" type="button" aria-label="Ton an/aus"></button>
        <button id="quitBtn" class="btn" type="button">${ICONS.home}<span>Menü</span></button>
      </div>
    </div>`;

  $('overScr').innerHTML = `
    <div class="panel over" role="dialog" aria-labelledby="overTitle">
      <h2 id="overTitle">Autsch!</h2>
      <div id="overRecord" class="record" hidden>${ICONS.trophy}<span>Neuer Rekord!</span></div>
      <div id="overTip" class="over-tip" hidden></div>
      <div class="over-stats">
        <div class="ostat"><span class="lbl">Distanz</span><b id="oDist" class="num">0 m</b></div>
        <div class="ostat coins"><span class="lbl">Münzen</span><b id="oCoins" class="num">0</b></div>
        <div class="ostat"><span class="lbl">Punkte</span><b id="oScore" class="num">0</b></div>
        <div class="ostat high"><span class="lbl">Highscore</span><b id="oHigh" class="num">0</b></div>
      </div>
      <button id="reviveBtn" class="btn big revive" type="button" hidden></button>
      <div id="reviveNote" class="revive-note" hidden></div>
      <div class="over-row">
        <button id="retryBtn" class="btn primary retry" type="button">${ICONS.retry}<span>Nochmal</span></button>
        <button id="overShopBtn" class="btn" type="button">${ICONS.shop}<span>Shop</span></button>
        <button id="overMenuBtn" class="btn" type="button">${ICONS.home}<span>Menü</span></button>
      </div>
    </div>`;

  $('shopScr').innerHTML = `
    <div class="shop-layout">
      <div class="shop-head">
        <button id="shopClose" class="round-btn" type="button" aria-label="Schließen">${ICONS.back}</button>
        <h2>Shop</h2>
        <div class="pill coins"><span id="sCoinsIc">${COIN_SVG}</span><b id="sCoins" class="num">0</b></div>
      </div>
      <div class="shop-preview" aria-hidden="true">
        <div id="pvLabel" class="pv-label"></div>
      </div>
      <div class="panel shop">
        <div class="shop-tabs" role="tablist">
          <button class="tab active" data-tab="skins" type="button" role="tab" aria-selected="true">Skins</button>
          <button class="tab" data-tab="upgrades" type="button" role="tab" aria-selected="false">Upgrades</button>
          <button class="tab" data-tab="worlds" type="button" role="tab" aria-selected="false">Welten</button>
        </div>
        <div id="shopBody" class="shop-body"></div>
      </div>
    </div>`;

  $('tutScr').innerHTML = `
    <div class="tut-card panel" role="dialog" aria-labelledby="tutTitle">
      <h2 id="tutTitle" class="tut-title"><i class="h-leaf">${ICONS.leaf}</i>So läuft’s!</h2>
      <div class="tut-grid">
        <div class="tut-item"><div class="demo lr"><span class="trail"></span><span class="fing">${ICONS.finger}</span></div><div>Links/rechts wischen:<br><b>Spur wechseln</b></div></div>
        <div class="tut-item"><div class="demo up"><span class="trail"></span><span class="fing">${ICONS.finger}</span></div><div>Hoch wischen:<br><b>Springen</b> über Baumstämme und Krokodile</div></div>
        <div class="tut-item"><div class="demo down"><span class="trail"></span><span class="fing">${ICONS.finger}</span></div><div>Runter wischen:<br><b>Rutschen</b> unter Tore, Adler und Flugzeuge</div></div>
      </div>
      <p class="tut-note">Sammle Münzen – und weiche Totems und <span class="nw">Nashörnern aus!</span></p>
      <button id="tutBtn" class="btn big primary" type="button">Los geht’s!</button>
    </div>`;

  $('countScr').innerHTML = '<div class="count-ring"><div id="countNum" class="count-num">3</div></div>';

  const E = {};
  for (const id of ['runHud', 'menuScr', 'pauseScr', 'overScr', 'shopScr', 'tutScr', 'countScr', 'toasts']) E[id] = $(id);
  const q = sel => hud.querySelector(sel);
  const H = {
    dist: q('#dist'), coins: q('#coins'), coinBox: q('#coinBox'), coinPop: q('#coinPop'), best: q('#hudBest'),
    hint: q('#hintBox'), powerRow: q('#powerRow'), shopBody: q('#shopBody'), countNum: q('#countNum')
  };

  // ---------- State ----------
  let mode = 'menu';           // menu | run | pause | over | shop | count
  let shopReturn = 'menu';     // wohin Shop zurückkehrt
  let shopTab = 'skins';
  let previewSkin = null;
  const powerChips = {};
  let lastPowerKey = '';
  let goTimer = 0;
  let tutOpen = false;

  // ---------- Hindernis-Varianten (Tiere) ----------
  const VARS = L.OBSTACLE_VARIANTS || V_TYPES;
  const vName = v => (L.VARIANT_NAMES && L.VARIANT_NAMES[v]) || V_NAMES[v] || String(v || '');
  const vKind = v => Object.keys(VARS).find(k => VARS[k].includes(v)) || null;
  const isKind = k => k === 'low' || k === 'high' || k === 'block';
  // Variante eines Hindernisses (logic.js obstacleVariant: deterministisch, in o.variant gemerkt); fehlt sie: Klassiker
  function variantOf(run, o) {
    if (typeof L.obstacleVariant === 'function') { try { const v = L.obstacleVariant(run, o); if (v) return v; } catch { /* Rueckfall */ } }
    return (VARS[o.type] || []).includes(o.variant) ? o.variant : CLASSIC[o.type] || o.type;
  }
  // Absturzgrund (st.crashKind / st.crashVariant) -> [Art, Variante]; fehlende oder unpassende Variante = Klassiker der Art
  function crashCause(kind, variant) {
    const vk = variant ? vKind(variant) : null;
    const k = isKind(kind) ? kind : vk;
    return k ? [k, vk === k ? variant : CLASSIC[k]] : [null, null];
  }

  // ---------- Blut-Overlay (nur Modus Brutal: main.js ruft bloodSplat() beim Absturz) ----------
  // Rote Spritzer ueber dem Spiel (~1,5 s, verblassen), unter Pause-Knopf und Game-Over-Panel (erstes Kind von #hud),
  // pointer-events: none. Reduzierte Bewegung: stehendes Bild, kuerzer. Erneuter Aufruf startet neu.
  // bloodSplat({ hold: true }) bleibt stehen (nur fuer Screenshots, s. shot.html do=blood).
  const bloodEl = $('bloodFx') || (() => {
    const d = document.createElement('div');
    d.id = 'bloodFx'; d.className = 'blood-fx'; d.setAttribute('aria-hidden', 'true');
    hud.prepend(d);
    return d;
  })();
  let bloodTimer = 0;
  function clearBlood() {
    clearTimeout(bloodTimer); bloodTimer = 0;
    if (bloodEl.classList.contains('on')) { bloodEl.classList.remove('on'); bloodEl.textContent = ''; }
  }
  function bloodSplat(opts) {
    clearBlood();
    bloodEl.innerHTML = splatsHTML(Math.random);
    void bloodEl.offsetWidth; // Animationen neu starten
    bloodEl.classList.add('on');
    if (!(opts && opts.hold)) bloodTimer = setTimeout(clearBlood, RM.matches ? 900 : 1600);
  }

  // ---------- Toasts ----------
  const recent = new Map();
  function toast(msg, ms = 2200) {
    const now = performance.now();
    if (now - (recent.get(msg) || -1e9) < 1200) return;
    recent.set(msg, now);
    const el = document.createElement('div');
    const bad = /nicht genug|zu wenig|fehl/i.test(msg);
    const good = /gekauft|freigeschaltet|gerettet|aktiv|weiterlauf|rekord/i.test(msg);
    el.className = 'toast' + (bad ? ' bad' : good ? ' good' : '');
    el.innerHTML = (bad ? ICONS.lock : good ? ICONS.check : '') + `<span>${esc(msg)}</span>`;
    E.toasts.append(el);
    while (E.toasts.children.length > 3) E.toasts.firstElementChild.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, ms);
  }

  // ---------- Anzeige-Modi ----------
  function setMode(m) {
    mode = m;
    // Blut nur waehrend der Absturz-Szene (Modus 'run'): alles andere raeumt es sofort weg
    if (m !== 'run') clearBlood();
    root.dataset.ui = m;
    cls(E.runHud, 'on', m === 'run' || m === 'count');
    cls(E.runHud, 'dim', m === 'count');
    cls(E.menuScr, 'on', m === 'menu');
    cls(E.pauseScr, 'on', m === 'pause');
    cls(E.overScr, 'on', m === 'over');
    cls(E.shopScr, 'on', m === 'shop');
    if (m !== 'shop') shopReturn = m === 'over' ? 'over' : m;
    if (m === 'pause') refreshPause();
    if (m !== 'run') hideHint();
  }
  function openShop(from) {
    shopReturn = from || mode;
    shopTab = 'skins';
    previewSkin = null;
    setTabs();
    setMode('shop');
    renderShop();
    H.shopBody.scrollTop = 0;
    G.onShopOpen?.();
  }
  function closeShop() {
    setMode(shopReturn === 'over' ? 'over' : shopReturn === 'run' ? 'pause' : 'menu');
    G.onShopClose?.();
  }
  function getMode() { return mode; }

  // ---------- Menü ----------
  function refreshMenu() {
    const p = G.getProfile();
    txt(q('#mHigh'), fmt(p.highscore));
    txt(q('#mCoins'), fmt(p.coins));
    renderWorldRow();
    renderSoundBtn();
    renderModePick();
    if (mode === 'shop') txt(q('#sCoins'), fmt(p.coins));
  }
  // Modus Normal | Brutal (profile.brutal): aktiver Knopf gruen bzw. rot, aria-pressed
  function renderModePick() {
    const on = !!G.getProfile().brutal;
    for (const b of hud.querySelectorAll('#modePick [data-brutal]')) {
      const sel = (b.dataset.brutal === '1') === on;
      cls(b, 'on', sel);
      if (b.getAttribute('aria-pressed') !== String(sel)) b.setAttribute('aria-pressed', String(sel));
    }
    cls(q('#modePick'), 'brutal', on);
  }
  function renderWorldRow() {
    const p = G.getProfile();
    const row = q('#worldRow');
    if (!row) return;
    row.innerHTML = L.WORLDS.map(w => {
      const owned = L.worldOwned(p, w.id);
      const sel = p.world === w.id;
      const afford = p.coins >= w.cost;
      const c = 'world-btn' + (sel ? ' sel' : '') + (owned ? '' : ' locked') + (!owned && !afford ? ' poor' : '');
      const sub = sel ? `${ICONS.check}Aktiv` : owned ? 'Wählen' : `${ICONS.lock}${fmt(w.cost)}`;
      const label = owned ? w.name : `${w.name}, gesperrt, ${fmt(w.cost)} Münzen`;
      return `<button class="${c}" data-world="${w.id}" type="button" title="${esc(w.desc)}" aria-label="${esc(label)}" aria-pressed="${sel}">
        <span class="wb-sw sw-${esc(w.id)}"></span><span class="wb-name">${esc(soft(w.name))}</span><span class="wb-sub">${sub}</span></button>`;
    }).join('');
  }
  function soundHTML(on) { return (on ? ICONS.sound : ICONS.mute) + '<span>Ton ' + (on ? 'an' : 'aus') + '</span>'; }
  function renderSoundBtn() {
    const on = !!G.getProfile().sound;
    for (const b of [q('#soundBtn'), q('#pSoundBtn')]) {
      if (!b) continue;
      if (b._on !== on) { b._on = on; b.innerHTML = soundHTML(on); }
      cls(b, 'off', !on);
      b.setAttribute('aria-pressed', String(on));
    }
  }
  function refreshPause() {
    const run = G.getRun();
    txt(q('#pDist'), fmt(run ? run.distance : 0));
    txt(q('#pCoins'), fmt(run ? run.coins : 0));
    renderSoundBtn();
  }

  // ---------- Shop ----------
  function setTabs() {
    hud.querySelectorAll('.tab').forEach(x => { const on = x.dataset.tab === shopTab; x.classList.toggle('active', on); x.setAttribute('aria-selected', String(on)); });
    cls(E.shopScr, 'tab-skins', shopTab === 'skins');
  }
  function renderShop() {
    const p = G.getProfile();
    txt(q('#sCoins'), fmt(p.coins));
    const body = H.shopBody;
    const top = body.scrollTop;
    body.innerHTML = shopTab === 'skins' ? skinsHTML(p) : shopTab === 'upgrades' ? upgradesHTML(p) : worldsHTML(p);
    body.scrollTop = top;
    renderPreviewLabel(p);
  }
  function renderPreviewLabel(p) {
    const el = q('#pvLabel');
    if (!el) return;
    if (shopTab === 'worlds') {
      const w = L.worldById(p.world) || L.WORLDS[0];
      el.innerHTML = `<b>${esc(w.name)}</b><span class="tag eq">${ICONS.check}Aktive Welt</span>`;
      return;
    }
    const id = previewSkin || p.skin;
    const s = L.SKINS.find(x => x.id === id) || L.SKINS[0];
    const owned = L.skinOwned(p, s.id);
    const state = p.skin === s.id ? `<span class="tag eq">${ICONS.check}Angelegt</span>`
      : owned ? '<span class="tag own">Gekauft</span>'
      : `<span class="tag price${p.coins >= s.cost ? '' : ' poor'}">${COIN_SVG}${fmt(s.cost)}</span>`;
    el.innerHTML = `<b>${esc(s.name)}</b>${state}`;
  }
  function skinsHTML(p) {
    const pv = previewSkin || p.skin;
    return '<div class="skin-grid">' + L.SKINS.map(s => {
      const owned = L.skinOwned(p, s.id);
      const eq = p.skin === s.id;
      const afford = p.coins >= s.cost;
      const state = eq ? `<span class="tag eq">${ICONS.check}Angelegt</span>`
        : owned ? '<span class="tag own">Gekauft · Anlegen</span>'
        : `<span class="tag price${afford ? '' : ' poor'}">${afford ? '' : ICONS.lock}${COIN_SVG}${fmt(s.cost)}</span>`;
      const c = 'skin-card' + (eq ? ' eq' : '') + (owned ? ' owned' : afford ? ' buyable' : ' poor') + (pv === s.id ? ' pv' : '');
      const al = `${s.name}: ${eq ? 'angelegt' : owned ? 'gekauft, antippen zum Anlegen' : fmt(s.cost) + ' Münzen' + (afford ? '' : ', zu wenig Münzen')}`;
      return `<button class="${c}" data-skin="${s.id}" type="button" aria-label="${esc(al)}">
        ${avatar(s.id)}<span class="skin-txt"><span class="skin-name">${esc(soft(s.name))}</span><span class="skin-desc">${esc(s.desc)}</span>${state}</span>
      </button>`;
    }).join('') + '</div><div class="shop-note">Antippen: in 3D ansehen und kaufen bzw. anlegen.</div>';
  }
  function upgradesHTML(p) {
    return '<div class="up-list">' + L.POWERUPS.map(u => {
      const lv = L.upgradeLevel(p, u.id);
      const maxed = lv >= L.POWERUP_MAX_LEVEL;
      const cost = L.upgradeCost(p, u.id);
      const dur = L.powerupDuration(p, u.id);
      const next = maxed ? '' : ` <span class="up-next">→ ${dur + (L.POWERUP_PER_LEVEL || 3)} s</span>`;
      const pips = Array.from({ length: L.POWERUP_MAX_LEVEL }, (_, i) => `<i class="pip${i < lv ? ' on' : ''}"></i>`).join('');
      const btn = maxed ? '<span class="tag max">MAX</span>'
        : `<button class="btn small buy" data-up="${u.id}" type="button" ${p.coins < cost ? 'disabled' : ''} aria-label="${esc(u.name)} verbessern für ${fmt(cost)} Münzen">${COIN_SVG}${fmt(cost)}</button>`;
      return `<div class="up-row${maxed ? ' maxed' : ''}" style="--pc:${esc(u.color)}">
        <div class="up-ic">${PU_ICON[u.id] || ''}</div>
        <div class="up-info"><b>${esc(u.name)}</b><span class="up-desc">${esc(u.short)}</span>
          <span class="up-meta"><span class="pips" aria-label="Stufe ${lv} von ${L.POWERUP_MAX_LEVEL}">${pips}</span><span class="up-dur">${dur} s${next}</span></span></div>
        ${btn}
      </div>`;
    }).join('') + '</div><div class="shop-note">Jede Stufe verlängert das Power-up um 3 Sekunden.</div>';
  }
  function worldsHTML(p) {
    return '<div class="world-list">' + L.WORLDS.map(w => {
      const owned = L.worldOwned(p, w.id);
      const sel = p.world === w.id;
      const afford = p.coins >= w.cost;
      let btn;
      if (owned) btn = `<button class="btn small ${sel ? 'primary' : ''}" data-wsel="${w.id}" type="button">${sel ? ICONS.check + 'Aktiv' : 'Wählen'}</button>`;
      else btn = `<button class="btn small buy" data-wbuy="${w.id}" type="button" ${afford ? '' : 'disabled'} aria-label="${esc(w.name)} freischalten für ${fmt(w.cost)} Münzen">${COIN_SVG}${fmt(w.cost)}</button>`;
      return `<div class="world-card${sel ? ' sel' : ''}${owned ? '' : ' locked'}">
        <div class="wc-swatch sw-${esc(w.id)}">${owned ? '' : ICONS.lock}</div>
        <div class="wc-info"><b>${esc(w.name)}</b><span class="wc-desc">${esc(w.desc)}</span></div>${btn}
      </div>`;
    }).join('') + '</div>';
  }

  // Kauf-Feedback: Karte hüpft / schüttelt, Münzanzeige zeigt Abzug
  function feedback(sel, coinsBefore) {
    const p = G.getProfile();
    const el = H.shopBody.querySelector(sel);
    const spent = coinsBefore - p.coins;
    if (spent > 0) {
      if (el) { el.classList.add('bought'); anim(el, [{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'ease-out' }); }
      const pill = q('.shop-head .coins');
      if (pill) {
        const f = document.createElement('span');
        f.className = 'spend';
        f.textContent = '−' + fmt(spent);
        pill.append(f);
        setTimeout(() => f.remove(), 1100);
        anim(pill, [{ transform: 'scale(1)' }, { transform: 'scale(.9)' }, { transform: 'scale(1)' }], { duration: 260 });
      }
    } else if (el && sel.includes('buy')) {
      anim(el, [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }], { duration: 320 });
    }
  }

  // Shop-Klicks (Event-Delegation)
  H.shopBody.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const before = G.getProfile().coins;
    const skin = b.dataset.skin;
    if (skin) {
      previewSkin = skin;
      G.actions.previewSkin(skin);
      const owned = L.skinOwned(G.getProfile(), skin);
      if (owned) G.actions.equipSkin(skin);
      else G.actions.buySkin(skin);
      refreshShopState();
      const card = H.shopBody.querySelector(`[data-skin="${skin}"]`);
      if (!owned && G.getProfile().coins === before && card) anim(card, [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }], { duration: 300 });
      feedback(`[data-skin="${skin}"]`, before);
      return;
    }
    const up = b.dataset.up;
    if (up) { G.actions.buyUpgrade(up); refreshShopState(); feedback(`[data-up="${up}"]`, before); const row = H.shopBody.querySelectorAll('.up-row')[L.POWERUPS.findIndex(u => u.id === up)]; if (row && G.getProfile().coins < before) anim(row, [{ boxShadow: '0 0 0 0 rgba(255,211,78,.0)' }, { boxShadow: '0 0 0 4px rgba(255,211,78,.55)' }, { boxShadow: '0 0 0 0 rgba(255,211,78,0)' }], { duration: 600 }); return; }
    const wsel = b.dataset.wsel;
    if (wsel) { G.actions.selectWorld(wsel); refreshShopState(); return; }
    const wbuy = b.dataset.wbuy;
    if (wbuy) { G.actions.buyWorld(wbuy); refreshShopState(); feedback(`[data-wsel="${wbuy}"]`, before); return; }
  });
  function refreshShopState() { renderShop(); G.onCoinsChanged?.(); }

  // Shop-Tabs
  hud.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => {
    shopTab = t.dataset.tab;
    setTabs();
    renderShop();
    H.shopBody.scrollTop = 0;
  }));

  // ---------- Game Over ----------
  // Tipp passend zum Hindernis, an dem der Lauf endete (st.crashKind: low | high | block, st.crashVariant: Tier/Klassiker)
  // [Symbol, Satzanfang, Wisch-Anweisung] – die Anweisung bricht nicht um (schöner Zeilenfall auf schmalen Telefonen)
  const OVER_TIP = {
    log: [ICONS.up, 'Über Baumstämme springst du –', 'nach oben wischen.'],
    croc: [ICONS.up, 'Über Krokodile springst du –', 'nach oben wischen.'],
    gate: [ICONS.down, 'Unter Tore rutschst du –', 'nach unten wischen.'],
    plane: [ICONS.down, 'Unter Flugzeugen rutschst du durch –', 'nach unten wischen.'],
    eagle: [ICONS.down, 'Unter Adlern rutschst du durch –', 'nach unten wischen.'],
    totem: [ICONS.lr, 'Totems weichst du aus –', 'nach links oder rechts wischen.'],
    rhino: [ICONS.lr, 'Nashörnern weichst du aus –', 'nach links oder rechts wischen.']
  };
  // Titel im Modus Brutal je Variante (Normal immer "Autsch!", Baumstamm/Tor auch in Brutal)
  const OVER_TITLE = { croc: 'Gefressen!', totem: 'Verschlungen!', eagle: 'Weggeschleppt!', plane: 'Erwischt!', rhino: 'Aufgespießt!' };
  function renderOverTip(kind, variant) {
    const el = q('#overTip');
    const panel = q('.panel.over');
    const t = kind ? OVER_TIP[variant] || OVER_TIP[CLASSIC[kind]] : null;
    if (!t) { el.hidden = true; panel.removeAttribute('aria-describedby'); return; }
    const key = kind + '/' + variant;
    if (el._k !== key) { el._k = key; el.className = `over-tip t-${kind} v-${variant}`; el.innerHTML = `<span class="hh">${t[0]}</span><span class="tip-txt"><b>Tipp:</b> ${t[1]} <span class="nw">${t[2]}</span></span>`; }
    el.hidden = false;
    panel.setAttribute('aria-describedby', 'overTip');
  }
  function showGameOver(st) {
    setMode('over');
    const p = G.getProfile();
    const score = st.score != null ? st.score : Math.floor(st.distance) + (st.coins | 0);
    txt(q('#oDist'), fmt(st.distance) + ' m');
    txt(q('#oCoins'), '+' + fmt(st.coins));
    txt(q('#oScore'), fmt(score));
    txt(q('#oHigh'), fmt(st.highscore));
    q('#overRecord').hidden = !st.newHigh;
    cls(q('.panel.over'), 'record-run', st.newHigh);
    const rb = q('#reviveBtn');
    const note = q('#reviveNote');
    if (st.canRevive) {
      rb.hidden = false;
      rb.innerHTML = `${ICONS.heart}<span>Weiterlaufen</span><span class="price num">${COIN_SVG}${fmt(st.reviveCost)}</span>`;
      rb.disabled = !st.reviveAffordable;
      note.hidden = false;
      txt(note, st.reviveAffordable ? `Guthaben: ${fmt(p.coins)} Münzen` : `Zu wenig Münzen (${fmt(p.coins)} von ${fmt(st.reviveCost)})`);
    } else { rb.hidden = true; note.hidden = true; }
    // Titel/Optik je Modus: st.brutal (fehlt es, zaehlt das Profil), Variante fehlt -> Klassiker der Art
    const [kind, variant] = crashCause(st.crashKind, st.crashVariant);
    const brutal = st.brutal != null ? !!st.brutal : !!p.brutal;
    txt(q('#overTitle'), (brutal && OVER_TITLE[variant]) || 'Autsch!');
    cls(q('.panel.over'), 'gore', brutal && !!kind);
    renderOverTip(kind, variant);
  }

  // ---------- Countdown ----------
  function setCountdown(n) {
    clearTimeout(goTimer);
    if (n == null) { cls(E.countScr, 'on', false); return; }
    if (mode === 'pause') setMode('count');
    cls(E.countScr, 'on', true);
    const v = n === 0 ? 'LOS!' : String(n);
    if (H.countNum._t !== v) {
      txt(H.countNum, v);
      cls(H.countNum, 'go', n === 0);
      anim(H.countNum, [{ transform: 'scale(1.7)', opacity: 0 }, { transform: 'scale(1)', opacity: 1, offset: 0.35 }, { transform: 'scale(.94)', opacity: 1 }], { duration: 650, easing: 'ease-out' });
    }
    // "LOS!" verschwindet von selbst
    if (n === 0) goTimer = setTimeout(() => cls(E.countScr, 'on', false), 650);
  }

  // ---------- Erste-Runde-Hinweise ----------
  let hintsOn = false, hintObs = null, hintCount = 0;
  // Wisch-Anweisung je Art; Name je Variante wie die 3D-Modelle ("Krokodil: Hoch wischen!", "Adler: Runter wischen!")
  const HINT = {
    low: [ICONS.up, 'Hoch wischen!'],
    high: [ICONS.down, 'Runter wischen!'],
    block: [ICONS.lr, 'Zur Seite wischen!']
  };
  function hideHint() { if (H.hint && !H.hint.hidden) { H.hint.hidden = true; hintObs = null; } }
  function updateHints(run) {
    if (!hintsOn) return;
    if (run.distance > 450 || hintCount > 8) { hintsOn = false; hideHint(); return; }
    const lane = Math.round(run.targetLane != null ? run.targetLane : run.lane);
    let best = null;
    for (const o of run.obstacles) {
      if (o.dead || o.hit || o.lane !== lane) continue;
      const d = o.z - run.distance;
      if (d < 1.5 || d > 16) continue;
      if (!best || o.z < best.z) best = o;
    }
    if (!best) { hideHint(); return; }
    if (best !== hintObs) {
      hintObs = best;
      hintCount++;
      const h = HINT[best.type] || HINT.block;
      const v = variantOf(run, best);
      H.hint.innerHTML = `<span class="hh">${h[0]}</span><span>${esc(vName(v))}: <b>${h[1]}</b></span>`;
      H.hint.className = `hint t-${best.type} v-${v}`;
      H.hint.hidden = false;
    }
  }

  // ---------- Pro Frame ----------
  let lastRunRef = null, lastCoins = 0, lastCoinT = -1e9, streak = 0, popOn = false;
  function frame() {
    const run = G.getRun();
    const m = G.getMode();
    if (m === 'run' && run && !run.dead) {
      txt(H.dist, fmt(run.distance));
      txt(H.coins, fmt(run.coins));
      const now = performance.now();
      // Münz-Feedback (+N / Combo)
      if (run !== lastRunRef) { lastRunRef = run; lastCoins = run.coins; streak = 0; }
      if (run.coins > lastCoins) {
        const d = run.coins - lastCoins;
        streak = now - lastCoinT < 900 ? streak + d : d;
        lastCoinT = now;
        txt(H.coinPop, (streak >= 15 ? 'Combo +' : '+') + streak);
        cls(H.coinPop, 'combo', streak >= 15);
        cls(H.coinPop, 'on', true); popOn = true;
        anim(H.coinBox, [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 170 });
      }
      lastCoins = run.coins;
      if (popOn && now - lastCoinT > 900) { cls(H.coinPop, 'on', false); popOn = false; }
      // Rekord-Marke
      const hs = G.getProfile().highscore | 0;
      if (hs > 0) {
        const score = typeof L.runScore === 'function' ? L.runScore(run) : Math.floor(run.distance) + run.coins;
        const beat = score > hs;
        if (H.best.hidden) H.best.hidden = false;
        txt(H.best, beat ? 'Neuer Rekord!' : 'Rekord ' + fmt(hs));
        cls(H.best, 'new', beat);
      } else if (!H.best.hidden) H.best.hidden = true;
      updateHints(run);
      // Power-Timer (Ring schrumpft)
      const p = run.power || {};
      const key = ['magnet', 'schild', 'double'].filter(k => p[k] > 0).join(',');
      if (key !== lastPowerKey) {
        lastPowerKey = key;
        for (const k of Object.keys(powerChips)) {
          if (!(p[k] > 0)) { powerChips[k].el.remove(); delete powerChips[k]; }
        }
        for (const k of ['magnet', 'schild', 'double']) {
          if (p[k] > 0 && !powerChips[k]) {
            const pu = L.POWERUPS.find(u => u.id === k);
            const el = document.createElement('div');
            el.className = 'puchip pu-' + k;
            el.style.setProperty('--pc', pu ? pu.color : '#7bd65a');
            el.innerHTML = `<span class="pu-ring"><svg viewBox="0 0 44 44" aria-hidden="true"><circle class="bg" cx="22" cy="22" r="19"/><circle class="fg" cx="22" cy="22" r="19" pathLength="100"/></svg><span class="pu-ic">${PU_ICON[k]}</span></span><span class="pu-txt"><span class="pu-name">${PU_LABEL[k]}</span><b class="pu-t num">0 s</b></span>`;
            H.powerRow.append(el);
            powerChips[k] = { el, ring: el.querySelector('.fg'), t: el.querySelector('.pu-t') };
            anim(el, [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'scale(1.1)', opacity: 1, offset: .7 }, { transform: 'scale(1)' }], { duration: 320, easing: 'ease-out' });
          }
        }
      }
      for (const k of Object.keys(powerChips)) {
        const c = powerChips[k];
        const left = p[k] || 0;
        if (left <= 0) continue;
        const maxDur = Math.max(left, L.powerupDuration(run.profile || G.getProfile(), k));
        const off = (100 * (1 - Math.min(1, left / maxDur))).toFixed(1);
        if (c.off !== off) { c.off = off; c.ring.style.strokeDashoffset = off; }
        txt(c.t, Math.ceil(left) + ' s');
        cls(c.el, 'low', left < 2.5);
      }
    } else if (m !== 'run' && m !== 'count') {
      hideHint();
    }
  }

  // ---------- Buttons verdrahten ----------
  q('#playBtn').addEventListener('click', () => G.actions.play());
  q('#shopBtn').addEventListener('click', () => openShop('menu'));
  q('#soundBtn').addEventListener('click', () => G.actions.toggleSound());
  q('#pSoundBtn').addEventListener('click', () => { G.actions.toggleSound(); renderSoundBtn(); });
  q('#worldRow').addEventListener('click', e => {
    const b = e.target.closest('[data-world]');
    if (b) G.actions.menuWorld(b.dataset.world);
  });
  q('#modePick').addEventListener('click', e => {
    const b = e.target.closest('[data-brutal]');
    if (!b) return;
    const on = b.dataset.brutal === '1';
    if (!!G.getProfile().brutal === on) return; // schon aktiv
    if (typeof G.actions.setBrutal === 'function') G.actions.setBrutal(on); // speichert + refreshMenu
    else G.getProfile().brutal = on; // Rueckfall ohne main.js-Aktion (nicht gespeichert)
    renderModePick();
    anim(b, [{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' });
  });
  q('#pauseBtn').addEventListener('click', () => G.actions.pause());
  q('#resumeBtn').addEventListener('click', () => G.actions.resume());
  q('#quitBtn').addEventListener('click', () => G.actions.quit());
  q('#retryBtn').addEventListener('click', () => G.actions.retry());
  q('#overShopBtn').addEventListener('click', () => openShop('over'));
  q('#overMenuBtn').addEventListener('click', () => G.actions.quit());
  q('#reviveBtn').addEventListener('click', () => G.actions.revive());
  q('#shopClose').addEventListener('click', closeShop);
  q('#tutBtn').addEventListener('click', () => G.actions.tutorialDone());

  // Esc schließt Shop
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && mode === 'shop') closeShop();
  });

  setMode('menu');

  // ---------- Öffentliche API ----------
  return {
    frame,
    toast,
    setMode,
    getMode,
    openShop,
    closeShop,
    showGameOver,
    setCountdown,
    showTutorial(on) {
      tutOpen = !!on;
      cls(E.tutScr, 'on', tutOpen);
      cls(hud, 'tut-open', tutOpen);
    },
    startHints() { hintsOn = true; hintCount = 0; },
    refreshMenu,
    renderShop,
    bloodSplat, // Blut-Overlay (~1,5 s); main.js ruft es nur im Modus Brutal beim Absturz
    // Freie Bildfläche für die 3D-Vorschau (normiert 0..1), z. B. für eine Kamera-Verschiebung in world.js
    previewFocus() {
      const r = q('.shop-preview')?.getBoundingClientRect();
      const w = innerWidth || 1, h = innerHeight || 1;
      return r && r.width ? { x: (r.left + r.width / 2) / w, y: (r.top + r.height / 2) / h, w: r.width / w, h: r.height / h } : { x: 0.5, y: 0.5, w: 1, h: 1 };
    },
    get previewSkin() { return previewSkin; },
    set previewSkin(v) { previewSkin = v; }
  };
}
