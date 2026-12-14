// Dschungel Run 3D - 3D-Welt (three.js). Alles Rendering hier; Spiellogik in logic.js.
// Stil: low-poly, flat-shaded, Vertex-Farben. Fast alles ist instanziert (wenige Draw-Calls),
// keine Allokationen pro Frame im Spielbetrieb.
// Hindernis-Varianten (logic.js obstacleVariant): Baumstamm/Krokodil (LOW), Tor/Flugzeug/Adler (HIGH), Totem/Nashorn
// (BLOCK). Absturz: Akteur ersetzt das Hindernis; Normal = umgehauen + Sternchen, Brutal (view.brutal) = Angriff mit Blut.
// Test-Parameter (Spiel-URL): wdemo=1 (alle Typen + Power-ups voraus), wzoo=1 (alle 7 Varianten voraus, unverwundbar),
// wattack=<log|croc|gate|plane|eagle|totem|rhino> (Variante direkt vor der Figur, Absturz wird erzwungen; mit shot.html
// do=run&adv=<s>: Absturz ~0.23 s nach Beginn des Vorspulens, am Ende des Vorspulens friert der Ablauf ein -> adv = 0.23 +
// gewuenschte Ablaufzeit; wzoo/wattack springen auf 470 m, dann ohne Erstlauf-Hinweise), brutal=1 (Brutal-
// Darstellung erzwingen, main.js), wpose=jump|slide|dead, wskin=<id>, wlineup=1, wstats=1 (Render-Statistik im Fenstertitel),
// wscene=high|pass|shield (+ wcam=side, wt=<s>, wkind=low|high|block oder croc|eagle|plane|rhino). Nur fuer Screenshots:
// wfreeze=<m> (mit wzoo: Figur fest bei Zoo-Start + m), wdep=<s> (Abflug ueberholter Flieger bei diesem Alter anhalten),
// wcamp=x,y,dz,tx,ty,dtz[,fov] (freie Kamera, z relativ zur Figur). wstats zeigt auch Absturz-/Blut-Zustand.
import * as THREE from 'three';
import * as L from './logic.js';

const SEG = 20;            // Laenge eines Weg-/Deko-Segments (m)
const SEG_COUNT = 9;       // aktive Segmente (ca. 40 m hinter bis 140 m vor dem Spieler)
const SEG_BACK = 40;
const PATH_HALF = 3.55;    // halbe Wegbreite (3 Spuren a 2.2 m + Rand)
const COIN_CAP = 160;
const OBS_CAP = 48;
const PU_CAP = 8;
const PART_CAP = 320;
const MOTES = 70;
const MAX_DPR = 2;
const PI = Math.PI, TAU = Math.PI * 2;
// Die Kamera schaut entlang +z; dabei zeigt Welt-+x auf dem Bildschirm nach LINKS.
// Damit Spur 0 ("links") auch links erscheint, wird die Spur-X gespiegelt.
const LX = lane => -L.laneToX(lane);

// ---------- deterministischer Zufall (Deko je Segment immer gleich) ----------
let _rs = 1;
function sseed(n) { _rs = (Math.imul((n | 0) ^ 0x5bd1e995, 2654435761) >>> 0) || 1; }
function sr() {
  _rs = (_rs + 0x6D2B79F5) >>> 0;
  let t = _rs;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const sr2 = (a, b) => a + sr() * (b - a);
const spick = arr => arr[(sr() * arr.length) | 0];

// ---------- Geometrie-Helfer ----------
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const M4 = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V3(sx, sy, sz));

const _mc = new THREE.Color();
// Merge vieler Primitive zu EINER Geometrie mit Vertex-Farben (1 Draw-Call).
// facet: zufaellige Helligkeit je Dreieck (Low-Poly-Look), ao: untere Vertices dunkler.
function mergeParts(parts) {
  const geos = [];
  let total = 0;
  for (const p of parts) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    if (p.matrix) g.applyMatrix4(p.matrix);
    if (!g.attributes.normal) g.computeVertexNormals();
    const pos = g.attributes.position;
    const n = pos.count;
    _mc.set(p.color);
    const carr = new Float32Array(n * 3);
    let y0 = Infinity, y1 = -Infinity;
    if (p.ao) for (let i = 0; i < n; i++) { const y = pos.getY(i); if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const yr = Math.max(1e-4, y1 - y0);
    for (let i = 0; i < n; i += 3) {
      const k = p.facet ? 1 + (sr() * 2 - 1) * p.facet : 1;
      for (let j = 0; j < 3 && i + j < n; j++) {
        let kk = k;
        if (p.ao) kk *= 1 - p.ao * (1 - (pos.getY(i + j) - y0) / yr);
        const o = (i + j) * 3;
        carr[o] = _mc.r * kk; carr[o + 1] = _mc.g * kk; carr[o + 2] = _mc.b * kk;
      }
    }
    geos.push({ pos: pos.array, nor: g.attributes.normal.array, col: carr, n });
    total += n;
  }
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  let o = 0;
  for (const g of geos) { pos.set(g.pos, o * 3); nor.set(g.nor, o * 3); col.set(g.col, o * 3); o += g.n; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  return geo;
}

// Builder mit Transform-Stack
class GB {
  constructor(facet = 0.07) { this.parts = []; this.stack = [new THREE.Matrix4()]; this.facet = facet; this.ao = 0; }
  push(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
    this.stack.push(this.stack[this.stack.length - 1].clone().multiply(M4(x, y, z, rx, ry, rz, s, s, s)));
    return this;
  }
  pop() { this.stack.pop(); return this; }
  add(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    const m = this.stack[this.stack.length - 1].clone().multiply(M4(x, y, z, rx, ry, rz, sx, sy, sz));
    this.parts.push({ geo, color, matrix: m, facet: this.facet, ao: this.ao });
    return this;
  }
  // Zylinder von Punkt a nach Punkt b (Aeste, Lianen)
  stick(geo, color, ax, ay, az, bx, by, bz, r0, r1 = r0) {
    const a = V3(ax, ay, az), b = V3(bx, by, bz);
    const d = b.clone().sub(a);
    const len = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d.normalize());
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const m = new THREE.Matrix4().compose(mid, q, V3(1, 1, 1)).multiply(new THREE.Matrix4().makeScale((r0 + r1) / 2, len, (r0 + r1) / 2));
    this.parts.push({ geo, color, matrix: this.stack[this.stack.length - 1].clone().multiply(m), facet: this.facet, ao: 0 });
    return this;
  }
  build() { return mergeParts(this.parts); }
}

// Blatt (zeigt nach +z, Laenge 1, Breite w, Mittelrippe erhoeht, Spitze haengt)
function leafGeo(w = 0.5, droop = 0.25, mid = 0.07) {
  const B = [0, 0, 0], Lf = [-w * 0.5, 0.1, 0.42], R = [w * 0.5, 0.1, 0.42], M = [0, 0.1 + mid, 0.42],
    L2 = [-w * 0.3, 0.02 - droop * 0.3, 0.74], R2 = [w * 0.3, 0.02 - droop * 0.3, 0.74], M2 = [0, 0.02 - droop * 0.3 + mid * 0.6, 0.74],
    T = [0, -droop, 1];
  const tris = [B, Lf, M, B, M, R, Lf, L2, M, M, L2, M2, M, M2, R, R, M2, R2, L2, T, M2, M2, T, R2];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris.flat()), 3));
  g.computeVertexNormals();
  return g;
}

// Basis-Geometrien
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL5 = new THREE.CylinderGeometry(1, 1, 1, 5);
const CYL7 = new THREE.CylinderGeometry(1, 1, 1, 7);
const CYL10 = new THREE.CylinderGeometry(1, 1, 1, 10);
const TRUNK = new THREE.CylinderGeometry(0.72, 1, 1, 7);
const SPH = new THREE.SphereGeometry(1, 10, 8);
const SPH6 = new THREE.SphereGeometry(1, 7, 5);
const ICO = new THREE.IcosahedronGeometry(1, 0);
const ICO1 = new THREE.IcosahedronGeometry(1, 1);
const CONE4 = new THREE.ConeGeometry(1, 1, 4);
const CONE6 = new THREE.ConeGeometry(1, 1, 6);
const DODE = new THREE.DodecahedronGeometry(1, 0);
const OCTA = new THREE.OctahedronGeometry(1, 0);
const CAPS = new THREE.CapsuleGeometry(1, 1, 3, 8);
const LEAF = leafGeo(0.55, 0.22, 0.07);
const LEAF_W = leafGeo(0.85, 0.3, 0.08);
const LEAF_N = leafGeo(0.3, 0.3, 0.04);
const FROND = leafGeo(0.32, 0.55, 0.05);

// ---------- Paletten ----------
const PAL = {
  dschungel: {
    leaf: ['#2e8b3a', '#3aa243', '#47b64a', '#277a33', '#55c257', '#1f6e34'],
    leafLight: ['#6fd45a', '#5cc84e', '#82dd63'], leafDark: '#1a5a2c',
    trunk: '#6e4a2e', trunkDark: '#4b321f', bark: '#86603a',
    flower: ['#ff4f7a', '#ff8a1f', '#ffd23a', '#c44bff', '#ff3d3d', '#ff6fb5'],
    rock: '#8c8a7e', rockDark: '#6c6c62', moss: '#5aa43a',
    floor: ['#2f5e24', '#376b29', '#44722c', '#3a5e26', '#4d6a2a'],
    path: '#9c6a3e', pathLight: '#a87648', pathDark: '#7a5030', pathEdge: '#5e3e24',
    stone: '#9a968a', plank: '#a6743f', plankDark: '#7a5230', tuft: '#4fb246',
    bg: '#2c6a3e', bgTrunk: '#3c4a32', canopy: ['#2a8236', '#33933c', '#25732f', '#3da244']
  },
  abend: {
    leaf: ['#2f6a47', '#3a7a4c', '#467f48', '#28553f', '#558a4c', '#1f4a3a'],
    leafLight: ['#6a9a4e', '#7aa54f', '#5e9050'], leafDark: '#1b3a30',
    trunk: '#4e3328', trunkDark: '#35211c', bark: '#654034',
    flower: ['#ff4f9a', '#ff7a3a', '#ffcf4a', '#d65bff', '#ff4f6a', '#ff9ad0'],
    rock: '#7c6e72', rockDark: '#5e5258', moss: '#5a7a3a',
    floor: ['#2e3a28', '#36432b', '#3e4a2c', '#2a3424', '#44462c'],
    path: '#88746e', pathLight: '#98827a', pathDark: '#6a5652', pathEdge: '#463638',
    stone: '#8a8290', plank: '#8a6a58', plankDark: '#5e4a40', tuft: '#5a8a40',
    bg: '#3d2c58', bgTrunk: '#2e2440', canopy: ['#2a5a44', '#315f42', '#24503c', '#3a6a46']
  },
  tempel: {
    leaf: ['#3a8a3a', '#46993f', '#529f46', '#2f7a36', '#5aa84c', '#28703a'],
    leafLight: ['#7ccc5a', '#6cbf50', '#8ed266'], leafDark: '#1f5a30',
    trunk: '#6a5038', trunkDark: '#4a3a2a', bark: '#806444',
    flower: ['#ffcf3a', '#ff7a2a', '#ff5a6a', '#ffffff', '#ffb03a'],
    rock: '#a39c8a', rockDark: '#857e6e', moss: '#62a03e',
    floor: ['#3a5e2c', '#456a30', '#4f6e34', '#3e5a2e', '#5a6a3a'],
    path: '#a7a08e', pathLight: '#bab29d', pathDark: '#8a8474', pathEdge: '#6e6a5c',
    stone: '#b3aa94', plank: '#a6743f', plankDark: '#7a5230', tuft: '#5aa846',
    bg: '#3e6a55', bgTrunk: '#4a5a48', canopy: ['#33863a', '#3c9442', '#2d7536', '#47a24a'],
    ruin: ['#b3aa94', '#a39a84', '#c2b89f', '#9a917c', '#8d8673'], ruinDark: '#7a7462'
  }
};

// ---------- Deko-Archetypen (Dschungel / Abend) ----------
function treeGeo(p) {
  const b = new GB(0.09);
  b.add(TRUNK, p.trunk, 0, 1.6, 0, 0, 0, 0, 0.5, 3.2, 0.5);
  b.add(TRUNK, p.trunk, 0.08, 4.3, 0, 0, 0, -0.05, 0.37, 2.6, 0.37);
  b.add(TRUNK, p.bark, 0.2, 6.5, 0, 0, 0, -0.1, 0.28, 2.2, 0.28);
  for (let i = 0; i < 5; i++) { // Brettwurzeln
    b.push(0, 0, 0, 0, i * 1.26 + 0.3, 0);
    b.add(CONE4, p.trunkDark, 0, 0.42, 0.55, 1.35, 0, 0, 0.13, 1.5, 0.75);
    b.pop();
  }
  b.stick(CYL5, p.trunk, 0.1, 5.4, 0, 1.9, 7.2, 0.6, 0.16, 0.1);
  b.stick(CYL5, p.trunk, 0.1, 5.9, 0, -1.6, 7.4, -0.8, 0.15, 0.09);
  b.stick(CYL5, p.trunk, 0.2, 6.4, 0, 0.4, 7.8, 1.9, 0.13, 0.08);
  b.ao = 0.45;
  const crowns = [[0, 8.4, 0, 2.6], [1.9, 7.8, 0.6, 2.0], [-1.7, 7.9, -0.8, 2.0], [0.4, 8.1, 2.0, 1.9], [-0.5, 8.0, -2.1, 1.8], [0.6, 9.3, -0.2, 1.7], [-1.2, 8.9, 1.2, 1.5]];
  for (const c of crowns) b.add(ICO, spick(p.canopy), c[0], c[1], c[2], sr(), sr() * 3, 0, c[3] * 1.15, c[3] * 0.62, c[3] * 1.15);
  b.ao = 0;
  // haengende Blaetter am Kronenrand
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * TAU;
    b.push(Math.cos(a) * 2.6, 7.3, Math.sin(a) * 2.6, 0, -a + PI / 2, 0);
    b.add(LEAF, spick(p.leaf), 0, 0, 0, 1.2, 0, 0, 0.9, 1, 1.3);
    b.pop();
  }
  return b.build();
}
function palmGeo(p) {
  const b = new GB(0.07);
  let x = 0, y = 0;
  for (let i = 0; i < 7; i++) {
    const nx = x + 0.06 + i * 0.045, ny = y + 0.95;
    b.stick(CYL7, i % 2 ? p.bark : p.trunk, x, y, 0, nx, ny, 0, 0.2 - i * 0.011, 0.19 - i * 0.011);
    x = nx; y = ny;
  }
  b.push(x, y, 0);
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * TAU + 0.2;
    b.push(0, 0, 0, 0, a, 0);
    b.add(FROND, i % 2 ? p.leaf[1] : p.leaf[2], 0, 0, 0, -0.32 - (i % 3) * 0.12, 0, 0, 1.1, 2.1, 3.2);
    b.pop();
  }
  b.add(SPH6, '#6b4a2a', 0.18, -0.25, 0.1, 0, 0, 0, 0.17);
  b.add(SPH6, '#5a3d22', -0.12, -0.28, 0.12, 0, 0, 0, 0.16);
  b.add(SPH6, '#6b4a2a', 0, -0.26, -0.18, 0, 0, 0, 0.16);
  b.pop();
  return b.build();
}
function bananaGeo(p) {
  const b = new GB(0.06);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TAU + sr() * 0.5;
    const h = 1.0 + sr() * 1.1;
    b.push(0, 0, 0, 0, a, 0);
    b.stick(CYL5, p.leafLight[0], 0, 0, 0, 0, h, 0.35, 0.07, 0.05);
    b.add(LEAF_W, spick(p.leafLight), 0, h, 0.35, -0.55 + sr() * 0.3, 0, (sr() - 0.5) * 0.4, 1.0, 1.3, 2.0);
    b.pop();
  }
  return b.build();
}
function fernGeo(p) {
  const b = new GB(0.08);
  b.add(SPH6, p.leafDark, 0, 0.1, 0, 0, 0, 0, 0.25, 0.18, 0.25);
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * TAU + sr() * 0.3;
    b.push(0, 0.12, 0, 0, a, 0);
    b.add(LEAF_N, i % 2 ? p.leaf[2] : p.leaf[4], 0, 0, 0, -0.65 - sr() * 0.3, 0, 0, 1.0, 1.3, 1.5);
    b.pop();
  }
  return b.build();
}
function bushGeo(p) {
  const b = new GB(0.1);
  b.ao = 0.4;
  b.add(ICO, p.leaf[0], 0, 0.6, 0, 0, 0, 0, 1.0, 0.8, 1.0);
  b.add(ICO, p.leaf[1], 0.75, 0.45, 0.25, 0, 1, 0, 0.72, 0.6, 0.72);
  b.add(ICO, p.leaf[3], -0.7, 0.4, -0.2, 0, 2, 0, 0.7, 0.55, 0.7);
  b.add(ICO, p.leaf[2], 0.1, 1.05, -0.2, 0, 2, 0, 0.6, 0.5, 0.6);
  b.ao = 0;
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * TAU;
    b.push(Math.cos(a) * 0.8, 0.5, Math.sin(a) * 0.8, 0, -a + PI / 2, 0);
    b.add(LEAF, spick(p.leafLight), 0, 0, 0, -0.2, 0, 0, 0.8, 1, 0.9);
    b.pop();
  }
  for (let i = 0; i < 6; i++) b.add(OCTA, i % 2 ? p.flower[4] : p.flower[0], sr2(-0.8, 0.8), sr2(0.6, 1.2), sr2(-0.8, 0.8), 0, 0, 0, 0.08);
  return b.build();
}
function flowerGeo(p) {
  const b = new GB(0.05);
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * TAU;
    b.push(0, 0.05, 0, 0, a, 0);
    b.add(LEAF, spick(p.leaf), 0, 0, 0, -0.5, 0, 0, 0.7, 0.8, 1.1);
    b.pop();
  }
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * TAU + 0.6, r = 0.25 + sr() * 0.35, h = 0.55 + sr() * 0.55;
    const fx = Math.cos(a) * r, fz = Math.sin(a) * r;
    const col = p.flower[i % p.flower.length];
    b.stick(CYL5, p.leaf[3], 0, 0, 0, fx, h, fz, 0.025);
    b.push(fx, h, fz, 0.3, a, 0);
    for (let k = 0; k < 5; k++) {
      const pa = k / 5 * TAU;
      b.add(OCTA, col, Math.cos(pa) * 0.11, 0, Math.sin(pa) * 0.11, 0, -pa, 0, 0.11, 0.035, 0.07);
    }
    b.add(ICO, '#ffe14a', 0, 0.03, 0, 0, 0, 0, 0.05);
    b.pop();
  }
  return b.build();
}
function heliconiaGeo(p) {
  const b = new GB(0.05);
  for (let i = 0; i < 4; i++) {
    b.push(0, 0, 0, 0, i * 1.6, 0);
    b.stick(CYL5, p.leaf[3], 0, 0, 0, 0, 1.2, 0.25, 0.04);
    b.add(LEAF_W, spick(p.leaf), 0, 1.2, 0.25, -0.7, 0, 0, 0.6, 1, 1.3);
    b.pop();
  }
  b.stick(CYL5, p.leaf[3], 0, 0, 0, 0.1, 1.9, 0, 0.04);
  for (let i = 0; i < 6; i++) {
    const s = i % 2 ? 1 : -1;
    b.add(CONE4, i % 2 ? '#ff3a2a' : '#ff5a1a', 0.1 + s * 0.16, 1.85 - i * 0.16, 0, 0, 0, s * 1.2, 0.07, 0.36, 0.05);
    b.add(ICO, '#ffd23a', 0.1 + s * 0.3, 1.85 - i * 0.16 - 0.06, 0, 0, 0, 0, 0.04);
  }
  return b.build();
}
function rockGeo(p) {
  const b = new GB(0.12);
  b.add(DODE, p.rock, 0, 0.45, 0, 0.3, 0.7, 0.1, 0.85, 0.6, 0.7);
  b.add(DODE, p.rockDark, 0.75, 0.25, 0.3, 0, 1.2, 0, 0.45, 0.35, 0.42);
  b.add(DODE, p.rock, -0.6, 0.2, -0.3, 0.5, 0.2, 0, 0.38, 0.28, 0.36);
  b.add(ICO, p.moss, 0, 0.9, 0, 0, 0, 0, 0.62, 0.17, 0.55);
  b.add(ICO, p.moss, 0.75, 0.55, 0.3, 0, 0, 0, 0.32, 0.1, 0.3);
  for (let i = 0; i < 3; i++) {
    b.push(-0.4, 0.1, 0.4, 0, i * 1.1 + 2, 0);
    b.add(LEAF_N, p.leaf[4], 0, 0, 0, -0.6, 0, 0, 0.8, 1, 0.9);
    b.pop();
  }
  return b.build();
}
// Dichte Dschungel-Wand fuer +x-Seite (lokal x -2..6), deckt ein Segment ab
function wallGeo(p) {
  const b = new GB(0.1);
  for (let i = 0; i < 9; i++) {
    const x = sr2(0.5, 5.5), z = sr2(-SEG / 2, SEG / 2), h = sr2(7, 11), r = sr2(0.25, 0.5);
    b.add(TRUNK, spick([p.trunk, p.trunkDark, p.bark]), x, h / 2, z, 0, 0, sr2(-0.08, 0.08), r, h, r);
  }
  b.ao = 0.45;
  for (let i = 0; i < 12; i++) b.add(ICO, spick(p.leaf), sr2(-1.4, 1.6), sr2(0.5, 1.8), -SEG / 2 + (i + sr()) / 12 * SEG, sr(), sr() * 3, 0, sr2(1.1, 1.7), sr2(0.8, 1.3), sr2(1.2, 1.8));
  for (let i = 0; i < 14; i++) b.add(ICO, spick(p.canopy), sr2(0.5, 5.5), sr2(3.2, 6.5), -SEG / 2 + (i + sr()) / 14 * SEG, sr(), sr() * 3, 0, sr2(1.8, 2.6), sr2(1.2, 1.8), sr2(1.8, 2.6));
  for (let i = 0; i < 9; i++) b.add(ICO, spick(p.canopy), sr2(1.5, 6.5), sr2(7.5, 10.5), -SEG / 2 + (i + sr()) / 9 * SEG, sr(), sr() * 3, 0, sr2(2.2, 3.0), sr2(1.3, 1.9), sr2(2.2, 3.0));
  b.ao = 0;
  for (let i = 0; i < 10; i++) { // grosse Blaetter vorne
    b.push(sr2(-2.2, -1.2), sr2(0.2, 1.2), -SEG / 2 + (i + sr()) / 10 * SEG, 0, -PI / 2 + sr2(-0.6, 0.6), 0);
    b.add(LEAF_W, spick(p.leafLight), 0, 0, 0, -0.4, 0, 0, 1.1, 1.2, 1.9);
    b.pop();
  }
  return b.build();
}
// Kronendach ueber dem Weg (beide Seiten, Mitte offen)
function canopyGeo(p) {
  const b = new GB(0.1);
  b.ao = 0.55;
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const ax = sr2(4.2, 12), z = -SEG / 2 + (i + sr()) / 9 * SEG;
      b.add(ICO, spick(p.canopy), s * ax, 10.2 + (ax - 4) * 0.2 + sr2(-0.4, 0.6), z, sr(), sr() * 3, 0, sr2(2.3, 3.2), sr2(0.8, 1.2), sr2(2.3, 3.2));
    }
  }
  b.ao = 0;
  for (const s of [-1, 1]) {
    b.stick(CYL5, p.trunk, s * 11, 6.5, sr2(-6, 6), s * 4.5, 10.2, sr2(-6, 6), 0.22, 0.12);
    for (let i = 0; i < 6; i++) {
      b.push(s * sr2(4.0, 6.0), sr2(8.6, 9.4), -SEG / 2 + (i + sr()) / 6 * SEG, 0, sr() * TAU, 0);
      b.add(LEAF, spick(p.leaf), 0, 0, 0, 1.15, 0, 0, 0.9, 1, 1.5);
      b.pop();
    }
  }
  return b.build();
}
// Liane (haengt von y=0 nach unten)
function vineGeo(p) {
  const b = new GB(0.08);
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < 8; i++) {
    const nx = x + sr2(-0.12, 0.12), ny = y - 0.75, nz = z + sr2(-0.1, 0.1);
    b.stick(CYL5, '#4f7a2e', x, y, z, nx, ny, nz, 0.045);
    b.push(nx, ny, nz, 0, sr() * TAU, 0);
    b.add(LEAF, spick(p.leaf), 0, 0, 0, 0.6, 0, 0, 0.35, 0.35, 0.45);
    b.add(LEAF, spick(p.leaf), 0, 0.2, 0, 0.6, PI, 0, 0.3, 0.3, 0.4);
    b.pop();
    x = nx; y = ny; z = nz;
  }
  return b.build();
}
// Liane quer ueber den Weg (Enden bei y=0, Durchhang ~2.6 m)
function swagGeo(p) {
  const b = new GB(0.08);
  const N = 14;
  let px = -8, py = 0;
  for (let i = 1; i <= N; i++) {
    const t = i / N, x = -8 + 16 * t, y = -2.6 * (1 - (2 * t - 1) * (2 * t - 1));
    b.stick(CYL5, '#557d30', px, py, 0, x, y, 0, 0.07);
    if (i % 2) {
      b.push(x, y, 0, 0, sr() * TAU, 0);
      b.add(LEAF, spick(p.leaf), 0, 0, 0, 0.9, 0, 0, 0.45, 0.45, 0.6);
      b.pop();
    }
    px = x; py = y;
  }
  b.stick(CYL5, '#557d30', -3, -2.0, 0, -3.2, -3.4, 0.1, 0.035);
  b.stick(CYL5, '#557d30', 2.5, -2.2, 0, 2.6, -3.3, -0.1, 0.035);
  return b.build();
}
function bgTreeGeo(p) {
  const b = new GB(0.08);
  b.add(TRUNK, p.bgTrunk, 0, 7, 0, 0, 0, 0, 0.75, 14, 0.75);
  b.ao = 0.35;
  b.add(ICO, p.bg, 0, 15, 0, 0, 0, 0, 4.6, 3.2, 4.6);
  b.add(ICO, p.bg, 3.2, 13.6, 1, 1, 0, 0, 3.2, 2.4, 3.2);
  b.add(ICO, p.bg, -3, 13.9, -0.8, 2, 0, 0, 3.4, 2.4, 3.4);
  b.add(ICO, p.bg, 0.4, 17.2, -0.5, 0.5, 0, 0, 3, 2.2, 3);
  return b.build();
}
function planksGeo(p) {
  const b = new GB(0.12);
  for (let i = 0; i < 14; i++) {
    const z = -3 + i * 0.45;
    b.add(BOX, sr() < 0.3 ? p.plankDark : p.plank, sr2(-0.08, 0.08), 0.035, z, 0, sr2(-0.04, 0.04), 0, PATH_HALF * 2 - 0.1, 0.07, 0.39);
  }
  for (const s of [-1, 1]) b.add(CYL7, p.plankDark, s * (PATH_HALF - 0.1), 0.06, 0, PI / 2, 0, 0, 0.11, 6.5, 0.11);
  return b.build();
}
function stonesGeo(p) {
  const b = new GB(0.15);
  for (let z = -3; z < 3; z += 0.8) {
    for (let x = -PATH_HALF + 0.45; x < PATH_HALF - 0.3; x += 0.85) {
      if (sr() < 0.18) continue;
      b.add(BOX, sr() < 0.25 ? p.rockDark : p.stone, x + sr2(-0.08, 0.08), 0.02, z + sr2(-0.08, 0.08), 0, sr2(-0.2, 0.2), 0, sr2(0.6, 0.75), 0.06, sr2(0.55, 0.7));
    }
  }
  return b.build();
}

