import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, VignetteEffect,
  ToneMappingEffect, ToneMappingMode, NoiseEffect, BlendFunction,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import gsap from 'gsap';

/* =====================================================================
   Datos reales (IG @cineteatrocolon.baradero y cinecolon.com.ar)
   ===================================================================== */
const TICKETS = 'https://www.cinecolon.com.ar/';
const CARTELERA = {
  title: 'Avengers: Doomsday',
  info: '2D · 149 min · PG-13',
  shows: [{ h: '18:00', l: 'Castellano' }, { h: '21:00', l: 'Subtitulada' }],
};

/* =====================================================================
   Utilidades
   ===================================================================== */
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const V = (x, y, z) => new THREE.Vector3(x, y, z);
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function canvasTex(w, h, draw, srgb = true) {
  const c = makeCanvas(w, h); draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const glow = (r, g, b, k) => new THREE.Color(r, g, b).multiplyScalar(k);
const IS_MOBILE = matchMedia('(pointer:coarse)').matches || Math.min(innerWidth, innerHeight) < 700;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* =====================================================================
   Sonido (sintetizado, sin archivos)
   ===================================================================== */
const Snd = {
  ctx: null, on: true, master: null, amb: null, pad: null,
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    this.ctx = new AC(); this.master = this.ctx.createGain(); this.master.gain.value = this.on ? 0.55 : 0; this.master.connect(this.ctx.destination);
    // murmullo de sala
    const len = this.ctx.sampleRate * 4, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.995 * b0 + w * 0.05; b1 = 0.98 * b1 + w * 0.1; d[i] = (b0 + b1) * 0.6; }
    const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
    this.amb = this.ctx.createGain(); this.amb.gain.value = 0.05; src.connect(lp).connect(this.amb).connect(this.master); src.start();
    // colchón grave de película (sube durante la función)
    this.pad = this.ctx.createGain(); this.pad.gain.value = 0;
    const plp = this.ctx.createBiquadFilter(); plp.type = 'lowpass'; plp.frequency.value = 700; plp.connect(this.pad).connect(this.master);
    [55, 82.4, 110.2, 164.8].forEach((f, i) => { const o = this.ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = (i - 1.5) * 7; const g = this.ctx.createGain(); g.gain.value = 0.05; o.connect(g).connect(plp); o.start(); });
  },
  noise(dur) { const n = this.ctx.sampleRate * dur, b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; const s = this.ctx.createBufferSource(); s.buffer = b; return s; },
  tick() {
    if (!this.ctx) return; const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(1150, t); o.frequency.exponentialRampToValueAtTime(1700, t + 0.06);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.16);
  },
  beep(f = 1000, dur = 0.12, v = 0.12) {
    if (!this.ctx) return; const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  },
  whoosh(dur = 2.4) {
    if (!this.ctx) return; const t = this.ctx.currentTime, s = this.noise(dur), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    f.type = 'bandpass'; f.Q.value = 0.9; f.frequency.setValueAtTime(260, t); f.frequency.exponentialRampToValueAtTime(1800, t + dur * 0.45); f.frequency.exponentialRampToValueAtTime(320, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + dur * 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master); s.start(t); s.stop(t + dur);
  },
  thump() {
    if (!this.ctx) return; const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.5);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 1);
  },
  show(k) { if (!this.ctx) return; this.amb.gain.setTargetAtTime(0.05 * (1 - 0.7 * k), this.ctx.currentTime, 0.6); this.pad.gain.setTargetAtTime(0.5 * k, this.ctx.currentTime, 1.2); },
  toggle() { this.on = !this.on; if (this.master) this.master.gain.setTargetAtTime(this.on ? 0.55 : 0, this.ctx.currentTime, 0.1); return this.on; },
};
addEventListener('pointerdown', () => { Snd.init(); if (Snd.ctx && Snd.ctx.state === 'suspended') Snd.ctx.resume(); }, { capture: true });

/* =====================================================================
   Renderer + postprocesado
   ===================================================================== */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, powerPreference: 'high-performance' });
let pixelRatio = Math.min(devicePixelRatio, IS_MOBILE ? 1.5 : 2);
renderer.setPixelRatio(pixelRatio);
renderer.toneMapping = THREE.NoToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
RectAreaLightUniformsLib.init();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x050304);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.18;

const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 160);
const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
composer.addPass(new RenderPass(scene, camera));
const ao = new N8AOPostPass(scene, camera, 2, 2);
ao.configuration.aoRadius = 1.1; ao.configuration.distanceFalloff = 0.7; ao.configuration.intensity = 2.8;
ao.configuration.gammaCorrection = false; ao.configuration.halfRes = IS_MOBILE;
ao.setQualityMode(IS_MOBILE ? 'Low' : 'Medium');
composer.addPass(ao);
const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.85, luminanceSmoothing: 0.25, intensity: 1.25, radius: 0.75 });
const vignette = new VignetteEffect({ offset: 0.3, darkness: 0.6 });
const tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
const grain = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
grain.blendMode.opacity.value = 0.06;
composer.addPass(new EffectPass(camera, bloom, vignette, tone, grain));
composer.addPass(new EffectPass(camera, new SMAAEffect()));

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.07; controls.enablePan = false;
controls.minDistance = 8; controls.maxDistance = 36; controls.maxPolarAngle = 1.3; controls.rotateSpeed = 0.7;
controls.enabled = false;

/* =====================================================================
   Medidas de la sala (sala de cine nueva, gradas tipo estadio)
   ===================================================================== */
const COLS = 16, PITCH = 0.74;                      // butacas por fila y ancho de cada una
const HW = 7.6, ZS = -9.6, ZB = 9.9, H = 7.9;       // media ancho, pared pantalla, pared fondo, alto
const FRONT = 3, TIERS = 9;                          // filas al piso (A-C) + filas en gradas (D-L)
const STEP = 0.5, ROWD = 1.15;
const SCREEN = { w: 13, h: 5.6, y: 4.25, z: ZS + 0.06 };
const PARAPET_Z = -1.3;
const rowZ = (r) => (r < FRONT ? -5.1 + r * 1.1 : PARAPET_Z + 0.68 + (r - FRONT) * ROWD);
const rowY = (r) => (r < FRONT ? 0 : 0.6 + (r - FRONT) * STEP);
const ROWS = FRONT + TIERS;
const LETTERS = 'ABCDEFGHIJKL';

/* =====================================================================
   Materiales
   ===================================================================== */
const carpetTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#5c0c13'; g.fillRect(0, 0, w, h);
  const r = rng(11); for (let i = 0; i < 9000; i++) { const v = r(); g.fillStyle = v < 0.5 ? `rgba(0,0,0,${0.12 * r()})` : `rgba(255,120,120,${0.06 * r()})`; g.fillRect(r() * w, r() * h, 1.5, 1.5); }
});
carpetTex.wrapS = carpetTex.wrapT = THREE.RepeatWrapping; carpetTex.repeat.set(6, 6);
const M = {
  carpet: new THREE.MeshStandardMaterial({ map: carpetTex, roughness: 1 }),
  black: new THREE.MeshStandardMaterial({ color: 0x0b0a0b, roughness: 0.9 }),
  frame: new THREE.MeshStandardMaterial({ color: 0x121012, roughness: 0.55, metalness: 0.25 }),
  gold: new THREE.MeshStandardMaterial({ color: 0xd4a85a, metalness: 0.95, roughness: 0.28, envMapIntensity: 1.8 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x222226, metalness: 0.85, roughness: 0.35, envMapIntensity: 1.4 }),
  speaker: new THREE.MeshStandardMaterial({ color: 0x0e0e10, roughness: 0.7, metalness: 0.1 }),
  ledAmber: new THREE.MeshBasicMaterial({ color: glow(1, 0.6, 0.22, 4) }),
  ledWarm: new THREE.MeshBasicMaterial({ color: glow(1, 0.78, 0.5, 5) }),
  panel: new THREE.MeshBasicMaterial({ color: glow(0.75, 0.88, 1, 3.2), transparent: true }),
  exit: new THREE.MeshBasicMaterial({ color: glow(0.2, 1, 0.45, 2.2) }),
};
function box(w, h, d, mat, x, y, z, parent = scene) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); parent.add(m); return m; }
function plane(w, h, mat, pos, rotY = 0, rotX = 0, parent = scene) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.copy(pos); m.rotation.set(rotX, rotY, 0, 'YXZ'); parent.add(m); return m; }

/* ---------- Cortinado rojo de terciopelo en las paredes (como la foto) ---------- */
function curtainMaterial(len, hgt) {
  const W = 512, HH = 512, P = 8; // P pliegues por textura
  const prof = (x) => Math.cos((x / W) * Math.PI * 2 * P);
  const map = canvasTex(W, HH, (g) => {
    for (let x = 0; x < W; x++) { const s = 0.5 + 0.5 * prof(x), k = Math.pow(s, 1.3); g.fillStyle = `rgb(${46 + 96 * k | 0},${4 + 9 * k | 0},${9 + 11 * k | 0})`; g.fillRect(x, 0, 1, HH); }
    const v = g.createLinearGradient(0, 0, 0, HH); v.addColorStop(0, 'rgba(0,0,0,.45)'); v.addColorStop(0.2, 'rgba(0,0,0,0)'); v.addColorStop(0.92, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.35)');
    g.fillStyle = v; g.fillRect(0, 0, W, HH);
  });
  const normalMap = canvasTex(W, 8, (g) => {
    for (let x = 0; x < W; x++) { const d = -Math.sin((x / W) * Math.PI * 2 * P) * 0.85; const nx = d / Math.hypot(d, 1), nz = 1 / Math.hypot(d, 1); g.fillStyle = `rgb(${(nx * 0.5 + 0.5) * 255 | 0},128,${(nz * 0.5 + 0.5) * 255 | 0})`; g.fillRect(x, 0, 1, 8); }
  }, false);
  for (const t of [map, normalMap]) { t.wrapS = THREE.RepeatWrapping; t.repeat.set(Math.max(1, Math.round(len / 2.6)), 1); }
  return new THREE.MeshPhysicalMaterial({ map, normalMap, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.85, sheen: 1, sheenRoughness: 0.4, sheenColor: new THREE.Color(0xb02a30) });
}
const sideCurtain = curtainMaterial(ZB - ZS, H), backCurtain = curtainMaterial(HW * 2, H);
plane(ZB - ZS, H, sideCurtain, V(-HW, H / 2, (ZB + ZS) / 2), Math.PI / 2);
plane(ZB - ZS, H, sideCurtain, V(HW, H / 2, (ZB + ZS) / 2), -Math.PI / 2);
plane(HW * 2, H, backCurtain, V(0, H / 2, ZB), Math.PI);
plane(HW * 2, ZB - ZS, M.carpet, V(0, 0, (ZB + ZS) / 2), 0, -Math.PI / 2);

/* ---------- Pared de la pantalla ---------- */
plane(HW * 2, H, M.black, V(0, H / 2, ZS));
// pantalla con enmascarado negro
const screenCanvas = makeCanvas(1024, 442), sg = screenCanvas.getContext('2d');
const screenTex = new THREE.CanvasTexture(screenCanvas); screenTex.colorSpace = THREE.SRGBColorSpace;
const screenMat = new THREE.MeshBasicMaterial({ map: screenTex, color: new THREE.Color(1, 1, 1), toneMapped: false });
plane(SCREEN.w, SCREEN.h, screenMat, V(0, SCREEN.y, SCREEN.z));
box(SCREEN.w + 0.5, 0.25, 0.08, M.black, 0, SCREEN.y + SCREEN.h / 2 + 0.12, ZS + 0.07);
box(SCREEN.w + 0.5, 0.25, 0.08, M.black, 0, SCREEN.y - SCREEN.h / 2 - 0.12, ZS + 0.07);
box(0.25, SCREEN.h + 0.5, 0.08, M.black, -SCREEN.w / 2 - 0.12, SCREEN.y, ZS + 0.07);
box(0.25, SCREEN.h + 0.5, 0.08, M.black, SCREEN.w / 2 + 0.12, SCREEN.y, ZS + 0.07);
// tarima baja bajo la pantalla, con luz de cortesía
box(HW * 2, 0.38, 1.1, M.black, 0, 0.19, ZS + 0.55);
box(HW * 2 - 0.4, 0.03, 0.03, M.ledWarm, 0, 0.36, ZS + 1.11);

/* ---------- Techo negro con paneles de luz cuadrados (como la foto) ---------- */
const ceilGroup = new THREE.Group(); scene.add(ceilGroup);
const ceilMat = new THREE.MeshStandardMaterial({ color: 0x080708, roughness: 0.95, transparent: true });
{
  const c = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2, ZB - ZS), ceilMat); c.rotation.x = Math.PI / 2; c.position.set(0, H, (ZB + ZS) / 2); ceilGroup.add(c);
  const pg = new THREE.PlaneGeometry(0.75, 0.75).rotateX(Math.PI / 2);
  for (const x of [-4.4, 0, 4.4]) for (let z = ZS + 3; z < ZB - 1; z += 3.6) { const p = new THREE.Mesh(pg, M.panel); p.position.set(x, H - 0.01, z); ceilGroup.add(p); }
}

/* =====================================================================
   Gradas tipo estadio, escalones con luz, baranda y antepecho
   ===================================================================== */
const AISLE_X = (COLS / 2) * PITCH + 0.3;            // donde empieza el pasillo lateral
for (let r = FRONT; r < ROWS; r++) {
  const y = rowY(r), z0 = r === FRONT ? PARAPET_Z : rowZ(r) - ROWD / 2;
  box(HW * 2, y, ZB - z0, M.carpet, 0, y / 2, (z0 + ZB) / 2);
  // medio escalón en los pasillos y luces de escalón ámbar (como la foto)
  for (const sx of [-1, 1]) {
    const xc = sx * (AISLE_X + (HW - AISLE_X) / 2), aw = HW - AISLE_X - 0.05;
    if (r > FRONT) box(aw, y - STEP / 2, ROWD / 2, M.carpet, xc, (y - STEP / 2) / 2, z0 - ROWD / 4);
    for (const [zz, yy] of [[z0, y], [z0 - ROWD / 2, y - STEP / 2]]) {
      if (r === FRONT && zz !== z0) continue;
      box(0.14, 0.05, 0.02, M.ledAmber, sx * (AISLE_X + 0.25), yy - 0.1, zz - 0.012);
      box(0.14, 0.05, 0.02, M.ledAmber, sx * (HW - 0.3), yy - 0.1, zz - 0.012);
    }
  }
}
// antepecho al frente de las gradas con remate dorado + baranda negra
{
  const ph = rowY(FRONT) + 0.48;
  box(HW * 2, ph, 0.22, M.black, 0, ph / 2, PARAPET_Z - 0.11);
  box(HW * 2, 0.05, 0.28, M.gold, 0, ph + 0.025, PARAPET_Z - 0.11);
  box(HW * 2 - 0.3, 0.025, 0.025, M.ledWarm, 0, 0.12, PARAPET_Z - 0.23);
  const posts = [];
  for (let x = -AISLE_X + 0.2; x <= AISLE_X - 0.2; x += 1.1) posts.push(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 8).translate(x, ph + 0.3, PARAPET_Z - 0.11));
  posts.push(new THREE.CylinderGeometry(0.025, 0.025, AISLE_X * 2 - 0.4, 10).rotateZ(Math.PI / 2).translate(0, ph + 0.55, PARAPET_Z - 0.11));
  scene.add(new THREE.Mesh(mergeGeometries(posts), M.steel));
}
// puertas laterales con cartel SALIDA (en el pasillo transversal)
const exitTex = canvasTex(256, 96, (g, w, h) => { g.fillStyle = '#06210f'; g.fillRect(0, 0, w, h); g.fillStyle = '#d8ffe4'; g.font = '800 52px Inter, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SALIDA', w / 2, h / 2 + 3); });
const exitMat = new THREE.MeshBasicMaterial({ map: exitTex, color: new THREE.Color(1.8, 1.8, 1.8) });
for (const sx of [-1, 1]) {
  plane(1.4, 2.2, new THREE.MeshStandardMaterial({ color: 0x0a0809, roughness: 0.5, metalness: 0.2 }), V(sx * (HW - 0.01), 1.1, -2.2), -sx * Math.PI / 2);
  box(0.05, 0.05, 1.5, M.gold, sx * (HW - 0.03), 2.24, -2.2);
  plane(0.6, 0.22, exitMat, V(sx * (HW - 0.02), 2.55, -2.2), -sx * Math.PI / 2);
  plane(0.6, 0.22, exitMat, V(sx * (HW - 0.4), 2.6, ZS + 0.02));
}

/* ---------- Apliques dorados verticales con baño de luz + parlantes ---------- */
const washTex = canvasTex(128, 256, (g, w, h) => {
  const r = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, h / 2);
  r.addColorStop(0, 'rgba(255,220,170,1)'); r.addColorStop(0.25, 'rgba(255,170,110,.55)'); r.addColorStop(1, 'rgba(255,120,80,0)');
  g.fillStyle = r; g.save(); g.scale(1, 1); g.fillRect(0, 0, w, h); g.restore();
}, true);
const washMat = new THREE.MeshBasicMaterial({ map: washTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: new THREE.Color(1, 0.7, 0.45) });
const floorAt = (z) => (z < PARAPET_Z ? 0 : rowY(FRONT) + Math.max(0, Math.floor((z - PARAPET_Z) / ROWD)) * STEP);
const sconces = [];
for (const sx of [-1, 1]) {
  for (let z = ZS + 3.2; z < ZB - 0.8; z += 3.1) {
    const y = floorAt(z) + 2.5, x = sx * (HW - 0.02), rot = -sx * Math.PI / 2;
    box(0.06, 0.62, 0.12, M.gold, sx * (HW - 0.04), y, z);
    box(0.02, 0.5, 0.05, M.ledWarm, sx * (HW - 0.08), y, z);
    sconces.push(plane(1.5, 3.2, washMat, V(x - sx * 0.02, y, z), rot));
  }
  for (let z = ZS + 4; z < ZB - 1; z += 4.4) { const s = box(0.32, 0.5, 0.36, M.speaker, sx * (HW - 0.2), H - 1.3, z); s.rotation.z = sx * 0.12; }
}
for (const x of [-4.8, 4.8]) box(0.5, 0.38, 0.3, M.speaker, x, H - 1.2, ZB - 0.2);

/* ---------- Cabina de proyección (ventana con marco dorado, como la foto) ---------- */
const BOOTH = V(0, 6.55, ZB - 0.05);
const boothGroup = new THREE.Group(); scene.add(boothGroup);
{
  const fw = 1.7, fh = 0.85;
  box(fw + 0.12, 0.06, 0.08, M.gold, 0, BOOTH.y + fh / 2 + 0.03, ZB - 0.04);
  box(fw + 0.12, 0.06, 0.08, M.gold, 0, BOOTH.y - fh / 2 - 0.03, ZB - 0.04);
  box(0.06, fh, 0.08, M.gold, -fw / 2 - 0.03, BOOTH.y, ZB - 0.04);
  box(0.06, fh, 0.08, M.gold, fw / 2 + 0.03, BOOTH.y, ZB - 0.04);
  // interior de la cabina, el proyector y su lente
  const room = new THREE.Mesh(new THREE.BoxGeometry(3, 2.2, 2.6), new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.8, side: THREE.BackSide }));
  room.position.set(0, BOOTH.y + 0.2, ZB + 1.3); boothGroup.add(room);
  // agujero en el cortinado: la ventana tapa la tela con un plano negro "vidrio"
  plane(fw, fh, new THREE.MeshPhysicalMaterial({ color: 0x0a0c10, roughness: 0.05, transparent: true, opacity: 0.25, depthWrite: false }), V(0, BOOTH.y, ZB - 0.07), Math.PI);
  box(0.9, 0.55, 1.1, new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.4, metalness: 0.6 }), 0, BOOTH.y - 0.15, ZB + 0.75, boothGroup);
  box(0.6, 0.05, 0.6, M.ledAmber, 0.7, BOOTH.y - 0.45, ZB + 1, boothGroup);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.09, 32), new THREE.MeshBasicMaterial({ color: glow(0.9, 0.95, 1, 6) }));
  lens.position.set(0, BOOTH.y - 0.05, ZB + 0.19); lens.rotation.y = Math.PI; boothGroup.add(lens);
  const boothLight = new THREE.PointLight(0x9fb6ff, 2.5, 4, 2); boothLight.position.set(0, BOOTH.y + 0.6, ZB + 1.4); boothGroup.add(boothLight);
}
// el cortinado de fondo tiene que dejar ver la cabina: recorto la tela con una máscara
backCurtain.alphaMap = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  const fx = (1.7 / (HW * 2)) * w, fy = (0.85 / H) * h, cy = (1 - BOOTH.y / H) * h; g.fillStyle = '#000'; g.fillRect(w / 2 - fx / 2, cy - fy / 2, fx, fy);
}, false);
backCurtain.alphaMap.repeat.set(1, 1); backCurtain.alphaTest = 0.5;