// ---------- Tempel-Archetypen ----------
function pillarGeo(p) {
  const b = new GB(0.08);
  const c = p.ruin;
  b.add(BOX, c[3], 0, 0.25, 0, 0, 0.1, 0, 1.3, 0.5, 1.3);
  for (let i = 0; i < 4; i++) b.add(CYL10, c[i % 3], 0, 0.5 + i * 1.05 + 0.5, 0, 0, i * 0.4, 0, 0.48 - i * 0.02, 1.02, 0.48 - i * 0.02);
  b.add(BOX, c[2], 0, 4.85, 0, 0, 0.2, 0, 1.4, 0.45, 1.4);
  b.add(BOX, c[4], 0, 5.25, 0, 0, 0.2, 0, 1.1, 0.35, 1.1);
  b.ao = 0.3;
  b.add(ICO, p.moss, 0, 5.5, 0, 0, 0, 0, 0.8, 0.3, 0.8);
  b.add(ICO, p.moss, 0.4, 0.55, 0.4, 0, 0, 0, 0.5, 0.3, 0.5);
  b.ao = 0;
  for (let i = 0; i < 5; i++) { // Ranken am Pfeiler
    b.push(0, 5.1 - i * 0.8, 0, 0, i * 1.3, 0);
    b.add(LEAF, spick(p.leaf), 0, 0, 0.45, 0.9, 0, 0, 0.5, 0.5, 0.7);
    b.pop();
  }
  b.stick(CYL5, '#557d30', 0.45, 5.0, 0.1, 0.5, 1.5, 0.3, 0.04);
  return b.build();
}
function pillarBrokenGeo(p) {
  const b = new GB(0.08);
  const c = p.ruin;
  b.add(BOX, c[3], 0, 0.25, 0, 0, 0.3, 0, 1.3, 0.5, 1.3);
  b.add(CYL10, c[0], 0, 1.0, 0, 0, 0, 0, 0.46, 1.1, 0.46);
  b.add(CYL10, c[1], 0.05, 1.9, 0, 0.12, 0, 0.1, 0.44, 0.75, 0.44);
  b.add(CYL10, c[2], 1.3, 0.42, 0.6, PI / 2, 0.6, 0.15, 0.44, 1.0, 0.44);
  b.add(BOX, c[4], -0.9, 0.2, 0.7, 0.2, 0.7, 0.1, 0.5, 0.35, 0.45);
  b.add(ICO, p.moss, 0.05, 2.3, 0, 0, 0, 0, 0.5, 0.18, 0.5);
  b.add(ICO, p.moss, 1.3, 0.8, 0.6, 0, 0, 0, 0.45, 0.14, 0.45);
  for (let i = 0; i < 4; i++) {
    b.push(-0.2, 0.1, -0.5, 0, i * 1.5, 0);
    b.add(LEAF_N, p.leaf[4], 0, 0, 0, -0.6, 0, 0, 0.9, 1.2, 1.3);
    b.pop();
  }
  return b.build();
}
function statueGeo(p) {
  const b = new GB(0.08);
  const c = p.ruin;
  b.add(BOX, c[3], 0, 0.4, 0, 0, 0, 0, 2.2, 0.8, 1.8);
  b.add(BOX, c[0], 0, 1.4, 0, 0, 0, 0, 1.7, 1.2, 1.3);       // Koerper
  b.add(BOX, c[2], 0, 2.65, 0.05, 0, 0, 0, 1.9, 1.5, 1.5);    // Kopf
  b.add(BOX, c[4], 0, 3.55, 0, 0, 0, 0, 2.3, 0.35, 1.5);      // Kopfschmuck
  b.add(BOX, c[1], 0, 3.95, -0.1, 0, 0, 0, 1.4, 0.5, 1.0);
  for (const s of [-1, 1]) {
    b.add(BOX, '#3a3630', s * 0.42, 2.85, 0.8, 0, 0, 0, 0.34, 0.2, 0.06);  // Augen
    b.add(CYL10, c[1], s * 1.05, 2.6, 0.05, 0, 0, PI / 2, 0.28, 0.2, 0.28); // Ohrpflock
    b.add(BOX, c[1], s * 0.8, 1.0, 0.75, 0, 0, 0, 0.35, 0.3, 0.5);          // Haende
  }
  b.add(BOX, c[1], 0, 2.55, 0.85, 0, 0, 0, 0.3, 0.45, 0.2);   // Nase
  b.add(BOX, '#4a443c', 0, 2.15, 0.8, 0, 0, 0, 0.8, 0.16, 0.06); // Mund
  b.add(ICO, p.moss, 0.2, 4.25, -0.1, 0, 0, 0, 0.8, 0.25, 0.6);
  b.add(ICO, p.moss, -0.8, 0.85, 0.5, 0, 0, 0, 0.6, 0.2, 0.5);
  for (let i = 0; i < 4; i++) {
    b.push(0.9, 4.1, 0.3 - i * 0.3, 0, PI / 2, 0);
    b.add(LEAF, spick(p.leaf), 0, 0, 0, 1.0, 0, 0, 0.5, 0.6, 0.9);
    b.pop();
  }
  return b.build();
}
// Ruinenmauer, ueberwuchert (Ersatz fuer die Dschungel-Wand, +x-Seite)
function ruinWallGeo(p) {
  const b = new GB(0.09);
  const c = p.ruin;
  for (let z = -SEG / 2; z < SEG / 2; z += 1.25) {
    const h = 2 + Math.floor(sr() * 4);
    for (let k = 0; k < h; k++) {
      if (k > 0 && sr() < 0.12) continue;
      b.add(BOX, spick(c), -0.6 + sr2(-0.06, 0.06), 0.35 + k * 0.7, z + (k % 2) * 0.3, 0, sr2(-0.05, 0.05), 0, 1.0, 0.68, 1.2);
    }
    if (sr() < 0.4) b.add(BOX, spick(c), -1.4, 0.2, z + sr2(-0.4, 0.4), sr(), sr(), 0.3, 0.5, 0.4, 0.5);
  }
  b.ao = 0.4;
  for (let i = 0; i < 10; i++) b.add(ICO, spick(p.leaf), sr2(-0.8, 0.4), sr2(2.2, 3.6), -SEG / 2 + (i + sr()) / 10 * SEG, sr(), sr(), 0, sr2(0.7, 1.1), sr2(0.35, 0.55), sr2(0.9, 1.4));
  for (let i = 0; i < 7; i++) {
    const x = sr2(1.5, 5.5), z = sr2(-SEG / 2, SEG / 2), h = sr2(7, 10);
    b.ao = 0;
    b.add(TRUNK, p.trunk, x, h / 2, z, 0, 0, 0, 0.35, h, 0.35);
  }
  b.ao = 0.45;
  for (let i = 0; i < 12; i++) b.add(ICO, spick(p.canopy), sr2(1, 6.5), sr2(4, 9.5), -SEG / 2 + (i + sr()) / 12 * SEG, sr(), sr() * 3, 0, sr2(2.0, 2.8), sr2(1.3, 1.9), sr2(2.0, 2.8));
  b.ao = 0;
  for (let i = 0; i < 10; i++) { // Ranken an der Mauer
    b.push(-1.15, sr2(1.2, 3.2), -SEG / 2 + (i + sr()) / 10 * SEG, 0, -PI / 2 + sr2(-0.5, 0.5), 0);
    b.add(LEAF, spick(p.leaf), 0, 0, 0, 1.0, 0, 0, 0.5, 0.6, 0.9);
    b.pop();
  }
  return b.build();
}
// Steinbogen ueber dem Weg
function archGeo(p) {
  const b = new GB(0.08);
  const c = p.ruin;
  for (const s of [-1, 1]) {
    b.add(BOX, c[3], s * 4.7, 0.3, 0, 0, 0, 0, 1.5, 0.6, 1.5);
    for (let k = 0; k < 6; k++) b.add(BOX, c[k % 5], s * 4.7, 0.6 + k * 1.05 + 0.52, 0, 0, sr2(-0.04, 0.04), 0, 1.1, 1.03, 1.1);
    b.add(ICO, p.moss, s * 4.7, 0.7, 0.6, 0, 0, 0, 0.6, 0.3, 0.5);
  }
  b.add(BOX, c[2], 0, 7.25, 0, 0, 0, 0, 11, 0.9, 1.4);
  b.add(BOX, '#b0503a', 0, 7.25, 0.71, 0, 0, 0, 7, 0.22, 0.04);
  b.add(BOX, c[4], 0, 7.95, 0, 0, 0, 0, 3.2, 0.6, 1.2);
  b.add(BOX, '#3a3630', -0.55, 8.0, 0.61, 0, 0, 0, 0.4, 0.18, 0.04);
  b.add(BOX, '#3a3630', 0.55, 8.0, 0.61, 0, 0, 0, 0.4, 0.18, 0.04);
  b.ao = 0.4;
  for (let i = 0; i < 6; i++) b.add(ICO, spick(p.leaf), sr2(-5, 5), 7.8, sr2(-0.5, 0.5), 0, sr(), 0, sr2(0.8, 1.3), 0.4, 0.8);
  b.ao = 0;
  for (let i = 0; i < 6; i++) {
    const x = sr2(-5.2, 5.2) * (i % 2 ? 1 : 0.7) + (i % 2 ? 0 : (i < 3 ? -3.6 : 3.6));
    b.stick(CYL5, '#557d30', x, 6.8, 0.6, x + sr2(-0.1, 0.1), 5.6, 0.62, 0.035);
    b.push(x, 5.7, 0.62, 0, sr(), 0);
    b.add(LEAF, spick(p.leaf), 0, 0, 0, 0.9, 0, 0, 0.4, 0.4, 0.55);
    b.pop();
  }
  return b.build();
}
function pyramidGeo(p) {
  const b = new GB(0.06);
  const c = p.ruin;
  for (let k = 0; k < 6; k++) {
    const w = 14 - k * 2.1;
    b.add(BOX, k % 2 ? c[4] : c[3], 0, k * 2 + 1, 0, 0, 0, 0, w, 2, w);
  }
  b.add(BOX, c[2], 0, 13.2, 0, 0, 0, 0, 2.6, 2.4, 2.6);
  b.add(BOX, '#2e2a26', 0, 13.0, 1.31, 0, 0, 0, 1.0, 1.4, 0.04);
  b.ao = 0.4;
  for (let i = 0; i < 9; i++) b.add(ICO, spick(p.leaf), sr2(-6, 6), sr2(1.5, 9), sr2(-6, 6), 0, sr(), 0, sr2(1.5, 2.4), sr2(0.8, 1.2), sr2(1.5, 2.4));
  return b.build();
}
function rubbleGeo(p) {
  const b = new GB(0.1);
  const c = p.ruin;
  b.add(BOX, c[0], 0, 0.3, 0, 0.1, 0.4, 0.05, 1.0, 0.6, 0.8);
  b.add(BOX, c[2], 0.8, 0.22, 0.4, 0.3, 1.0, 0.2, 0.6, 0.45, 0.55);
  b.add(BOX, c[4], -0.6, 0.18, -0.4, 0.2, 0.2, 0.4, 0.5, 0.36, 0.45);
  b.add(ICO, p.moss, 0, 0.62, 0, 0, 0, 0, 0.5, 0.12, 0.42);
  for (let i = 0; i < 3; i++) {
    b.push(0.3, 0.1, -0.5, 0, i * 1.2 + 1, 0);
    b.add(LEAF_N, p.leaf[4], 0, 0, 0, -0.6, 0, 0, 0.8, 1, 1);
    b.pop();
  }
  return b.build();
}

// ---------- Boden je Segment (Weg + Waldboden) ----------
function groundGeo(p, stoneTiles) {
  const b = new GB(0.06);
  const hz = SEG / 2;
  // Waldboden: Streifen links/rechts mit leichten Huegeln (periodisch -> nahtlos)
  for (const s of [-1, 1]) {
    const nx = 10, nz = 6, x0 = PATH_HALF + 0.3, x1 = 44;
    const g = new THREE.PlaneGeometry(1, 1, nx, nz);
    g.rotateX(-PI / 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) + 0.5, w = pos.getZ(i);
      const t = Math.pow(u, 1.6);
      const x = s * (x0 + t * (x1 - x0)), z = w * SEG;
      const hh = u === 0 ? -0.02 : (0.15 + 0.5 * t) * (0.6 + 0.4 * Math.sin(x * 0.7 + 1.3) * Math.cos(z / SEG * TAU * 2));
      pos.setXYZ(i, x, hh, z);
    }
    if (s < 0) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const tq = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = tq; } }
    b.facet = 0.14;
    // Farbflecken: mehrere Teilstuecke mit zufaelliger Bodenfarbe
    b.add(g, spick(p.floor));
  }
  // Wegrand (dunkle Erde, leicht erhoeht) und Grasbueschel
  b.facet = 0.1;
  for (const s of [-1, 1]) {
    b.add(BOX, p.pathEdge, s * (PATH_HALF + 0.05), -0.02, 0, 0, 0, 0, 0.7, 0.1, SEG);
    for (let i = 0; i < 26; i++) {
      const z = -hz + (i + sr()) / 26 * SEG;
      b.add(CONE4, sr() < 0.5 ? p.tuft : spick(p.leafLight), s * (PATH_HALF + sr2(0.0, 0.45)), 0.18, z, sr2(-0.3, 0.3), sr(), s * 0.25, sr2(0.12, 0.2), sr2(0.35, 0.6), sr2(0.12, 0.2));
    }
    for (let i = 0; i < 4; i++) { // Wurzeln am Rand
      const z = -hz + (i + sr()) / 4 * SEG;
      b.stick(CYL5, p.trunkDark, s * (PATH_HALF + 1.2), 0.15, z, s * (PATH_HALF - 0.15), -0.02, z + sr2(-0.8, 0.8), 0.09, 0.05);
    }
  }
  if (!stoneTiles) {
    // Erdweg: Spurmitten heller (ausgetreten), Trenner dunkler mit Steinchen
    b.facet = 0.07;
    const lw = L.LANE_WIDTH;
    for (let ln = -1; ln <= 1; ln++) {
      const g = new THREE.PlaneGeometry(lw - 0.24, SEG, 2, 8);
      g.rotateX(-PI / 2);
      b.add(g, p.pathLight, ln * lw, 0.0, 0);
    }
    for (const s of [-1, 1]) {
      const g = new THREE.PlaneGeometry(0.24, SEG, 1, 8); g.rotateX(-PI / 2);
      b.add(g, p.pathDark, s * lw / 2, 0.0, 0);
      const g2 = new THREE.PlaneGeometry(PATH_HALF - lw * 1.5 + 0.12, SEG, 1, 8); g2.rotateX(-PI / 2);
      b.add(g2, p.path, s * (lw * 1.5 - 0.12 + (PATH_HALF - lw * 1.5 + 0.12) / 2), 0.0, 0);
      b.facet = 0.15;
      for (let z = -hz + 0.6; z < hz; z += 1.25) {
        b.add(ICO, sr() < 0.5 ? p.stone : p.rockDark, s * lw / 2 + sr2(-0.05, 0.05), 0.0, z + sr2(-0.2, 0.2), 0, sr(), 0, sr2(0.12, 0.17), 0.05, sr2(0.15, 0.24));
      }
      b.facet = 0.07;
    }
    // ein paar Flecken / Steinchen auf dem Weg
    b.facet = 0.1;
    for (let i = 0; i < 14; i++) { // Laub und Kiesel
      const leaf = sr() < 0.55;
      b.add(leaf ? ICO : DODE, leaf ? spick([p.tuft, p.leaf[3], "#8a7a3a", "#a0703a"]) : p.stone, sr2(-3.2, 3.2), 0.0, sr2(-hz, hz), 0, sr() * 3, 0, leaf ? sr2(0.1, 0.18) : sr2(0.06, 0.1), 0.025, leaf ? sr2(0.06, 0.1) : sr2(0.06, 0.1));
    }
  } else {
    // Steinplatten-Weg (Tempel): Platten je Spur, dunkle Fugen, Spurtrenner als Bordsteine
    const g = new THREE.PlaneGeometry(PATH_HALF * 2, SEG, 1, 1); g.rotateX(-PI / 2);
    b.facet = 0;
    b.add(g, '#4a5a3a', 0, -0.03, 0); // Fugen (Moos)
    b.facet = 0.1;
    const lw = L.LANE_WIDTH;
    for (let z = -hz + 0.5; z < hz; z += 1.0) {
      for (let ln = -1; ln <= 1; ln++) {
        for (let k = 0; k < 2; k++) {
          const x = ln * lw + (k ? 0.5 : -0.5) * (lw - 0.25) / 2 * 1.0 + (k ? 0.02 : -0.02);
          b.add(BOX, sr() < 0.2 ? p.pathDark : (sr() < 0.5 ? p.path : p.pathLight), x, -0.02, z + ((ln + 1) % 2) * 0.0, 0, sr2(-0.03, 0.03), 0, (lw - 0.3) / 2, 0.06, 0.92);
        }
      }
      for (const s of [-1, 1]) {
        b.add(BOX, p.pathDark, s * lw / 2, 0.0, z, 0, 0, 0, 0.18, 0.06, 0.95);
        b.add(BOX, p.rockDark, s * (PATH_HALF - 0.12), 0.06, z, 0, 0, 0, 0.32, 0.18, 0.96);
      }
    }
    b.facet = 0.1;
    for (let i = 0; i < 8; i++) b.add(ICO, p.moss, sr2(-3.2, 3.2), 0.0, sr2(-hz, hz), 0, sr(), 0, sr2(0.2, 0.4), 0.03, sr2(0.2, 0.4));
  }
  return b.build();
}

// ---------- Hindernisse (gut lesbare Silhouetten + Farbsignale) ----------
// Alle Modelle sind auf o.z zentriert und bleiben in ihrer Spur (|x| < LANE_WIDTH/2 = 1.1 m,
// inkl. Gier-/Groessen-Streuung in syncObstacles), damit Nachbar-Hindernisse nicht ineinander ragen.
// LOW: umgestuerzter Stamm mit Pilzen (springen). Oberkante ~0.92-1.0 m (Logik LOW_TOP 0.95).
function lowGeo() {
  const b = new GB(0.08);
  b.add(CYL10, '#7a4f2c', 0, 0.42, 0, 0, 0, PI / 2, 0.42, 1.9, 0.42);
  b.add(CYL10, '#8c5c34', 0, 0.72, 0.02, 0, 0, PI / 2, 0.2, 1.76, 0.2); // heller Oberkante-Akzent
  for (const s of [-1, 1]) {
    b.add(CYL10, '#e2c08a', s * 0.955, 0.42, 0, 0, 0, PI / 2, 0.38, 0.04, 0.38); // Schnittflaeche
    b.add(CYL10, '#b88a52', s * 0.975, 0.42, 0, 0, 0, PI / 2, 0.22, 0.03, 0.22);
  }
  b.stick(CYL5, '#6a4426', -0.5, 0.65, 0, -0.7, 1.02, -0.15, 0.08, 0.05); // Aststummel
  b.add(ICO, '#5cbf3a', 0.4, 0.82, -0.05, 0, 0, 0, 0.42, 0.12, 0.3);   // Moos
  b.add(ICO, '#4caa34', -0.3, 0.82, 0.1, 0, 0, 0, 0.3, 0.1, 0.26);
  // leuchtend orange Pilze vorne (Farbsignal LOW)
  for (const m of [[0.15, 0.25], [0.5, 0.18], [-0.6, 0.2]]) {
    b.add(CYL5, '#f2e6cf', m[0], 0.82, 0.22, 0, 0, 0, 0.035, 0.12, 0.035);
    b.add(SPH6, '#ff6a1a', m[0], 0.9, 0.22, 0, 0, 0, m[1], m[1] * 0.5, m[1]);
    b.add(ICO, '#fff3d0', m[0] + 0.05, 0.96, 0.22 + m[1] * 0.5, 0, 0, 0, 0.03);
  }
  // Wurzelstock an einer Seite (bleibt in der Spur)
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * TAU;
    b.stick(CYL5, '#5e3d22', -0.96, 0.42, 0, -1.03, 0.42 + Math.sin(a) * 0.46, Math.cos(a) * 0.46, 0.075, 0.03);
  }
  return b.build();
}
// HIGH: Ast-Tor (rutschen). Lichte Hoehe unter dem Balken ~1.1 m: stehend (1.7 m) passt man
// sichtbar nicht drunter, die Rutsch-Pose (< ~0.85 m) klar (Logik HIGH_GAP 0.9).
const HIGH_BEAM_Y = 1.38, HIGH_BEAM_R = 0.28;
function highGeo() {
  const b = new GB(0.08);
  const BY = HIGH_BEAM_Y;
  for (const s of [-1, 1]) { // Pfosten: zwei Baumstaemme mit Wurzeln, oben Blattbuesche
    b.add(TRUNK, '#5a3c24', s * 0.92, 1.45, 0, 0, 0, s * 0.04, 0.15, 2.9, 0.15);
    for (const r of [[-0.32, 0.36], [-0.3, -0.38], [0.1, 0.42], [0.08, -0.4]]) b.stick(CYL5, '#4a3020', s * 0.92, 0.32, 0, s * (0.92 + r[0]), 0.0, r[1], 0.075, 0.035);
    b.ao = 0.35;
    b.add(ICO, '#3aa83a', s * 0.86, 2.95, 0, 0.3, s, 0, 0.48, 0.4, 0.46);
    b.ao = 0;
  }
  b.add(CYL10, '#7a4f2c', 0, BY, 0, 0, 0, PI / 2, HIGH_BEAM_R, 1.98, HIGH_BEAM_R);   // Hauptbalken (Unterkante ~1.1 m)
  b.add(CYL10, '#9a6a3c', 0, BY + 0.22, -0.05, 0, 0, PI / 2, 0.12, 1.86, 0.12);      // heller Oberkante-Akzent
  b.add(CYL10, '#6a4426', 0.03, 2.25, 0.02, 0, 0, PI / 2 + 0.06, 0.16, 1.9, 0.16);  // oberer Querast
  for (const s of [-1, 1]) b.add(CYL10, '#e2c08a', s * 0.995, BY, 0, 0, 0, PI / 2, HIGH_BEAM_R - 0.03, 0.02, HIGH_BEAM_R - 0.03);
  // Blattgirlande + pinke Blueten (Farbsignal HIGH), alles ueber dem Balken
  b.ao = 0.3;
  for (let i = 0; i < 5; i++) b.add(ICO, i % 2 ? '#4cbc3e' : '#3aa83a', -0.8 + i * 0.4, BY + 0.38 + (i % 2) * 0.12, 0.02, i, i, 0, 0.3, 0.22, 0.28);
  b.ao = 0;
  for (let i = 0; i < 6; i++) { // Blaetter haengen vorn ueber den Balken, Spitzen bleiben ueber ~1.1 m
    b.push(-0.82 + i * 0.33, BY + 0.34, 0.22, 0, PI * (i % 2 ? 0.1 : -0.1), 0);
    b.add(LEAF, i % 2 ? '#62cc4a' : '#46b23c', 0, 0, 0, 0.62, 0, 0, 0.5, 0.5, 0.62);
    b.pop();
  }
  for (let i = 0; i < 5; i++) b.add(ICO, i % 2 ? '#ff4fb0' : '#ff7ad0', -0.8 + i * 0.4, BY + 0.58, 0.28, 0, 0, 0, 0.12, 0.09, 0.07);
  return b.build();
}
// BLOCK: Steintotem mit Bemalung (Spur wechseln). Breite inkl. Ohren ~2.0 m (in der Spur).
function blockGeo() {
  const b = new GB(0.08);
  b.add(BOX, '#6f6a60', 0, 0.2, 0, 0, 0, 0, 1.7, 0.4, 1.1);
  b.add(BOX, '#8e897d', 0, 1.0, 0, 0, 0, 0, 1.45, 1.2, 0.95);
  b.add(BOX, '#9c968a', 0, 2.05, 0, 0, 0, 0, 1.52, 0.95, 1.0);
  b.add(BOX, '#857f73', 0, 2.72, 0, 0, 0, 0, 1.12, 0.4, 0.8);
  for (const s of [-1, 1]) {
    b.add(BOX, '#857f73', s * 0.8, 2.15, 0, 0, 0, s * 0.3, 0.26, 0.5, 0.55); // Ohren/Fluegel
    b.add(BOX, '#d8432f', s * 0.73, 1.0, 0, 0, 0, 0, 0.04, 1.0, 0.8);        // rote Bemalung
  }
  b.add(BOX, '#d8432f', 0, 1.55, 0.49, 0, 0, 0, 1.3, 0.09, 0.03);
  b.add(BOX, '#2aa198', 0, 0.55, 0.49, 0, 0, 0, 1.3, 0.09, 0.03);
  b.add(BOX, '#6a645a', 0, 2.38, 0.52, 0, 0, 0, 1.3, 0.14, 0.12);   // Stirn
  b.add(BOX, '#3a352f', 0, 1.15, 0.48, 0, 0, 0, 0.8, 0.22, 0.04);   // Mund
  for (let i = 0; i < 4; i++) b.add(BOX, '#efe6d2', -0.3 + i * 0.2, 1.2, 0.5, 0, 0, 0, 0.1, 0.1, 0.03);
  b.add(BOX, '#7a7468', 0, 1.75, 0.55, 0, 0, 0, 0.22, 0.4, 0.15);   // Nase
  b.ao = 0.3;
  b.add(ICO, '#5cbf3a', 0.1, 2.97, 0, 0, 0, 0, 0.6, 0.2, 0.45);
  b.add(ICO, '#4caa34', -0.6, 0.45, 0.45, 0, 0, 0, 0.35, 0.2, 0.2);
  return b.build();
}
function blockGlowGeo() {
  const b = new GB(0);
  for (const s of [-1, 1]) {
    b.add(BOX, '#ffd23a', s * 0.36, 2.05, 0.51, 0, 0, 0, 0.32, 0.2, 0.04);
    b.add(BOX, '#ff8a1a', s * 0.36, 2.05, 0.525, 0, 0, 0, 0.14, 0.1, 0.02);
  }
  return b.build();
}