/* ---------- Haz del proyector con polvo ---------- */
function beamMaterial(color, strength) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength }, uT: { value: 0 } },
    vertexShader: `varying float vH; varying vec3 vN; varying vec3 vV; varying vec2 vUv;
      void main(){ vH = uv.y; vUv = uv; vec4 wp = modelMatrix*vec4(position,1.); vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition-wp.xyz); gl_Position = projectionMatrix*viewMatrix*wp; }`,
    fragmentShader: `varying float vH; varying vec3 vN; varying vec3 vV; varying vec2 vUv; uniform vec3 uColor; uniform float uStrength; uniform float uT;
      void main(){ float e = pow(abs(dot(vN,vV)),1.6); float flick = .92+.08*sin(uT*31.+vUv.x*40.);
        float a = clamp(uStrength*e*mix(.06,1.,vH*vH)*flick, 0., 1.); gl_FragColor = vec4(uColor*a, a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}
function beam(from, to, radius, color, strength, sx = 1, top = 0.06) {
  const len = from.distanceTo(to);
  const geo = new THREE.CylinderGeometry(top, radius, len, 48, 1, true).translate(0, -len / 2, 0).scale(sx, 1, 1);
  const m = new THREE.Mesh(geo, beamMaterial(color, strength)); m.position.copy(from);
  m.quaternion.setFromUnitVectors(V(0, -1, 0), to.clone().sub(from).normalize()); scene.add(m); return m;
}
const LENS = V(0, BOOTH.y - 0.05, ZB + 0.15);
const SCREEN_C = V(0, SCREEN.y, SCREEN.z);
const projBeam = beam(LENS, SCREEN_C, SCREEN.h / 2 * 1.02, 0xc8d8ff, 0, SCREEN.w / SCREEN.h);
const dust = (() => {
  const N = IS_MOBILE ? 380 : 700, pos = new Float32Array(N * 3), seed = new Float32Array(N), r = rng(3), dir = SCREEN_C.clone().sub(LENS);
  for (let i = 0; i < N; i++) {
    const t = Math.pow(r(), 0.7), rad = (SCREEN.h / 2) * t * Math.sqrt(r()), a = r() * Math.PI * 2;
    const p = LENS.clone().addScaledVector(dir, t); p.x += Math.cos(a) * rad * (SCREEN.w / SCREEN.h); p.y += Math.sin(a) * rad;
    pos.set([p.x, p.y, p.z], i * 3); seed[i] = r() * 100;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uA: { value: 0 }, uPR: { value: pixelRatio } },
    vertexShader: `attribute float seed; uniform float uT; uniform float uPR; varying float vA;
      void main(){ vec3 p = position + vec3(sin(uT*.3+seed)*.25, sin(uT*.2+seed*1.7)*.2, cos(uT*.25+seed)*.25);
        vec4 mv = modelViewMatrix*vec4(p,1.); gl_Position = projectionMatrix*mv; gl_PointSize = uPR*(2.+1.6*fract(seed))*(9./max(.5,-mv.z));
        vA = .5+.5*sin(uT*1.5+seed*3.); }`,
    fragmentShader: `uniform float uA; varying float vA; void main(){ float d = length(gl_PointCoord-.5); float a = clamp(smoothstep(.5,0.,d)*vA*uA,0.,1.); gl_FragColor = vec4(vec3(1.,.95,.88)*a*1.6, a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(g, mat); pts.frustumCulled = false; scene.add(pts); return pts;
})();

/* =====================================================================
   Butacas reclinables de cuero negro con posavasos (instanciadas)
   ===================================================================== */
const TILT = -0.2;
const leatherGeo = mergeGeometries([
  new RoundedBoxGeometry(0.56, 0.17, 0.6, 3, 0.07).translate(0, 0.43, 0.05),                     // almohadón
  new RoundedBoxGeometry(0.6, 0.9, 0.2, 4, 0.09).rotateX(TILT).translate(0, 0.93, -0.25),      // respaldo
  new RoundedBoxGeometry(0.44, 0.3, 0.06, 3, 0.03).rotateX(TILT).translate(0, 1.16, -0.135),   // panel cabecera
  new RoundedBoxGeometry(0.46, 0.34, 0.05, 3, 0.025).rotateX(TILT).translate(0, 0.78, -0.19),   // panel lumbar
  new RoundedBoxGeometry(0.52, 0.3, 0.08, 2, 0.035).rotateX(0.15).translate(0, 0.24, 0.37),     // apoyapiés plegado
]);
const baseGeo = new RoundedBoxGeometry(0.5, 0.26, 0.5, 2, 0.03).translate(0, 0.13, -0.04);
const cupRing = new THREE.LatheGeometry([new THREE.Vector2(0.045, -0.06), new THREE.Vector2(0.055, -0.06), new THREE.Vector2(0.062, 0.0), new THREE.Vector2(0.055, 0.008), new THREE.Vector2(0.048, 0)], 20);
const armGeo = mergeGeometries([
  new RoundedBoxGeometry(0.13, 0.62, 0.74, 3, 0.05).translate(0, 0.31, 0.0).toNonIndexed(),
  new RoundedBoxGeometry(0.15, 0.06, 0.78, 2, 0.03).translate(0, 0.63, 0.01).toNonIndexed(),
  cupRing.clone().translate(0, 0.665, 0.3).toNonIndexed(),
]);
const seats = [];
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
  const x = (c - (COLS - 1) / 2) * PITCH;
  seats.push({ row: r, col: c, label: LETTERS[r], num: c + 1, pos: V(x, rowY(r), rowZ(r)) });
}
const leatherMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.38, envMapIntensity: 0.6 });
const seatMesh = new THREE.InstancedMesh(leatherGeo, leatherMat, seats.length);
const baseMesh = new THREE.InstancedMesh(baseGeo, M.frame, seats.length);
const armMesh = new THREE.InstancedMesh(armGeo, new THREE.MeshPhysicalMaterial({ color: 0x0f0f11, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.5 }), ROWS * (COLS + 1));
{
  const d = new THREE.Object3D(); let a = 0;
  seats.forEach((s, i) => {
    d.position.copy(s.pos); d.rotation.set(0, Math.PI, 0); d.updateMatrix();
    seatMesh.setMatrixAt(i, d.matrix); baseMesh.setMatrixAt(i, d.matrix);
    s.eye = d.localToWorld(V(0, 1.18, -0.06)); s.eyeRecl = d.localToWorld(V(0, 1.0, -0.02));
  });
  for (let r = 0; r < ROWS; r++) for (let c = 0; c <= COLS; c++) { d.position.set((c - COLS / 2) * PITCH, rowY(r), rowZ(r)); d.rotation.set(0, Math.PI, 0); d.updateMatrix(); armMesh.setMatrixAt(a++, d.matrix); }
}
scene.add(seatMesh, baseMesh, armMesh);

/* ---------- Calidad de vista de cada butaca ---------- */
function viewOf(s) {
  const e = s.eye, dz = Math.abs(e.z - SCREEN.z), dist = e.distanceTo(SCREEN_C);
  const fov = (2 * Math.atan(SCREEN.w / 2 / dist) * 180) / Math.PI;
  const off = (Math.atan(Math.abs(e.x) / dz) * 180) / Math.PI;
  const elev = (Math.atan((SCREEN.y - e.y) / dz) * 180) / Math.PI;
  let score = 1 - Math.pow(Math.abs(fov - 50) / 34, 1.2) * 0.55 - Math.max(0, elev - 6) / 28 * 0.6 - Math.max(0, -elev - 8) / 30 * 0.3 - (off / 40) * 0.38;
  score = clamp(score, 0, 1);
  const stars = clamp(Math.round(score * 5 + 0.2), 1, 5);
  let label = ['Poco recomendable', 'Regular', 'Buena', 'Muy buena', 'Ideal'][stars - 1];
  if (fov > 70) label = 'Muy cerca · pantalla gigante';
  else if (elev > 18) label = 'Mirás bastante hacia arriba';
  return { score, stars, label, dist, fov, off, elev };
}
seats.forEach((s) => (s.view = viewOf(s)));
{ const sc = seats.map((s) => s.view.score), lo = Math.min(...sc), hi = Math.max(...sc); seats.forEach((s) => (s.view.rel = (s.view.score - lo) / (hi - lo || 1))); }
const bestIdx = seats.reduce((b, s, i) => (s.view.score > seats[b].view.score + 1e-6 || (Math.abs(s.view.score - seats[b].view.score) < 1e-6 && Math.abs(s.pos.x) < Math.abs(seats[b].pos.x)) ? i : b), 0);

/* =====================================================================
   Luces
   ===================================================================== */
const hemi = new THREE.HemisphereLight(0xffe0d0, 0x2a0a0d, 0.35); scene.add(hemi);
const hall = [V(0, H - 0.4, -6), V(0, H - 0.4, -0.5), V(0, H - 0.4, 5), V(0, H - 0.4, 8.6)].map((p) => { const l = new THREE.PointLight(0xffe6cc, 18, 0, 1.5); l.position.copy(p); scene.add(l); return l; });
const hallBase = hall.map((l) => l.intensity);
const screenLight = new THREE.RectAreaLight(0xffffff, 0, SCREEN.w, SCREEN.h); screenLight.position.copy(SCREEN_C).add(V(0, 0, 0.1)); screenLight.lookAt(SCREEN_C.clone().add(V(0, 0, 5))); scene.add(screenLight);
// foco cenital sobre la butaca elegida
const seatSpot = new THREE.SpotLight(0xffd9b0, 0, 9, 0.22, 0.6, 1.4); seatSpot.position.set(0, H - 0.2, 0); scene.add(seatSpot, seatSpot.target);
const spotBeam = beam(V(0, H - 0.2, 0), V(0, 0, 0), 0.75, 0xffd9b0, 0);
spotBeam.visible = false;

/* ---------- Marcador de la butaca elegida ---------- */
const marker = new THREE.Group();
{
  const mm = new THREE.MeshBasicMaterial({ color: glow(1, 0.12, 0.16, 3.2) });
  const pin = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.34, 24), mm); pin.rotation.x = Math.PI; pin.position.y = 0.17; marker.add(pin);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 16), mm); ball.position.y = 0.4; marker.add(ball);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.018, 8, 48), mm); ring.rotation.x = Math.PI / 2; ring.position.y = -1.2; marker.add(ring); marker.userData.ring = ring;
  marker.visible = false; scene.add(marker);
}

/* =====================================================================
   Lo que se ve en la pantalla (todo dibujado, sin imágenes de terceros)
   ===================================================================== */
const STARS = (() => { const r = rng(21); return Array.from({ length: 420 }, () => ({ x: r() * 2 - 1, y: r() * 2 - 1, z: r() })); })();
function drawPreshow(g, w, h, t) {
  const bg = g.createLinearGradient(0, 0, w, h); bg.addColorStop(0, '#120708'); bg.addColorStop(1, '#2a0609'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
  const sx = ((t * 0.12) % 1.6 - 0.3) * w; const sw = g.createLinearGradient(sx - 200, 0, sx + 200, 0); sw.addColorStop(0, 'rgba(255,255,255,0)'); sw.addColorStop(0.5, 'rgba(255,200,200,.08)'); sw.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = sw; g.fillRect(0, 0, w, h);
  g.font = '800 22px Inter, sans-serif'; g.textBaseline = 'middle'; g.fillStyle = '#e11d2e'; g.fillRect(70, 84, g.measureText('HOY EN CARTELERA').width + 28, 36);
  g.fillStyle = '#fff'; g.fillText('HOY EN CARTELERA', 84, 103);
  g.font = '900 78px Inter, sans-serif'; g.fillText(CARTELERA.title.toUpperCase(), 66, 196);
  g.font = '600 30px Inter, sans-serif'; g.fillStyle = 'rgba(255,255,255,.82)';
  g.fillText(CARTELERA.shows.map((s) => `${s.h} ${s.l}`).join('   ·   '), 70, 268);
  g.font = '700 22px Inter, sans-serif'; g.fillStyle = 'rgba(255,255,255,.55)'; g.fillText('ENTRADAS EN CINECOLON.COM.AR', 70, 360);
  g.textAlign = 'right'; g.font = '800 26px Inter, sans-serif'; g.fillStyle = '#fff'; g.fillText('CINE TEATRO COLÓN', w - 66, 360); g.textAlign = 'left';
}
function drawLeader(g, w, h, t) {
  const n = 3 - Math.floor(t), f = t % 1;
  g.fillStyle = `rgb(${150 + Math.random() * 12 | 0},${146 + Math.random() * 10 | 0},${138 | 0})`; g.fillRect(0, 0, w, h);
  g.save(); g.translate(w / 2, h / 2);
  g.fillStyle = 'rgba(40,36,34,.55)'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 460, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(20,18,16,.9)'; g.lineWidth = 6; for (const r of [150, 180]) { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); }
  g.lineWidth = 3; g.beginPath(); g.moveTo(-w / 2, 0); g.lineTo(w / 2, 0); g.moveTo(0, -h / 2); g.lineTo(0, h / 2); g.stroke();
  g.fillStyle = '#141210'; g.font = '800 220px Inter, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; if (n > 0) g.fillText(String(n), 0, 12);
  g.restore(); g.textAlign = 'left';
  const r = rng((t * 60) | 0); g.fillStyle = 'rgba(0,0,0,.35)'; for (let i = 0; i < 40; i++) g.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 3);
  g.fillRect(r() * w, 0, 1, h);
}
function drawTitle(g, w, h, k) {
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  const a = Math.sin(clamp(k, 0, 1) * Math.PI);
  g.globalAlpha = a; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#e11d2e'; g.fillRect(w / 2 - 70, h / 2 - 92, 140, 6);
  g.fillStyle = '#fff'; g.font = '900 64px Inter, sans-serif'; g.fillText('CINE TEATRO COLÓN', w / 2, h / 2 - 20);
  g.font = '500 24px Inter, sans-serif'; g.fillStyle = 'rgba(255,255,255,.7)'; g.fillText('B A R A D E R O   ·   P R E S E N T A', w / 2, h / 2 + 40);
  g.globalAlpha = 1; g.textAlign = 'left';
}
function drawSpace(g, w, h, t) {
  g.fillStyle = '#03040b'; g.fillRect(0, 0, w, h);
  const neb = [[0.3 + 0.05 * Math.sin(t * 0.1), 0.4, 'rgba(120,40,160,'], [0.72, 0.62 + 0.04 * Math.cos(t * 0.13), 'rgba(220,60,60,'], [0.5, 0.25, 'rgba(40,90,200,']];
  for (const [x, y, c] of neb) { const r = g.createRadialGradient(x * w, y * h, 10, x * w, y * h, w * 0.45); r.addColorStop(0, c + '.45)'); r.addColorStop(1, c + '0)'); g.fillStyle = r; g.fillRect(0, 0, w, h); }
  const sp = 0.06 + 0.03 * Math.sin(t * 0.2);
  for (const s of STARS) {
    s.z -= sp * 0.016 * 6; if (s.z <= 0.02) { s.z = 1; }
    const px = w / 2 + (s.x / s.z) * w * 0.25, py = h / 2 + (s.y / s.z) * h * 0.35, sz = (1 - s.z) * 3.2;
    if (px < 0 || px > w || py < 0 || py > h) continue; g.fillStyle = `rgba(255,245,235,${(1 - s.z) * 0.95})`; g.fillRect(px, py, sz, sz);
  }
  const px = w * 0.7, py = h * (1.25 - 0.12 * Math.min(1, t / 30)), pr = h * 0.62;
  const pl = g.createRadialGradient(px - pr * 0.4, py - pr * 0.5, pr * 0.1, px, py, pr); pl.addColorStop(0, '#f0b27a'); pl.addColorStop(0.55, '#8a3a2a'); pl.addColorStop(1, '#120606');
  g.fillStyle = pl; g.beginPath(); g.arc(px, py, pr, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,210,170,.35)'; g.lineWidth = 5; g.beginPath(); g.ellipse(px, py, pr * 1.7, pr * 0.28, -0.18, Math.PI * 1.04, Math.PI * 1.96); g.stroke();
  const fl = g.createRadialGradient(w * 0.2, h * 0.2, 0, w * 0.2, h * 0.2, 180); fl.addColorStop(0, 'rgba(255,240,220,.9)'); fl.addColorStop(0.1, 'rgba(255,220,180,.35)'); fl.addColorStop(1, 'rgba(255,200,160,0)');
  g.fillStyle = fl; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,230,200,.18)'; g.fillRect(0, h * 0.2 - 1, w, 2);
}
let showT = -1; // segundos desde que empezó la función (-1 = no hay función)
function drawScreen(t) {
  const w = screenCanvas.width, h = screenCanvas.height;
  if (showT < 0) drawPreshow(sg, w, h, t);
  else if (showT < 3) drawLeader(sg, w, h, showT);
  else if (showT < 6.4) drawTitle(sg, w, h, (showT - 3) / 3.4);
  else drawSpace(sg, w, h, showT - 6.4);
  screenTex.needsUpdate = true;
}
const avgCanvas = makeCanvas(8, 4), avgCtx = avgCanvas.getContext('2d', { willReadFrequently: true });
const screenAvg = new THREE.Color(1, 1, 1);
function sampleScreen() {
  avgCtx.drawImage(screenCanvas, 0, 0, 8, 4); const d = avgCtx.getImageData(0, 0, 8, 4).data; let r = 0, g = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
  const n = d.length / 4; screenAvg.setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace);
}