// ---------- Tier-Varianten (logic.js: OBSTACLE_VARIANTS) ----------
// Gleiche Regeln und Hitboxen wie die klassischen Hindernisse: Krokodil = LOW (springen), Adler/Flugzeug =
// HIGH (rutschen), Nashorn = BLOCK (Spur wechseln). Bewegliche Teile (Oberkiefer, Fluegel, Propeller, Kopf)
// sind eigene Geometrien mit dem Gelenk im Ursprung: im Lauf eigene InstancedMeshes, beim Absturz Teile
// eines Akteurs (Gruppen-Hierarchie), der das getroffene Hindernis ersetzt. Alle schauen nach +z (zur Figur,
// im Spiel um PI gedreht) und bleiben in ihrer Spur (|x| < 1.1 m).
const TAPER6 = new THREE.CylinderGeometry(0.55, 1, 1, 6); // verjuengt (oben schmal)
const TAPER10 = new THREE.CylinderGeometry(0.3, 1, 1, 10);
const CONE8 = new THREE.ConeGeometry(1, 1, 8);
const BLOOD_C = '#b0100f', BLOOD_D = '#7c0707';
// LOW: Krokodil liegt quer in der Spur (Kopf +x, Schwanz -x, |x| <= 1.05), Flanke +z zur Figur. Rumpf ~0.69 m,
// Rueckenschuppen ~0.82 m. Der Oberkiefer (Gelenk CROC_HINGE, dreht um z) oeffnet sich langsam.
const CROC_HINGE = [0.5, 0.26, 0];
const CC = { g: '#4f7d2b', gd: '#36561f', gl: '#68983a', belly: '#d2c98a', tooth: '#f7f2e0', mouth: '#d64f5d', eye: '#ffd23a' };
const crocTop = x => 0.36 + 0.33 * Math.sqrt(Math.max(0, 1 - Math.pow((x + 0.05) / 0.6, 2)));
function crocBodyGeo() {
  const b = new GB(0.08);
  b.ao = 0.3;
  b.add(SPH6, CC.g, -0.05, 0.36, 0, 0, 0, 0, 0.6, 0.33, 0.42);         // Rumpf
  b.add(SPH6, CC.g, 0.36, 0.33, 0, 0, 0, 0, 0.27, 0.27, 0.32);         // Schultern/Hals
  b.add(SPH6, CC.g, -0.5, 0.3, 0, 0, 0, 0, 0.28, 0.25, 0.33);          // Huefte
  b.ao = 0;
  b.add(SPH6, CC.belly, -0.03, 0.18, 0, 0, 0, 0, 0.56, 0.15, 0.37);    // Bauch
  b.add(CONE6, CC.g, -0.76, 0.24, 0, 0, 0, PI / 2, 0.22, 0.58, 0.18);  // Schwanz (Spitze x -1.05)
  for (let x = -0.5; x <= 0.37; x += 0.124) for (const s of [-1, 1]) b.add(CONE4, CC.gd, x, crocTop(x) - 0.015, s * 0.12, 0, 0.4, 0, 0.06, 0.15, 0.06); // Rueckenschuppen
  for (let i = 0; i < 5; i++) { const x = -0.52 - i * 0.1; b.add(CONE4, CC.gd, x, 0.24 + 0.22 * (x + 1.05) / 0.58, 0, 0, 0.4, 0, 0.04, 0.11 - i * 0.015, 0.04); }
  for (const lx of [0.3, -0.44]) for (const s of [-1, 1]) { // Beine seitlich gespreizt, Krallen
    b.stick(CYL5, CC.gd, lx, 0.24, s * 0.3, lx + 0.06, 0.05, s * 0.52, 0.075);
    b.add(SPH6, CC.g, lx + 0.08, 0.04, s * 0.54, 0, 0, 0, 0.11, 0.04, 0.09);
    for (let k = -1; k <= 1; k++) b.add(CONE4, CC.tooth, lx + 0.19, 0.035, s * 0.54 + k * 0.045, 0, 0, -PI / 2, 0.017, 0.08, 0.017);
  }
  // Unterkiefer liegt am Boden (x 0.49..1.05): rosa Maul, Zunge, Zaehne nach oben
  b.add(TAPER6, CC.gl, 0.77, 0.1, 0, 0, 0, -PI / 2, 0.1, 0.56, 0.2);
  b.add(BOX, CC.mouth, 0.76, 0.188, 0, 0, 0, -0.07, 0.48, 0.014, 0.26);
  b.add(SPH6, '#b8323f', 0.66, 0.195, 0, 0, 0, 0, 0.15, 0.03, 0.1);
  for (let k = 0; k < 6; k++) for (const s of [-1, 1]) b.add(CONE4, CC.tooth, 0.58 + k * 0.08, 0.215 - k * 0.007, s * (0.17 - k * 0.014), 0, 0, 0, 0.027, 0.09, 0.027);
  return b.build();
}
function crocJawGeo() { // Oberkiefer, Ursprung = CROC_HINGE
  const b = new GB(0.08);
  b.add(SPH6, CC.g, 0.04, 0.09, 0, 0, 0, 0, 0.17, 0.15, 0.23);            // Hinterkopf
  b.add(TAPER6, CC.g, 0.28, 0.045, 0, 0, 0, -PI / 2, 0.085, 0.54, 0.2);   // Schnauze bis x 1.05
  b.add(TAPER6, CC.gd, 0.25, 0.105, 0, 0, 0, -PI / 2, 0.035, 0.42, 0.1);  // Nasenruecken
  b.add(BOX, CC.mouth, 0.28, -0.03, 0, 0, 0, 0, 0.46, 0.014, 0.25);       // Gaumen
  for (const s of [-1, 1]) {
    b.add(SPH6, CC.gd, 0.08, 0.17, s * 0.1, 0, 0, 0, 0.085, 0.08, 0.08);     // Augenhoecker
    b.add(SPH6, CC.eye, 0.1, 0.185, s * 0.13, 0, 0, 0, 0.062, 0.062, 0.055); // Auge
    b.add(BOX, '#140c06', 0.118, 0.185, s * 0.183, 0, 0, 0, 0.02, 0.075, 0.014); // Schlitzpupille
    b.add(BOX, CC.gd, 0.1, 0.245, s * 0.13, 0, 0, 0, 0.14, 0.03, 0.075);         // Braue
    b.add(SPH6, '#140c06', 0.5, 0.095, s * 0.042, 0, 0, 0, 0.024, 0.016, 0.024); // Nasenloch
  }
  for (let k = 0; k < 6; k++) for (const s of [-1, 1]) b.add(CONE4, CC.tooth, 0.1 + k * 0.08, -0.05, s * (0.175 - k * 0.014), PI, 0, 0, 0.027, 0.09, 0.027);
  return b.build();
}
function crocBloodGeo(upper) { // Blut an Zaehnen/Lippen (nur Akteur, Brutal)
  const b = new GB(0.12);
  for (let k = 0; k < 6; k++) for (const s of [-1, 1]) {
    if (upper) b.add(ICO, k % 2 ? BLOOD_C : BLOOD_D, 0.1 + k * 0.08, -0.09, s * (0.175 - k * 0.014), 0, k, 0, 0.032, 0.045, 0.032);
    else b.add(ICO, k % 2 ? BLOOD_C : BLOOD_D, 0.58 + k * 0.08, 0.25, s * (0.17 - k * 0.014), 0, k, 0, 0.032, 0.045, 0.032);
  }
  for (let i = 0; i < 5; i++) {
    const s = i % 2 ? 1 : -1;
    if (upper) { b.add(ICO, BLOOD_C, 0.12 + i * 0.09, -0.035, s * 0.19, 0, i, 0, 0.06, 0.035, 0.05); b.add(CONE4, BLOOD_D, 0.15 + i * 0.08, -0.12, s * 0.16, PI, 0, 0, 0.016, 0.1, 0.016); }
    else b.add(ICO, BLOOD_D, 0.62 + i * 0.1, 0.17, s * 0.19, 0, i, 0, 0.06, 0.05, 0.04);
  }
  if (upper) b.add(BOX, BLOOD_D, 0.28, -0.04, 0, 0, 0, 0, 0.42, 0.01, 0.22);
  else b.add(BOX, BLOOD_C, 0.76, 0.198, 0, 0, 0, -0.07, 0.46, 0.01, 0.24);
  return b.build();
}
// HIGH: Adler in Kopfhoehe (Ursprung = Koerpermitte, im Spiel auf EAGLE_Y). Krallen ~1.25 m, Fluegelspitzen
// beim Abschlag >= ~1.4 m, Spannweite <= 2.16 m. Fluegel eigenes Teil (rechts; links gespiegelt).
const EAGLE_Y = 1.74, EAGLE_S = 1.4, EAGLE_SH = [0.16, 0.085, 0.03], EAGLE_WP = 0.45; // WP: Fluegel vorn gesenkt (Sturzflug, Oberseite zur Kamera)
const EC = { body: '#4e321d', chest: '#664226', wing: '#5e3d22', cov: '#9a7040', tip: '#22170e', head: '#f6f3ea', beak: '#ffb21e', leg: '#f2c13a', claw: '#1b140e', eye: '#ffd23a' };
function eagleBodyGeo() {
  const b = new GB(0.07);
  b.push(0, 0, 0, 0, 0, 0, EAGLE_S);
  b.add(SPH6, EC.body, 0, 0, -0.04, 0, 0, 0, 0.19, 0.18, 0.4);        // Rumpf
  b.add(SPH6, EC.chest, 0, -0.05, 0.12, 0, 0, 0, 0.16, 0.15, 0.2);    // Brust
  b.add(SPH6, EC.head, 0, 0.04, 0.2, 0, 0, 0, 0.12, 0.11, 0.1);       // Hals
  b.add(SPH6, EC.head, 0, 0.09, 0.31, 0, 0, 0, 0.13, 0.13, 0.15);     // Kopf (weiss)
  b.add(CONE4, EC.beak, 0, 0.07, 0.49, PI / 2, PI / 4, 0, 0.055, 0.17, 0.045); // Schnabel
  b.add(CONE4, EC.beak, 0, 0.025, 0.565, PI, PI / 4, 0, 0.022, 0.06, 0.022);   // Haken
  for (const s of [-1, 1]) {
    b.add(SPH6, EC.eye, s * 0.07, 0.13, 0.4, 0, 0, 0, 0.032);
    b.add(SPH6, '#140d08', s * 0.08, 0.13, 0.425, 0, 0, 0, 0.017);
    b.add(BOX, '#3a2a1a', s * 0.065, 0.168, 0.41, 0, 0, s * 0.45, 0.075, 0.018, 0.045); // boese Braue
    b.add(SPH6, EC.body, s * 0.08, -0.12, 0.06, 0, 0, 0, 0.075, 0.08, 0.08);           // Hosen
    b.stick(CYL5, EC.leg, s * 0.08, -0.15, 0.08, s * 0.09, -0.29, 0.17, 0.027);
    for (let k = -1; k <= 1; k++) b.stick(CONE4, EC.claw, s * 0.09 + k * 0.03, -0.3, 0.18, s * 0.09 + k * 0.045, -0.37, 0.27, 0.014); // Krallen
    b.stick(CONE4, EC.claw, s * 0.09, -0.3, 0.16, s * 0.09, -0.36, 0.09, 0.013);
  }
  for (let i = -2; i <= 2; i++) b.add(BOX, i % 2 ? EC.head : '#e6dfcf', i * 0.05, -0.01, -0.56, 0, i * 0.2, 0, 0.075, 0.02, 0.32); // Schwanzfaecher
  b.pop();
  return b.build();
}
function eagleWingGeo() { // rechter Fluegel, Gelenk im Ursprung, zeigt nach +x (Spitze <= x 0.93), breite Fluegelflaeche
  const b = new GB(0.06);
  b.add(BOX, EC.wing, 0.25, 0, -0.06, 0, 0, 0, 0.5, 0.05, 0.56);         // Armschwingen
  b.add(BOX, EC.cov, 0.22, 0.026, 0.1, 0, 0, 0, 0.44, 0.04, 0.24);       // Deckfedern (hell)
  b.add(BOX, EC.wing, 0.56, -0.004, -0.06, 0, 0.12, 0, 0.2, 0.045, 0.46); // Hand
  b.add(BOX, EC.cov, 0.55, 0.02, 0.07, 0, 0.12, 0, 0.16, 0.03, 0.18);
  for (let i = 0; i < 5; i++) { // gefingerte Handschwingen
    b.push(0.62, -0.004 * i, 0.1 - i * 0.085, 0, -0.25 + i * 0.2, 0);
    b.add(BOX, i % 2 ? EC.tip : '#33220f', 0.155, 0, 0, 0, 0, 0, 0.31, 0.026, 0.08);
    b.pop();
  }
  return b.build();
}
function eagleBloodGeo() { // Krallen + Schnabel
  const b = new GB(0.12);
  b.push(0, 0, 0, 0, 0, 0, EAGLE_S);
  for (const s of [-1, 1]) {
    for (let k = -1; k <= 1; k++) b.add(ICO, k ? BLOOD_C : BLOOD_D, s * 0.09 + k * 0.04, -0.34, 0.23, 0, k, 0, 0.03, 0.035, 0.035);
    b.add(CONE4, BLOOD_D, s * 0.09, -0.4, 0.22, PI, 0, 0, 0.012, 0.07, 0.012);
  }
  b.add(ICO, BLOOD_C, 0, 0.04, 0.55, 0, 0, 0, 0.04, 0.03, 0.035);
  b.pop();
  return b.build();
}
// HIGH: kleines Buschflugzeug, Nase +z (Ursprung = Rumpfachse, im Spiel auf PLANE_Y). Raeder >= ~1.17 m (auch
// mit Wackeln), Seitenleitwerk ~2.1 m, Spannweite 1.98 m. Propeller eigenes Teil (Nabe PLANE_PROP, dreht um z).
const PLANE_Y = 1.65, PLANE_PROP = [0, 0, 0.82];
const PC = { body: '#d93a2b', stripe: '#f4efe2', wing: '#ffc93a', cowl: '#3a3b42', prop: '#4a3424', tire: '#1e1e1e', glass: '#9fdcff', strut: '#5a5a60' };
function planeBodyGeo() {
  const b = new GB(0.06);
  b.add(CYL10, PC.body, 0, 0, 0.1, PI / 2, 0, 0, 0.21, 0.9, 0.21);           // Rumpf
  b.add(TAPER10, PC.body, 0, 0.03, -0.62, -PI / 2, 0, 0, 0.2, 0.55, 0.19);   // Heck
  b.add(CYL10, PC.stripe, 0, 0, -0.24, PI / 2, 0, 0, 0.214, 0.08, 0.214);    // weisser Ring
  b.add(CYL10, PC.cowl, 0, 0, 0.62, PI / 2, 0, 0, 0.215, 0.18, 0.215);       // Motorhaube
  b.add(CONE8, PC.stripe, 0, 0, 0.77, PI / 2, 0, 0, 0.075, 0.13, 0.075);     // Spinner
  b.add(BOX, PC.glass, 0, 0.17, 0.27, -0.6, 0, 0, 0.3, 0.17, 0.03);          // Windschutzscheibe
  for (const s of [-1, 1]) b.add(BOX, PC.glass, s * 0.205, 0.07, 0.08, 0, 0, 0, 0.02, 0.1, 0.22);
  b.add(BOX, PC.wing, 0, 0.255, 0.12, 0, 0, 0, 1.98, 0.05, 0.4);             // Hochdecker-Fluegel
  for (const s of [-1, 1]) {
    b.add(BOX, PC.body, s * 0.92, 0.257, 0.12, 0, 0, 0, 0.14, 0.056, 0.405); // rote Fluegelspitzen
    b.stick(CYL5, PC.strut, s * 0.17, -0.1, 0.12, s * 0.62, 0.235, 0.12, 0.016);
    b.stick(CYL5, PC.strut, s * 0.1, -0.17, 0.32, s * 0.24, -0.33, 0.32, 0.02); // Fahrwerk
    b.add(CYL10, PC.tire, s * 0.26, -0.355, 0.32, 0, 0, PI / 2, 0.075, 0.06, 0.075);
    b.add(CYL10, '#c8c8c8', s * 0.293, -0.355, 0.32, 0, 0, PI / 2, 0.03, 0.01, 0.03);
  }
  b.add(BOX, PC.wing, 0, 0.05, -0.84, 0, 0, 0, 0.78, 0.035, 0.22);           // Hoehenleitwerk
  b.add(BOX, PC.body, 0, 0.25, -0.86, 0, 0, 0, 0.035, 0.38, 0.24);           // Seitenleitwerk
  b.add(BOX, PC.stripe, 0, 0.3, -0.9, 0, 0, 0, 0.04, 0.12, 0.14);
  b.add(SPH6, PC.tire, 0, -0.1, -0.86, 0, 0, 0, 0.035);
  return b.build();
}
function planePropGeo() {
  const b = new GB(0.04);
  b.add(BOX, PC.prop, 0, 0, 0, 0, 0, 0, 0.74, 0.075, 0.02);
  for (const s of [-1, 1]) b.add(BOX, PC.wing, s * 0.335, 0, 0, 0, 0, 0, 0.07, 0.078, 0.024);
  b.add(SPH6, PC.cowl, 0, 0, 0, 0, 0, 0, 0.045);
  return b.build();
}
function planeBloodGeo() { // Spritzer auf Nase, Haube, Scheibe
  const b = new GB(0.12);
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * TAU, r = 0.1 + (i % 3) * 0.05;
    b.add(ICO, i % 2 ? BLOOD_C : BLOOD_D, Math.cos(a) * r, Math.sin(a) * r, 0.72 - r * 0.25, 0, i, 0, 0.045, 0.045, 0.02);
  }
  for (let i = 0; i < 4; i++) b.add(ICO, BLOOD_C, -0.1 + i * 0.07, 0.17 + (i % 2) * 0.04, 0.29, -0.6, i, 0, 0.035, 0.03, 0.012);
  for (const s of [-1, 1]) b.add(ICO, BLOOD_D, s * 0.4, 0.255, 0.33, 0, 0, 0, 0.08, 0.03, 0.02);
  return b.build();
}
// BLOCK: Nashorn schaut zur Figur (+z), kompakt (z -1.15..0.7), breit ~1.45 m, Buckel/Horn >= 2.2 m
// (Instanz-Skalierung ~1.1). Kopf eigenes Teil (Gelenk RHINO_NECK: nicken, schuetteln, Horn-Stoss).
const RHINO_NECK = [0, 1.5, 0.26], RHINO_HORN = [0, 0.5, 0.21];
const RC = { skin: '#8f8b84', dark: '#6f6b65', light: '#a8a49c', horn: '#efe5cf', nail: '#d9d0bd', ear: '#c99a8e' };
function rhinoBodyGeo() {
  const b = new GB(0.08);
  for (const z of [0.1, -0.66]) for (const s of [-1, 1]) {
    b.add(CYL7, RC.dark, s * 0.4, 0.48, z, 0, 0, 0, 0.19, 0.96, 0.19);           // Beine
    b.add(CYL7, RC.dark, s * 0.4, 0.07, z + 0.02, 0, 0, 0, 0.215, 0.14, 0.215);  // Fuss
    for (let k = -1; k <= 1; k++) b.add(BOX, RC.nail, s * 0.4 + k * 0.1, 0.055, z + 0.21, 0, k * 0.5, 0, 0.075, 0.08, 0.05);
  }
  b.ao = 0.25;
  b.add(SPH6, RC.skin, 0, 1.28, -0.28, 0, 0, 0, 0.72, 0.62, 0.72);   // Rumpf
  b.add(SPH6, RC.skin, 0, 1.58, -0.02, 0, 0, 0, 0.6, 0.52, 0.46);    // Schulterbuckel
  b.add(SPH6, RC.skin, 0, 1.3, -0.72, 0, 0, 0, 0.64, 0.56, 0.4);     // Hinterteil
  b.ao = 0;
  b.add(SPH6, RC.dark, 0, 0.98, -0.3, 0, 0, 0, 0.64, 0.36, 0.66);    // Bauch
  b.add(CYL10, RC.dark, 0, 1.3, 0.16, PI / 2, 0, 0, 0.6, 0.05, 0.56); // Hautfalten
  b.add(CYL10, RC.dark, 0, 1.28, -0.56, PI / 2, 0, 0, 0.7, 0.05, 0.6);
  b.add(SPH6, RC.skin, 0, 1.42, 0.24, 0, 0, 0, 0.44, 0.42, 0.26);    // Hals
  b.stick(CYL5, RC.dark, 0, 1.42, -1.06, 0, 1.06, -1.16, 0.035);      // Schwanz
  b.add(SPH6, '#3a3632', 0, 1.02, -1.17, 0, 0, 0, 0.06, 0.09, 0.06);
  return b.build();
}
function rhinoHeadGeo() { // Ursprung = RHINO_NECK
  const b = new GB(0.08);
  b.add(TAPER6, RC.skin, 0, -0.13, 0.15, PI / 2 + 0.3, 0, 0, 0.27, 0.42, 0.26); // Kopf (vorn schmaler, gesenkt)
  b.add(SPH6, RC.light, 0, -0.29, 0.3, 0, 0, 0, 0.15, 0.1, 0.1);               // Maul
  for (const s of [-1, 1]) {
    b.add(SPH6, '#2a2622', s * 0.06, -0.23, 0.37, 0, 0, 0, 0.024);               // Nasenloecher
    b.add(SPH6, '#1a1612', s * 0.19, -0.03, 0.11, 0, 0, 0, 0.038);               // Augen
    b.add(BOX, RC.dark, s * 0.18, 0.025, 0.12, 0, 0, s * 0.5, 0.11, 0.028, 0.06); // boese Braue
    b.add(CONE4, RC.skin, s * 0.17, 0.16, -0.06, 0, 0, -s * 0.4, 0.075, 0.22, 0.05); // Ohren
    b.add(CONE4, RC.ear, s * 0.175, 0.16, -0.035, 0, 0, -s * 0.4, 0.045, 0.15, 0.02);
  }
  b.stick(CONE6, RC.horn, 0, -0.12, 0.28, RHINO_HORN[0], RHINO_HORN[1], RHINO_HORN[2], 0.12); // grosses Horn
  b.stick(CONE6, RC.horn, 0, -0.04, 0.09, 0, 0.23, 0.03, 0.075);                             // kleines Horn
  return b.build();
}
function rhinoBloodGeo() { // obere Hornhaelfte + Tropfen auf der Stirn
  const b = new GB(0.12);
  b.stick(CONE6, BLOOD_C, 0, 0.17, 0.25, RHINO_HORN[0], RHINO_HORN[1] + 0.006, RHINO_HORN[2], 0.07);
  for (let i = 0; i < 5; i++) b.add(ICO, i % 2 ? BLOOD_C : BLOOD_D, (i - 2) * 0.05, 0.02 - i * 0.03, 0.3 + (i % 2) * 0.03, 0, i, 0, 0.035, 0.05, 0.02);
  b.add(CONE4, BLOOD_D, 0.03, -0.1, 0.34, PI, 0, 0, 0.015, 0.1, 0.015);
  return b.build();
}
// Totem als Akteur (Absturz): Unterteil + Oberteil (Gelenk hinten auf Maulhoehe) + Augen. Geschlossen wie
// blockGeo; geoeffnet sieht man den Rachen mit Hauern. Blutspuren (Brutal) haengen am Akteur.
const TOTEM_HINGE = [0, 1.2, -0.475];
function totemLowerGeo() {
  const b = new GB(0.08);
  b.add(BOX, '#6f6a60', 0, 0.2, 0, 0, 0, 0, 1.7, 0.4, 1.1);
  b.add(BOX, '#8e897d', 0, 0.8, 0, 0, 0, 0, 1.45, 0.8, 0.95);
  for (const s of [-1, 1]) b.add(BOX, '#d8432f', s * 0.73, 0.85, 0, 0, 0, 0, 0.04, 0.7, 0.8);
  b.add(BOX, '#2aa198', 0, 0.55, 0.49, 0, 0, 0, 1.3, 0.09, 0.03);
  b.add(BOX, '#3a352f', 0, 1.12, 0.48, 0, 0, 0, 0.8, 0.16, 0.04);      // Unterlippe
  b.add(BOX, '#5a1a16', 0, 1.205, 0.0, 0, 0, 0, 1.25, 0.02, 0.8);      // Rachenboden
  b.add(BOX, '#1c0606', 0, 1.215, -0.14, 0, 0, 0, 0.7, 0.02, 0.38);    // Schlund
  b.add(SPH6, '#b83a3a', 0, 1.22, 0.12, 0, 0, 0, 0.36, 0.045, 0.24);   // Zunge
  for (let i = 0; i < 5; i++) b.add(CONE4, '#efe6d2', -0.4 + i * 0.2, 1.26, 0.4, 0, PI / 4, 0, 0.06, 0.13, 0.06);
  b.ao = 0.3;
  b.add(ICO, '#4caa34', -0.6, 0.45, 0.45, 0, 0, 0, 0.35, 0.2, 0.2);
  return b.build();
}
function totemUpperGeo() { // Ursprung = TOTEM_HINGE
  const b = new GB(0.08);
  b.push(0, -TOTEM_HINGE[1], -TOTEM_HINGE[2]);
  b.add(BOX, '#8e897d', 0, 1.4, 0, 0, 0, 0, 1.45, 0.4, 0.95);
  b.add(BOX, '#9c968a', 0, 2.05, 0, 0, 0, 0, 1.52, 0.95, 1.0);
  b.add(BOX, '#857f73', 0, 2.72, 0, 0, 0, 0, 1.12, 0.4, 0.8);
  for (const s of [-1, 1]) {
    b.add(BOX, '#857f73', s * 0.8, 2.15, 0, 0, 0, s * 0.3, 0.26, 0.5, 0.55);
    b.add(BOX, '#d8432f', s * 0.73, 1.35, 0, 0, 0, 0, 0.04, 0.3, 0.8);
    b.add(CONE4, '#efe6d2', s * 0.5, 1.1, 0.36, PI, PI / 4, 0, 0.075, 0.24, 0.075); // Hauer (geschlossen verborgen)
  }
  b.add(BOX, '#d8432f', 0, 1.55, 0.49, 0, 0, 0, 1.3, 0.09, 0.03);
  b.add(BOX, '#6a645a', 0, 2.38, 0.52, 0, 0, 0, 1.3, 0.14, 0.12);
  b.add(BOX, '#3a352f', 0, 1.24, 0.48, 0, 0, 0, 0.8, 0.08, 0.04);      // Oberlippe
  for (let i = 0; i < 4; i++) b.add(BOX, '#efe6d2', -0.3 + i * 0.2, 1.2, 0.5, 0, 0, 0, 0.1, 0.1, 0.03);
  b.add(BOX, '#5a1a16', 0, 1.195, 0.0, 0, 0, 0, 1.25, 0.02, 0.8);      // Gaumen
  b.add(BOX, '#7a7468', 0, 1.75, 0.55, 0, 0, 0, 0.22, 0.4, 0.15);
  b.ao = 0.3;
  b.add(ICO, '#5cbf3a', 0.1, 2.97, 0, 0, 0, 0, 0.6, 0.2, 0.45);
  b.pop();
  return b.build();
}
function totemEyeGeo() { // Leuchtaugen (eigenes Material: Farbe blinkt)
  const b = new GB(0);
  b.push(0, -TOTEM_HINGE[1], -TOTEM_HINGE[2]);
  for (const s of [-1, 1]) b.add(BOX, '#ffffff', s * 0.36, 2.05, 0.515, 0, 0, 0, 0.32, 0.2, 0.05);
  b.pop();
  return b.build();
}
function totemBloodGeo(upper) { // Brutal: Blut an Zaehnen/Lippen (upper) bzw. Rinnsale von der Lippe abwaerts (y 0 = Lippe)
  const b = new GB(0.1);
  if (upper) {
    b.push(0, -TOTEM_HINGE[1], -TOTEM_HINGE[2]);
    for (let i = 0; i < 4; i++) b.add(BOX, i % 2 ? BLOOD_C : BLOOD_D, -0.3 + i * 0.2, 1.16, 0.505, 0, 0, 0, 0.11, 0.05, 0.03);
    for (const s of [-1, 1]) b.add(ICO, BLOOD_C, s * 0.5, 0.98, 0.36, 0, 0, 0, 0.05, 0.06, 0.05);
    b.add(BOX, BLOOD_C, 0, 1.24, 0.505, 0, 0, 0, 0.8, 0.05, 0.03);
    b.pop();
  } else {
    const rills = [[-0.34, 0.6, 0.045], [-0.15, 0.86, 0.06], [0.08, 0.46, 0.04], [0.28, 0.72, 0.055], [0.0, 0.22, 0.12], [-0.42, 0.3, 0.035], [0.4, 0.4, 0.04]];
    for (const r of rills) { b.add(BOX, BLOOD_C, r[0], -r[1] / 2, 0, 0, 0, 0, r[2], r[1], 0.02); b.add(ICO, BLOOD_D, r[0], -r[1], 0.005, 0, 0, 0, r[2] * 0.7, 0.05, 0.02); }
  }
  return b.build();
}
// Blutlache (Boden-Decal, Einheitsradius, Normale +y) mit ein paar Spritzern drumherum
function blobGeo() {
  sseed(31337);
  const P = [];
  const disc = (cx, cz, r, n, jit) => {
    const rs = [];
    for (let i = 0; i < n; i++) rs.push(r * (1 - jit + sr() * jit * 2));
    for (let i = 0; i < n; i++) {
      const a0 = i / n * TAU, a1 = (i + 1) / n * TAU, r0 = rs[i], r1 = rs[(i + 1) % n];
      P.push(cx, 0, cz, cx + Math.cos(a1) * r1, 0, cz + Math.sin(a1) * r1, cx + Math.cos(a0) * r0, 0, cz + Math.sin(a0) * r0);
    }
  };
  disc(0, 0, 0.82, 14, 0.22);
  for (let i = 0; i < 7; i++) { const a = sr() * TAU, d = 0.85 + sr() * 0.35; disc(Math.cos(a) * d, Math.sin(a) * d, 0.07 + sr() * 0.1, 6, 0.2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
  const nor = new Float32Array(P.length);
  for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.computeBoundingSphere();
  return g;
}
// Sternchen (Normal-Modus: kreisen ueber dem Kopf der umgehauenen Figur)
function starGeo() {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * TAU + PI / 2, r = i % 2 ? 0.45 : 1;
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r); else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: false });
  g.translate(0, 0, -0.175);
  return g;
}
const cl01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const sstep = (a, b, t) => { const k = cl01((t - a) / (b - a)); return k * k * (3 - 2 * k); };
const lerp = (a, b, k) => a + (b - a) * k;

// ---------- Muenzen & Power-ups ----------
function coinGeo() {
  const b = new GB(0);
  const C = new THREE.CylinderGeometry(1, 1, 1, 16);
  b.add(C, '#d9940f', 0, 0, 0, PI / 2, 0, 0, 0.34, 0.07, 0.34);        // Rand/Koerper
  b.add(new THREE.TorusGeometry(0.31, 0.035, 4, 16), '#ffd54a', 0, 0, 0.0);
  b.add(C, '#ffc72a', 0, 0, 0, PI / 2, 0, 0, 0.27, 0.085, 0.27);       // Flaeche
  b.add(new THREE.CylinderGeometry(1, 1, 1, 4), '#fff1a0', 0, 0, 0, PI / 2, 0, 0, 0.1, 0.1, 0.16); // Raute
  return b.build();
}
function puMagnetGeo() {
  const b = new GB(0.05);
  b.add(new THREE.TorusGeometry(0.34, 0.12, 6, 14, PI), '#e8352a', 0, 0, 0, 0, 0, PI);
  for (const s of [-1, 1]) b.add(BOX, '#eef2f5', s * 0.34, 0.12, 0, 0, 0, 0, 0.25, 0.25, 0.25);
  return b.build();
}
function puShieldGeo() {
  const b = new GB(0.05);
  b.add(CYL10, '#ffcf3a', 0, 0.05, 0, PI / 2, 0, 0, 0.42, 0.08, 0.42);
  b.add(CYL10, '#3d7be0', 0, 0.05, 0, PI / 2, 0, 0, 0.35, 0.12, 0.35);
  b.add(CONE6, '#3d7be0', 0, -0.32, 0, PI, 0, 0, 0.36, 0.4, 0.06);
  b.add(BOX, '#ffffff', 0, 0.05, 0.07, 0, 0, 0, 0.1, 0.4, 0.04);
  b.add(BOX, '#ffffff', 0, 0.1, 0.07, 0, 0, 0, 0.32, 0.1, 0.04);
  return b.build();
}
function puDoubleGeo() {
  const b = new GB(0);
  const C = new THREE.CylinderGeometry(1, 1, 1, 16);
  b.add(C, '#ffc72a', -0.17, 0.05, -0.04, PI / 2, 0, 0, 0.3, 0.08, 0.3);
  b.add(C, '#ffd54a', 0.17, -0.05, 0.04, PI / 2, 0, 0, 0.3, 0.08, 0.3);
  b.add(new THREE.TorusGeometry(0.42, 0.05, 5, 18), '#e0218a', 0, 0, 0);
  b.add(OCTA, '#ff5ab8', 0, 0.48, 0, 0, 0, 0, 0.1);
  return b.build();
}