/* =====================================================================
   Estado
   ===================================================================== */
let mode = 'intro', selected = -1, hover = -1, heat = false, reclined = 0;
const fx = { dim: 1, beam: 0, show: 0 };
const look = V(0, 2, -5);
const OVERVIEW = { pos: V(0, 17.5, 18.5), target: V(0, 1.4, -1.2) };
const SCREEN_LOOK = V(0, SCREEN.y - 0.4, SCREEN.z);
const C = { base: new THREE.Color(0.016, 0.016, 0.019), hover: new THREE.Color(0.55, 0.05, 0.08), sel: new THREE.Color(1.4, 0.1, 0.14) };
const heatCol = (k) => new THREE.Color().setHSL(0.0 + 0.13 * k, 0.85, 0.12 + 0.36 * k);

function paintAll() {
  seats.forEach((s, i) => {
    let c = heat ? heatCol(Math.pow(s.view.rel, 2.2)) : C.base;
    if (i === hover && mode === 'overview') c = heat ? c.clone().multiplyScalar(1.7) : C.hover;
    if (i === selected) c = C.sel;
    seatMesh.setColorAt(i, c);
  });
  seatMesh.instanceColor.needsUpdate = true;
}
function placeMarker() {
  const on = selected >= 0 && mode === 'overview';
  marker.visible = on; spotBeam.visible = selected >= 0 && mode !== 'seat';
  if (selected < 0) { gsap.to(seatSpot, { intensity: 0, duration: 0.4 }); spotBeam.material.uniforms.uStrength.value = 0; return; }
  const s = seats[selected];
  marker.position.copy(s.pos).add(V(0, 1.95, 0)); marker.userData.base = marker.position.y;
  seatSpot.position.set(s.pos.x, H - 0.15, s.pos.z + 0.4); seatSpot.target.position.copy(s.pos).add(V(0, 0.6, 0));
  spotBeam.position.copy(seatSpot.position); spotBeam.quaternion.setFromUnitVectors(V(0, -1, 0), seatSpot.target.position.clone().sub(seatSpot.position).normalize());
  spotBeam.scale.set(1, seatSpot.position.distanceTo(seatSpot.target.position) / (H - 0.2), 1);
  gsap.to(seatSpot, { intensity: mode === 'seat' ? 0 : 26, duration: 0.6 });
  gsap.to(spotBeam.material.uniforms.uStrength, { value: mode === 'seat' ? 0 : 0.18, duration: 0.6 });
}

/* =====================================================================
   Cinemáticas de cámara (GSAP)
   ===================================================================== */
let camTween = null;
function flyAlong(points, lookTo, duration, ease, fovTo, onDone) {
  if (camTween) camTween.kill();
  if (REDUCED) duration = Math.min(duration, 0.8);
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal'), l0 = look.clone(), f0 = camera.fov, st = { t: 0 };
  camTween = gsap.to(st, {
    t: 1, duration, ease,
    onUpdate() {
      camera.position.copy(curve.getPointAt(st.t));
      const k = gsap.parseEase('power2.inOut')(st.t); look.lerpVectors(l0, lookTo, k); camera.lookAt(look);
      if (fovTo) { camera.fov = f0 + (fovTo - f0) * st.t; camera.updateProjectionMatrix(); }
    },
    onComplete: onDone,
  });
}
const baseFov = () => (camera.aspect < 0.8 ? 62 : 44);
const seatFov = () => (camera.aspect < 0.8 ? 72 : 58);
let yaw = 0, pitch = 0, yawV = 0, pitchV = 0;
const baseDir = V(0, 0, -1);
const eyeOf = (s) => s.eye.clone().lerp(s.eyeRecl, reclined);

function startShow() {
  showT = 0; Snd.show(1);
  gsap.to(fx, { dim: 0.08, beam: 1, show: 1, duration: 2.6, ease: 'power2.inOut' });
  [0, 1, 2].forEach((k) => setTimeout(() => { if (showT >= 0) Snd.beep(1000, 0.1, 0.1); }, k * 1000 + 60));
  setTimeout(() => { if (showT >= 0) Snd.thump(); }, 3050);
}
function stopShow() { showT = -1; Snd.show(0); gsap.to(fx, { dim: 1, beam: 0, show: 0, duration: 1.8, ease: 'power2.inOut' }); }

function enterSeatView() {
  if (selected < 0) return;
  const s = seats[selected];
  if (mode === 'overview') { OVERVIEW.pos.copy(camera.position); OVERVIEW.target.copy(controls.target); }
  mode = 'flying'; controls.enabled = false; placeMarker(); paintAll(); setUI();
  const eye = eyeOf(s), back = eye.clone().add(V(0, 1.4, 2.6));
  const mid = camera.position.clone().lerp(back, 0.55); mid.y = Math.max(back.y + 3, camera.position.y * 0.6);
  flyAlong([camera.position.clone(), mid, back, eye], SCREEN_LOOK, 3.2, 'power3.inOut', seatFov(), () => {
    mode = 'seat'; yaw = pitch = yawV = pitchV = 0; baseDir.copy(SCREEN_LOOK).sub(eye).normalize(); setUI(); fillSeatInfo();
  });
  setTimeout(startShow, 1500);
  Snd.whoosh(3);
}
function moveSeat(dc, dr) {
  if (mode !== 'seat' || selected < 0) return;
  const s = seats[selected], r = clamp(s.row + dr, 0, ROWS - 1), c = clamp(s.col + dc, 0, COLS - 1);
  const j = r * COLS + c; if (j === selected) return;
  selected = j; const from = camera.position.clone(), to = eyeOf(seats[j]), mid = from.clone().lerp(to, 0.5).add(V(0, 0.35 + Math.abs(dr) * 0.3, 0));
  mode = 'flying'; setUI();
  flyAlong([from, mid, to], SCREEN_LOOK, 0.9, 'power2.inOut', null, () => { mode = 'seat'; yaw = pitch = 0; baseDir.copy(SCREEN_LOOK).sub(to).normalize(); setUI(); });
  fillSheet(); fillSeatInfo(); paintAll(); Snd.tick(); if (navigator.vibrate) navigator.vibrate(6);
}
function exitSeatView() {
  if (mode !== 'seat') return;
  mode = 'flying'; setUI();
  const up = camera.position.clone().add(V(0, 3.5, 4));
  flyAlong([camera.position.clone(), up, OVERVIEW.pos.clone()], OVERVIEW.target.clone(), 2.4, 'power3.inOut', baseFov(), () => {
    mode = 'overview'; controls.target.copy(OVERVIEW.target); controls.enabled = true; placeMarker(); paintAll(); setUI();
  });
  stopShow(); gsap.to({ v: reclined }, { v: 0, duration: 0.6, onUpdate() { reclined = this.targets()[0].v; } });
  Snd.whoosh(2.2);
}
function intro() {
  // arranca dentro de la cabina de proyección, mirando la pantalla por la ventana
  camera.position.set(0.55, BOOTH.y + 0.3, ZB + 1.7); look.copy(SCREEN_C); camera.lookAt(look);
  camera.fov = baseFov() - 6; camera.updateProjectionMatrix();
  fx.beam = 0; gsap.to(fx, { beam: 1, duration: 1.2, delay: 0.4, ease: 'power2.out' });
  gsap.to(fx, { beam: 0, duration: 1.5, delay: 4.2, ease: 'power2.inOut' });
  flyAlong([camera.position.clone(), V(0.2, BOOTH.y + 0.15, ZB + 0.4), V(0, BOOTH.y - 0.1, ZB - 1.4), V(-1.5, 4.6, 3), V(-4.5, 3.6, -5), V(-8, 9, 4), V(-3, 15, 15), OVERVIEW.pos.clone()], OVERVIEW.target.clone(), REDUCED ? 0.8 : 8.2, 'power1.inOut', baseFov(), () => {
    mode = 'overview'; controls.target.copy(OVERVIEW.target); controls.enabled = true; setUI(); revealUI();
  });
  Snd.whoosh(6);
}

/* =====================================================================
   Interacción
   ===================================================================== */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let down = null;