// ---------- Welten ----------
const DECOR_JUNGLE = [
  { k: 'fern', side: 1, n: 4, x: [4.0, 5.4], s: [0.8, 1.3] },
  { k: 'banana', side: 1, n: 2, x: [4.6, 6.6], s: [0.9, 1.3], lean: 0.08 },
  { k: 'flower', side: 1, n: 2, x: [3.9, 5.2], s: [0.8, 1.2], p: 0.85 },
  { k: 'heli', side: 1, n: 1, x: [4.2, 5.8], s: [0.9, 1.2], p: 0.6 },
  { k: 'bush', side: 1, n: 2, x: [5.0, 7.2], s: [0.9, 1.4] },
  { k: 'rock', side: 1, n: 1, x: [4.2, 6.2], s: [0.6, 1.1], p: 0.55 },
  { k: 'tree', side: 1, n: 2, x: [6.4, 9.0], s: [0.85, 1.2], lean: 0.1 },
  { k: 'palm', side: 1, n: 1, x: [5.0, 7.0], s: [0.9, 1.2], lean: 0.2, p: 0.7 },
  { k: 'wall', side: 1, n: 1, fixed: 1, x: [10.5, 10.5], s: [0.95, 1.15] },
  { k: 'bgTree', side: 1, n: 2, x: [18, 34], s: [0.9, 1.4] },
  { k: 'canopy', n: 1, fixed: 1, center: 1, p: 0.85 },
  { k: 'vine', n: 2, x: [3.6, 6], y: [10, 11.2], s: [0.8, 1.2] },
  { k: 'swag', n: 1, center: 1, y: [10.4, 10.8], noYaw: 1, p: 0.3 },
  { k: 'planks', n: 1, center: 1, noYaw: 1, p: 0.2 },
  { k: 'stones', n: 1, center: 1, noYaw: 1, p: 0.15 }
];
const DECOR_ABEND = DECOR_JUNGLE.map(c => (c.k === 'palm' ? { ...c, n: 2, p: 0.8 } : c.k === 'canopy' ? { ...c, p: 0.55 } : c));
const DECOR_TEMPEL = [
  { k: 'fern', side: 1, n: 3, x: [4.0, 5.6], s: [0.8, 1.3] },
  { k: 'bush', side: 1, n: 2, x: [4.8, 7.0], s: [0.8, 1.2] },
  { k: 'rubble', side: 1, n: 1, x: [4.2, 6.0], s: [0.7, 1.1], p: 0.7 },
  { k: 'flower', side: 1, n: 1, x: [3.9, 5.0], s: [0.8, 1.1], p: 0.5 },
  { k: 'pillar', side: 1, n: 1, x: [4.6, 5.4], s: [0.9, 1.1], p: 0.7, noYaw: 1 },
  { k: 'pillarB', side: 1, n: 1, x: [4.4, 6.0], s: [0.9, 1.1], p: 0.6 },
  { k: 'statue', side: 1, n: 1, x: [6.2, 7.2], s: [0.9, 1.1], p: 0.35, face: 1 },
  { k: 'tree', side: 1, n: 1, x: [7.0, 9.5], s: [0.85, 1.15], lean: 0.08 },
  { k: 'ruinWall', side: 1, n: 1, fixed: 1, x: [9.5, 9.5], s: [0.95, 1.1] },
  { k: 'pyramid', side: 1, n: 1, x: [24, 34], s: [0.9, 1.3], p: 0.35, face: 1 },
  { k: 'bgTree', side: 1, n: 1, x: [18, 32], s: [0.9, 1.3] },
  { k: 'arch', n: 1, center: 1, noYaw: 1, p: 0.28 },
  { k: 'canopy', n: 1, fixed: 1, center: 1, p: 0.4 },
  { k: 'vine', n: 1, x: [3.8, 6], y: [10, 11], s: [0.8, 1.1] }
];
const BUILDERS = {
  tree: treeGeo, palm: palmGeo, banana: bananaGeo, fern: fernGeo, bush: bushGeo, flower: flowerGeo, heli: heliconiaGeo,
  rock: rockGeo, wall: wallGeo, canopy: canopyGeo, vine: vineGeo, swag: swagGeo, bgTree: bgTreeGeo, planks: planksGeo,
  stones: stonesGeo, pillar: pillarGeo, pillarB: pillarBrokenGeo, statue: statueGeo, ruinWall: ruinWallGeo, arch: archGeo,
  pyramid: pyramidGeo, rubble: rubbleGeo
};
const LEAFY = new Set(['palm', 'banana', 'fern', 'flower', 'heli', 'vine', 'swag', 'tree', 'bush', 'canopy', 'wall', 'rock', 'ruinWall', 'pillar', 'pillarB', 'statue', 'arch', 'rubble']);

const THEMES = {
  dschungel: {
    pal: PAL.dschungel, decor: DECOR_JUNGLE, tiles: false,
    skyTop: '#2f8fd6', skyMid: '#84c9e6', skyHor: '#d3ecc4', fog: '#a6d2a6', fogNear: 26, fogFar: 125,
    hemiSky: '#fff3d2', hemiGround: '#40702c', hemiInt: 1.9,
    sun: '#fff0c8', sunInt: 2.6, sunDir: [0.5, 0.85, -0.45],
    clouds: '#ffffff', cloudOp: 0.9, sunDisc: null,
    motes: '#f6ffc0', moteSize: 0.09, moteOp: 0.55
  },
  abend: {
    pal: PAL.abend, decor: DECOR_ABEND, tiles: false,
    skyTop: '#2b1f5c', skyMid: '#b8487a', skyHor: '#ffa04a', fog: '#b07a86', fogNear: 24, fogFar: 118,
    hemiSky: '#d0b4cc', hemiGround: '#3a2c4e', hemiInt: 1.9,
    sun: '#ffb070', sunInt: 2.3, sunDir: [0.05, 0.3, 0.95],
    clouds: '#ff9a8a', cloudOp: 0.75, sunDisc: '#ffd27a',
    motes: '#ffe57a', moteSize: 0.2, moteOp: 1.0, fireflies: true
  },
  tempel: {
    pal: PAL.tempel, decor: DECOR_TEMPEL, tiles: true,
    skyTop: '#5f9fb8', skyMid: '#a9cbc8', skyHor: '#e3dcc0', fog: '#bcc8ae', fogNear: 24, fogFar: 120,
    hemiSky: '#fff2da', hemiGround: '#55663f', hemiInt: 1.9,
    sun: '#ffe2b0', sunInt: 2.5, sunDir: [-0.55, 0.75, -0.35],
    clouds: '#fffaf0', cloudOp: 0.8, sunDisc: null,
    motes: '#fff4d0', moteSize: 0.08, moteOp: 0.5
  }
};

// ---------- Skins ----------
// Farben: skin (Haut), shirt, pants, boots, hat, pack (Rucksack), extra
const SKIN_VIS = {
  entdecker: { skin: '#f2c29b', shirt: '#e8d29a', pants: '#5c4630', boots: '#3a2818', hair: '#6a3e1e', hat: '#9a6a34', hatBand: '#4a2e17', pack: '#5f7a34', scarf: '#d8452f', style: 'human' },
  affe: { skin: '#e9c79a', fur: '#8a542a', shirt: '#8a542a', pants: '#7a4a24', boots: '#e9c79a', pack: '#f4c430', style: 'monkey' },
  frosch: { skin: '#5cc04a', shirt: '#5cc04a', belly: '#d9f2a0', pants: '#49a83c', boots: '#ff9a3a', pack: '#c0392b', style: 'frog' },
  tiger: { skin: '#f08a24', shirt: '#f08a24', belly: '#fff1dc', pants: '#e07a1a', boots: '#2b1d14', stripe: '#2b1d14', pack: '#2a7fbf', style: 'tiger' },
  pirat: { skin: '#f2c29b', shirt: '#f4f1e8', stripe: '#c0392b', pants: '#2c3e66', boots: '#1c1c1c', bandana: '#d42f2f', beard: '#5a3420', pack: '#7a4a24', style: 'pirate' },
  ninja: { skin: '#f2c29b', shirt: '#26263a', pants: '#1e1e2e', boots: '#151520', band: '#e0302a', sash: '#e0302a', pack: '#3a3a52', style: 'ninja' },
  roboter: { skin: '#b9c6d2', shirt: '#9fb0c0', pants: '#7d8c9c', boots: '#55606c', joint: '#ff8a1a', visor: '#35d4ff', pack: '#6d7b8a', style: 'robot', metal: true },
  gold: { skin: '#f2c29b', shirt: '#f0c23a', pants: '#d6a224', boots: '#a87a14', hair: '#6a3e1e', hat: '#ffd54a', hatBand: '#b8860b', pack: '#c0182a', scarf: '#c0182a', style: 'gold', metal: true }
};

// Figur (chibi): getrennte Geometrien je "Knochen", Vertex-Farben -> wenige Draw-Calls
function charGeos(v) {
  const st = v.style;
  const robot = st === 'robot';
  const G = {};
  // ---- Beine (Pivot Huefte, nach unten) ----
  const leg = () => {
    const b = new GB(0);
    if (robot) {
      b.add(CYL10, v.pants, 0, -0.22, 0, 0, 0, 0, 0.085, 0.36, 0.085);
      b.add(SPH6, v.joint, 0, -0.02, 0, 0, 0, 0, 0.1);
      b.add(BOX, v.boots, 0, -0.51, 0.04, 0, 0, 0, 0.22, 0.18, 0.32);
      return b.build();
    }
    b.add(CAPS, v.pants, 0, -0.2, 0, 0, 0, 0, 0.1, 0.24, 0.1);
    if (st === 'tiger') for (let i = 0; i < 2; i++) b.add(CYL10, v.stripe, 0, -0.12 - i * 0.14, 0, 0, 0, 0, 0.104, 0.035, 0.104);
    if (st === 'frog') b.add(BOX, v.boots, 0, -0.53, 0.07, 0, 0, 0, 0.26, 0.07, 0.34);
    else if (st === 'monkey') b.add(SPH6, v.boots, 0, -0.52, 0.05, 0, 0, 0, 0.11, 0.08, 0.16);
    else {
      b.add(BOX, v.boots, 0, -0.51, 0.045, 0, 0, 0, 0.2, 0.17, 0.3);
      b.add(CYL10, v.boots, 0, -0.42, 0, 0, 0, 0, 0.112, 0.08, 0.112);
      if (st === 'human' || st === 'gold') b.add(BOX, '#d8c8a0', 0, -0.585, 0.045, 0, 0, 0, 0.21, 0.03, 0.31);
    }
    return b.build();
  };
  G.legL = leg(); G.legR = leg();
  // ---- Arme (Pivot Schulter) ----
  const arm = () => {
    const b = new GB(0);
    if (robot) {
      b.add(SPH6, v.joint, 0, 0, 0, 0, 0, 0, 0.1);
      b.add(CYL10, v.shirt, 0, -0.18, 0, 0, 0, 0, 0.07, 0.26, 0.07);
      b.add(BOX, v.boots, 0, -0.37, 0, 0, 0, 0, 0.14, 0.13, 0.14);
      return b.build();
    }
    const fur = st === 'monkey' || st === 'frog' || st === 'tiger' || st === 'ninja';
    b.add(CAPS, v.shirt, 0, -0.08, 0, 0, 0, 0, 0.078, 0.1, 0.078);
    b.add(CAPS, fur ? v.shirt : v.skin, 0, -0.24, 0, 0, 0, 0, 0.066, 0.13, 0.066);
    if (st === 'tiger') b.add(CYL10, v.stripe, 0, -0.2, 0, 0, 0, 0, 0.07, 0.035, 0.07);
    if (st === 'gold') b.add(SPH6, v.hat, 0, 0.0, 0, 0, 0, 0, 0.11, 0.09, 0.11);
    if (st === 'pirate') b.add(CYL10, v.stripe, 0, -0.1, 0, 0, 0, 0, 0.081, 0.035, 0.081);
    b.add(SPH6, st === 'ninja' ? '#151520' : (st === 'frog' ? v.belly : v.skin), 0, -0.38, 0.01, 0, 0, 0, 0.082);
    return b.build();
  };
  G.armL = arm(); G.armR = arm();
  // ---- Rumpf (Pivot Huefte) ----
  {
    const b = new GB(0);
    if (robot) {
      b.add(BOX, v.pants, 0, 0.06, 0, 0, 0, 0, 0.42, 0.14, 0.3);
      b.add(BOX, v.shirt, 0, 0.33, 0, 0, 0, 0, 0.5, 0.42, 0.36);
      b.add(BOX, v.pants, 0, 0.33, 0.185, 0, 0, 0, 0.3, 0.24, 0.02);
      b.add(BOX, v.pack, 0, 0.33, -0.25, 0, 0, 0, 0.36, 0.34, 0.16);
      b.add(CYL10, v.joint, 0, 0.56, 0, 0, 0, 0, 0.1, 0.08, 0.1);
    } else {
      b.add(CYL10, v.pants, 0, 0.05, 0, 0, 0, 0, 0.215, 0.16, 0.2);
      b.add(CAPS, v.shirt, 0, 0.3, 0, 0, 0, 0, 0.225, 0.2, 0.2);
      if (v.belly) b.add(SPH, v.belly, 0, 0.27, 0.1, 0, 0, 0, 0.16, 0.19, 0.12);
      if (st === 'monkey') b.add(SPH, v.skin, 0, 0.27, 0.1, 0, 0, 0, 0.15, 0.17, 0.12);
      if (st === 'tiger') for (let i = 0; i < 3; i++) b.add(BOX, v.stripe, 0, 0.2 + i * 0.12, -0.17, 0.2, 0, 0, 0.32 - i * 0.04, 0.04, 0.1);
      if (st === 'pirate') for (let i = 0; i < 3; i++) b.add(CYL10, v.stripe, 0, 0.2 + i * 0.12, 0, 0, 0, 0, 0.228, 0.045, 0.205);
      const belt = st === 'ninja' ? v.sash : (st === 'gold' ? '#b8860b' : '#4a3020');
      if (st !== 'frog' && st !== 'monkey') {
        b.add(CYL10, belt, 0, 0.12, 0, 0, 0, 0, 0.228, 0.06, 0.208);
        b.add(BOX, st === 'ninja' ? v.sash : '#ffd54a', 0, 0.12, 0.2, 0, 0, 0, 0.08, 0.06, 0.03);
      }
      if (v.scarf) { b.add(CYL10, v.scarf, 0, 0.51, 0, 0, 0, 0, 0.17, 0.07, 0.16); b.add(CONE4, v.scarf, 0, 0.44, 0.16, 0.3, 0.8, 0, 0.07, 0.12, 0.04); }
      if (st === 'gold') { // Umhang + Brustplatte
        b.add(BOX, v.pack, 0, 0.22, -0.21, 0.18, 0, 0, 0.46, 0.64, 0.03);
        b.add(BOX, '#8a0f1c', 0, 0.5, -0.17, 0, 0, 0, 0.36, 0.08, 0.05);
        b.add(BOX, '#fff2b0', 0, 0.33, 0.19, 0, 0, 0, 0.12, 0.12, 0.03);
      } else if (st === 'ninja') { // Katana auf dem Ruecken
        b.stick(CYL5, '#2a2a30', -0.22, 0.05, -0.22, 0.2, 0.62, -0.22, 0.03);
        b.stick(CYL5, '#c8c8d0', -0.33, -0.1, -0.23, -0.22, 0.05, -0.23, 0.02);
        b.stick(CYL5, v.band, 0.2, 0.62, -0.22, 0.3, 0.78, -0.22, 0.035);
        b.add(CYL10, '#ffd54a', 0.19, 0.6, -0.22, 0, 0, -0.65, 0.06, 0.02, 0.06);
      } else { // Rucksack (gut sichtbar von hinten)
        b.add(BOX, v.pack, 0, 0.3, -0.25, 0, 0, 0, 0.34, 0.36, 0.17);
        b.add(BOX, v.pack, 0, 0.42, -0.34, -0.15, 0, 0, 0.3, 0.13, 0.04);
        b.add(BOX, '#ffd54a', 0, 0.36, -0.355, 0, 0, 0, 0.05, 0.05, 0.02);
        b.add(BOX, v.pack, 0, 0.18, -0.345, 0, 0, 0, 0.22, 0.12, 0.04);
        if (st === 'human' || st === 'pirate') b.add(CYL10, '#c9b48a', 0, 0.52, -0.25, 0, 0, PI / 2, 0.075, 0.38, 0.075);
        for (const s of [-1, 1]) b.add(BOX, v.pack, s * 0.11, 0.33, 0.19, 0, 0, 0, 0.05, 0.36, 0.03);
      }
      if (st === 'monkey' || st === 'tiger') { // Schwanz
        let x = 0, y = 0.08, z = -0.18;
        const col = st === 'tiger' ? v.shirt : v.fur;
        for (let i = 0; i < 7; i++) {
          const a = i * 0.6;
          const nx = 0.035 * i, ny = y + 0.05 + Math.sin(a) * 0.05, nz = z - 0.08 * Math.cos(a * 0.7);
          b.stick(CYL5, st === 'tiger' && i % 2 ? v.stripe : col, x, y, z, nx, ny, nz, 0.04);
          x = nx; y = ny; z = nz;
        }
      }
    }
    G.torso = b.build();
  }
  // ---- Kopf (Pivot Hals) ----
  {
    const b = new GB(0);
    const eye = (x, y, z, r = 0.072) => {
      b.add(SPH, '#ffffff', x, y, z - r * 0.15, 0, 0, 0, r, r * 1.2, r * 0.45);
      b.add(SPH, '#2a1a10', x, y - 0.006, z + r * 0.2, 0, 0, 0, r * 0.6, r * 0.75, r * 0.3);
      b.add(SPH6, '#ffffff', x - r * 0.22, y + r * 0.3, z + r * 0.42, 0, 0, 0, r * 0.2, r * 0.2, r * 0.1);
    };
    const smile = (y, z, w = 0.1, col = '#8a2a1a') => b.add(BOX, col, 0, y, z, 0, 0, 0, w, 0.026, 0.03);
    const cheeks = (y, z, x = 0.18) => { for (const s of [-1, 1]) b.add(SPH6, '#ff8a8a', s * x, y, z, 0, 0, 0, 0.045, 0.03, 0.02); };
    if (robot) {
      b.add(BOX, v.skin, 0, 0.27, 0, 0, 0, 0, 0.56, 0.48, 0.5);
      b.add(BOX, '#2a3440', 0, 0.3, 0.25, 0, 0, 0, 0.46, 0.18, 0.02);
      for (const s of [-1, 1]) b.add(CYL10, v.joint, s * 0.29, 0.27, 0, 0, 0, PI / 2, 0.09, 0.06, 0.09);
      b.add(CYL5, '#7a8490', 0, 0.6, 0, 0, 0, 0, 0.02, 0.2, 0.02);
      b.add(BOX, v.pants, 0, 0.13, 0.255, 0, 0, 0, 0.22, 0.05, 0.02);
    } else if (st === 'frog') {
      b.add(SPH, v.skin, 0, 0.24, 0.02, 0, 0, 0, 0.33, 0.25, 0.3);
      b.add(SPH, v.belly, 0, 0.17, 0.08, 0, 0, 0, 0.27, 0.15, 0.24);
      for (const s of [-1, 1]) { b.add(SPH, v.skin, s * 0.15, 0.44, 0.08, 0, 0, 0, 0.12); eye(s * 0.15, 0.46, 0.15, 0.09); }
      b.add(BOX, '#2a4a1a', 0, 0.17, 0.31, 0, 0, 0, 0.32, 0.03, 0.02);
      cheeks(0.22, 0.27, 0.22);
      b.add(CONE4, '#ff4f7a', 0, 0.52, -0.05, 0, 0.3, 0, 0.08, 0.1, 0.08);
    } else {
      const headCol = st === 'monkey' ? v.fur : (st === 'ninja' ? v.shirt : v.skin);
      b.add(SPH, headCol, 0, 0.28, 0, 0, 0, 0, 0.3, 0.29, 0.29);
      const fz = 0.255;
      if (st === 'monkey') {
        b.add(SPH, v.skin, 0, 0.25, 0.1, 0, 0, 0, 0.22, 0.2, 0.2);
        b.add(SPH, v.skin, 0, 0.17, 0.2, 0, 0, 0, 0.14, 0.09, 0.1);
        for (const s of [-1, 1]) { b.add(SPH6, v.fur, s * 0.31, 0.3, 0, 0, 0, 0, 0.11, 0.11, 0.06); b.add(SPH6, v.skin, s * 0.325, 0.3, 0.03, 0, 0, 0, 0.07, 0.07, 0.04); }
        b.add(CONE4, v.fur, 0, 0.6, 0, -0.3, 0, 0, 0.07, 0.12, 0.07);
        for (const s of [-1, 1]) eye(s * 0.09, 0.32, 0.27);
        smile(0.16, 0.29, 0.09, '#5a2a14');
      } else if (st === 'tiger') {
        b.add(SPH, v.belly, 0, 0.2, 0.16, 0, 0, 0, 0.17, 0.11, 0.13);
        b.add(SPH6, '#3a1e14', 0, 0.24, 0.29, 0, 0, 0, 0.045, 0.03, 0.03);
        for (const s of [-1, 1]) {
          b.add(CONE4, v.skin, s * 0.2, 0.53, 0, 0, 0, -s * 0.35, 0.1, 0.16, 0.06);
          b.add(CONE4, v.stripe, s * 0.235, 0.6, 0, 0, 0, -s * 0.35, 0.04, 0.06, 0.065);
          eye(s * 0.11, 0.33, fz);
          b.add(BOX, v.stripe, s * 0.26, 0.3, 0.08, 0, s * 0.6, 0, 0.05, 0.04, 0.14);
        }
        for (let i = -1; i <= 1; i++) b.add(BOX, v.stripe, i * 0.08, 0.52, 0.17, -0.6, 0, 0, 0.035, 0.12, 0.03);
        for (let i = 0; i < 3; i++) b.add(BOX, v.stripe, 0, 0.36 + i * 0.07, -0.26, 0.4, 0, 0, 0.3 - i * 0.04, 0.04, 0.06);
        smile(0.17, 0.27, 0.07, '#5a2a14');
      } else if (st === 'ninja') {
        b.add(SPH, v.skin, 0, 0.32, 0.17, 0, 0, 0, 0.21, 0.08, 0.13);
        for (const s of [-1, 1]) eye(s * 0.09, 0.32, 0.27, 0.06);
        b.add(BOX, '#1a1a28', 0, 0.37, 0.27, 0, 0, 0, 0.28, 0.025, 0.03);
        b.add(CYL10, v.band, 0, 0.43, 0, 0, 0, 0, 0.3, 0.07, 0.3);
        b.add(BOX, '#e8e8e8', 0, 0.43, 0.29, 0, 0, 0, 0.1, 0.06, 0.02);
        b.add(BOX, v.band, 0.06, 0.38, -0.36, 0.5, 0.2, 0.1, 0.06, 0.2, 0.02);
        b.add(BOX, v.band, -0.06, 0.36, -0.37, 0.6, -0.2, -0.15, 0.06, 0.22, 0.02);
      } else {
        // Mensch: Entdecker / Pirat / Gold
        for (const s of [-1, 1]) { eye(s * 0.11, 0.3, fz); b.add(SPH6, v.skin, s * 0.29, 0.27, 0, 0, 0, 0, 0.06, 0.08, 0.05); }
        b.add(SPH6, '#e8a882', 0, 0.23, 0.29, 0, 0, 0, 0.045, 0.04, 0.035);
        cheeks(0.2, 0.24);
        smile(0.15, 0.27);
        if (st === 'pirate') {
          b.add(SPH, v.bandana, 0, 0.38, -0.02, 0, 0, 0, 0.315, 0.22, 0.31);
          b.add(CONE4, v.bandana, 0.1, 0.34, -0.34, 1.9, 0.3, 0, 0.06, 0.2, 0.04);
          b.add(CONE4, v.bandana, -0.06, 0.3, -0.33, 2.2, -0.3, 0, 0.06, 0.2, 0.04);
          for (let i = 0; i < 4; i++) b.add(SPH6, '#ffffff', -0.2 + i * 0.13, 0.48, 0.18, 0, 0, 0, 0.035);
          b.add(BOX, '#111111', 0.11, 0.3, 0.29, 0, 0, 0, 0.12, 0.1, 0.03);
          b.add(CYL10, '#111111', 0, 0.36, 0, 0.35, 0, 0, 0.305, 0.02, 0.305);
          b.add(SPH, v.beard, 0, 0.12, 0.14, 0, 0, 0, 0.21, 0.12, 0.15);
          b.add(BOX, v.beard, 0, 0.2, 0.28, 0, 0, 0, 0.16, 0.03, 0.03);
          b.add(new THREE.TorusGeometry(0.03, 0.008, 4, 8), '#ffd54a', -0.3, 0.18, 0, 0, PI / 2, 0);
        } else {
          for (const s of [-1, 1]) b.add(BOX, v.hair, s * 0.11, 0.4, 0.26, 0, 0, s * 0.15, 0.1, 0.025, 0.03);
          b.add(SPH, v.hair, 0, 0.33, -0.06, 0, 0, 0, 0.31, 0.24, 0.27);
          b.push(0, 0.48, -0.01, -0.06, 0, 0); // Entdeckerhut
          b.add(CYL10, v.hat, 0, 0, 0, 0, 0, 0, 0.45, 0.04, 0.45);
          b.add(new THREE.CylinderGeometry(0.22, 0.27, 1, 10), v.hat, 0, 0.12, 0, 0, 0, 0, 1, 0.22, 1);
          b.add(CYL10, v.hatBand, 0, 0.05, 0, 0, 0, 0, 0.272, 0.06, 0.272);
          b.add(BOX, v.hatBand, 0, 0.23, 0, 0, 0, 0, 0.3, 0.03, 0.06);
          if (st === 'gold') b.add(OCTA, '#ff3a5a', 0, 0.06, 0.27, 0, 0, 0, 0.05);
          b.pop();
        }
      }
    }
    G.head = b.build();
  }
  if (robot) { // Leuchtteile
    const b = new GB(0);
    b.add(BOX, v.visor, 0, 0.3, 0.262, 0, 0, 0, 0.4, 0.1, 0.01);
    b.add(SPH6, '#ff3a3a', 0, 0.72, 0, 0, 0, 0, 0.055);
    G.glowHead = b.build();
    const c = new GB(0);
    for (let i = 0; i < 3; i++) c.add(BOX, ['#35d4ff', '#7dff6a', '#ffcf3a'][i], -0.08 + i * 0.08, 0.36, 0.2, 0, 0, 0, 0.05, 0.05, 0.02);
    c.add(BOX, v.visor, 0, 0.33, -0.335, 0, 0, 0, 0.24, 0.04, 0.01);
    G.glowTorso = c.build();
  }
  return G;
}

export function createWorld(canvas) {
  const QS = new URLSearchParams(location.search);
  const LQ = QS.has('lq');       // Testmodus/schwache Geraete: niedrige Aufloesung, keine Schatten
  const NR = QS.has('norender'); // Testmodus: kein GL-Render
  const DEMO = QS.has('wdemo');   // Testmodus: Hindernisse direkt voraus (Screenshots)
  const STATS = QS.has('wstats'); // Testmodus: Render-Statistik im Fenstertitel
  const POSE = QS.get('wpose');   // Testmodus: Pose erzwingen (jump|slide|dead)
  const SCENE = QS.get('wscene'); // Testmodus: feste Szene, Lauf eingefroren (high|pass|shield), s. testScene
  const CAMT = QS.get('wcam');    // Testmodus: 'side' = Seitenansicht auf die Figur
  const WT = parseFloat(QS.get('wt')) || 0.24; // Testmodus: Effekt-Alter beim Einfrieren (wscene=shield)
  const ZOO = QS.has('wzoo');            // Testmodus: alle 7 Hindernis-Varianten direkt voraus
  const ATTACK = ['log', 'croc', 'gate', 'plane', 'eagle', 'totem', 'rhino'].includes(QS.get('wattack')) ? QS.get('wattack') : null; // Testmodus: Absturz in diese Variante
  const CAMP = (QS.get('wcamp') || '').split(',').map(Number); // Testmodus: freie Kamera x,y,dz,tx,ty,dtz[,fov] (dz relativ zur Figur)
  const FREECAM = CAMP.length >= 6 && CAMP.every(Number.isFinite);
  const FREEZE = parseFloat(QS.get('wfreeze')); // Testmodus (mit wzoo): Figur fest bei Zoo-Start + <m>, Tiere bewegen sich weiter
  const DEP_HOLD = parseFloat(QS.get('wdep')); // Testmodus: abfliegende Adler/Flugzeuge bei diesem Alter (s) anhalten
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !LQ, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, LQ ? 0.5 : MAX_DPR));
  renderer.shadowMap.enabled = !LQ;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 330);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x406030, 1.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 2.6);
  sun.castShadow = !LQ;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 90;
  const SC = 20;
  sun.shadow.camera.left = -SC; sun.shadow.camera.right = SC;
  sun.shadow.camera.top = SC; sun.shadow.camera.bottom = -SC;
  sun.shadow.bias = -0.0015;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);
  scene.add(sun.target);
  const sunDir = new THREE.Vector3(0.5, 0.85, -0.45).normalize();

  // ---------- Materialien (geteilt) ----------
  const matFlat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const matLeaf = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  const matGround = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const matGlow = new THREE.MeshBasicMaterial({ vertexColors: true });
  const matCoin = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: 0xfff0b0, emissive: 0x4a3000 });
  // Muenzen heben sich in jeder Welt ab: leichtes Eigenleuchten in Goldfarbe + warmer Fresnel-Rand
  // (Kanten/Schraeglage glimmen, die Flaeche behaelt ihre Schattierung).
  matCoin.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float coinRim = 1.0 - abs(dot(normalize(vViewPosition), normal));
      totalEmissiveRadiance += vColor * 0.2 + vec3(1.0, 0.82, 0.42) * (coinRim * coinRim * 0.85);`);
  };
  const matPu = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0x303030 });
  const matHalo = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false });
  const matPart = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  function instanced(geo, cap, mat = matFlat, cast = false, receive = false) {
    const m = new THREE.InstancedMesh(geo, mat, cap);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.castShadow = cast && !LQ;
    m.receiveShadow = receive && !LQ;
    for (let i = 0; i < cap; i++) m.setMatrixAt(i, ZERO);
    m.count = 0;
    scene.add(m);
    return m;
  }
  const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(0, 0, 0, 'ZYX');
  const tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3(), tmpC = new THREE.Color();
  function setInst(mesh, i, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    tmpP.set(x, y, z); tmpE.set(rx, ry, rz, 'ZYX'); tmpQ.setFromEuler(tmpE); tmpS.set(sx, sy, sz);
    tmpM.compose(tmpP, tmpQ, tmpS);
    mesh.setMatrixAt(i, tmpM);
  }
  function hashStr(s) { let h = 7; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h; }

  // ---------- Himmel ----------
  const skyGeo = new THREE.SphereGeometry(300, 24, 14);
  skyGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(skyGeo.attributes.position.count * 3), 3));
  const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);
  const cTop = new THREE.Color(), cMid = new THREE.Color(), cHor = new THREE.Color(), cFog = new THREE.Color();
  function paintSky(t) {
    cTop.set(t.skyTop); cMid.set(t.skyMid); cHor.set(t.skyHor); cFog.set(t.fog);
    const pos = skyGeo.attributes.position, col = skyGeo.attributes.color;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 300;
      if (y <= 0.0) tmpC.copy(cHor).lerp(cFog, Math.min(1, -y * 6));
      else if (y < 0.28) tmpC.copy(cHor).lerp(cMid, Math.pow(y / 0.28, 0.8));
      else tmpC.copy(cMid).lerp(cTop, Math.min(1, (y - 0.28) / 0.6));
      col.setXYZ(i, tmpC.r, tmpC.g, tmpC.b);
    }
    col.needsUpdate = true;
  }
  // Wolken (ein Mesh, folgt der Kamera)
  const cloudMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, transparent: true, opacity: 0.9, depthWrite: false });
  let clouds;
  {
    sseed(4242);
    const b = new GB(0.06);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + sr() * 0.3, r = sr2(170, 230), y = sr2(45, 95);
      b.push(Math.sin(a) * r, y, Math.cos(a) * r, 0, a, 0, sr2(0.8, 1.4));
      for (let k = 0; k < 5; k++) b.add(ICO, k < 2 ? '#ffffff' : '#eef4f8', sr2(-14, 14), sr2(-2, 3), sr2(-3, 3), 0, sr(), 0, sr2(7, 12), sr2(3, 5), sr2(4, 6));
      b.pop();
    }
    clouds = new THREE.Mesh(b.build(), cloudMat);
    clouds.renderOrder = -9;
    clouds.frustumCulled = false;
    scene.add(clouds);
  }
  // Sonnenscheibe (Abend)
  const sunDisc = new THREE.Group();
  {
    const d = new THREE.Mesh(new THREE.CircleGeometry(16, 28), new THREE.MeshBasicMaterial({ color: 0xffe0a0, fog: false, depthWrite: false }));
    const h = new THREE.Mesh(new THREE.CircleGeometry(46, 28), new THREE.MeshBasicMaterial({ color: 0xff8a50, fog: false, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
    h.position.z = -0.5;
    d.renderOrder = -7; h.renderOrder = -8;
    sunDisc.add(h, d);
    sunDisc.visible = false;
    scene.add(sunDisc);
  }

  // ---------- Welt-Sets (je Theme eigene instanzierte Deko, lazy gebaut) ----------
  const sets = {};
  const CAST = { tree: 1, palm: 1, canopy: 1, arch: 1, pillar: 1, statue: 1 };
  function buildSet(id) {
    const t = THEMES[id];
    const set = { id, t, conf: t.decor, meshes: [], counts: new Int32Array(t.decor.length), caps: [] };
    sseed(hashStr(id + 'ground'));
    set.ground = instanced(groundGeo(t.pal, t.tiles), SEG_COUNT, matGround, false, true);
    for (const c of t.decor) {
      sseed(hashStr(id + c.k));
      const cap = SEG_COUNT * c.n * (c.side ? 2 : 1);
      const recv = c.k === 'planks' || c.k === 'stones';
      const mesh = instanced(BUILDERS[c.k](t.pal), cap, LEAFY.has(c.k) ? matLeaf : matFlat, !!CAST[c.k], recv);
      set.meshes.push(mesh);
      set.caps.push(cap);
    }
    sets[id] = set;
    return set;
  }
  let cur = null;
  let segBase = -99999;
  function relayout(base) {
    segBase = base;
    const set = cur;
    set.counts.fill(0);
    for (let s = 0; s < SEG_COUNT; s++) {
      const id = base + s;
      const z0 = id * SEG;
      setInst(set.ground, s, 0, 0, z0 + SEG / 2);
      for (let ci = 0; ci < set.conf.length; ci++) {
        const c = set.conf[ci];
        sseed(id * 7919 + ci * 104729 + 13);
        const reps = c.side ? 2 : 1;
        for (let r = 0; r < reps; r++) {
          for (let i = 0; i < c.n; i++) {
            const sg = c.side ? (r ? 1 : -1) : (sr() < 0.5 ? -1 : 1);
            const px = sr(), pz = sr(), py = sr(), ps = sr(), pr = sr(), pl = sr(), pp = sr();
            if (c.p !== undefined && pp > c.p) continue;
            const x = c.center ? 0 : sg * (c.x[0] + px * (c.x[1] - c.x[0]));
            const z = c.fixed ? z0 + SEG / 2 : z0 + (i + pz) / c.n * SEG;
            const y = c.y ? c.y[0] + py * (c.y[1] - c.y[0]) : 0;
            const sc = c.s ? c.s[0] + ps * (c.s[1] - c.s[0]) : 1;
            let ry;
            if (c.fixed) ry = c.center ? (pr < 0.5 ? 0 : PI) : (sg > 0 ? 0 : PI);
            else if (c.face) ry = Math.atan2(-sg, -1.2);
            else ry = c.noYaw ? 0 : pr * TAU;
            const rz = c.lean ? sg * c.lean * (0.4 + pl * 0.6) : 0;
            const idx = set.counts[ci];
            if (idx >= set.caps[ci]) continue;
            set.counts[ci] = idx + 1;
            if (c.fixed) setInst(set.meshes[ci], idx, x, y, z, 0, ry, rz, 1, sc, 1);
            else setInst(set.meshes[ci], idx, x, y, z, 0, ry, rz, sc, sc, sc);
          }
        }
      }
    }
    set.ground.count = SEG_COUNT;
    set.ground.instanceMatrix.needsUpdate = true;
    for (let ci = 0; ci < set.meshes.length; ci++) {
      set.meshes[ci].count = set.counts[ci];
      set.meshes[ci].instanceMatrix.needsUpdate = true;
    }
  }

  // ---------- Hindernisse ----------
  const obsMesh = {
    low: instanced(lowGeo(), OBS_CAP, matFlat, true),
    high: instanced(highGeo(), OBS_CAP, matLeaf, true),
    block: instanced(blockGeo(), OBS_CAP, matFlat, true)
  };
  const obsGlow = instanced(blockGlowGeo(), OBS_CAP, matGlow, false);
  // Tier-Varianten: je Tier ein Rumpf-Mesh + bewegliches Teil (nur Draw-Calls, wenn das Tier sichtbar ist)
  const CLASSIC = { low: 'log', high: 'gate', block: 'totem' };
  const VTYPE = { log: 'low', croc: 'low', gate: 'high', plane: 'high', eagle: 'high', totem: 'block', rhino: 'block' };
  const VLIST = ['log', 'gate', 'totem', 'croc', 'eagle', 'plane', 'rhino'];
  const VIDX = { log: 0, gate: 1, totem: 2, croc: 3, eagle: 4, plane: 5, rhino: 6 };
  const ANIMAL = { croc: 1, eagle: 1, plane: 1, rhino: 1 };
  const ANI_CAP = 24;
  const GEO = {
    crocBody: crocBodyGeo(), crocJaw: crocJawGeo(), crocBloodUp: crocBloodGeo(true), crocBloodLow: crocBloodGeo(false),
    eagleBody: eagleBodyGeo(), eagleWing: eagleWingGeo(), eagleBlood: eagleBloodGeo(),
    planeBody: planeBodyGeo(), planeProp: planePropGeo(), planeBlood: planeBloodGeo(),
    rhinoBody: rhinoBodyGeo(), rhinoHead: rhinoHeadGeo(), rhinoBlood: rhinoBloodGeo(),
    totemLower: totemLowerGeo(), totemUpper: totemUpperGeo(), totemEye: totemEyeGeo(), totemBloodUp: totemBloodGeo(true), totemRills: totemBloodGeo(false)
  };
  const ani = {
    crocBody: instanced(GEO.crocBody, ANI_CAP, matFlat, true), crocJaw: instanced(GEO.crocJaw, ANI_CAP, matFlat, false),
    eagleBody: instanced(GEO.eagleBody, ANI_CAP, matFlat, true), eagleWing: instanced(GEO.eagleWing, ANI_CAP * 2, matLeaf, true),
    planeBody: instanced(GEO.planeBody, ANI_CAP, matFlat, true), planeProp: instanced(GEO.planeProp, ANI_CAP, matFlat, false),
    rhinoBody: instanced(GEO.rhinoBody, ANI_CAP, matFlat, true), rhinoHead: instanced(GEO.rhinoHead, ANI_CAP, matFlat, true)
  };
  // Variante eines Hindernisses (logic.js obstacleVariant, sonst klassisch nach Typ); einmal je Hindernis in o._wv
  function variantOf(run, o) {
    let v = o._wv;
    if (v) return v;
    v = o.variant;
    if (VTYPE[v] !== o.type && L.obstacleVariant) { try { v = L.obstacleVariant(run, o); } catch (e) { v = null; } }
    if (VTYPE[v] !== o.type) v = CLASSIC[o.type] || 'totem';
    o._wv = v;
    return v;
  }
  // Streuung je Hindernis (deterministisch aus z/Spur) -> Instanz, Akteur und Taumel-Kopie stimmen ueberein
  const obsJ = (lane, z) => ((z * 7.31 + lane * 1.7) % 1 + 1) % 1;
  const RY_J = { log: 0.16, gate: 0.08, totem: 0.2, croc: 0.12, eagle: 0.1, plane: 0.06, rhino: 0.14 };
  const obsRy = (v, j) => PI + (j - 0.5) * (RY_J[v] || 0.1) + (v === 'croc' && (j * 977) % 1 > 0.5 ? PI : 0);
  const obsSc = (v, j) => (v === 'totem' ? 0.97 + j * 0.06 : v === 'rhino' ? 1.08 + j * 0.05 : 1);

  // ---------- Muenzen & Power-ups ----------
  const coinMesh = instanced(coinGeo(), COIN_CAP, matCoin, false);
  const PU_IDS = ['magnet', 'schild', 'double'];
  const puMesh = { magnet: instanced(puMagnetGeo(), PU_CAP, matPu, true), schild: instanced(puShieldGeo(), PU_CAP, matPu, true), double: instanced(puDoubleGeo(), PU_CAP, matPu, true) };
  const puN = { magnet: 0, schild: 0, double: 0 };
  const PU_COL = { magnet: new THREE.Color('#ff9f1c'), schild: new THREE.Color('#4d8bff'), double: new THREE.Color('#ff3aa8') };
  const haloGeo = (() => { const b = new GB(0); b.add(ICO1, '#ffffff', 0, 0, 0, 0, 0, 0, 0.62); b.add(new THREE.CylinderGeometry(0.05, 0.2, 1, 8, 1, true), '#ffffff', 0, 2.0, 0, 0, 0, 0, 1, 6.3, 1); return b.build(); })();
  const haloMesh = instanced(haloGeo, PU_CAP * 3, matHalo, false);
  haloMesh.renderOrder = 5;
  haloMesh.setColorAt(0, tmpC.set(0xffffff));

  // ---------- Partikel ----------
  const partMesh = instanced(new THREE.OctahedronGeometry(0.1, 0), PART_CAP, matPart, false);
  partMesh.setColorAt(0, tmpC.set(0xffffff));
  const pX = new Float32Array(PART_CAP), pY = new Float32Array(PART_CAP), pZ = new Float32Array(PART_CAP);
  const pVX = new Float32Array(PART_CAP), pVY = new Float32Array(PART_CAP), pVZ = new Float32Array(PART_CAP);
  const pLife = new Float32Array(PART_CAP), pMax = new Float32Array(PART_CAP), pSize = new Float32Array(PART_CAP), pGrav = new Float32Array(PART_CAP);
  const pR = new Float32Array(PART_CAP), pG = new Float32Array(PART_CAP), pB = new Float32Array(PART_CAP);
  const pFl = new Uint8Array(PART_CAP); // 1 = Tropfen (bleibt am Boden liegen), 2 = gelandet
  let nPart = 0;
  const FX_COLS = {
    coin: [0xffe14a, 0xffc72a, 0xfff6c0, 0xffffff],
    crash: [0x8a5a30, 0x6b4426, 0x4caa34, 0x7a4f2c, 0xb0a490],
    shield: [0x6fa8ff, 0x3d7be0, 0xbcd6ff, 0xffffff],
    power: [0xff9f1c, 0xffd95e, 0xffffff, 0xff5ab8],
    blood: [0xb3100f, 0x8a0909, 0xd81c1c, 0x6a0505, 0xc01010],
    dust: [0xb8a888, 0xd6cbb0, 0x9a8a6a, 0xe8e0cc]
  };
  function burst(x, y, z, cols, n, speed, grav, size, life) {
    for (let i = 0; i < n && nPart < PART_CAP; i++) {
      const k = nPart++;
      const a = Math.random() * TAU, up = Math.random() * 0.9 + 0.3;
      pX[k] = x; pY[k] = y; pZ[k] = z;
      pVX[k] = Math.cos(a) * speed * (0.4 + Math.random() * 0.6);
      pVY[k] = up * speed * 0.8;
      pVZ[k] = Math.sin(a) * speed * (0.4 + Math.random() * 0.6);
      pLife[k] = 0; pMax[k] = life * (0.7 + Math.random() * 0.6);
      pSize[k] = size * (0.6 + Math.random() * 0.8); pGrav[k] = grav; pFl[k] = 0;
      tmpC.setHex(cols[i % cols.length]);
      pR[k] = tmpC.r; pG[k] = tmpC.g; pB[k] = tmpC.b;
    }
  }
  // gerichteter Strahl (Blut, Rauch): Richtung (dx,dy,dz) + Streuung; floor = Tropfen bleiben am Boden liegen
  function spray(x, y, z, dx, dy, dz, spread, cols, n, speed, grav, size, life, floor) {
    for (let i = 0; i < n && nPart < PART_CAP; i++) {
      const k = nPart++;
      const sp = speed * (0.5 + Math.random() * 0.7);
      pX[k] = x + (Math.random() - 0.5) * 0.12; pY[k] = y + (Math.random() - 0.5) * 0.12; pZ[k] = z + (Math.random() - 0.5) * 0.12;
      pVX[k] = (dx + (Math.random() * 2 - 1) * spread) * sp;
      pVY[k] = (dy + (Math.random() * 2 - 1) * spread) * sp;
      pVZ[k] = (dz + (Math.random() * 2 - 1) * spread) * sp;
      pLife[k] = 0; pMax[k] = life * (0.7 + Math.random() * 0.6);
      pSize[k] = size * (0.6 + Math.random() * 0.8); pGrav[k] = grav; pFl[k] = floor ? 1 : 0;
      tmpC.setHex(cols[i % cols.length]);
      pR[k] = tmpC.r; pG[k] = tmpC.g; pB[k] = tmpC.b;
    }
  }
  function updateParticles(dt) {
    let i = 0;
    while (i < nPart) {
      pLife[i] += dt;
      if (pLife[i] >= pMax[i]) {
        const j = --nPart; // swap-remove
        pX[i] = pX[j]; pY[i] = pY[j]; pZ[i] = pZ[j]; pVX[i] = pVX[j]; pVY[i] = pVY[j]; pVZ[i] = pVZ[j];
        pLife[i] = pLife[j]; pMax[i] = pMax[j]; pSize[i] = pSize[j]; pGrav[i] = pGrav[j]; pR[i] = pR[j]; pG[i] = pG[j]; pB[i] = pB[j]; pFl[i] = pFl[j];
        continue;
      }
      const t = pLife[i] / pMax[i];
      if (pFl[i] === 2) { // gelandeter Tropfen: flacher Fleck, verblasst spaet
        const s = pSize[i] * (t > 0.75 ? (1 - t) / 0.25 : 1) * 1.3;
        setInst(partMesh, i, pX[i], pY[i], pZ[i], 0, pVX[i], 0, s, s * 0.18, s);
      } else {
        pVY[i] -= pGrav[i] * dt;
        pX[i] += pVX[i] * dt; pY[i] += pVY[i] * dt; pZ[i] += pVZ[i] * dt;
        if (pFl[i] === 1 && pY[i] < 0.08 && pVY[i] < 0) { pY[i] = 0.08; pVX[i] = Math.random() * TAU; pFl[i] = 2; pLife[i] = Math.max(pLife[i], pMax[i] * 0.2); }
        const s = pSize[i] * (t < 0.2 ? 0.6 + t * 2 : 1 - (t - 0.2) / 0.8 * (pFl[i] ? 0.4 : 1));
        setInst(partMesh, i, pX[i], pY[i], pZ[i], pLife[i] * 7, pLife[i] * 5, 0, s, s, s);
      }
      tmpC.setRGB(pR[i], pG[i], pB[i]);
      partMesh.setColorAt(i, tmpC);
      i++;
    }
    partMesh.count = nPart;
    if (nPart) { partMesh.instanceMatrix.needsUpdate = true; partMesh.instanceColor.needsUpdate = true; }
  }

  // ---------- Truemmer (Schild zerschlaegt ein Hindernis) ----------
  // Gepoolte, instanzierte Brocken in den Farben des Hindernisses: fliegen auseinander (mit dem Schwung
  // der Figur nach vorn), prallen am Boden ab und schrumpfen weg. Keine Allokationen pro Frame.
  const DEB_CAP = 48, DS = 20; // Felder: x y z vx vy vz rx ry rz wx wy wz sx sy sz life max r g b
  const deb = new Float32Array(DEB_CAP * DS);
  const debMesh = instanced(new THREE.DodecahedronGeometry(0.5, 0), DEB_CAP, new THREE.MeshLambertMaterial({ flatShading: true }), false);
  debMesh.setColorAt(0, tmpC.set(0xffffff));
  let nDeb = 0;
  // je Hindernis-Typ (OBS_T: 0 low, 1 high, 2 block): Farben, Form je Farbe (0 Brocken, 1 Splitter, 2 Blatt)
  const DEB_KIND = [
    { cols: [0x7a4f2c, 0x8c5c34, 0xe2c08a, 0x6a4426, 0xff6a1a, 0x5cbf3a, 0x7a4f2c], shp: [1, 1, 0, 1, 0, 2, 0], n: 15, w: 0.85, y0: 0.15, y1: 0.9, s0: 0.18, s1: 0.3 },
    { cols: [0x7a4f2c, 0x5a3c24, 0x9a6a3c, 0x3aa83a, 0x4cbc3e, 0xff4fb0, 0xe2c08a], shp: [1, 1, 1, 2, 2, 2, 0], n: 16, w: 0.9, y0: 1.05, y1: 2.3, s0: 0.17, s1: 0.3 },
    { cols: [0x8e897d, 0x9c968a, 0x6f6a60, 0x857f73, 0xd8432f, 0x5cbf3a, 0x9c968a, 0x2aa198, 0xffd23a], shp: [0, 0, 0, 0, 0, 2, 0, 0, 0], n: 18, w: 0.72, y0: 0.2, y1: 2.7, s0: 0.22, s1: 0.4 }
  ];
  function debris(kind, x, z, speed) {
    const K = DEB_KIND[kind] || DEB_KIND[2];
    for (let i = 0; i < K.n; i++) {
      const k = (nDeb < DEB_CAP ? nDeb++ : (Math.random() * DEB_CAP) | 0) * DS;
      const u = Math.random() * 2 - 1;
      const ci = i % K.cols.length, shp = K.shp[ci], s = K.s0 + Math.random() * (K.s1 - K.s0);
      deb[k] = x + u * K.w; deb[k + 1] = K.y0 + Math.random() * (K.y1 - K.y0); deb[k + 2] = z + (Math.random() - 0.5) * 0.5;
      deb[k + 3] = u * (2.2 + Math.random() * 3.2) + (Math.random() - 0.5) * 1.2;
      deb[k + 4] = 2.2 + Math.random() * 4.6;
      deb[k + 5] = speed * (0.5 + Math.random() * 0.45) + (Math.random() - 0.4) * 2.4;
      deb[k + 6] = Math.random() * TAU; deb[k + 7] = Math.random() * TAU; deb[k + 8] = Math.random() * TAU;
      deb[k + 9] = (Math.random() - 0.5) * 16; deb[k + 10] = (Math.random() - 0.5) * 12; deb[k + 11] = (Math.random() - 0.5) * 16;
      if (shp === 1) { deb[k + 12] = s * 0.55; deb[k + 13] = s * 0.55; deb[k + 14] = s * 1.9; }
      else if (shp === 2) { deb[k + 12] = s * 1.3; deb[k + 13] = s * 0.22; deb[k + 14] = s * 1.1; }
      else { deb[k + 12] = s * (0.85 + Math.random() * 0.3); deb[k + 13] = s * (0.75 + Math.random() * 0.3); deb[k + 14] = s * (0.85 + Math.random() * 0.3); }
      deb[k + 15] = 0; deb[k + 16] = 0.85 + Math.random() * 0.45;
      tmpC.setHex(K.cols[ci]);
      deb[k + 17] = tmpC.r; deb[k + 18] = tmpC.g; deb[k + 19] = tmpC.b;
    }
  }
  function updateDebris(dt) {
    let i = 0;
    while (i < nDeb) {
      const k = i * DS;
      deb[k + 15] += dt;
      if (deb[k + 15] >= deb[k + 16]) { nDeb--; deb.copyWithin(k, nDeb * DS, nDeb * DS + DS); continue; } // swap-remove
      deb[k + 4] -= 17 * dt;
      deb[k] += deb[k + 3] * dt; deb[k + 1] += deb[k + 4] * dt; deb[k + 2] += deb[k + 5] * dt;
      const fl = deb[k + 13] * 0.35;
      if (deb[k + 1] < fl) { // Bodenkontakt: abprallen + bremsen
        deb[k + 1] = fl;
        if (deb[k + 4] < 0) { deb[k + 4] *= -0.3; deb[k + 3] *= 0.55; deb[k + 5] *= 0.55; deb[k + 9] *= 0.5; deb[k + 10] *= 0.5; deb[k + 11] *= 0.5; }
      }
      deb[k + 6] += deb[k + 9] * dt; deb[k + 7] += deb[k + 10] * dt; deb[k + 8] += deb[k + 11] * dt;
      const t = deb[k + 15] / deb[k + 16];
      const s = t < 0.05 ? 0.5 + t * 10 : (t > 0.62 ? (1 - t) / 0.38 : 1);
      setInst(debMesh, i, deb[k], deb[k + 1], deb[k + 2], deb[k + 6], deb[k + 7], deb[k + 8], deb[k + 12] * s, deb[k + 13] * s, deb[k + 14] * s);
      tmpC.setRGB(deb[k + 17], deb[k + 18], deb[k + 19]);
      debMesh.setColorAt(i, tmpC);
      i++;
    }
    debMesh.count = nDeb;
    if (nDeb) { debMesh.instanceMatrix.needsUpdate = true; debMesh.instanceColor.needsUpdate = true; }
  }

  // ---------- Schwebeteilchen / Gluehwuermchen ----------
  const glowTex = (() => {
    const N = 32, d = new Uint8Array(N * N * 4);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const dx = (x + 0.5) / N * 2 - 1, dy = (y + 0.5) / N * 2 - 1;
      const a = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy));
      const o = (y * N + x) * 4;
      d[o] = 255; d[o + 1] = 255; d[o + 2] = 255; d[o + 3] = Math.round(255 * Math.pow(a, 1.6));
    }
    const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
    t.needsUpdate = true;
    return t;
  })();
  const moteGeo = new THREE.BufferGeometry();
  const mPos = new Float32Array(MOTES * 3);
  for (let i = 0; i < MOTES; i++) { mPos[i * 3] = (Math.random() * 2 - 1) * 9; mPos[i * 3 + 1] = 0.4 + Math.random() * 5; mPos[i * 3 + 2] = -10 + Math.random() * 75; }
  moteGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  const moteMat = new THREE.PointsMaterial({ color: 0xffe08a, size: 0.2, map: glowTex, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.frustumCulled = false;
  scene.add(motes);
  let moteFlicker = false;
  let moteZ = 0;
  function updateMotes(dt, px, t) {
    const a = moteGeo.attributes.position.array;
    if (Math.abs(px - moteZ) > 60) { // Sprung (neuer Lauf) -> neu verteilen
      for (let i = 0; i < MOTES; i++) a[i * 3 + 2] = px - 10 + Math.random() * 75;
    }
    moteZ = px;
    for (let i = 0; i < MOTES; i++) {
      const o = i * 3;
      a[o] += Math.sin(t * 0.7 + i) * dt * 0.4;
      a[o + 1] += Math.cos(t * 0.9 + i * 1.7) * dt * 0.25;
      if (a[o + 2] < px - 12) a[o + 2] += 75;
    }
    moteGeo.attributes.position.needsUpdate = true;
    if (moteFlicker) moteMat.opacity = 0.75 + Math.sin(t * 3.1) * 0.25;
  }

  // ---------- Figur ----------
  const charRoot = new THREE.Group();
  scene.add(charRoot);
  let charParts = null;
  let charSkin = '';
  const charCache = new Map();
  const charMatL = new THREE.MeshLambertMaterial({ vertexColors: true });
  const charMatM = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: 0xbfc8d8 });
  const charMatG = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 80, specular: 0xffe9a0, emissive: 0x2a1a00 });
  function buildChar(skinId) {
    if (charCache.has(skinId)) return charCache.get(skinId);
    const v = SKIN_VIS[skinId] || SKIN_VIS.entdecker;
    sseed(hashStr(skinId));
    const G = charGeos(v);
    const mat = v.style === 'gold' ? charMatG : (v.metal ? charMatM : charMatL);
    const mk = (geo, parent) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = !LQ;
      parent.add(m);
      return m;
    };
    const g = new THREE.Group();
    const hips = new THREE.Group(); hips.position.y = 0.62; g.add(hips);
    const torso = new THREE.Group(); hips.add(torso);
    const legL = new THREE.Group(); legL.position.set(-0.12, 0.02, 0); hips.add(legL);
    const legR = new THREE.Group(); legR.position.set(0.12, 0.02, 0); hips.add(legR);
    const armL = new THREE.Group(); armL.position.set(-0.3, 0.45, 0); torso.add(armL);
    const armR = new THREE.Group(); armR.position.set(0.3, 0.45, 0); torso.add(armR);
    const head = new THREE.Group(); head.position.set(0, 0.52, 0); torso.add(head);
    mk(G.torso, torso); mk(G.legL, legL); mk(G.legR, legR); mk(G.armL, armL); mk(G.armR, armR); mk(G.head, head);
    if (G.glowHead) head.add(new THREE.Mesh(G.glowHead, matGlow));
    if (G.glowTorso) torso.add(new THREE.Mesh(G.glowTorso, matGlow));
    const built = { group: g, parts: { hips, torso, legL, legR, armL, armR, head, body: torso } };
    charCache.set(skinId, built);
    return built;
  }
  function setSkin(skinId) {
    if (!SKIN_VIS[skinId]) skinId = 'entdecker';
    if (skinId === charSkin) return;
    charSkin = skinId;
    const built = buildChar(skinId);
    if (charParts) charRoot.remove(charParts.group);
    charParts = built;
    charRoot.add(built.group);
  }
  setSkin('entdecker');
  // Test-Hilfe: ?wskin=<id> erzwingt einen Skin, ?wlineup=1 zeigt alle Skins nebeneinander
  const SKIN_OVR = QS.get('wskin');
  let lineup = null;
  if (QS.has('wlineup')) {
    lineup = new THREE.Group();
    Object.keys(SKIN_VIS).forEach((id, i) => {
      const g = buildChar(id).group;
      g.position.set(-(i - 3.5) * 0.98, 0, 0);
      g.rotation.y = -(i - 3.5) * 0.06;
      lineup.add(g);
    });
    scene.add(lineup);
  }

  // Blob-Schatten + Power-up-Effekte an der Figur
  const blobMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false });
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.5, 18), blobMat);
  blob.rotation.x = -PI / 2;
  blob.renderOrder = 2;
  scene.add(blob);
  const shieldMat = new THREE.MeshBasicMaterial({ color: 0x5aa0ff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });
  const shieldBubble = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), shieldMat);
  shieldBubble.visible = false;
  shieldBubble.renderOrder = 6;
  scene.add(shieldBubble);
  const magnetRing = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.04, 4, 28), new THREE.MeshBasicMaterial({ color: 0xff9f1c, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
  magnetRing.visible = false;
  scene.add(magnetRing);
  // Schild-Bruch: die Blase platzt (waechst + verblasst), am Hindernis breitet sich ein Ring aus
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xa8ccff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const shockRing = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40), ringMat);
  shockRing.visible = false;
  shockRing.renderOrder = 7;
  scene.add(shockRing);
  const RING_T = 0.34, POP_T = 0.3;
  let ringT = 0, popT = 0, ringX = 0, ringY = 1.2, ringDz = 0.6;

  // ---------- Theme ----------
  let themeId = 'dschungel';
  function applyTheme(id) {
    if (!THEMES[id]) id = 'dschungel';
    themeId = id;
    const t = THEMES[id];
    const set = sets[id] || buildSet(id);
    for (const k in sets) {
      const s = sets[k], vis = s === set;
      s.ground.visible = vis;
      for (const m of s.meshes) m.visible = vis;
    }
    cur = set;
    segBase = -99999;
    paintSky(t);
    scene.background = null;
    scene.fog = new THREE.Fog(t.fog, t.fogNear, t.fogFar);
    hemi.color.set(t.hemiSky); hemi.groundColor.set(t.hemiGround); hemi.intensity = t.hemiInt;
    sun.color.set(t.sun); sun.intensity = t.sunInt;
    sunDir.set(t.sunDir[0], t.sunDir[1], t.sunDir[2]).normalize();
    cloudMat.color.set(t.clouds); cloudMat.opacity = t.cloudOp;
    sunDisc.visible = !!t.sunDisc;
    moteMat.color.set(t.motes); moteMat.size = t.moteSize; moteMat.opacity = t.moteOp;
    moteFlicker = !!t.fireflies;
  }
  applyTheme('dschungel');

  // ---------- Charakter-Animation ----------
  // sq = Stauchung (Rutschen): Figur etwas flacher/breiter -> Rutsch-Pose bleibt sichtbar unter HIGH_GAP
  const pose = { ll: 0, lr: 0, al: 0, ar: 0, alz: 0, arz: 0, tx: 0, hx: 0, hy: 0, hipY: 0, gx: 0, gy: 0, sq: 0 };
  const want = { ll: 0, lr: 0, al: 0, ar: 0, alz: 0, arz: 0, tx: 0, hx: 0, hy: 0, hipY: 0, gx: 0, gy: 0, sq: 0 };
  const POSE_KEYS = Object.keys(pose);
  function setWant(ll, lr, al, ar, alz, arz, tx, hx, hy, hipY, gx, gy, sq = 0) {
    want.ll = ll; want.lr = lr; want.al = al; want.ar = ar; want.alz = alz; want.arz = arz;
    want.tx = tx; want.hx = hx; want.hy = hy; want.hipY = hipY; want.gx = gx; want.gy = gy; want.sq = sq;
  }
  // Rutschen: weit zurueckgelehnt, Beine vorn, Arme seitlich. Oberkante (inkl. Hut) ~0.9 m, Balken-
  // Unterkante des HIGH-Tors 1.1 m -> sichtbar Luft. Auch fuer den Schnellsturz (Logik: wie Rutschen).
  const slidePose = () => setWant(-1.55, -1.35, -0.45, -0.3, -1.05, 1.05, -1.2, 0.8, 0, -0.46, 0, 0, 1);
  function animateChar(dt, view, t) {
    if (!charParts) return;
    const P = charParts.parts;
    const run = view.run;
    let sharp = 14;
    if (view.mode === 'menu' || view.mode === 'preview' || !run) {
      // Idle: atmen, umschauen, leicht wippen
      const b = Math.sin(t * 2.2);
      setWant(b * 0.05, -b * 0.05, 0.1 + b * 0.06, 0.1 - b * 0.06, -0.12, 0.12, 0.04, Math.sin(t * 0.7) * 0.06, Math.sin(t * 0.45) * 0.35, Math.abs(b) * 0.015, 0, 0);
      if (view.mode === 'preview' && Math.sin(t * 0.9) > 0.55) { want.ar = -2.6 + Math.sin(t * 9) * 0.3; want.arz = 0.5; } // winken
      sharp = 8;
    } else if (run.dead) {
      const sp = atk.on ? attackPose() : 0; // Brutal-Angriffe: eigene Glieder-Pose
      if (sp) sharp = sp;
      else {
        const ct = Math.min(1, (atk.on ? atk.T : view.deadT || 0) * 2.4);
        setWant(-0.5, 0.35, -2.2, -2.5, -0.5, 0.5, -0.2, -0.3, 0, 0, -1.45 * ct, Math.sin(Math.min(1, ct) * PI) * 0.45);
        sharp = 18;
      }
    } else if (run.jumping && run.fastFall) {
      slidePose();
      sharp = 24;
    } else if (run.jumping) {
      const up = run.jumpV > 0;
      const k = Math.min(1, run.jumpY / 1.0 + 0.35);
      setWant(-1.25 * k, 0.55 * k, up ? -2.7 : -1.6, up ? -2.7 : -1.6, -0.35, 0.35, 0.25 * k, -0.1, 0, 0.06, 0, 0);
      sharp = 16;
    } else if (run.slide > 0) {
      slidePose();
      sharp = 20;
    } else {
      const sf = Math.min(1.2, Math.max(0.4, (run.speed || 10) / 16));
      const ph = (run.distance * 1.7) % TAU;
      const s = Math.sin(ph);
      setWant(s * 1.0 * sf, -s * 1.0 * sf, -s * 0.95 * sf - 0.1, s * 0.95 * sf - 0.1, -0.15, 0.15, 0.2 + sf * 0.1, -0.12, -s * 0.12, Math.abs(Math.cos(ph)) * 0.09 * sf, 0, 0);
      sharp = 22;
    }
    const k = 1 - Math.exp(-dt * sharp);
    for (let i = 0; i < POSE_KEYS.length; i++) { const key = POSE_KEYS[i]; pose[key] += (want[key] - pose[key]) * k; }
    P.legL.rotation.x = pose.ll; P.legR.rotation.x = pose.lr;
    P.armL.rotation.x = pose.al; P.armR.rotation.x = pose.ar;
    P.armL.rotation.z = pose.alz; P.armR.rotation.z = pose.arz;
    P.torso.rotation.x = pose.tx;
    P.head.rotation.x = pose.hx; P.head.rotation.y = pose.hy;
    P.hips.position.y = 0.62 + pose.hipY;
    charParts.group.rotation.x = pose.gx;
    charParts.group.position.y = pose.gy;
    charParts.group.scale.set(1 + pose.sq * 0.05, 1 - pose.sq * 0.14, 1 + pose.sq * 0.05);
  }

  // ---------- Kamera ----------
  const camState = { dist: 8, fov: 58, h: 4.4, lx: 0, look: 7, init: false };
  // Menue + Shop-Vorschau: Die Figur (Fuesse y=0 bis Hut ~FIG_TOP) wird exakt in ein Bildband gesetzt
  // (Anteile der Canvas-Hoehe von oben). Hochformat: zwischen Ueberschrift/Werten und LOS!-Knopf; im Shop
  // schiebt CSS die Canvas um 21 % (Tablet 16 %) nach oben -> dasselbe Band liegt dann zwischen Shop-Kopf
  // und Blatt. Querformat: freie Mitte (im Shop schiebt CSS um 24 % nach links). Kein Bild-Versatz hier.
  const FIG_TOP = 1.9, SHOW_CY = 1.75;
  const show = { ft: 0.3, fb: 0.7, fov: 50, d: 5, ty: 1 };
  function showcaseFrame(w, h) {
    const A = w / Math.max(1, h);
    if (A >= 1.25) { // quer: Handy ~44 % der Hoehe, Tablet/Desktop ~40 %
      if (h < 500) { show.ft = 0.29; show.fb = 0.73; } else { show.ft = 0.32; show.fb = 0.72; }
      show.fov = 50;
    } else if (w >= 700 && h >= 700) { // Tablet hoch / quadratisch: Fuesse sicher ueber LOS! bzw. Shop-Blatt
      show.fb = Math.min(0.72, 1 - 300 / h);
      show.ft = show.fb - 0.3;
      show.fov = 50;
    } else { // Handy hoch: unten LOS!-Oberkante (Block ~0.48*w hoch) bzw. Shop-Blatt (48 % + 21 % CSS), oben Shop-Kopf
      const notch = A < 0.5;
      show.fb = Math.min(0.73 - 27 / h, 1 - (0.48 * Math.min(w, 430) + (notch ? 55 : 0) + 10) / h);
      show.ft = Math.max(0.21 + (notch ? 127 : 72) / h, show.fb - 0.27); // Figur max. ~27 % der Hoehe
      show.fov = 52;
    }
    show.ft = Math.min(show.ft, show.fb - 0.15);
    // Abstand d und Blickhoehe ty so loesen, dass y=0 genau auf fb und y=FIG_TOP auf ft liegt
    const T = Math.tan(show.fov * PI / 360), cy = SHOW_CY, H = FIG_TOP;
    const nb = Math.atan((1 - 2 * show.fb) * T);
    const tD = Math.tan(Math.atan((1 - 2 * show.ft) * T) - nb);
    show.d = (H + Math.sqrt(Math.max(0, H * H - 4 * tD * tD * cy * (cy - H)))) / (2 * tD);
    if (!Number.isFinite(show.d)) show.d = 5;
    show.d = Math.min(14, Math.max(2.5, show.d));
    show.ty = cy - show.d * Math.tan(Math.atan(cy / show.d) + nb);
    return show;
  }
  let pvCamA = 0.3; // Vorschau: feste Kamera schraeg vorn, die Figur dreht sich (Drehteller)
  function updateCamera(dt, view, w, h, t) {
    const aspect = w / Math.max(1, h);
    let wd, wf, wh, wl;
    if (aspect < 0.62) { wd = 8.6; wf = 70; wh = 5.0; wl = 9; }
    else if (aspect < 0.9) { wd = 8.4; wf = 64; wh = 4.7; wl = 8; }
    else if (aspect < 1.35) { wd = 7.8; wf = 58; wh = 4.4; wl = 7; }
    else { wd = 6.6; wf = 54; wh = 3.8; wl = 6.5; }
    const run = view.run;
    const speed = run ? run.speed || 10 : 10;
    const kick = view.mode === 'run' && run && !run.dead ? Math.min(1, Math.max(0, (speed - 10) / 16)) : 0;
    wf += kick * 7; wd -= kick * 0.5;
    const k = camState.init ? 1 - Math.exp(-dt * 4) : 1;
    camState.init = true;
    camState.dist += (wd - camState.dist) * k;
    camState.fov += (wf - camState.fov) * k;
    camState.h += (wh - camState.h) * k;
    camState.look += (wl - camState.look) * k;
    let fov = camState.fov;
    const px = run ? run.distance : 0;
    const lx = run ? LX(run.lane) : 0;
    camState.lx += (lx * 0.6 - camState.lx) * (1 - Math.exp(-dt * 7));
    let cx, cy, cz, tx, ty, tz;
    const showcase = view.mode === 'menu' || view.mode === 'preview' || !run;
    if (showcase) {
      const S = showcaseFrame(w, h);
      let a;
      if (view.mode === 'preview') a = pvCamA;
      else { const am = Math.asin(Math.min(1, 2.9 / S.d)); a = (Math.sin(t * 0.25) * 0.75 + 0.25) * am; } // langsam schwenken
      const sa = Math.max((-3 - lx) / S.d, Math.min((3 - lx) / S.d, Math.sin(a))); // Kamera bleibt ueber dem Weg
      cx = lx + sa * S.d; cy = SHOW_CY; cz = px + Math.sqrt(1 - sa * sa) * S.d;
      tx = lx; ty = S.ty; tz = px;
      fov = S.fov;
    } else {
      // camAtk: Absturz-Ablauf schiebt die Kamera heran / hebt den Blick (0 im Lauf)
      cx = camState.lx; cy = camState.h + (run.jumpY || 0) * 0.25 + camAtk.dy; cz = px - camState.dist + camAtk.dz;
      tx = camState.lx * 0.8; ty = 1.3 + camAtk.ty; tz = px + camState.look + camAtk.tz;
    }
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    const sh = run && !showcase ? Math.max(run.shake, camAtk.sh) : 0;
    if (sh > 0.001) { const a = sh * 0.35; cx += (Math.random() - 0.5) * a; cy += (Math.random() - 0.5) * a * 0.6; }
    camera.position.set(cx, cy, cz);
    camera.lookAt(tx, ty, tz);
    if (CAMT === 'side' && run) { // Test-Hilfe: Seitenansicht (Rutsch-Pose vs. HIGH-Balken)
      camera.position.set(lx + 3.2, 0.85, px + 1.7);
      if (Math.abs(camera.fov - 40) > 0.01) { camera.fov = 40; camera.updateProjectionMatrix(); }
      camera.lookAt(lx, 0.8, px);
    }
    if (FREECAM && run) { // Test-Hilfe: freie Kamera (?wcamp=x,y,dz,tx,ty,dtz[,fov])
      camera.position.set(CAMP[0], CAMP[1], px + CAMP[2]);
      const f = CAMP[6] > 5 ? CAMP[6] : camera.fov;
      if (Math.abs(camera.fov - f) > 0.01) { camera.fov = f; camera.updateProjectionMatrix(); }
      camera.lookAt(CAMP[3], CAMP[4], px + CAMP[5]);
    }
    // Himmel, Wolken, Sonne folgen der Kamera
    sky.position.set(cx, 0, cz);
    clouds.position.set(cx, 0, cz);
    clouds.rotation.y = t * 0.004;
    if (sunDisc.visible) {
      sunDisc.position.set(cx + sunDir.x * 240, cy + sunDir.y * 240 * 0.45, cz + sunDir.z * 240);
      sunDisc.lookAt(cx, cy, cz);
    }
    // Schatten-Frustum folgt dem Spieler
    const fz = (view.mode === 'run' ? px + 8 : px);
    sun.target.position.set(0, 0, fz);
    sun.position.set(sunDir.x * 40, sunDir.y * 40, fz + sunDir.z * 40);
  }

  // ---------- Blut-Decals (Lachen am Boden, Spritzer an Hindernissen; nur Brutal) ----------
  const DEC_CAP = 24;
  const matDecal = new THREE.MeshLambertMaterial({ color: 0x700909, emissive: 0x1c0000, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const decMesh = instanced(blobGeo(), DEC_CAP, matDecal, false, false);
  decMesh.renderOrder = 1;
  const dcX = new Float32Array(DEC_CAP), dcY = new Float32Array(DEC_CAP), dcZ = new Float32Array(DEC_CAP), dcRX = new Float32Array(DEC_CAP), dcRY = new Float32Array(DEC_CAP);
  const dcW = new Float32Array(DEC_CAP), dcL = new Float32Array(DEC_CAP), dcT = new Float32Array(DEC_CAP), dcD = new Float32Array(DEC_CAP);
  let decN = 0;
  // w/l = Zielradien, dur = Wachsdauer (s), delay; rx = -PI/2 -> senkrecht, Richtung Kamera (Spritzer am Hindernis)
  function decal(x, y, z, rx, ry, w, l, dur, delay) {
    if (decN >= DEC_CAP) return;
    const k = decN++;
    dcX[k] = x; dcY[k] = y; dcZ[k] = z; dcRX[k] = rx; dcRY[k] = ry; dcW[k] = w; dcL[k] = l; dcT[k] = -(delay || 0); dcD[k] = dur;
  }
  function pool(x, z, r, dur, delay) { decal(x, 0.075 + decN * 0.002, z, 0, Math.random() * TAU, r * (0.9 + Math.random() * 0.2), r * (0.75 + Math.random() * 0.25), dur, delay); }
  function updateDecals(dt) {
    for (let i = 0; i < decN; i++) {
      dcT[i] += dt;
      const k = cl01(dcT[i] / dcD[i]), e = Math.max(1e-3, 1 - (1 - k) * (1 - k) * (1 - k));
      setInst(decMesh, i, dcX[i], dcY[i], dcZ[i], dcRX[i], dcRY[i], 0, dcW[i] * e, 1, dcL[i] * e);
    }
    decMesh.count = decN;
    decMesh.visible = decN > 0;
    if (decN) decMesh.instanceMatrix.needsUpdate = true;
  }

  // ---------- Sternchen (Normal: kreisen ueber dem Kopf der umgehauenen Figur) ----------
  const starMesh = instanced(starGeo(), 4, new THREE.MeshBasicMaterial({ color: 0xffe14a }), false);
  const _hv = new THREE.Vector3();
  function updateStars(on, t) {
    starMesh.visible = on && !!charParts;
    if (!starMesh.visible) { starMesh.count = 0; return; }
    charRoot.updateMatrixWorld(true);
    charParts.parts.head.localToWorld(_hv.set(0, 0.3, 0));
    for (let i = 0; i < 4; i++) {
      const a = t * 3.6 + i * TAU / 4;
      setInst(starMesh, i, _hv.x + Math.cos(a) * 0.36, _hv.y + 0.36 + Math.sin(a * 2 + i) * 0.04, _hv.z + Math.sin(a) * 0.36, 0, t * 2 - a, 0, 0.1);
    }
    starMesh.count = 4;
    starMesh.instanceMatrix.needsUpdate = true;
  }

  // ---------- Absturz: Akteure + Ablauf ----------
  // Beim Absturz ersetzt ein gelenkiges Modell (Akteur) das getroffene Hindernis; Akteur und Figur werden zusammen
  // animiert (Zeit T = view.deadT, s. attackClock; Ende 0.85 s Normal / 1.9 s Brutal = Hintergrund des Game Over).
  // Normal: umgehauen + Sternchen + kurze Tier-Reaktion, kein Blut. Brutal: Angriff mit Blut (Partikel + Decals).
  // Revive / neuer Lauf / Menue setzt alles zurueck (attackStop). Schild-Treffer auf ein Tier: Taumel-Kopie (tum).
  const matBloodS = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0x220000 });
  const matTotemEye = new THREE.MeshBasicMaterial({ color: 0xffd23a });
  const EYE_Y = new THREE.Color(0xffd23a), EYE_R = new THREE.Color(0xff2414), EYE_W = new THREE.Color(0xffffff);
  function mkMesh(geo, mat, parent, cast) { const m = new THREE.Mesh(geo, mat); m.castShadow = !!cast && !LQ; parent.add(m); return m; }
  function grp(parent, x, y, z) { const g = new THREE.Group(); g.position.set(x || 0, y || 0, z || 0); parent.add(g); return g; }
  function makeActor(v) {
    const root = new THREE.Group();
    root.rotation.order = 'ZYX'; // wie setInst: Nicken (x) zuerst, dann Gieren, Rollen zuletzt
    root.visible = false;
    scene.add(root);
    const A = { v, root, blood: [] };
    if (v === 'croc') {
      A.turn = grp(root); A.roll = grp(A.turn, 0, 0.34, 0); A.body = grp(A.roll, 0, -0.34, 0);
      mkMesh(GEO.crocBody, matFlat, A.body, true);
      A.jaw = grp(A.body, CROC_HINGE[0], CROC_HINGE[1], CROC_HINGE[2]);
      mkMesh(GEO.crocJaw, matFlat, A.jaw, true);
      A.blood.push(mkMesh(GEO.crocBloodUp, matBloodS, A.jaw), mkMesh(GEO.crocBloodLow, matBloodS, A.body));
      A.mouth = grp(A.body, 0.8, 0.27, 0); // Maulmitte (Anker fuer die Figur)
    } else if (v === 'eagle') {
      A.body = grp(root);
      mkMesh(GEO.eagleBody, matFlat, A.body, true);
      A.wingR = grp(A.body, EAGLE_SH[0], EAGLE_SH[1], EAGLE_SH[2]);
      A.wingL = grp(A.body, -EAGLE_SH[0], EAGLE_SH[1], EAGLE_SH[2]);
      A.wingL.scale.x = -1;
      A.wingR.rotation.order = A.wingL.rotation.order = 'ZYX'; // wie die Instanzen: erst Fluegel kippen, dann schlagen
      mkMesh(GEO.eagleWing, matLeaf, A.wingR, true); mkMesh(GEO.eagleWing, matLeaf, A.wingL, true);
      A.blood.push(mkMesh(GEO.eagleBlood, matBloodS, A.body));
      A.talon = grp(A.body, 0, -0.36 * EAGLE_S, 0.2 * EAGLE_S);
    } else if (v === 'plane') {
      A.body = grp(root);
      mkMesh(GEO.planeBody, matFlat, A.body, true);
      A.prop = grp(A.body, PLANE_PROP[0], PLANE_PROP[1], PLANE_PROP[2]);
      mkMesh(GEO.planeProp, matFlat, A.prop);
      A.blood.push(mkMesh(GEO.planeBlood, matBloodS, A.body));
    } else if (v === 'rhino') {
      A.body = grp(root);
      mkMesh(GEO.rhinoBody, matFlat, A.body, true);
      A.head = grp(A.body, RHINO_NECK[0], RHINO_NECK[1], RHINO_NECK[2]);
      mkMesh(GEO.rhinoHead, matFlat, A.head, true);
      A.blood.push(mkMesh(GEO.rhinoBlood, matBloodS, A.head));
      A.horn = grp(A.head, RHINO_HORN[0], RHINO_HORN[1] - 0.1, RHINO_HORN[2] + 0.02);
    } else { // Totem
      A.body = grp(root);
      mkMesh(GEO.totemLower, matFlat, A.body, true);
      A.top = grp(A.body, TOTEM_HINGE[0], TOTEM_HINGE[1], TOTEM_HINGE[2]);
      mkMesh(GEO.totemUpper, matFlat, A.top, true);
      mkMesh(GEO.totemEye, matTotemEye, A.top);
      A.rills = grp(A.body, 0, 1.05, 0.49);
      A.blood.push(mkMesh(GEO.totemBloodUp, matBloodS, A.top), mkMesh(GEO.totemRills, matBloodS, A.rills));
      A.mouth = grp(A.body, 0, 1.42, 0.05);
    }
    return A;
  }
  function resetActor(A) {
    A.root.position.set(0, 0, 0); A.root.rotation.set(0, 0, 0); A.root.scale.set(1, 1, 1);
    const gs = [A.turn, A.roll, A.jaw, A.head, A.top, A.prop, A.wingR, A.wingL, A.body];
    for (let i = 0; i < gs.length; i++) if (gs[i]) gs[i].rotation.set(0, 0, 0);
    if (A.turn) A.turn.position.set(0, 0, 0);
    if (A.body) A.body.position.set(0, A.v === 'croc' ? -0.34 : 0, 0);
    if (A.rills) A.rills.scale.set(1, 1e-3, 1);
    if (A.wingR) { A.wingR.rotation.x = EAGLE_WP; A.wingL.rotation.x = EAGLE_WP; }
    for (let i = 0; i < A.blood.length; i++) A.blood[i].visible = false;
  }
  function showBlood(A, on) { for (let i = 0; i < A.blood.length; i++) A.blood[i].visible = on; }
  const actors = {}, tumblers = {};
  for (const v of ['croc', 'eagle', 'plane', 'rhino', 'totem']) actors[v] = makeActor(v);
  for (const v of ['croc', 'eagle', 'plane', 'rhino']) tumblers[v] = makeActor(v);
  const FX_CRASH = {
    croc: [0x4f7d2b, 0x36561f, 0xd2c98a, 0x8a5a30, 0x68983a],
    eagle: [0x5b3a21, 0xf3efe4, 0x7d5733, 0xe6dfcf, 0x2b1c11],
    plane: [0xd93a2b, 0xffc93a, 0x3a3b42, 0xf4efe2, 0x8a8a90],
    rhino: [0x8f8b84, 0x6f6b65, 0xb0a490, 0x8a5a30, 0xa8a49c]
  };
  const BL = FX_COLS.blood;
  function bleed(x, y, z, dx, dy, dz, spread, n, speed, size) { spray(x, y, z, dx, dy, dz, spread, BL, LQ ? Math.ceil(n * 0.6) : n, speed, 14, size || 0.62, 1.2, true); }
  const atk = { on: false, run: null, v: '', A: null, hide: false, brutal: false, lane: 1, x: 0, z: 0, ry: PI, sc: 1, j: 0, side: 1, cx: 0, cz: 0, jaw0: 0.2, ev: 0, own: 0, T: 0, tick: -1, moved: false };
  const camAtk = { dz: 0, dy: 0, ty: 0, tz: 0, sh: 0 };
  let lastCrashLX = NaN, lastCrashZ = NaN, brutalNow = false, idleTime = 0;
  const _av = new THREE.Vector3(), _v1 = new THREE.Vector3(), _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q1 = new THREE.Quaternion(), _e1 = new THREE.Euler();
  const _p0 = new THREE.Vector3(), _q0 = new THREE.Quaternion(), _s0 = new THREE.Vector3();
  const isBrutal = view => view.brutal ?? !!view.profile?.brutal;
  const imp = (T, t0, a) => { const d = T - t0; return d >= 0 && d < 0.3 ? a * (1 - d / 0.3) : 0; }; // Kamera-Stoss
  function evt(bit, time) { if (atk.T >= time && !(atk.ev & bit)) { atk.ev |= bit; return true; } return false; }
  // Figur an ein Gelenk haengen: Welt = obj.matrixWorld * lokal; blend < 1 mischt weich vom aktuellen Stand her
  function charAttach(obj, x, y, z, rx, ry, rz, s, blend) {
    obj.updateWorldMatrix(true, false);
    _e1.set(rx, ry, rz); _q1.setFromEuler(_e1); _v1.set(x, y, z); tmpS.set(s, s, s);
    _m1.compose(_v1, _q1, tmpS);
    _m2.multiplyMatrices(obj.matrixWorld, _m1);
    if (!(blend < 1)) { _m2.decompose(charRoot.position, charRoot.quaternion, charRoot.scale); return; }
    _p0.copy(charRoot.position); _q0.copy(charRoot.quaternion); _s0.copy(charRoot.scale);
    _m2.decompose(charRoot.position, _q1, charRoot.scale);
    charRoot.position.sub(_p0).multiplyScalar(blend).add(_p0);
    charRoot.scale.sub(_s0).multiplyScalar(blend).add(_s0);
    charRoot.quaternion.copy(_q0).slerp(_q1, blend);
  }
  // Figur frei platzieren: Koerpermitte (0.9 m ueber den Fuessen) bei (cx,cy,cz), Drehung um die Mitte
  function charCenter(cx, cy, cz, rx, ry, rz, s) {
    _e1.set(rx, ry, rz); charRoot.quaternion.setFromEuler(_e1);
    _v1.set(0, -0.9 * s, 0).applyQuaternion(charRoot.quaternion);
    charRoot.position.set(cx + _v1.x, cy + _v1.y, cz + _v1.z);
    charRoot.scale.setScalar(s);
  }
  function actorBase(A) {
    A.root.position.set(atk.x, atk.v === 'eagle' ? EAGLE_Y : atk.v === 'plane' ? PLANE_Y : 0, atk.z);
    A.root.rotation.set(0, atk.ry, 0);
    A.root.scale.setScalar(atk.sc);
  }
  function attackStart(run, view) {
    atk.on = true; atk.run = run; atk.ev = 0; atk.own = 0; atk.T = 0; atk.tick = -1;
    atk.brutal = isBrutal(view);
    // getroffenes Hindernis: run.crashLane/crashZ (logic.js), sonst Lage aus fx('crash'), sonst Suche
    let lane = Number.isFinite(run.crashLane) ? run.crashLane : NaN, z = Number.isFinite(run.crashZ) ? run.crashZ : NaN;
    if (!(lane >= 0) && Number.isFinite(lastCrashLX)) { lane = Math.round(lastCrashLX / L.LANE_WIDTH + 1); z = lastCrashZ; }
    let o = null, bd = 1e9;
    const obs = run.obstacles || [];
    for (let i = 0; i < obs.length; i++) {
      const ob = obs[i];
      if (ob.dead) continue;
      let d;
      if (lane >= 0 && Number.isFinite(z)) { if (ob.lane !== lane) continue; d = Math.abs(ob.z - z); if (d > 0.6) continue; }
      else { if (!ob.hit || (run.crashKind && ob.type !== run.crashKind) || Math.abs(ob.lane - run.lane) > 0.6) continue; d = Math.abs(ob.z - run.distance); if (d > 3) continue; }
      if (d < bd) { bd = d; o = ob; }
    }
    let v = o ? variantOf(run, o) : '';
    if (!v && VTYPE[run.crashVariant]) v = run.crashVariant;
    if (!v && run.crashKind) v = CLASSIC[run.crashKind] || '';
    atk.v = v;
    atk.lane = o ? o.lane : (lane >= 0 ? lane : L.laneIndex(run.lane));
    atk.z = o ? o.z : (Number.isFinite(z) ? z : run.distance + 0.5);
    atk.x = LX(atk.lane); atk.j = obsJ(atk.lane, atk.z);
    atk.ry = obsRy(v || 'totem', atk.j); atk.sc = obsSc(v, atk.j);
    atk.cx = LX(run.lane); atk.cz = run.distance;
    atk.side = atk.cx > 0.5 ? -1 : atk.cx < -0.5 ? 1 : (atk.j > 0.5 ? 1 : -1); // zur Wegmitte hin (Welt-x)
    const w = 0.5 + 0.5 * Math.sin(idleTime * 1.25 + atk.j * 17);
    atk.jaw0 = 0.08 + 0.44 * w * w;
    const A = actors[v] || null;
    atk.A = A; atk.hide = !!A;
    if (A) { resetActor(A); actorBase(A); A.root.visible = true; }
    lastCrashLX = NaN;
  }
  function attackStop() {
    atk.on = false; atk.run = null;
    if (atk.A) atk.A.root.visible = false;
    atk.A = null; atk.hide = false;
    decN = 0; decMesh.count = 0; decMesh.visible = false; nPart = 0; partMesh.count = 0;
    camAtk.dz = 0; camAtk.dy = 0; camAtk.ty = 0; camAtk.tz = 0; camAtk.sh = 0;
    matTotemEye.color.copy(EYE_Y);
  }
  function attackClock(view, dt) { // folgt view.deadT, laeuft notfalls selbst weiter (endet sicher im Schlussbild)
    const S = ATTACK ? atk.run._watk : null;
    if (S && S.frozen) { atk.T = S.T || 0; return; } // Test (wattack): eingefroren
    atk.own = Number.isFinite(view.deadT) ? view.deadT : atk.own + dt;
    atk.T = Math.min(atk.brutal ? 1.9 : 0.85, atk.own);
    if (S) S.T = atk.T;
  }
  // Glieder-Pose im Absturz (animateChar); 0 = heutiger Sturz nach hinten
  const PLANE_LAND = 0.96, RHINO_LAND = 1.26;
  function attackPose() {
    const T = atk.T, v = atk.v;
    if (!atk.brutal || !ANIMAL[v] && v !== 'totem') return 0;
    if (v === 'croc' && T < 0.24) { const k = sstep(0, 0.22, T); setWant(-1.2 * k, 0.5 * k, -2.0, -2.2, -0.5, 0.5, 0.5 * k, -0.4, 0, 0, 1.0 * k, 0); return 18; }
    if (v === 'eagle' && T < 0.15) { setWant(0.3, -0.2, -2.6, -2.6, -0.5, 0.5, -0.3, -0.5, 0, 0, 0, 0); return 22; }
    if (v === 'totem' && T < 0.1) { setWant(0.2, -0.2, -2.4, -2.4, -0.6, 0.6, -0.3, -0.4, 0, 0, 0, 0); return 22; }
    if ((v === 'plane' && T >= PLANE_LAND) || (v === 'rhino' && T >= RHINO_LAND)) { setWant(-0.25, 0.2, -0.2, 0.15, -1.3, 1.25, 0.05, -0.25, 0.45, 0, 0, 0); return 9; }
    const f = T * (v === 'eagle' ? 11 : 13), sn = Math.sin(f);
    if (v === 'eagle') setWant(0.75 * sn, -0.75 * sn, -2.95, -2.95, -0.22, 0.22, 0.1, 0.35, 0, 0, 0, 0);
    else if (v === 'plane' || v === 'rhino') setWant(-1.0 + 0.4 * sn, 0.7, -2.7, -1.3 + 0.5 * sn, -1.1, 1.2, -0.3, 0.4, 0, 0, 0, 0);
    else setWant(0.9 * sn, -0.9 * sn, -2.6 + 0.5 * Math.sin(f * 0.9), -2.6 - 0.5 * Math.sin(f * 0.8 + 1), -0.7, 0.7, 0.2, -0.5, 0, 0, 0, 0);
    return 26;
  }
  function attackUpdate() {
    const A = atk.A, T = atk.T, B = atk.brutal, v = atk.v;
    camAtk.dz = 0; camAtk.dy = 0; camAtk.ty = 0; camAtk.tz = 0; camAtk.sh = 0;
    const tk = Math.floor(T / 0.05), tick = tk !== atk.tick && T < (B ? 1.9 : 0.85);
    atk.tick = tk;
    atk.moved = false; // true = Ablauf bewegt die Figur selbst (Schatten folgt)
    if (A) actorBase(A);
    if (v === 'croc') seqCroc(A, T, B);
    else if (v === 'eagle') seqEagle(A, T, B, tick);
    else if (v === 'plane') seqPlane(A, T, B, tick);
    else if (v === 'rhino') seqRhino(A, T, B, tick);
    else if (v === 'totem') seqTotem(A, T, B);
    else if (B && (v === 'log' || v === 'gate')) seqClassic(T, v === 'gate');
    if (atk.moved) { // Blob-Schatten unter der Figur, verblasst mit der Hoehe
      const h = Math.max(0, charRoot.position.y);
      blob.position.set(charRoot.position.x, 0.085, charRoot.position.z);
      blob.scale.setScalar(Math.max(0.4, 1 - h * 0.2));
      blobMat.opacity = charRoot.visible ? Math.max(0, 0.3 - h * 0.09) : 0;
    }
  }
  // Krokodil: Normal schnappt es zweimal; Brutal dreht es den Kopf zur Figur, packt zu, zerrt sie ins Maul
  // (Teile im Krokodil verdeckt), Todesrolle, letzter Happen, Blutlache.
  function seqCroc(A, T, B) {
    const dir = Math.cos(atk.ry - PI) > 0 ? 1 : -1; // Figur liegt lokal bei +z (ry ~ PI) bzw. -z
    if (!B) {
      A.turn.rotation.y = -dir * 0.32 * sstep(0, 0.14, T) * (1 - 0.5 * sstep(0.5, 0.85, T));
      A.jaw.rotation.z = T < 0.1 ? lerp(atk.jaw0, 0.95, sstep(0, 0.1, T)) : T < 0.17 ? 0.95 * (1 - sstep(0.1, 0.17, T)) : T < 0.36 ? 0.55 * sstep(0.17, 0.36, T) : 0.55 * (1 - sstep(0.36, 0.43, T));
      return;
    }
    const es = atk.sc * (1 + 0.4 * sstep(0, 0.25, T));
    A.root.scale.setScalar(es);
    A.turn.rotation.y = -dir * PI / 2 * (T < 0.22 ? 0.6 * sstep(0, 0.22, T) : 0.6 - 0.08 * sstep(1.6, 1.9, T));
    A.root.position.z -= 0.3 * sstep(0.04, 0.2, T) - 1.1 * sstep(0.3, 0.85, T); // Satz nach vorn, dann wegzerren
    let jaw;
    if (T < 0.12) jaw = lerp(atk.jaw0, 1.1, sstep(0, 0.12, T));
    else if (T < 0.22) jaw = 1.1 + 0.12 * sstep(0.12, 0.22, T);
    else if (T < 0.29) jaw = lerp(1.22, 0.14, sstep(0.22, 0.29, T));
    else if (T < 0.8) jaw = 0.14 + 0.22 * Math.max(0, Math.sin((T - 0.3) * TAU * 2));
    else if (T < 1.45) jaw = 0.12;
    else if (T < 1.65) jaw = 0.12 + 0.4 * Math.sin((T - 1.45) / 0.2 * PI);
    else jaw = 0.04;
    A.jaw.rotation.z = jaw;
    A.roll.rotation.x = -dir * 2 * TAU * sstep(0.8, 1.45, T); // Todesrolle
    showBlood(A, T >= 0.26);
    if (T >= 0.22) {
      atk.moved = true;
      const s = T < 0.8 ? lerp(0.9, 0.74, sstep(0.24, 0.8, T)) : T < 1.45 ? 0.74 : 0.74 * (1 - sstep(1.45, 1.62, T));
      if (s < 0.03) charRoot.visible = false;
      else {
        const inX = 0.12 - 0.35 * sstep(0.26, 1.45, T) - 0.5 * sstep(1.45, 1.62, T); // Rumpf im Maul, Beine ragen heraus
        charAttach(A.mouth, inX + 0.92 * s / es, 0.03, 0, -PI / 2 + 0.3 * Math.sin(T * 8), 0, PI / 2, s / es, sstep(0.22, 0.3, T));
      }
    }
    if (evt(1, 0.26)) { A.mouth.getWorldPosition(_av); bleed(_av.x, _av.y + 0.15, _av.z, 0, 0.9, 0, 0.9, 26, 4.0); pool(_av.x, _av.z, 0.8, 1.2); }
    if (evt(2, 0.5) || evt(4, 0.74) || evt(16, 1.52)) { A.mouth.getWorldPosition(_av); bleed(_av.x, _av.y + 0.1, _av.z, 0, 1, 0, 0.7, 9, 3.2); }
    if (T > 0.8 && T < 1.45 && Math.floor(T / 0.06) !== Math.floor((T - 0.02) / 0.06)) bleed(A.root.position.x, 0.5, A.root.position.z, 0, 0.7, 0, 1.1, 4, 4.0);
    if (evt(8, 1.0)) pool(A.root.position.x, A.root.position.z, 1.4, 1.1);
    const c = sstep(0.05, 0.6, T);
    camAtk.dz = 2.6 * c; camAtk.dy = -1.0 * c; camAtk.ty = -0.5 * c; camAtk.tz = -4.5 * c;
    camAtk.sh = imp(T, 0.27, 0.45) + (T > 0.8 && T < 1.45 ? 0.2 : 0);
  }
  // Adler: Normal rammt er die Figur und fliegt ueber sie hinweg; Brutal packt er sie mit den Krallen und traegt
  // sie in den Himmel davon (dreht dabei ab), Blut tropft.
  function seqEagle(A, T, B, tick) {
    let f;
    if (!B) {
      const t = Math.max(0, T - 0.03);
      A.root.position.set(atk.x + atk.side * 1.2 * t * t, EAGLE_Y + 1.8 * t + 7 * t * t, atk.z - 6 * t - 3 * t * t);
      A.body.rotation.x = -0.55 * sstep(0, 0.2, T);
      f = 0.25 + 0.75 * Math.sin(T * 19);
      A.wingR.rotation.z = f; A.wingL.rotation.z = -f;
      return;
    }
    const es = atk.sc * (1 + 0.38 * sstep(0, 0.16, T));
    A.root.scale.setScalar(es);
    if (T < 0.16) { // stoesst mit gespreizten Fluegeln und Krallen voran auf die Figur
      const k = sstep(0, 0.16, T);
      A.root.position.y += 0.5 * k; A.root.position.z -= 0.5 * k;
      A.body.rotation.x = -0.45 * k;
      f = 0.2 + 0.6 * k;
    } else {
      const u = (T - 0.16) / 1.74;
      A.root.position.y += 0.5 + 7.6 * Math.pow(u, 1.5);
      A.root.position.z += -0.5 + 5 * sstep(0.16, 1.9, T);
      A.root.rotation.y = atk.ry + (atk.j > 0.5 ? PI : -PI) * sstep(0.3, 0.95, T);
      A.body.rotation.x = lerp(-0.65, 0.15, sstep(0.16, 0.5, T));
      f = 0.3 + 0.85 * Math.sin(T * 17);
    }
    A.wingR.rotation.z = f; A.wingL.rotation.z = -f;
    showBlood(A, T >= 0.16);
    if (T >= 0.14) {
      atk.moved = true;
      charAttach(A.talon, 0, -1.78 / es, 0.06 / es, 0.12 * Math.sin(T * 6), PI, 0.1 * Math.sin(T * 8), 1 / es, sstep(0.14, 0.22, T));
    }
    if (evt(1, 0.17)) { A.talon.getWorldPosition(_av); bleed(_av.x, _av.y - 0.25, _av.z, 0, 0.6, -0.4, 0.9, 30, 4.0); pool(atk.cx, atk.cz + 0.2, 0.55, 0.9); }
    if (T > 0.2 && T < 1.75 && tick) { A.talon.getWorldPosition(_av); bleed(_av.x, _av.y - 1.0, _av.z, 0, -0.3, 0, 0.35, 2, 1.5, 1.0); }
    camAtk.ty = 0.3 * Math.max(0, A.root.position.y - EAGLE_Y);
    camAtk.dz = -0.5 * sstep(0.3, 1.9, T);
    camAtk.sh = imp(T, 0.17, 0.4);
  }
  // Flugzeug: zieht hoch und kurvt seitlich davon. Brutal: Propeller trifft, Blutfontaene, die Figur wird im
  // Salto weggeschleudert und landet auf dem Ruecken in ihrer Blutlache; das Flugzeug wackelt beim Wegfliegen.
  function seqPlane(A, T, B, tick) {
    // Brutal: wie ein Auto-Unfall - die Figur fliegt hoch ueber das langsam weiterfliegende Flugzeug, das erst danach
    // hochzieht und seitlich wegkurvt. Normal: zieht gleich hoch und kurvt weg.
    const s = atk.side, t = B ? Math.max(0, T - 0.04) : T, u = Math.max(0, t - (B ? 0.35 : 0.05));
    const k = Math.min(1, u / 0.5), e = k * (2 - k);
    A.root.position.set(atk.x - s * 7 * u * u, PLANE_Y + (B ? 0.3 : 1.5) * t + 10 * u * u, atk.z - (B ? 4 : 6) * t - 3 * u * u + (B ? 0.2 * sstep(0, 0.05, T) : 0));
    A.root.rotation.set(-0.6 * e, atk.ry - s * 0.7 * e, s * 0.9 * e + (B ? 0.4 * Math.sin(T * 15) * (1 - sstep(0.1, 0.9, T)) : 0));
    A.prop.rotation.z = T * 40;
    if (!B) return;
    showBlood(A, true);
    atk.moved = true;
    let cx, cy, cz;
    if (T < PLANE_LAND) {
      cx = atk.cx + s * 0.8 * T; cy = Math.max(0.38, 1.0 + atk.run.jumpY * (1 - T / PLANE_LAND) + 7.5 * T - 8.5 * T * T); cz = atk.cz - 2.3 * T;
      charCenter(cx, cy, cz, -(PI / 2 + TAU) * T / PLANE_LAND, 0, s * 0.5 * Math.sin(T * 4), 1);
    } else {
      const w = T - PLANE_LAND, q = 1 - Math.exp(-w * 6);
      cx = atk.cx + s * (0.8 * PLANE_LAND + 0.15 * q); cy = 0.38 + 0.2 * Math.abs(Math.sin(w * 10)) * Math.exp(-w * 8); cz = atk.cz - 2.3 * PLANE_LAND - 0.4 * q;
      charCenter(cx, cy, cz, -PI / 2, 0, s * 0.25, 1);
    }
    if (evt(1, 0)) { bleed(atk.cx, 1.45, atk.cz + 0.3, 0, 0.9, -0.45, 0.8, 34, 4.6, 0.8); pool(atk.cx, atk.cz + 0.1, 0.5, 0.6); }
    if (T < PLANE_LAND && tick) bleed(cx, cy, cz, 0, 0.2, 0, 0.5, 2, 1.2, 1.0);
    if (evt(2, PLANE_LAND)) { bleed(cx, 0.3, cz, 0, 1, 0, 0.8, 16, 2.5); pool(cx, cz, 1.05, 1.1); }
    camAtk.dz = -1.4 * sstep(0.1, 0.8, T); camAtk.dy = 0.8 * sstep(0.1, 0.8, T); camAtk.ty = -0.6 * sstep(0.3, 1.0, T); camAtk.tz = -5 * sstep(0, 0.6, T);
    camAtk.sh = imp(T, 0, 0.5) + imp(T, PLANE_LAND, 0.25);
  }
  // Nashorn: Normal wirft es den Kopf hoch und schnaubt; Brutal senkt es den Kopf, rammt, spiesst die Figur auf
  // und schleudert sie im Salto hoch - sie landet blutend vor ihm; danach schnaubt und stampft es.
  function seqRhino(A, T, B, tick) {
    if (!B) {
      A.head.rotation.x = 0.08 - 0.8 * Math.sin(cl01(T / 0.45) * PI);
      A.root.position.y += 0.05 * Math.abs(Math.sin(T * 14)) * (1 - sstep(0.3, 0.6, T));
      if (evt(1, 0.42)) { A.head.localToWorld(_av.set(0, -0.23, 0.42)); spray(_av.x, _av.y, _av.z, 0, -0.15, -1, 0.35, FX_COLS.dust, 10, 2.2, -0.8, 1.2, 0.6, false); }
      return;
    }
    let nod, lunge;
    if (T < 0.12) { nod = lerp(0.08, 0.62, sstep(0, 0.12, T)); lunge = 0.55 * sstep(0, 0.12, T); }
    else if (T < 0.32) { nod = lerp(0.62, -0.85, sstep(0.12, 0.3, T)); lunge = 0.55; }
    else { nod = lerp(-0.85, 0.15, sstep(0.32, 0.62, T)) + 0.07 * Math.sin(T * 9) * sstep(0.6, 0.8, T); lunge = 0.55 - 0.25 * sstep(0.4, 0.9, T); }
    A.root.position.z -= lunge;
    A.root.position.y += T > 1.0 && T < 1.67 ? 0.06 * Math.max(0, Math.sin((T - 1.0) * TAU * 1.5)) : 0; // Stampfen
    A.head.rotation.x = nod;
    A.head.rotation.y = 0.3 * Math.sin(T * 8) * sstep(1.3, 1.45, T) * (1 - sstep(1.75, 1.9, T));
    showBlood(A, T >= 0.12);
    const s = atk.side;
    let cx = atk.cx, cy = 0.95, cz = atk.cz;
    if (T >= 0.1) {
      atk.moved = true;
      if (T < 0.2) { const q = sstep(0.1, 0.2, T); cy = lerp(0.95 + atk.run.jumpY, 1.9, q); cz = atk.cz + 0.1 * q; charCenter(cx, cy, cz, -0.6 * q, 0, 0, 1); }
      else {
        const u = Math.min(T, RHINO_LAND) - 0.2;
        let rx = -0.6 - (PI / 2 + TAU - 0.6) * cl01(u / (RHINO_LAND - 0.2));
        cx = atk.cx + s * 1.6 * u; cy = 1.9 + 7.6 * u - 8.5 * u * u; cz = atk.cz + 0.1 - 1.3 * u;
        if (T >= RHINO_LAND) { const w = T - RHINO_LAND, q = 1 - Math.exp(-w * 6); cy = 0.38 + 0.18 * Math.abs(Math.sin(w * 10)) * Math.exp(-w * 8); cx += s * 0.15 * q; cz -= 0.3 * q; rx = -PI / 2; }
        charCenter(cx, Math.max(0.38, cy), cz, rx, 0, s * 0.35 * Math.sin(u * 3), 1);
      }
    }
    if (evt(1, 0.12)) { A.horn.getWorldPosition(_av); bleed(_av.x, _av.y, _av.z, 0, 0.5, -0.6, 0.9, 34, 4.5); }
    if (T > 0.2 && T < RHINO_LAND && tick) bleed(cx, cy, cz, 0, 0.1, 0, 0.5, 2, 1.0, 1.0);
    if (evt(2, RHINO_LAND)) { bleed(cx, 0.3, cz, 0, 1, 0, 0.8, 16, 2.5); pool(cx, cz, 1.05, 1.1); }
    if (evt(4, 0.8) || evt(8, 1.55)) { A.head.localToWorld(_av.set(0, -0.23, 0.42)); spray(_av.x, _av.y, _av.z, 0, -0.15, -1, 0.35, FX_COLS.dust, 8, 2.2, -0.8, 1.2, 0.6, false); }
    camAtk.ty = 1.2 * Math.sin(sstep(0.15, RHINO_LAND, T) * PI); camAtk.dz = -0.8 * sstep(0.2, 1.0, T); camAtk.dy = 0.3 * sstep(0.2, 1.0, T); camAtk.tz = -3 * sstep(0.1, 0.6, T);
    camAtk.sh = imp(T, 0.12, 0.45) + imp(T, RHINO_LAND, 0.3);
  }
  // Totem: Normal blitzen die Augen und es bebt; Brutal reisst es das Maul auf, die Figur fliegt kopfueber hinein,
  // das Maul schlaegt zu, Blut spritzt aus dem Maul und rinnt die Front hinab.
  function seqTotem(A, T, B) {
    if (!B) {
      const f = T < 0.65 ? 0.5 + 0.5 * Math.sin(T * 38) : 0;
      matTotemEye.color.copy(EYE_Y).lerp(T < 0.3 ? EYE_W : EYE_R, f);
      A.root.position.x += Math.sin(T * 70) * 0.035 * (1 - sstep(0, 0.45, T));
      A.top.rotation.x = -0.22 * Math.sin(cl01(T / 0.3) * PI);
      return;
    }
    let open;
    if (T < 0.55) open = -1.2 * sstep(0, 0.16, T);
    else if (T < 0.62) open = lerp(-1.2, 0.06, sstep(0.55, 0.62, T));
    else if (T < 0.68) open = lerp(0.06, 0, sstep(0.62, 0.68, T));
    else if (T < 1.45) open = -0.12 * Math.max(0, Math.sin((T - 0.68) * TAU * 2.2));
    else open = 0;
    A.top.rotation.x = open;
    A.root.scale.setScalar(atk.sc * (1 + 0.12 * sstep(0, 0.2, T) - 0.12 * sstep(0.6, 0.8, T)));
    A.body.rotation.x = 0.1 * sstep(0, 0.2, T) - 0.1 * sstep(0.55, 0.72, T);
    matTotemEye.color.copy(EYE_R).lerp(EYE_W, 0.12 + 0.12 * Math.sin(T * 12));
    A.blood[0].visible = T >= 0.6; A.blood[1].visible = T >= 0.62;
    A.rills.scale.y = Math.max(1e-3, sstep(0.62, 1.6, T));
    if (T >= 0.1) {
      atk.moved = true;
      if (T >= 0.6) charRoot.visible = false;
      else {
        A.mouth.getWorldPosition(_av);
        const k = sstep(0.1, 0.56, T);
        charCenter(lerp(atk.cx, _av.x, k), lerp(0.95 + atk.run.jumpY, _av.y, k) + 0.7 * Math.sin(k * PI), lerp(atk.cz, _av.z, k), 1.5 * k, 0.5 * Math.sin(k * PI), 0, 1 - 0.5 * k);
      }
    }
    const fz = atk.z - 0.5 * atk.sc, my = 1.15 * atk.sc;
    if (evt(1, 0.6)) {
      burst(atk.x, my, fz, FX_COLS.dust, 14, 3, 6, 1.2, 0.6);
      for (let i = -1; i <= 1; i += 2) bleed(atk.x - i * 0.62, my, fz, -i * 0.9, 0.5, -0.8, 0.45, 22, 4.5);
      bleed(atk.x, my, fz, 0, 0.3, -1, 0.5, 18, 4.0);
      pool(atk.x, fz - 0.25, 0.8, 1.0);
    }
    if (evt(2, 0.86) || evt(4, 1.08) || evt(8, 1.3)) for (let i = -1; i <= 1; i += 2) bleed(atk.x - i * 0.6, my, fz, -i * 0.7, 0.4, -0.7, 0.4, 9, 3.6);
    if (evt(16, 0.95)) pool(atk.x, fz - 0.15, 1.25, 1.0);
    camAtk.dz = 1.5 * sstep(0.1, 0.6, T); camAtk.dy = -0.5 * sstep(0.1, 0.6, T); camAtk.ty = 0.5 * sstep(0.1, 0.6, T); camAtk.tz = -4 * sstep(0.1, 0.6, T);
    camAtk.sh = imp(T, 0.6, 0.6) + imp(T, 0.86, 0.15) + imp(T, 1.08, 0.15);
  }
  // Baumstamm / Tor (Brutal): heutiger Sturz + Blutspritzer beim Aufprall, Lache unter dem Kopf
  function seqClassic(T, gate) {
    if (evt(1, 0)) {
      if (gate) { bleed(atk.cx, 1.42, atk.z - 0.3, 0, 0.3, -1, 0.7, 30, 4.4); decal(atk.x, HIGH_BEAM_Y, atk.z - HIGH_BEAM_R - 0.03, -PI / 2, atk.ry - PI, 0.3, 0.17, 0.15, 0); }
      else { bleed(atk.cx, 0.55, atk.cz + 0.32, 0, 0.7, -0.5, 0.8, 22, 3.6); decal(atk.x, 0.45, atk.z - 0.44, -PI / 2, atk.ry - PI, 0.26, 0.2, 0.15, 0); }
    }
    if (evt(2, 0.36)) { bleed(atk.cx, 0.2, atk.cz - 1.35, 0, 1, 0, 0.8, 18, 2.6); pool(atk.cx, atk.cz - 1.32, 0.9, 1.4); }
    const c = sstep(0.1, 1.2, T);
    camAtk.dz = 0.3 * c; camAtk.dy = -0.2 * c; camAtk.ty = -0.5 * c; camAtk.tz = -4.5 * c;
    camAtk.sh = imp(T, 0, 0.3);
  }
  // Schild-Treffer auf ein Tier: Kopie wird taumelnd weggeschleudert (Brutal mit Blut)
  const tum = { A: null, t: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, s: 1, off: 0, floor: 0, brutal: false };
  function startTumble(v, x, z) {
    if (tum.A) tum.A.root.visible = false;
    const A = tumblers[v];
    resetActor(A);
    A.root.visible = true;
    const lane = Math.round(-x / L.LANE_WIDTH + 1), j = obsJ(lane, z), fly = v === 'eagle' || v === 'plane';
    tum.A = A; tum.t = 0; tum.brutal = brutalNow && v !== 'plane';
    tum.off = fly ? 0 : v === 'rhino' ? 1.2 : 0.34;
    tum.floor = fly ? 0.35 : tum.off * 0.6;
    tum.x = x; tum.y = fly ? (v === 'eagle' ? EAGLE_Y : PLANE_Y) : tum.off; tum.z = z;
    tum.rx = 0; tum.ry = obsRy(v, j); tum.rz = 0; tum.s = obsSc(v, j);
    tum.vx = (Math.random() - 0.5) * 3; tum.vy = fly ? 4 + Math.random() * 2 : 5.5 + Math.random() * 2; tum.vz = lastSpeed * 0.55 + 4;
    tum.wx = 5 + Math.random() * 5; tum.wy = (Math.random() - 0.5) * 6; tum.wz = (Math.random() - 0.5) * 8;
    if (tum.brutal) bleed(x, tum.y + 0.2, z, 0, 0.6, 0.6, 0.9, 30, 4.5);
    else burst(x, tum.y, z, FX_CRASH[v] || FX_COLS.crash, 14, 3.5, 10, 1.1, 0.6);
  }
  function updateTumble(dt) {
    const A = tum.A;
    if (!A) return;
    tum.t += dt;
    if (tum.t > 1.3) { A.root.visible = false; tum.A = null; return; }
    tum.vy -= 16 * dt;
    tum.x += tum.vx * dt; tum.y += tum.vy * dt; tum.z += tum.vz * dt;
    if (tum.y < tum.floor && tum.vy < 0) { tum.y = tum.floor; tum.vy *= -0.35; tum.vx *= 0.6; tum.vz *= 0.5; tum.wx *= 0.5; tum.wz *= 0.5; }
    tum.rx += tum.wx * dt; tum.ry += tum.wy * dt; tum.rz += tum.wz * dt;
    const k = tum.t > 0.85 ? Math.max(0.001, (1.3 - tum.t) / 0.45) : 1;
    A.root.rotation.set(tum.rx, tum.ry, tum.rz);
    A.root.scale.setScalar(tum.s * k);
    _v1.set(0, -tum.off * tum.s * k, 0).applyQuaternion(A.root.quaternion);
    A.root.position.set(tum.x + _v1.x, tum.y + _v1.y, tum.z + _v1.z);
    if (A.jaw) A.jaw.rotation.z = 0.5 + 0.4 * Math.sin(tum.t * 20);
    if (A.wingR) { const f = 0.3 + 0.8 * Math.sin(tum.t * 22); A.wingR.rotation.z = f; A.wingL.rotation.z = -f; }
    if (A.prop) A.prop.rotation.z = tum.t * 30;
    if (A.head) A.head.rotation.x = 0.4 * Math.sin(tum.t * 12);
    if (tum.brutal && tum.t < 0.9 && Math.floor(tum.t / 0.07) !== Math.floor((tum.t - dt) / 0.07)) bleed(tum.x, tum.y, tum.z, 0, -0.2, 0, 0.5, 2, 1.0, 1.0);
  }

  // ---------- Test-Hilfen fuer die Tiere (?wzoo=1, ?wattack=<variante>) ----------
  // wattack: wartet am Start, bis shot.html vorspult (invuln 1e6) oder 6 s vergangen sind, setzt dann die Variante
  // in die Spur der Figur und haelt die Unverwundbarkeit aus -> Absturz ~0.23 s nach Beginn des Vorspulens.
  // Testmodi: Lauf auf 470 m setzen (Erstlauf-Hinweise sind dann aus) und den Kurs erst ab +70 m weiter erzeugen
  function testJump(run) {
    if (run.distance < 470) run.distance = 470;
    const z = run.distance, g = z + 70;
    run.obstacles = run.obstacles.filter(o => o.z > g);
    run.pickups = run.pickups.filter(p => p.z > g);
    if (!(run.genZ > g)) {
      run.genZ = g; run.queue = [];
      run.lastRow = { z: g, lanes: [null, null, null], safe: [0, 1, 2], empty: true, gapZ: 10, gapT: 1, calm: false };
      if (Number.isFinite(run.coinZ)) run.coinZ = g;
    }
    return z;
  }
  function testAttack(run) {
    let S = run._watk;
    if (!S) { testJump(run); S = run._watk = { t0: performance.now(), px: run.distance, o: null }; }
    if (!S.o) {
      const adv = run.invuln > 1e5;
      if (adv || performance.now() - S.t0 > 6000) {
        const type = VTYPE[ATTACK], lane = L.laneIndex(run.lane), sp = run.speed || 10;
        const reach = (L.HITBOX && L.HITBOX[type] ? L.HITBOX[type].halfZ : 0.3) + (L.PLAYER_HALF_Z || 0.3);
        const z = run.distance + (adv ? reach + sp * 0.2 : 12);
        run.obstacles = run.obstacles.filter(o => o.z < run.distance - 3 || o.z > z + 40);
        S.o = { type, lane, z, hit: false, dead: false, variant: ATTACK };
        S.adv = adv;
        run.obstacles.push(S.o);
      } else { run.distance = S.px; run.invuln = Math.max(run.invuln, 50); }
    }
    if (S.o && !S.o.hit && !run.dead) { run.invuln = 0; if (run.power) run.power.schild = 0; }
    // Ende des Vorspulens (shot.html setzt invuln zurueck): Ablauf einfrieren -> Screenshot zeigt genau T = adv - ~0.23 s
    if (S.adv && run.dead && run.invuln > 0) S.frozen = true;
  }

  // ---------- Hindernisse / Pickups (kompakt jedes Frame) ----------
  // Ueberholte Hindernisse (hinter der Figur) versinken schnell im Boden und werden schmaler, damit sie
  // auf Handy/iPad hoch nicht den Vordergrund fuellen und die Figur nicht verdecken. Kommende Hindernisse
  // bleiben unveraendert. (Logik: ab rel < -0.6 ganz passiert, bei rel < -2.5 entfernt -> vorher weg.)
  const PASS_START = -0.35, PASS_LEN = 1.2;
  const SINK = { low: 1.15, high: 3.5, block: 3.3 };
  const OBS_T = { low: 0, high: 1, block: 2 };
  const lastObsX = new Float32Array(OBS_CAP * 3), lastObsZ = new Float32Array(OBS_CAP * 3), lastObsT = new Uint8Array(OBS_CAP * 3), lastObsV = new Uint8Array(OBS_CAP * 3);
  let lastObsN = 0; // Hindernisse des letzten Frames (Truemmer-/Taumel-Variante beim Schild, Partikelfarben beim Absturz)
  // Tiere zeichnen: Rumpf-Matrix (mA) + bewegliches Teil relativ dazu (mC = Teil-Matrix, z. B. Nashornkopf)
  const mA = new THREE.Matrix4(), mB = new THREE.Matrix4(), mC = new THREE.Matrix4(), mSn = new THREE.Matrix4();
  const aniN = { croc: 0, eagle: 0, plane: 0, rhino: 0 };
  function compose(m, x, y, z, rx, ry, rz, sx, sy, sz) { tmpP.set(x, y, z); tmpE.set(rx, ry, rz, 'ZYX'); tmpQ.setFromEuler(tmpE); tmpS.set(sx, sy, sz); return m.compose(tmpP, tmpQ, tmpS); }
  function setPart(mesh, i, base, x, y, z, rx, ry, rz, sx) { compose(mB, x, y, z, rx, ry, rz, sx, 1, 1); mC.multiplyMatrices(base, mB); mesh.setMatrixAt(i, mC); }
  function drawCroc(x, y, z, ry, sxz, sy, jaw) {
    const n = aniN.croc; if (n >= ANI_CAP) return; aniN.croc = n + 1;
    compose(mA, x, y, z, 0, ry, 0, sxz, sy, sxz);
    ani.crocBody.setMatrixAt(n, mA);
    setPart(ani.crocJaw, n, mA, CROC_HINGE[0], CROC_HINGE[1], CROC_HINGE[2], 0, 0, jaw, 1);
  }
  function drawRhino(x, y, z, ry, sc, sxz, sy, nod, shake) {
    const n = aniN.rhino; if (n >= ANI_CAP) return; aniN.rhino = n + 1;
    compose(mA, x, y, z, 0, ry, 0, sc * sxz, sc * sy, sc * sxz);
    ani.rhinoBody.setMatrixAt(n, mA);
    setPart(ani.rhinoHead, n, mA, RHINO_NECK[0], RHINO_NECK[1], RHINO_NECK[2], nod, shake, 0, 1);
  }
  function drawEagle(x, y, z, pitch, ry, roll, flap) {
    const n = aniN.eagle; if (n >= ANI_CAP) return; aniN.eagle = n + 1;
    compose(mA, x, y, z, pitch, ry, roll, 1, 1, 1);
    ani.eagleBody.setMatrixAt(n, mA);
    setPart(ani.eagleWing, n * 2, mA, EAGLE_SH[0], EAGLE_SH[1], EAGLE_SH[2], EAGLE_WP, 0, flap, 1);
    setPart(ani.eagleWing, n * 2 + 1, mA, -EAGLE_SH[0], EAGLE_SH[1], EAGLE_SH[2], EAGLE_WP, 0, -flap, -1); // gespiegelt
  }
  function drawPlane(x, y, z, pitch, ry, roll, prop) {
    const n = aniN.plane; if (n >= ANI_CAP) return; aniN.plane = n + 1;
    compose(mA, x, y, z, pitch, ry, roll, 1, 1, 1);
    ani.planeBody.setMatrixAt(n, mA);
    setPart(ani.planeProp, n, mA, PLANE_PROP[0], PLANE_PROP[1], PLANE_PROP[2], 0, 0, prop, 1);
  }
  // Abflug ueberholter Flieger (die Logik entfernt sie ab rel < -2.5): Adler dreht zur Seite ab und steigt steil,
  // das Flugzeug zieht hoch und kurvt seitlich weg. Eigene Liste, laeuft ~1.5 s nach.
  const DEP_CAP = 8;
  const depV = new Uint8Array(DEP_CAP), depX = new Float32Array(DEP_CAP), depZ = new Float32Array(DEP_CAP), depT = new Float32Array(DEP_CAP), depJ = new Float32Array(DEP_CAP);
  let depN = 0, nextSnort = 0;
  function addDeparture(v, x, z, j) {
    if (depN >= DEP_CAP) return;
    const k = depN++;
    depV[k] = v === 'eagle' ? 1 : 2; depX[k] = x; depZ[k] = z; depT[k] = 0; depJ[k] = j;
  }
  function updateDepartures(dt) {
    let i = 0;
    while (i < depN) {
      depT[i] = Number.isFinite(DEP_HOLD) ? Math.min(DEP_HOLD, depT[i] + dt) : depT[i] + dt;
      if (depT[i] > 1.5) { const j = --depN; depV[i] = depV[j]; depX[i] = depX[j]; depZ[i] = depZ[j]; depT[i] = depT[j]; depJ[i] = depJ[j]; continue; }
      i++;
    }
  }
  function setCount(m, n) { m.count = n; m.visible = n > 0; if (n) m.instanceMatrix.needsUpdate = true; }
  function syncObstacles(run, px, time) {
    let nl = 0, nh = 0, nb = 0;
    aniN.croc = 0; aniN.eagle = 0; aniN.plane = 0; aniN.rhino = 0;
    lastObsN = 0;
    idleTime = time;
    let snortD = 1e9;
    if (run) {
      const obs = run.obstacles;
      for (let i = 0; i < obs.length; i++) {
        const o = obs[i];
        if (o.dead || o.z < px - 20 || o.z > px + 175) continue;
        if (atk.hide && o.lane === atk.lane && Math.abs(o.z - atk.z) < 0.05) continue; // Akteur spielt den Absturz
        const v = variantOf(run, o);
        const x = LX(o.lane);
        const j = obsJ(o.lane, o.z);
        const rel = o.z - px;
        let y = 0, sxz = 1;
        if (rel < PASS_START) {
          const k = Math.min(1, (PASS_START - rel) / PASS_LEN);
          const e = k * k * (3 - 2 * k);
          y = -e * (SINK[o.type] || 3.3);
          sxz = 1 - 0.3 * e;
        }
        if (lastObsN < lastObsX.length) {
          lastObsX[lastObsN] = x; lastObsZ[lastObsN] = o.z;
          lastObsT[lastObsN] = OBS_T[o.type] !== undefined ? OBS_T[o.type] : 2;
          lastObsV[lastObsN] = VIDX[v];
          lastObsN++;
        }
        const ry = obsRy(v, j);
        if (v === 'log') { if (nl < OBS_CAP) setInst(obsMesh.low, nl++, x, y, o.z, 0, ry, 0, sxz, 1, sxz); }
        else if (v === 'gate') { if (nh < OBS_CAP) setInst(obsMesh.high, nh++, x, y, o.z, 0, ry, 0, sxz, 1, sxz); }
        else if (v === 'totem') {
          if (nb < OBS_CAP) {
            const sc = obsSc(v, j);
            setInst(obsMesh.block, nb, x, y, o.z, 0, ry, 0, sc * sxz, sc, sc * sxz);
            setInst(obsGlow, nb, x, y, o.z, 0, ry, 0, sc * sxz, sc, sc * sxz);
            nb++;
          }
        } else if (v === 'croc') { // Kiefer oeffnet/schliesst langsam, atmet
          const w = 0.5 + 0.5 * Math.sin(time * 1.25 + j * 17);
          drawCroc(x, y, o.z, ry, sxz, 1 + 0.025 * Math.sin(time * 2.3 + j * 5), 0.08 + 0.44 * w * w);
        } else if (v === 'rhino') { // nickt, schuettelt den Kopf, stampft ab und zu, schnaubt (naechstes Nashorn)
          const ph = time * 2.1 + j * 13;
          const stomp = Math.pow(Math.max(0, Math.sin(time * 1.6 + j * 7)), 16) * 0.06;
          drawRhino(x, y + stomp, o.z, ry, obsSc(v, j), sxz, 1 + 0.012 * Math.sin(ph * 1.5), 0.05 + 0.1 * Math.sin(ph), 0.2 * Math.pow(Math.sin(time * 0.75 + j * 4), 5));
          if (rel > 7 && rel < 32 && rel < snortD) { snortD = rel; mSn.copy(mC); }
        } else { // Adler / Flugzeug: halten ab 25 m vor der Figur ihre logische Position; davor Anflug, danach Abflug
          if (rel < PASS_START && o.hit) { if (!o._wd) { o._wd = 1; addDeparture(v, x, o.z, j); } continue; }
          const e = rel > 25 ? rel - 25 : 0;
          if (v === 'eagle') {
            const ph = time * 7 + j * 20;
            let ey = EAGLE_Y + Math.sin(ph * 0.5) * 0.035, ez = o.z, pitch = 0, flap = 0.18 + 0.42 * Math.sin(ph);
            if (e > 0) { const k = Math.min(1, e / 25); ey += Math.min(9, e * e / (e + 12) * 0.42); ez += e * 0.35; pitch = 0.45 * k; flap = flap * (1 - k) + (0.3 + 0.1 * Math.sin(ph * 0.5)) * k; }
            drawEagle(x, ey, ez, pitch, ry, 0, flap);
          } else {
            const ph = time + j * 10;
            let py = PLANE_Y + Math.sin(ph * 2.3) * 0.03, pz = o.z, pitch = Math.sin(ph * 1.3) * 0.025, roll = Math.sin(ph * 1.7) * 0.07;
            if (e > 0) { const k = Math.min(1, e / 20); py += Math.min(6, e * e / (e + 14) * 0.22); pz += e * 0.9; pitch += 0.1 * k; roll += Math.sin(e * 0.12 + j * 6) * 0.3 * k; }
            drawPlane(x, py, pz, pitch, ry, roll, time * 38 + j * 9);
          }
        }
      }
    }
    for (let i = 0; i < depN; i++) {
      const t = depT[i], j = depJ[i], x = depX[i], side = x > 0.5 ? 1 : x < -0.5 ? -1 : (j > 0.5 ? 1 : -1);
      // steil nach oben und zur Seite: die nachfolgende Kamera holt sie ein, sie muessen vorher aus dem Bild sein
      if (depV[i] === 1) {
        const k = Math.min(1, t / 0.3), e = k * k * (3 - 2 * k);
        drawEagle(x + side * (3 * t + 8 * t * t), EAGLE_Y + 4 * t + 14 * t * t, depZ[i] + 1.5 * t, -0.45 * e, obsRy('eagle', j) - side * e * PI * 0.5, 0, 0.2 + 0.65 * Math.sin(time * 15 + j * 20));
      } else {
        const k = Math.min(1, t / 0.4), e = k * (2 - k);
        drawPlane(x + side * (2 * t + 10 * t * t), PLANE_Y + 4 * t + 22 * t * t, depZ[i] - 5 * t, -0.75 * e, obsRy('plane', j) - side * 0.7 * e, -side * 0.9 * e, time * 38 + j * 9);
      }
    }
    obsMesh.low.count = nl; obsMesh.high.count = nh; obsMesh.block.count = nb; obsGlow.count = nb;
    obsMesh.low.instanceMatrix.needsUpdate = true; obsMesh.high.instanceMatrix.needsUpdate = true;
    obsMesh.block.instanceMatrix.needsUpdate = true; obsGlow.instanceMatrix.needsUpdate = true;
    setCount(ani.crocBody, aniN.croc); setCount(ani.crocJaw, aniN.croc); setCount(ani.eagleBody, aniN.eagle); setCount(ani.eagleWing, aniN.eagle * 2);
    setCount(ani.planeBody, aniN.plane); setCount(ani.planeProp, aniN.plane); setCount(ani.rhinoBody, aniN.rhino); setCount(ani.rhinoHead, aniN.rhino);
    if (snortD < 1e9 && !LQ && time > nextSnort) { // Schnauben: zwei Dampfwoelkchen aus den Nuestern
      nextSnort = time + 1.1 + Math.random() * 0.9;
      for (let s = -1; s <= 1; s += 2) { _av.set(s * 0.06, -0.23, 0.4).applyMatrix4(mSn); spray(_av.x, _av.y, _av.z, 0, -0.25, -1, 0.3, FX_COLS.dust, 3, 1.4, -1.2, 0.8, 0.45, false); }
    }
  }
  function syncPickups(run, time, px) {
    let ci = 0, hi = 0;
    puN.magnet = 0; puN.schild = 0; puN.double = 0;
    if (run) {
      const ps = run.pickups;
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        if (p.taken || p.z < px - 15 || p.z > px + 160) continue;
        const x = LX(p.lane);
        if (p.kind === 'coin') {
          if (ci >= COIN_CAP) continue;
          const bob = Math.sin(time * 3 + p.z * 0.7) * 0.06;
          setInst(coinMesh, ci++, x, p.y + bob, p.z, 0, time * 3.2 + p.z * 0.35, 0, 1, 1, 1);
        } else {
          const kind = p.power;
          const mesh = puMesh[kind];
          if (!mesh || puN[kind] >= PU_CAP) continue;
          const bob = Math.sin(time * 2.4 + p.z) * 0.12;
          setInst(mesh, puN[kind]++, x, p.y + bob, p.z, 0, Math.sin(time * 1.6) * 0.9, 0, 1.15, 1.15, 1.15);
          const hs = 1 + Math.sin(time * 5 + p.z) * 0.08;
          setInst(haloMesh, hi, x, p.y + bob, p.z, 0, 0, 0, hs, 1, hs);
          haloMesh.setColorAt(hi, PU_COL[kind] || PU_COL.magnet);
          hi++;
        }
      }
    }
    coinMesh.count = ci;
    coinMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < PU_IDS.length; i++) { const m = puMesh[PU_IDS[i]]; m.count = puN[PU_IDS[i]]; m.instanceMatrix.needsUpdate = true; }
    haloMesh.count = hi;
    if (hi) { haloMesh.instanceMatrix.needsUpdate = true; haloMesh.instanceColor.needsUpdate = true; }
  }

  // ---------- Test-Szenen (?wscene=high|pass|shield): feste Anordnung um die Figur, Lauf eingefroren ----------
  // high: HIGH-Tor genau ueber der Figur (mit ?wpose=slide / ?wcam=side), pass: gerade ueberholte Hindernisse,
  // shield: Schild-Bruch (Truemmer) - Effekte frieren nach ?wt=<s> (Standard 0.24) ein, ?wkind=low|high|block
  // oder eine Variante (croc|eagle|plane|rhino: das Tier wird taumelnd weggeschleudert).
  function testScene(run, dt) {
    let S = run._wscene;
    if (!S) {
      const z = run.distance;
      S = run._wscene = { px: z, t: 0, frozen: SCENE !== 'shield' };
      run.obstacles = run.obstacles.filter(o => o.z < z - 5 || o.z > z + 45);
      run.pickups = run.pickups.filter(p => p.z < z - 5 || p.z > z + 45);
      const O = (type, lane, dz) => run.obstacles.push({ type, lane, z: z + dz, hit: false, dead: false });
      const C = (lane, dz) => run.pickups.push({ kind: 'coin', lane, z: z + dz, y: L.COIN_Y, taken: false });
      if (SCENE === 'high') { O('high', 1, 0); if (CAMT !== 'side') { O('block', 0, 0); O('low', 2, 0); } O('high', 2, 10); O('block', 1, 14); }
      else if (SCENE === 'pass') { O('block', 0, -1.0); O('high', 2, -1.5); O('block', 0, 7); O('low', 1, 12); O('high', 2, 15); for (let i = 0; i < 6; i++) C(1, 2.5 + i * 1.4); }
      else if (SCENE === 'shield') { for (let i = 0; i < 5; i++) C(1, 5 + i * 1.4); { const wk = QS.get('wkind') || 'block'; fx('shield', L.laneToX(run.lane), 1.2, z + 0.6, VTYPE[wk] || wk, VTYPE[wk] ? wk : undefined); } }
    }
    run.invuln = 1e6;
    if (!S.frozen) {
      S.t += dt;
      if (S.t >= WT) { S.frozen = true; S.px = run.distance; }
      return dt;
    }
    run.distance = S.px;
    return SCENE === 'shield' ? 0 : dt;
  }

  // ---------- Haupt-Update ----------
  let lastThemeApplied = 'dschungel';
  let lastMode = '', pvAngle0 = 0, lastSpeed = 10, lastRunObj = null;
  function update(dt, view) {
    dt = Math.min(Math.max(dt || 0, 0), 0.1);
    const t = performance.now() / 1000;
    const run = view.run || null;
    const theme = view.profile && view.profile.world ? view.profile.world : 'dschungel';
    if (theme !== lastThemeApplied) { applyTheme(theme); lastThemeApplied = theme; }
    if (!lineup) setSkin(SKIN_OVR || view.skin || (view.profile ? view.profile.skin : 'entdecker'));
    brutalNow = isBrutal(view);
    if (run !== lastRunObj) { // neuer Lauf / Menue: Abfluege + Taumel-Kopie weg
      lastRunObj = run; depN = 0; nPart = 0; ringT = popT = 0;
      if (tum.A) { tum.A.root.visible = false; tum.A = null; }
    }

    if (POSE && run) { // Test-Hilfe: Pose fuer Screenshots erzwingen
      if (POSE === 'jump') { run.jumping = true; run.jumpY = 1.1; run.jumpV = 3; }
      else if (POSE === 'slide') { run.slide = 0.5; }
      else if (POSE === 'dead') { run.dead = true; view.deadT = 1; }
    }
    let fxDt = SCENE && run ? testScene(run, dt) : dt;
    if (ATTACK && run) { testAttack(run); if (run._watk.frozen) fxDt = 0; }
    if (ZOO && run && run._wzoo && Number.isFinite(FREEZE)) run.distance = run._wzoo + FREEZE;
    const px = run ? run.distance : 0;
    const base = Math.floor((px - SEG_BACK) / SEG);
    if (DEMO && run && !run._wdemo) { // Test-Hilfe (?wdemo=1): alle Hindernis-Arten + Power-ups direkt voraus
      run._wdemo = 1;
      const z = px;
      run.obstacles.push({ type: 'low', lane: 0, z: z + 9, hit: false, dead: false }, { type: 'block', lane: 2, z: z + 11, hit: false, dead: false },
        { type: 'high', lane: 1, z: z + 15, hit: false, dead: false }, { type: 'high', lane: 0, z: z + 26, hit: false, dead: false },
        { type: 'block', lane: 1, z: z + 30, hit: false, dead: false }, { type: 'low', lane: 2, z: z + 30, hit: false, dead: false });
      run.pickups.push({ kind: 'power', power: 'magnet', lane: 0, z: z + 18, y: 1.15, taken: false }, { kind: 'power', power: 'schild', lane: 1, z: z + 22, y: 1.15, taken: false },
        { kind: 'power', power: 'double', lane: 2, z: z + 20, y: 1.15, taken: false });
      for (let i = 0; i < 5; i++) run.pickups.push({ kind: 'coin', lane: 0, z: z + 3 + i * 1.2, y: 0.9, taken: false }, { kind: 'coin', lane: 2, z: z + 4 + i * 1.2, y: 0.9, taken: false });
    }
    if (ZOO && run && !run._wzoo) { // Test-Hilfe (?wzoo=1): alle 7 Varianten direkt voraus, Figur unverwundbar
      const z = run._wzoo = testJump(run);
      run.obstacles = run.obstacles.filter(o => o.z < z - 5 || o.z > z + 60);
      const add = (v, lane, dz) => run.obstacles.push({ type: VTYPE[v], lane, z: z + dz, hit: false, dead: false, variant: v });
      add('croc', 0, 9); add('log', 2, 9); add('eagle', 1, 14); add('plane', 0, 20); add('gate', 2, 20); add('rhino', 1, 27); add('totem', 2, 33);
      run.invuln = 1e6;
    }
    if (base !== segBase) relayout(base);

    // Lauf-Objekte (Hindernisse, Muenzen, Effekte an der Figur) nur im Lauf; Menue/Shop zeigen nur die Figur
    const showRun = !!run && view.mode === 'run';
    if (run) lastSpeed = run.dead ? 0 : (run.speed || 10);

    // Figur (Absturz-Ablaeufe ueberschreiben Lage/Groesse/Sichtbarkeit danach in attackUpdate)
    const lx = run ? LX(run.lane) : 0;
    const jy = showRun ? run.jumpY * (run.dead ? 1 - sstep(0.1, 0.45, view.deadT || 0) : 1) : 0;
    charRoot.position.set(lx, jy, px);
    charRoot.scale.set(1, 1, 1);
    charRoot.visible = true;
    if (view.mode === 'preview') { // Drehteller: startet zur Kamera gewandt, dreht mit previewAngle
      if (lastMode !== 'preview') { pvAngle0 = view.previewAngle || 0; pvCamA = lx > 0.5 ? -0.3 : 0.3; }
      charRoot.rotation.set(0, pvCamA + ((view.previewAngle || 0) - pvAngle0), 0);
    } else charRoot.rotation.set(0, 0, 0);
    lastMode = view.mode;
    blob.position.set(lx, 0.085, px);
    const bs = Math.max(0.45, 1 - jy * 0.25);
    blob.scale.set(bs, bs, bs);
    blobMat.opacity = Math.max(0.1, 0.32 - jy * 0.1);
    if (showRun && charParts) {
      const dl = run.targetLane - run.lane;
      charParts.group.rotation.z = dl * 0.22;
      charParts.group.rotation.y = -dl * 0.25;
    } else if (charParts) { charParts.group.rotation.z = 0; charParts.group.rotation.y = 0; }
    // Absturz-Ablauf (Akteur + Figur), solange der Lauf tot ist; Revive/neuer Lauf/Menue beendet ihn
    const dying = showRun && !!run.dead;
    if (dying && (!atk.on || atk.run !== run)) attackStart(run, view);
    else if (!dying && atk.on) attackStop();
    if (atk.on) attackClock(view, dt);
    animateChar(dt, view, t);
    if (atk.on) attackUpdate();
    updateStars(atk.on && !atk.brutal && atk.T > 0.28, t);
    // Power-up-Effekte
    const pw = showRun && !run.dead ? run.power : null;
    shieldBubble.visible = !!(pw && pw.schild > 0);
    if (shieldBubble.visible) {
      const s = 1.05 + Math.sin(t * 6) * 0.04;
      shieldBubble.position.set(lx, jy + 0.85, px);
      shieldBubble.scale.set(s * 0.85, s, s * 0.85);
      shieldMat.opacity = pw.schild < 2 ? 0.12 + 0.12 * (Math.sin(t * 18) > 0 ? 1 : 0) : 0.22;
    }
    magnetRing.visible = !!(pw && pw.magnet > 0);
    if (magnetRing.visible) {
      magnetRing.position.set(lx, jy + 0.9, px);
      magnetRing.rotation.set(PI / 2 + Math.sin(t * 3) * 0.3, t * 4, 0);
    }
    // Schild-Bruch: Blase platzt, Ring breitet sich vor der Figur aus (laeuft mit ihr mit)
    if (popT > 0) {
      popT = Math.max(0, popT - fxDt);
      const q = 1 - popT / POP_T, s = 1.05 + q * 0.9;
      shieldBubble.visible = true;
      shieldBubble.position.set(lx, jy + 0.85, px);
      shieldBubble.scale.set(s * 0.85, s, s * 0.85);
      shieldMat.opacity = 0.34 * (1 - q);
    }
    if (ringT > 0) {
      ringT = Math.max(0, ringT - fxDt);
      const q = 1 - ringT / RING_T, s = 0.45 + q * 2.4;
      shockRing.position.set(ringX, ringY, px + ringDz);
      shockRing.scale.set(s, s, s);
      shockRing.quaternion.copy(camera.quaternion);
      ringMat.opacity = 0.9 * (1 - q) * (1 - q);
    }
    shockRing.visible = ringT > 0;

    updateDepartures(fxDt);
    syncObstacles(showRun ? run : null, px, view.time || t);
    syncPickups(showRun ? run : null, view.time || t, px);
    updateParticles(fxDt);
    updateDebris(fxDt);
    updateTumble(fxDt);
    updateDecals(fxDt);
    updateMotes(dt, px, t);
    updateCamera(dt, view, canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight, t);
    if (lineup) { lineup.position.set(0, 0, px); charRoot.visible = false; blob.visible = false; camera.position.set(0, 1.6, px + 6.4); camera.fov = 50; camera.updateProjectionMatrix(); camera.lookAt(0, 0.85, px - 0.6); }
    if (!NR) renderer.render(scene, camera);
    if (STATS) document.title = 'WSTATS calls=' + renderer.info.render.calls + ' tris=' + renderer.info.render.triangles + ' geos=' + renderer.info.memory.geometries +
      ' atk=' + (atk.on ? atk.v + '@' + atk.T.toFixed(2) + (atk.brutal ? 'B' : 'N') : '-') + ' dec=' + decN + ' part=' + nPart + ' ani=' + (aniN.croc + aniN.eagle + aniN.plane + aniN.rhino) + ' vis=' + (charRoot.visible ? 1 : 0);
  }

  // ---------- Oeffentliche API ----------
  // Hindernis, das im letzten Frame bei (x, z) stand (Welt-Koordinaten): Index in lastObs* oder -1
  function obsNear(x, z) {
    let best = -1, bd = 9;
    for (let i = 0; i < lastObsN; i++) {
      const dx = Math.abs(lastObsX[i] - x), dz = Math.abs(lastObsZ[i] - z);
      if (dx < 1.2 && dz < 2.5 && dx + dz < bd) { bd = dx + dz; best = i; }
    }
    return best;
  }
  // fx(type, x, y, z[, kind[, variant]]): x in Logik-Koordinaten; kind/variant (optional) = getroffenes Hindernis
  // beim Schild-Bruch (Tier -> taumelt weg, Brutal mit Blut; Baumstamm/Tor/Totem -> Truemmer wie bisher)
  function fx(type, x, y, z, kind, variant) {
    x = -x; // main.js liefert logic-X; Welt ist gespiegelt (siehe LX)
    if (type === 'coin') { burst(x, y, z, FX_COLS.coin, 10, 2.4, 3, 0.9, 0.45); }
    else if (type === 'crash') {
      lastCrashLX = -x; lastCrashZ = z; // Fallback fuer die Absturz-Lage (falls run.crashLane/crashZ fehlen)
      const i = obsNear(x, z);
      burst(x, y, z, (i >= 0 && FX_CRASH[VLIST[lastObsV[i]]]) || FX_COLS.crash, 22, 4.6, 12, 1.4, 0.8);
    }
    else if (type === 'shield') {
      burst(x, y, z, FX_COLS.shield, 18, 4.0, 4, 1.1, 0.6);
      const i = obsNear(x, z);
      let v = VTYPE[variant] ? variant : (i >= 0 ? VLIST[lastObsV[i]] : '');
      if (CLASSIC[kind] && VTYPE[v] !== kind) v = CLASSIC[kind];
      if (ANIMAL[v]) startTumble(v, x, z);
      else debris(OBS_T[kind] !== undefined ? OBS_T[kind] : v ? OBS_T[VTYPE[v]] : (i >= 0 ? lastObsT[i] : 2), x, z, lastSpeed);
      ringT = RING_T; ringX = x; ringY = Math.max(0.9, Math.min(1.6, y || 1.2)); ringDz = 0.6;
      popT = POP_T;
    }
    else if (type === 'power') burst(x, y, z, FX_COLS.power, 18, 3.4, 3, 1.1, 0.7);
  }

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 60));
  resize();

  return {
    update,
    fx,
    resize,
    applyTheme,
    setSkin,
    stats: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries, tex: renderer.info.memory.textures }),
    get theme() { return themeId; }
  };
}