function pick(e) {
  const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera); const hit = ray.intersectObject(seatMesh)[0]; return hit ? hit.instanceId : -1;
}
canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY }; });
canvas.addEventListener('pointermove', (e) => {
  if (mode === 'seat' && down) {
    yawV = -(e.clientX - down.lx) * 0.0045; pitchV = (e.clientY - down.ly) * 0.0035; down.lx = e.clientX; down.ly = e.clientY;
    yaw = clamp(yaw + yawV, -1.25, 1.25); pitch = clamp(pitch + pitchV, -0.5, 0.6); return;
  }
  if (mode !== 'overview' || e.pointerType !== 'mouse' || down) return;
  const i = pick(e); const tip = $('tip');
  if (i !== hover) { hover = i; paintAll(); canvas.style.cursor = i >= 0 ? 'pointer' : ''; }
  if (i >= 0) { const s = seats[i]; tip.innerHTML = `<b>Fila ${s.label} · ${s.num}</b><span>${'★'.repeat(s.view.stars)}<i>${'★'.repeat(5 - s.view.stars)}</i></span>`; tip.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`; tip.classList.add('show'); }
  else tip.classList.remove('show');
});
canvas.addEventListener('pointerleave', () => { $('tip').classList.remove('show'); if (hover >= 0) { hover = -1; paintAll(); } });
canvas.addEventListener('pointerup', (e) => {
  if (!down) return; const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); down = null;
  if (moved > 8 || mode !== 'overview') return;
  const i = pick(e); if (i < 0) return;
  selectSeat(i === selected ? -1 : i);
});
function selectSeat(i) {
  selected = i; $('tip').classList.remove('show');
  paintAll(); placeMarker(); fillSheet(); setUI(); Snd.tick(); if (navigator.vibrate) navigator.vibrate(8);
  if (i >= 0) gsap.fromTo(marker.scale, { x: 0.2, y: 0.2, z: 0.2 }, { x: 1, y: 1, z: 1, duration: 0.6, ease: 'back.out(2.5)' });
}
function bestSeat() {
  selectSeat(bestIdx); Snd.whoosh(1.4);
  toast('La mejor vista de la sala ✦');
  const s = seats[bestIdx], tgt = s.pos.clone().add(V(0, 0.8, -1.5));
  controls.enabled = false; mode = 'flying'; setUI();
  flyAlong([camera.position.clone(), s.pos.clone().add(V(4.5, 6.5, 7.5))], tgt, 1.8, 'power3.inOut', baseFov(), () => {
    mode = 'overview'; controls.target.copy(tgt); controls.enabled = true; placeMarker(); setUI();
  });
}
addEventListener('keydown', (e) => {
  if (mode === 'seat') {
    const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (k) { e.preventDefault(); moveSeat(k[0], k[1]); }
    if (e.key === 'Escape') exitSeatView();
  } else if (e.key === 'Escape' && selected >= 0) selectSeat(-1);
});

/* =====================================================================
   Interfaz
   ===================================================================== */
const starsHTML = (n) => `${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i>`;
function fillSheet() {
  if (selected < 0) return; const s = seats[selected], v = s.view;
  $('sSeat').textContent = `Fila ${s.label} · Butaca ${s.num}`;
  $('sStars').innerHTML = starsHTML(v.stars); $('sLabel').textContent = v.label;
  $('sDist').textContent = v.dist.toFixed(1).replace('.', ',') + ' m';
  $('sFov').textContent = Math.round(v.fov) + '°';
  $('sEye').textContent = v.elev > 10 ? 'Hacia arriba' : v.elev < -6 ? 'Hacia abajo' : 'A tu altura';
  $('sBar').style.transform = `scaleX(${0.08 + 0.92 * v.score})`;
}
function fillSeatInfo() {
  if (selected < 0) return; const s = seats[selected];
  $('vInfo').textContent = `Fila ${s.label} · Butaca ${s.num}`; $('vStars').innerHTML = starsHTML(s.view.stars);
}
function setUI() {
  document.body.dataset.mode = mode;
  gsap.to(shift, { v: wantShift(), duration: 1.2, ease: 'power2.inOut', overwrite: true, onUpdate: () => { applyShift(); camera.updateProjectionMatrix(); } });
  document.body.classList.toggle('has-sel', selected >= 0);
  $('sheet').classList.toggle('show', selected >= 0 && mode === 'overview');
  $('hint').classList.toggle('show', mode === 'overview' && selected < 0);
  $('bHeat').classList.toggle('on', heat); $('legendHeat').classList.toggle('show', heat && mode === 'overview');
  $('bRecl').classList.toggle('on', reclined > 0.5); $('bLights').classList.toggle('on', showT >= 0);
}
let toastT;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200); }

function renderCartelera() {
  $('mTitle').textContent = CARTELERA.title; $('mInfo').textContent = CARTELERA.info;
  $('shows').innerHTML = CARTELERA.shows.map((s) => `<a class="slot" href="${TICKETS}" target="_blank" rel="noopener"><b>${s.h}</b><span>${s.l}</span></a>`).join('');
}
for (const id of ['bTickets', 'bTickets2', 'bTickets3']) { const a = $(id); a.href = TICKETS; a.target = '_blank'; a.rel = 'noopener'; }
$('bBest').onclick = bestSeat;
$('bHeat').onclick = () => { heat = !heat; paintAll(); setUI(); Snd.tick(); if (heat) toast('Más claro = mejor vista'); };
$('bView').onclick = enterSeatView;
$('bBack').onclick = exitSeatView;
$('bClear').onclick = () => selectSeat(-1);
$('bRecl').onclick = () => { const to = reclined > 0.5 ? 0 : 1; gsap.to({ v: reclined }, { v: to, duration: 1.1, ease: 'power2.inOut', onUpdate() { reclined = this.targets()[0].v; }, onComplete: setUI }); Snd.whoosh(1); };
$('bLights').onclick = () => { if (showT >= 0) stopShow(); else startShow(); setTimeout(setUI, 30); Snd.tick(); };
for (const b of document.querySelectorAll('[data-move]')) b.onclick = () => { const [dc, dr] = b.dataset.move.split(',').map(Number); moveSeat(dc, dr); };
$('bSound').onclick = () => { Snd.init(); const on = Snd.toggle(); $('bSound').classList.toggle('off', !on); };
function revealUI() {
  gsap.fromTo(['.brand', '.movie', '#dock'], { y: 18, opacity: 0 }, { y: 0, opacity: 1, duration: 0.9, stagger: 0.1, ease: 'power3.out', clearProps: 'transform,opacity' });
}

/* =====================================================================
   Bucle
   ===================================================================== */
// en vertical corro la imagen hacia abajo para que el encabezado no tape la pantalla de la sala
const shift = { v: 0 };
const wantShift = () => (camera.aspect < 0.8 && mode !== 'seat' ? 0.14 : 0);
function applyShift() { const w = innerWidth, h = innerHeight; if (shift.v > 0.001) camera.setViewOffset(w, h, 0, -h * shift.v, w, h); else camera.clearViewOffset(); }
function resize() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); composer.setSize(w, h);
  camera.aspect = w / h; if (mode === 'overview') camera.fov = baseFov(); shift.v = wantShift(); applyShift(); camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const timer = new THREE.Timer(); let screenAcc = 0, sampleAcc = 0, perf = { n: 0, sum: 0, done: false };
const tmpDir = V(0, 0, 0), side = V(0, 0, 0);
function frame() {
  timer.update(); const dt = Math.min(0.05, timer.getDelta()), t = timer.getElapsed();
  if (mode === 'overview') { controls.update(); look.copy(controls.target); }
  if (mode === 'seat' && selected >= 0) {
    if (!down) { yawV *= 0.9; pitchV *= 0.9; yaw = clamp(yaw + yawV, -1.25, 1.25); pitch = clamp(pitch + pitchV, -0.5, 0.6); }
    tmpDir.copy(baseDir).applyAxisAngle(V(0, 1, 0), yaw); side.crossVectors(tmpDir, V(0, 1, 0)).normalize(); tmpDir.applyAxisAngle(side, pitch + reclined * 0.1);
    const eye = eyeOf(seats[selected]);
    camera.position.copy(eye).add(V(0, Math.sin(t * 0.8) * 0.005, 0)); camera.lookAt(eye.add(tmpDir));
  }
  if (showT >= 0) showT += dt;
  // luces de sala
  hall.forEach((l, i) => (l.intensity = hallBase[i] * fx.dim));
  hemi.intensity = 0.05 + 0.3 * fx.dim;
  washMat.opacity = 0.25 + 0.75 * fx.dim; M.panel.opacity = 0.15 + 0.85 * fx.dim;
  projBeam.material.uniforms.uStrength.value = 0.035 + 0.22 * fx.beam; projBeam.material.uniforms.uT.value = t;
  dust.material.uniforms.uA.value = 0.1 + 0.9 * fx.beam; dust.material.uniforms.uT.value = t;
  // pantalla animada e iluminación que sale de ella
  screenAcc += dt; if (screenAcc > 1 / 30) { screenAcc = 0; drawScreen(t); }
  sampleAcc += dt; if (sampleAcc > 0.15) { sampleAcc = 0; sampleScreen(); }
  screenLight.color.lerp(screenAvg, 0.15); screenLight.intensity = 1.2 + 7 * fx.show;
  screenMat.color.setScalar(0.85 + 0.45 * fx.show);
  // la cabina solo se ve desde adentro de la sala o de la propia cabina
  { const p = camera.position; boothGroup.visible = p.z < ZB || (p.z < ZB + 2.6 && Math.abs(p.x) < 1.5 && p.y < BOOTH.y + 1.3 && p.y > BOOTH.y - 0.9); }
  // techo: se esconde cuando miramos desde arriba
  const op = clamp((H + 4.2 - camera.position.y) / 3, 0, 1);
  ceilMat.opacity = op; ceilGroup.visible = op > 0.01; ceilMat.depthWrite = op > 0.99; M.panel.opacity *= op;
  if (marker.visible) { marker.position.y = marker.userData.base + Math.sin(t * 3) * 0.07; marker.rotation.y = t * 1.4; marker.userData.ring.scale.setScalar(1 + 0.12 * Math.sin(t * 3)); }
  composer.render(dt);
  if (!perf.done && mode === 'overview') { perf.n++; perf.sum += dt; if (perf.n === 90) { perf.done = true; if (perf.sum / perf.n > 1 / 28) { ao.enabled = false; pixelRatio = Math.min(pixelRatio, 1.25); renderer.setPixelRatio(pixelRatio); resize(); } } }
  requestAnimationFrame(frame);
}

/* =====================================================================
   Arranque
   ===================================================================== */
renderCartelera(); paintAll(); setUI();
requestAnimationFrame(frame);
const bar = $('lbar'); bar.style.transform = 'scaleX(.6)';
(document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
  drawScreen(0); bar.style.transform = 'scaleX(1)';
  gsap.to('#loader', { opacity: 0, duration: 1.1, delay: 0.5, ease: 'power2.inOut', onComplete: () => ($('loader').style.display = 'none') });
  setTimeout(intro, 450);
});
window.__demo = { seats, selectSeat, bestSeat, enterSeatView, exitSeatView, moveSeat, startShow, stopShow, get mode() { return mode; }, ao, camera, controls };
