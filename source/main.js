import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, VignetteEffect,
  ToneMappingEffect, ToneMappingMode,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import gsap from 'gsap';

/* =====================================================================
   Utilidades
   ===================================================================== */
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const money = (n) => '$' + n.toLocaleString('es-AR');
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

/* =====================================================================
   Datos de ejemplo
   ===================================================================== */
const SECTORS = {
  platea: { name: 'Platea', price: 9000, color: '#c42a3a' },
  pullman: { name: 'Pullman', price: 7500, color: '#d49447' },
};
const EVENTS = [
  { id: 'cine', kind: 'Cine', title: 'Función de cine', sub: 'Estreno de la semana', date: 'Sáb 9 ene', time: '21:00' },
  { id: 'teatro', kind: 'Teatro', title: 'Comedia teatral', sub: 'Elenco local · Dos actos', date: 'Vie 15 ene', time: '21:30' },
  { id: 'danza', kind: 'Danza', title: 'Noche de danza', sub: 'Ritmos latinos en vivo', date: 'Sáb 23 ene', time: '22:00' },
];

/* =====================================================================
   Sonido (sintetizado, sin archivos)
   ===================================================================== */
const Snd = {
  ctx: null, on: true, master: null, amb: null,
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    this.ctx = new AC(); this.master = this.ctx.createGain(); this.master.gain.value = this.on ? 0.55 : 0; this.master.connect(this.ctx.destination);
    // murmullo de sala muy suave
    const len = this.ctx.sampleRate * 4, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.995 * b0 + w * 0.05; b1 = 0.98 * b1 + w * 0.1; d[i] = (b0 + b1) * 0.6; }
    const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
    this.amb = this.ctx.createGain(); this.amb.gain.value = 0.05; src.connect(lp).connect(this.amb).connect(this.master); src.start();
  },
  noise(dur) { const n = this.ctx.sampleRate * dur, b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; const s = this.ctx.createBufferSource(); s.buffer = b; return s; },
  tick() {
    if (!this.ctx) return; const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(1150, t); o.frequency.exponentialRampToValueAtTime(1700, t + 0.06);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.16);
  },
  whoosh(dur = 2.4) {
    if (!this.ctx) return; const t = this.ctx.currentTime, s = this.noise(dur), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    f.type = 'bandpass'; f.Q.value = 0.9; f.frequency.setValueAtTime(260, t); f.frequency.exponentialRampToValueAtTime(1800, t + dur * 0.45); f.frequency.exponentialRampToValueAtTime(320, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32, t + dur * 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master); s.start(t); s.stop(t + dur);
  },
  chime() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    [1046.5, 1318.5, 1568, 2093].forEach((fq, i) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = 'triangle'; o.frequency.value = fq;
      const s = t + i * 0.09; g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.13, s + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.9);
      o.connect(g).connect(this.master); o.start(s); o.stop(s + 1);
    });
  },
  dim(k) { if (this.amb) this.amb.gain.setTargetAtTime(0.05 * k, this.ctx.currentTime, 0.6); },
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

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070506);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.22;

const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 160);
const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
composer.addPass(new RenderPass(scene, camera));
const ao = new N8AOPostPass(scene, camera, 2, 2);
ao.configuration.aoRadius = 1.4; ao.configuration.distanceFalloff = 0.8; ao.configuration.intensity = 2.6;
ao.configuration.gammaCorrection = false; ao.configuration.halfRes = IS_MOBILE;
ao.setQualityMode(IS_MOBILE ? 'Low' : 'Medium');
composer.addPass(ao);
const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.9, luminanceSmoothing: 0.25, intensity: 1.35, radius: 0.72 });
const vignette = new VignetteEffect({ offset: 0.28, darkness: 0.62 });
const tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
composer.addPass(new EffectPass(camera, bloom, vignette, tone));
composer.addPass(new EffectPass(camera, new SMAAEffect()));

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.07; controls.enablePan = false;
controls.minDistance = 9; controls.maxDistance = 44; controls.maxPolarAngle = 1.28; controls.rotateSpeed = 0.7;
controls.enabled = false;

/* =====================================================================
   Medidas de la sala
   ===================================================================== */
const HW = 8.4, ZS = -11, ZB = 15.5, H = 11, BY = 6.8;
const SY = 1.0, PW = 6.6, PH = 6.4;                 // escenario: alto, media boca, alto de boca
const SCREEN = { w: 12.4, h: 5.6, z: ZS - 6.6, y: SY + 3.05 };

/* =====================================================================
   Materiales
   ===================================================================== */
const M = {
  dark: new THREE.MeshStandardMaterial({ color: 0x141012, roughness: 0.95 }),
  carpet: new THREE.MeshStandardMaterial({ color: 0x1c1013, roughness: 1 }),
  riser: new THREE.MeshStandardMaterial({ color: 0x120c0e, roughness: 0.9 }),
  metal: new THREE.MeshStandardMaterial({ color: 0xc9a66b, metalness: 0.9, roughness: 0.28, envMapIntensity: 1.6 }),
  stage: new THREE.MeshPhysicalMaterial({ color: 0x0b0909, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.15 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x9fb2c4, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.16, envMapIntensity: 2, depthWrite: false }),
  frame: new THREE.MeshStandardMaterial({ color: 0x17121a, roughness: 0.55, metalness: 0.2 }),
  ledWarm: new THREE.MeshBasicMaterial({ color: glow(1, 0.72, 0.42, 4) }),
  ledCool: new THREE.MeshBasicMaterial({ color: glow(0.25, 0.42, 1, 5) }),
  ledWhite: new THREE.MeshBasicMaterial({ color: glow(1, 0.93, 0.85, 3.2) }),
  ledAmber: new THREE.MeshBasicMaterial({ color: glow(1, 0.55, 0.18, 5) }),
  exit: new THREE.MeshBasicMaterial({ color: glow(0.2, 1, 0.45, 2.2) }),
};
function box(w, h, d, mat, x, y, z) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); scene.add(m); return m; }
function plane(w, h, mat, pos, rotY = 0, rotX = 0) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.copy(pos); m.rotation.set(rotX, rotY, 0, 'YXZ'); scene.add(m); return m; }

/* ---------- Paredes acústicas con bañadores de luz (como en el reel) ---------- */
const BAY = 3.25;
function wallMaterial(len) {
  const W = 256, HH = 760, px = (y) => ((H - y) / H) * HH;
  const map = canvasTex(W, HH, (g) => {
    g.fillStyle = '#1b1416'; g.fillRect(0, 0, W, HH);
    for (let x = 0; x < W; x += 16) { g.fillStyle = '#211819'; g.fillRect(x, 0, 9, HH); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x + 9, 0, 2, HH); }
    g.fillStyle = '#100b0c'; g.fillRect(0, px(1.1), W, HH); g.fillStyle = '#3a2a22'; g.fillRect(0, px(1.1), W, 3);
    g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, 0, 3, HH); g.fillRect(W - 3, 0, 3, HH);
  });
  const emissive = canvasTex(W, HH, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, HH);
    for (const fy of [3.0, 7.8]) {
      const y = px(fy);
      for (const [dir, len2, a] of [[-1, 230, 0.95], [1, 150, 0.6]]) {
        const grd = g.createLinearGradient(0, y, 0, y + dir * len2);
        grd.addColorStop(0, `rgba(255,190,120,${a})`); grd.addColorStop(1, 'rgba(255,170,100,0)');
        g.fillStyle = grd; g.beginPath(); g.moveTo(W / 2 - 6, y); g.lineTo(W / 2 - 62, y + dir * len2); g.lineTo(W / 2 + 62, y + dir * len2); g.lineTo(W / 2 + 6, y); g.fill();
      }
      const r = g.createRadialGradient(W / 2, y, 0, W / 2, y, 16); r.addColorStop(0, '#fff'); r.addColorStop(1, 'rgba(255,200,140,0)');
      g.fillStyle = r; g.fillRect(W / 2 - 16, y - 16, 32, 32);
    }
  });
  for (const t of [map, emissive]) { t.wrapS = THREE.RepeatWrapping; t.repeat.set(Math.max(1, Math.round(len / BAY)), 1); }
  return new THREE.MeshStandardMaterial({ map, emissiveMap: emissive, emissive: new THREE.Color(1, 0.62, 0.34), emissiveIntensity: 2.4, roughness: 0.92 });
}
const sideWall = wallMaterial(ZB - ZS), backWall = wallMaterial(HW * 2);
const wallMats = [sideWall, backWall];
plane(ZB - ZS, H, sideWall, V(-HW, H / 2, (ZB + ZS) / 2), Math.PI / 2);
plane(ZB - ZS, H, sideWall, V(HW, H / 2, (ZB + ZS) / 2), -Math.PI / 2);
plane(HW * 2, H, backWall, V(0, H / 2, ZB), Math.PI);
plane(HW * 2, ZB - ZS, M.carpet, V(0, 0, (ZB + ZS) / 2), 0, -Math.PI / 2);

/* ---------- Techo con líneas de luz (se desvanece desde arriba) ---------- */
const ceilGroup = new THREE.Group(); scene.add(ceilGroup);
const ceilMat = new THREE.MeshStandardMaterial({ color: 0x0f0b0c, roughness: 0.95, transparent: true });
{
  const c = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2, ZB - ZS), ceilMat); c.rotation.x = Math.PI / 2; c.position.set(0, H, (ZB + ZS) / 2); ceilGroup.add(c);
  const lineMat = M.ledWhite.clone(); lineMat.transparent = true; ceilGroup.userData.line = lineMat;
  for (const x of [-4.2, 0, 4.2]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.03, ZB - ZS - 3), lineMat); l.position.set(x, H - 0.02, (ZB + ZS) / 2 + 1); ceilGroup.add(l); }
}

/* =====================================================================
   Boca de escena, escenario, pantalla y telón
   ===================================================================== */
{
  const sh = new THREE.Shape(); sh.moveTo(-HW, 0); sh.lineTo(HW, 0); sh.lineTo(HW, H); sh.lineTo(-HW, H); sh.lineTo(-HW, 0);
  const hole = new THREE.Path(); hole.moveTo(-PW, SY); hole.lineTo(-PW, SY + PH); hole.lineTo(PW, SY + PH); hole.lineTo(PW, SY); hole.lineTo(-PW, SY);
  sh.holes.push(hole);
  const wall = new THREE.Mesh(new THREE.ShapeGeometry(sh), M.frame); wall.position.z = ZS; scene.add(wall);
  // marco con luz LED
  const o = 0.18;
  box(PW * 2 + o * 2, 0.05, 0.05, M.ledWhite, 0, SY + PH + o, ZS + 0.04);
  box(0.05, PH + o, 0.05, M.ledWhite, -PW - o, SY + PH / 2 + o / 2, ZS + 0.04);
  box(0.05, PH + o, 0.05, M.ledWhite, PW + o, SY + PH / 2 + o / 2, ZS + 0.04);
  // escenario y proscenio
  box(PW * 2 + 1, SY, 8, M.stage, 0, SY / 2, ZS - 4);
  box(PW * 2 + 1, SY, 1.3, M.stage, 0, SY / 2, ZS + 0.65);
  box(PW * 2 + 1, 0.035, 0.04, M.ledCool, 0, SY - 0.06, ZS + 1.31);
  const inner = new THREE.Mesh(new THREE.BoxGeometry(PW * 2 + 1, 9, 8), new THREE.MeshStandardMaterial({ color: 0x050304, side: THREE.BackSide, roughness: 1 }));
  inner.position.set(0, 4.5, ZS - 4); scene.add(inner);
}

/* ---------- Pantalla animada (película / escenografía) ---------- */
const screenCanvas = makeCanvas(1024, 464), sg = screenCanvas.getContext('2d');
const screenTex = new THREE.CanvasTexture(screenCanvas); screenTex.colorSpace = THREE.SRGBColorSpace;
const screenMat = new THREE.MeshBasicMaterial({ map: screenTex, color: new THREE.Color(1.6, 1.6, 1.6) });
const screen = plane(SCREEN.w, SCREEN.h, screenMat, V(0, SCREEN.y, SCREEN.z));

function drawFilm(g, w, h, t) {
  const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#0e1a3d'); sky.addColorStop(0.5, '#c45a48'); sky.addColorStop(0.72, '#ffc27a'); sky.addColorStop(1, '#1a0f0c');
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  const sy = h * (0.6 + 0.03 * Math.sin(t * 0.15));
  const sun = g.createRadialGradient(w * 0.64, sy, 0, w * 0.64, sy, 170); sun.addColorStop(0, 'rgba(255,245,210,1)'); sun.addColorStop(0.18, 'rgba(255,220,150,.95)'); sun.addColorStop(1, 'rgba(255,160,90,0)');
  g.fillStyle = sun; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 4; i++) { const x = ((t * (8 + i * 5) + i * 300) % (w + 400)) - 200; g.fillStyle = `rgba(255,210,180,${0.08 + i * 0.03})`; g.beginPath(); g.ellipse(x, 60 + i * 30, 160, 14, 0, 0, Math.PI * 2); g.fill(); }
  const layers = [['#4a2436', 0.66, 40, 4], ['#2c1626', 0.74, 28, 9], ['#160b12', 0.83, 18, 18]];
  layers.forEach(([c, base, amp, sp]) => {
    g.fillStyle = c; g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= w; x += 8) { const X = x + t * sp; g.lineTo(x, h * base - Math.sin(X / 90) * amp - Math.sin(X / 31) * amp * 0.3); }
    g.lineTo(w, h); g.fill();
  });
  for (let i = 0; i < 5; i++) { const bx = ((t * 40 + i * 70) % (w + 200)) - 100, by = 110 + Math.sin(t + i) * 12 + i * 9, f = Math.sin(t * 8 + i) * 5; g.strokeStyle = '#1a0d10'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(bx - 9, by - f); g.lineTo(bx, by); g.lineTo(bx + 9, by - f); g.stroke(); }
  g.fillStyle = '#000'; g.fillRect(0, 0, w, 30); g.fillRect(0, h - 30, w, 30);
}
function drawSet(g, w, h, t) {
  g.fillStyle = '#24130f'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 4; i++) {
    const x = 110 + i * 240; const wl = g.createLinearGradient(x, 0, x, h * 0.7); wl.addColorStop(0, '#26355e'); wl.addColorStop(1, '#5a6aa0');
    g.fillStyle = '#3d2419'; g.fillRect(x - 12, 40, 124, h * 0.68); g.fillStyle = wl; g.fillRect(x, 52, 100, h * 0.64 - 12);
    g.fillStyle = '#3d2419'; g.fillRect(x + 46, 52, 8, h * 0.64); g.fillRect(x, 52 + h * 0.3, 100, 8);
  }
  const lx = w / 2 + Math.sin(t * 0.4) * 160; const l = g.createRadialGradient(lx, h * 0.8, 10, lx, h * 0.8, 360);
  l.addColorStop(0, 'rgba(255,214,150,.55)'); l.addColorStop(1, 'rgba(255,214,150,0)'); g.fillStyle = l; g.fillRect(0, 0, w, h);
  g.fillStyle = '#120806'; g.fillRect(0, h * 0.86, w, h);
}
function drawNight(g, w, h, t) {
  const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#07061a'); bg.addColorStop(1, '#3d0f2a'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
  const r = rng(7); for (let i = 0; i < 90; i++) { const a = 0.4 + 0.6 * Math.abs(Math.sin(t * 2 + i)); g.fillStyle = `rgba(255,235,210,${a * r()})`; g.fillRect(r() * w, r() * h * 0.7, 2, 2); }
  for (let i = 0; i < 6; i++) {
    const ang = Math.sin(t * 0.6 + i * 1.3) * 0.5, x = 120 + i * 160, c = i % 2 ? '255,80,160' : '120,140,255';
    g.save(); g.translate(x, h); g.rotate(ang);
    const gr = g.createLinearGradient(0, 0, 0, -h * 1.1); gr.addColorStop(0, `rgba(${c},.5)`); gr.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = gr; g.beginPath(); g.moveTo(-8, 0); g.lineTo(8, 0); g.lineTo(90, -h * 1.1); g.lineTo(-90, -h * 1.1); g.fill(); g.restore();
  }
  g.fillStyle = '#0a0508'; g.fillRect(0, h * 0.88, w, h);
}
const DRAW = { cine: drawFilm, teatro: drawSet, danza: drawNight };

/* ---------- Telón de terciopelo ---------- */
const curtainTex = canvasTex(1024, 1024, (g, w, h) => {
  for (let x = 0; x < w; x++) {
    const p = (x / w) * Math.PI * 2 * 9, s = Math.pow(0.5 + 0.5 * Math.cos(p), 1.4), hl = Math.pow(Math.max(0, Math.cos(p - 0.6)), 18);
    g.fillStyle = `rgb(${50 + 120 * s + 60 * hl | 0},${4 + 12 * s + 30 * hl | 0},${10 + 16 * s + 30 * hl | 0})`; g.fillRect(x, 0, 1, h);
  }
  const v = g.createLinearGradient(0, 0, 0, h); v.addColorStop(0, 'rgba(0,0,0,.6)'); v.addColorStop(0.25, 'rgba(0,0,0,0)'); v.addColorStop(0.9, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.5)');
  g.fillStyle = v; g.fillRect(0, 0, w, h);
});
const curtainMat = new THREE.MeshPhysicalMaterial({ map: curtainTex, roughness: 0.8, sheen: 1, sheenRoughness: 0.35, sheenColor: new THREE.Color(0xff6a6a), side: THREE.DoubleSide });
const CW = PW + 0.35;
const curtL = new THREE.Mesh(new THREE.PlaneGeometry(CW, PH + 0.3, 1, 1), curtainMat), curtR = curtL.clone();
for (const c of [curtL, curtR]) { c.position.set(0, SY + (PH + 0.3) / 2, ZS - 0.14); scene.add(c); }

/* ---------- Haces de luz volumétricos ---------- */
function beamMaterial(color, strength) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength } },
    vertexShader: `varying float vH; varying vec3 vN; varying vec3 vV; uniform float uH;
      void main(){ vH = uv.y; vec4 wp = modelMatrix*vec4(position,1.); vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition-wp.xyz); gl_Position = projectionMatrix*viewMatrix*wp; }`,
    fragmentShader: `varying float vH; varying vec3 vN; varying vec3 vV; uniform vec3 uColor; uniform float uStrength;
      void main(){ float e = pow(abs(dot(vN,vV)),1.6); float a = uStrength*e*mix(.08,1.,vH*vH); gl_FragColor = vec4(uColor*a, a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}
function beam(from, to, radius, color, strength, sx = 1) {
  const len = from.distanceTo(to);
  const geo = new THREE.CylinderGeometry(0.06, radius, len, 48, 1, true).translate(0, -len / 2, 0).scale(sx, 1, 1);
  // uv.y: 1 en la fuente, 0 en el destino
  const m = new THREE.Mesh(geo, beamMaterial(color, strength)); m.position.copy(from);
  m.quaternion.setFromUnitVectors(V(0, -1, 0), to.clone().sub(from).normalize()); scene.add(m); return m;
}
// haz del proyector desde la cabina (arriba del pullman) a la pantalla
const BOOTH = V(0, H - 0.75, ZB - 0.05);
box(0.7, 0.28, 0.05, new THREE.MeshBasicMaterial({ color: glow(0.85, 0.9, 1, 1.6) }), 0, H - 0.75, ZB - 0.04);
const projBeam = beam(BOOTH, V(0, SCREEN.y, SCREEN.z), 3.1, 0xbfd4ff, 0.0, 2.05);
// partículas de polvo dentro del haz
const dust = (() => {
  const N = 420, pos = new Float32Array(N * 3), seed = new Float32Array(N), r = rng(3), dir = V(0, SCREEN.y, SCREEN.z).sub(BOOTH);
  for (let i = 0; i < N; i++) {
    const t = Math.pow(r(), 0.7), rad = 3.1 * t * Math.sqrt(r()), a = r() * Math.PI * 2;
    const p = BOOTH.clone().addScaledVector(dir, t); p.x += Math.cos(a) * rad * 2; p.y += Math.sin(a) * rad;
    pos.set([p.x, p.y, p.z], i * 3); seed[i] = r() * 100;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uA: { value: 0 }, uPR: { value: pixelRatio } },
    vertexShader: `attribute float seed; uniform float uT; uniform float uPR; varying float vA;
      void main(){ vec3 p = position + vec3(sin(uT*.3+seed)*.25, sin(uT*.2+seed*1.7)*.2, cos(uT*.25+seed)*.25);
        vec4 mv = modelViewMatrix*vec4(p,1.); gl_Position = projectionMatrix*mv; gl_PointSize = uPR*(2.2+1.5*fract(seed))*(9./-mv.z);
        vA = .5+.5*sin(uT*1.5+seed*3.); }`,
    fragmentShader: `uniform float uA; varying float vA; void main(){ float d = length(gl_PointCoord-.5); float a = smoothstep(.5,0.,d)*vA*uA; gl_FragColor = vec4(vec3(1.,.95,.85)*a*2., a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(g, mat); scene.add(pts); return pts;
})();
// cañones de escenario (para teatro y danza)
const stageBeams = [-2.6, 0, 2.6].map((x, i) => beam(V(x * 0.6, SY + PH - 0.1, ZS - 1.2), V(x, SY, ZS - 3.4), 1.5, [0xffe2b8, 0xffffff, 0xffe2b8][i], 0));
const stageSpots = [-2.6, 0, 2.6].map((x) => {
  const s = new THREE.SpotLight(0xffeedd, 0, 0, 0.42, 0.55, 1.2); s.position.set(x * 0.6, SY + PH - 0.1, ZS - 1.2); s.target.position.set(x, SY, ZS - 3.4); scene.add(s, s.target); return s;
});

/* =====================================================================
   Platea escalonada + pullman con baranda de vidrio
   ===================================================================== */
const ROWS = 13, rowZ = (r) => -6.4 + r * 1.08, rowY = (r) => (r < 2 ? 0 : (r - 1) * 0.4);
for (let r = 2; r < ROWS; r++) {
  const y = rowY(r), z0 = rowZ(r) - 0.54, z1 = r === ROWS - 1 ? 8.45 : rowZ(r) + 0.54;
  box(HW * 2, y, z1 - z0, M.riser, 0, y / 2, (z0 + z1) / 2);
  for (const x of [-2.7, 2.7]) box(0.24, 0.03, 0.02, M.ledAmber, x, y - 0.06, z0 - 0.012);
}
// pared bajo el pullman, con puertas y carteles de salida
box(HW * 2, BY - 0.7, 0.3, M.dark, 0, (BY - 0.7) / 2, 8.6);
const exitTex = canvasTex(256, 96, (g, w, h) => { g.fillStyle = '#06210f'; g.fillRect(0, 0, w, h); g.fillStyle = '#d8ffe4'; g.font = '700 54px Inter, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SALIDA', w / 2, h / 2 + 3); });
for (const x of [-6.6, 6.6]) {
  plane(1.3, 2.1, new THREE.MeshStandardMaterial({ color: 0x050304, roughness: 0.6 }), V(x, rowY(ROWS - 1) + 1.05, 8.44));
  plane(0.62, 0.23, new THREE.MeshBasicMaterial({ map: exitTex, color: new THREE.Color(1.8, 1.8, 1.8) }), V(x, rowY(ROWS - 1) + 2.32, 8.44));
}
const PROWS = 5, prY = (k) => BY + k * 0.5, prZ = (k) => 8.2 + k * 1.14;
for (let k = 0; k < PROWS; k++) {
  const z0 = k === 0 ? 7.55 : prZ(k) - 0.57, y0 = BY - 0.7, y1 = prY(k);
  box(HW * 2, y1 - y0, ZB - z0, k ? M.riser : M.carpet, 0, (y0 + y1) / 2, (z0 + ZB) / 2);
  if (k) for (const x of [0]) box(0.24, 0.03, 0.02, M.ledAmber, x, y1 - 0.06, z0 - 0.012);
}
box(HW * 2, 0.75, 0.3, M.frame, 0, BY - 0.32, 7.4);
box(HW * 2 - 0.2, 0.03, 0.05, M.ledWarm, 0, BY - 0.71, 7.28);
box(HW * 2 - 0.3, 0.95, 0.03, M.glass, 0, BY + 0.55, 7.33);
box(HW * 2 - 0.3, 0.06, 0.1, M.metal, 0, BY + 1.04, 7.33);

/* =====================================================================
   Butacas reclinables (instanciadas)
   ===================================================================== */
const TILT = -0.14;
const cushionGeo = mergeGeometries([
  new RoundedBoxGeometry(0.6, 0.2, 0.62, 3, 0.07).translate(0, 0.46, 0.04),
  new RoundedBoxGeometry(0.58, 0.8, 0.18, 3, 0.08).rotateX(TILT).translate(0, 0.92, -0.27),
  new RoundedBoxGeometry(0.46, 0.2, 0.12, 3, 0.05).rotateX(TILT).translate(0, 1.22, -0.21),
]);
const frameGeo = mergeGeometries([
  new RoundedBoxGeometry(0.11, 0.34, 0.72, 2, 0.045).translate(-0.37, 0.55, 0.0),
  new RoundedBoxGeometry(0.11, 0.34, 0.72, 2, 0.045).translate(0.37, 0.55, 0.0),
  new RoundedBoxGeometry(0.62, 0.36, 0.52, 2, 0.04).translate(0, 0.18, -0.02),
]);
const seats = [];
const blocks = { left: [-7.4, -6.6, -5.8, -5.0, -4.2, -3.4], center: [-2.0, -1.2, -0.4, 0.4, 1.2, 2.0], right: [3.4, 4.2, 5.0, 5.8, 6.6, 7.4] };
for (let r = 0; r < ROWS; r++) {
  let n = 0;
  for (const [b, xs] of Object.entries(blocks)) for (const x of xs) seats.push({ sector: 'platea', block: b, row: r + 1, num: ++n, pos: V(x, rowY(r), rowZ(r)) });
}
for (let k = 0; k < PROWS; k++) {
  let n = 0;
  for (const b of ['left', 'right']) for (let i = 0; i < 9; i++) { const x = b === 'left' ? -7.4 + i * 0.8 : 1.0 + i * 0.8; seats.push({ sector: 'pullman', block: b, row: k + 1, num: ++n, pos: V(x, prY(k), prZ(k)) }); }
}
const seatMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.72, sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color(0.55, 0.5, 0.5) });
const seatMesh = new THREE.InstancedMesh(cushionGeo, seatMat, seats.length);
const frameMesh = new THREE.InstancedMesh(frameGeo, new THREE.MeshStandardMaterial({ color: 0x1a1517, roughness: 0.5, metalness: 0.1 }), seats.length);
{
  const d = new THREE.Object3D();
  seats.forEach((s, i) => {
    d.position.copy(s.pos); d.lookAt(s.pos.x * 0.25, s.pos.y, -40); d.updateMatrix();
    seatMesh.setMatrixAt(i, d.matrix); frameMesh.setMatrixAt(i, d.matrix);
    s.eye = s.pos.clone().add(V(0, 1.3, 0.16));
  });
}
scene.add(seatMesh, frameMesh);
const COL = { platea: new THREE.Color(0xa8162a), pullman: new THREE.Color(0xc07a35), taken: new THREE.Color(0x221c1e), sel: new THREE.Color(1.6, 1.15, 0.35), dim: new THREE.Color(0x2e1416) };

/* ---------- marcadores de butacas elegidas ---------- */
const markerMat = new THREE.MeshBasicMaterial({ color: glow(1, 0.78, 0.3, 3) });
const markers = Array.from({ length: 6 }, () => {
  const g = new THREE.Group();
  const pin = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.4, 24), markerMat); pin.rotation.x = Math.PI; pin.position.y = 0.2; g.add(pin);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 16), markerMat); ball.position.y = 0.45; g.add(ball);
  g.visible = false; scene.add(g); return g;
});

/* =====================================================================
   Luces
   ===================================================================== */
const hemi = new THREE.HemisphereLight(0xffe0c8, 0x1c0a0b, 0.32); scene.add(hemi);
const hall = [V(0, H - 0.6, -3), V(0, H - 0.6, 6), V(0, BY - 1, 8)].map((p, i) => { const l = new THREE.PointLight(0xffcf9e, [55, 55, 10][i], 0, 1.5); l.position.copy(p); scene.add(l); return l; });
const hallBase = hall.map((l) => l.intensity);
const screenGlow = new THREE.PointLight(0x9fb8ff, 0, 0, 1.2); screenGlow.position.set(0, SCREEN.y, ZS + 2); scene.add(screenGlow);

/* =====================================================================
   Artistas animados (modelos con animaciones de Mixamo, vía three.js)
   ===================================================================== */
const performers = { teatro: new THREE.Group(), danza: new THREE.Group() };
scene.add(performers.teatro, performers.danza);
const mixers = [];
const actorCycles = [];
function fitHeight(obj, h) { const b = new THREE.Box3().setFromObject(obj); obj.scale.multiplyScalar(h / (b.max.y - b.min.y)); }
function loadModels(onProgress) {
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const files = ['assets/models/Michelle.glb', 'assets/models/Xbot.glb'], prog = [0, 0];
  const one = (url, i) => new Promise((res) => loader.load(url, res, (e) => { if (e.total) { prog[i] = e.loaded / e.total; onProgress((prog[0] + prog[1]) / 2); } }, () => res(null)));
  return Promise.all(files.map(one)).then(([dancer, actor]) => {
    if (dancer) {
      const clip = dancer.animations.find((a) => /samba/i.test(a.name)) || dancer.animations[0];
      [-1.5, 1.5].forEach((x, i) => {
        const m = i ? SkeletonUtils.clone(dancer.scene) : dancer.scene; fitHeight(m, 1.72);
        m.position.set(x, SY, ZS - 3.2); m.rotation.y = -x * 0.12; m.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; if (o.material) { o.material = o.material.clone(); o.material.envMapIntensity = 0.4; if (o.material.color) o.material.color.multiplyScalar(0.8); } } });
        performers.danza.add(m); const mx = new THREE.AnimationMixer(m); const a = mx.clipAction(clip); a.play(); a.time = i * 1.3; mixers.push(mx);
      });
    }
    if (actor) {
      const clips = Object.fromEntries(actor.animations.map((a) => [a.name, a]));
      const actMats = [new THREE.MeshStandardMaterial({ color: 0x23324f, roughness: 0.6 }), new THREE.MeshStandardMaterial({ color: 0x5a1a22, roughness: 0.6 })];
      const jointMat = new THREE.MeshStandardMaterial({ color: 0x2a2224, roughness: 0.5, metalness: 0.3 });
      [[-1.7, 0.85, ['idle', 'agree', 'idle', 'headShake']], [1.7, -0.85, ['idle', 'headShake', 'idle', 'agree']]].forEach(([x, ry, seq], i) => {
        const m = i ? SkeletonUtils.clone(actor.scene) : actor.scene; fitHeight(m, 1.75);
        m.position.set(x, SY, ZS - 3.0); m.rotation.y = ry;
        m.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.material = /joint/i.test(o.name) ? jointMat : actMats[i]; } });
        performers.teatro.add(m);
        const mx = new THREE.AnimationMixer(m); mixers.push(mx);
        const acts = seq.map((n) => clips[n] && mx.clipAction(clips[n])).filter(Boolean);
        if (acts.length) { acts[0].play(); actorCycles.push({ acts, i: 0, t: i * 1.7 }); }
      });
    }
  });
}

/* =====================================================================
   Estado
   ===================================================================== */
let event = EVENTS[0], want = 2, selected = [], filter = null, mode = 'intro';
const fx = { curtain: 0, dim: 1, beam: 0 };
const look = V(0, 1, -1);
const OVERVIEW = { pos: V(0, 26, 22), target: V(0, 1, -4.2) };
const SCREEN_LOOK = V(0, SCREEN.y - 0.9, SCREEN.z);

function paint(i) {
  const s = seats[i]; let c = s.taken ? COL.taken : COL[s.sector];
  if (!s.taken && filter && s.sector !== filter) c = COL.dim;
  if (selected.includes(i)) c = COL.sel;
  seatMesh.setColorAt(i, c);
}
function paintAll() { seats.forEach((_, i) => paint(i)); seatMesh.instanceColor.needsUpdate = true; }
function setOccupancy(seed) {
  const r = rng(seed);
  seats.forEach((s) => { const c = 1 - Math.min(1, Math.abs(s.pos.x) / 8); s.taken = r() < (s.sector === 'platea' ? 0.12 + 0.45 * c * (1 - Math.abs(s.row - 7) / 10) : 0.1 + 0.25 * c); });
}
function placeMarkers() {
  markers.forEach((m, k) => { const i = selected[k]; m.visible = i !== undefined && mode === 'overview'; if (i !== undefined) { m.position.copy(seats[i].pos).add(V(0, 1.85, 0)); m.userData.base = m.position.y; } });
}

/* =====================================================================
   Cinemática de cámara (GSAP)
   ===================================================================== */
let camTween = null;
function flyAlong(points, lookTo, duration, ease, fovTo, onDone) {
  if (camTween) camTween.kill();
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
const baseFov = () => (camera.aspect < 0.8 ? 60 : 46);
const seatFov = () => (camera.aspect < 0.8 ? 60 : 50);
let yaw = 0, pitch = 0, yawV = 0, pitchV = 0, baseDir = V(0, 0, -1);

function enterSeatView() {
  if (!selected.length) return;
  const s = seats[selected[0]];
  OVERVIEW.pos.copy(camera.position); OVERVIEW.target.copy(controls.target);
  mode = 'flying'; controls.enabled = false; placeMarkers(); setUI();
  const back = s.eye.clone().add(V(0, 0.9, 2.2));
  const mid = camera.position.clone().lerp(back, 0.5); mid.y = Math.max(camera.position.y * 0.7, back.y + 4);
  flyAlong([camera.position.clone(), mid, back, s.eye.clone()], SCREEN_LOOK, 3.0, 'power3.inOut', seatFov(), () => {
    mode = 'seat'; yaw = pitch = yawV = pitchV = 0; baseDir.copy(SCREEN_LOOK).sub(s.eye).normalize(); setUI();
  });
  gsap.to(fx, { curtain: 1, dim: 0.16, beam: 1, duration: 3.2, ease: 'power2.inOut', delay: 0.6 });
  Snd.whoosh(2.8); Snd.dim(0.4);
}
function exitSeatView() {
  mode = 'flying'; setUI();
  const up = camera.position.clone().add(V(0, 3, 4));
  flyAlong([camera.position.clone(), up, OVERVIEW.pos.clone()], OVERVIEW.target.clone(), 2.4, 'power3.inOut', baseFov(), () => {
    mode = 'overview'; controls.target.copy(OVERVIEW.target); controls.enabled = true; placeMarkers(); setUI();
  });
  gsap.to(fx, { curtain: 0, dim: 1, beam: 0, duration: 2.2, ease: 'power2.inOut' });
  Snd.whoosh(2.2); Snd.dim(1);
}
function intro() {
  camera.position.set(0, SY + 2.4, ZS + 2.2); look.set(0, 2.5, 12); camera.lookAt(look); camera.fov = baseFov() + 8; camera.updateProjectionMatrix();
  flyAlong([camera.position.clone(), V(-3.5, 4.5, -2), V(-6, 11, 9), V(-2, 19, 19), OVERVIEW.pos.clone()], OVERVIEW.target.clone(), 6.2, 'power2.inOut', baseFov(), () => {
    mode = 'overview'; controls.target.copy(OVERVIEW.target); controls.enabled = true; setUI(); revealUI();
  });
  Snd.whoosh(5);
}

/* =====================================================================
   Interacción
   ===================================================================== */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let down = null;
canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, t: performance.now() }; });
canvas.addEventListener('pointermove', (e) => {
  if (mode === 'seat' && down) { yawV = -(e.clientX - down.lx) * 0.0045; pitchV = (e.clientY - down.ly) * 0.0035; down.lx = e.clientX; down.ly = e.clientY; yaw = clamp(yaw + yawV, -1.15, 1.15); pitch = clamp(pitch + pitchV, -0.45, 0.55); }
});
canvas.addEventListener('pointerup', (e) => {
  if (!down) return; const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); down = null;
  if (mode === 'intro' || mode === 'flying') return;
  if (moved > 8 || mode !== 'overview') return;
  const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects([seatMesh, frameMesh])[0]; if (!hit) return;
  const i = hit.instanceId; if (seats[i].taken) { toast('Esa butaca ya está ocupada'); return; }
  toggleSeat(i);
});
function toggleSeat(i) {
  const k = selected.indexOf(i);
  if (k >= 0) selected.splice(k, 1); else { if (selected.length >= want) selected.shift(); selected.push(i); }
  paintAll(); placeMarkers(); fillSheet(); setUI(); Snd.tick(); if (navigator.vibrate) navigator.vibrate(8);
}
function bestSeats() {
  const groups = {};
  seats.forEach((s, i) => { (groups[`${s.sector}|${s.row}|${s.block}`] ||= []).push(i); });
  let best = null;
  for (const ids of Object.values(groups)) {
    for (let a = 0; a + want <= ids.length; a++) {
      const win = ids.slice(a, a + want); if (win.some((i) => seats[i].taken)) continue;
      const s0 = seats[win[0]];
      const cx = win.reduce((t, i) => t + seats[i].pos.x, 0) / want;
      const score = Math.abs(cx) * 0.7 + (s0.sector === 'platea' ? Math.abs(s0.row - 7.5) * 0.9 : 3 + Math.abs(s0.row - 1.5));
      if (!best || score < best.score) best = { score, win };
    }
  }
  if (!best) { toast('No hay butacas juntas disponibles'); return; }
  selected = best.win.slice(); filter = null; paintAll(); placeMarkers(); fillSheet(); setUI(); renderLegend(); Snd.chime();
  toast('Te elegimos las mejores ubicaciones ✦');
}

/* =====================================================================
   Interfaz
   ===================================================================== */
const els = (sel) => [...document.querySelectorAll(sel)];
function seatLabel(i) { const s = seats[i]; return `Fila ${s.row} · ${s.num}`; }
function fillSheet() {
  if (!selected.length) return;
  const sec = [...new Set(selected.map((i) => SECTORS[seats[i].sector].name))].join(' + ');
  const total = selected.reduce((t, i) => t + SECTORS[seats[i].sector].price, 0);
  $('sCount').textContent = `${selected.length} ${selected.length === 1 ? 'entrada' : 'entradas'} · ${sec}`;
  $('sSeats').innerHTML = selected.map((i) => `<span>${seatLabel(i)}</span>`).join('');
  $('sTotal').textContent = money(total);
  const s = seats[selected[0]];
  $('vInfo').textContent = `${SECTORS[s.sector].name} · Fila ${s.row} · Butaca ${s.num}`;
  $('sMissing').textContent = selected.length < want ? `Elegí ${want - selected.length} más` : '';
}
function setUI() {
  document.body.dataset.mode = mode;
  $('sheet').classList.toggle('show', selected.length > 0 && mode !== 'flying' && mode !== 'intro');
  $('hint').classList.toggle('show', mode === 'overview' && !selected.length);
}
let toastT;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2000); }

function poster(id, w = 200, h = 120, t = 3) {
  const c = makeCanvas(w, h), g = c.getContext('2d'); g.scale(w / 1024, h / 464); DRAW[id](g, 1024, 464, t); return c.toDataURL('image/jpeg', 0.85);
}
const POSTERS = Object.fromEntries(EVENTS.map((e) => [e.id, poster(e.id, 220, 132, e.id === 'cine' ? 6 : 2)]));
function renderEvents() {
  $('events').innerHTML = EVENTS.map((e) => `<button class="ev${e.id === event.id ? ' on' : ''}" data-id="${e.id}">
      <img src="${POSTERS[e.id]}" alt=""><div><small>${e.kind}</small><b>${e.date}</b><span>${e.time} hs</span></div></button>`).join('');
  $('evTitle').textContent = event.title; $('evSub').textContent = `${event.sub} · ${event.date} · ${event.time} hs`;
}
$('events').addEventListener('click', (e) => { const b = e.target.closest('.ev'); if (!b || b.dataset.id === event.id) return; event = EVENTS.find((x) => x.id === b.dataset.id); setEvent(true); Snd.tick(); });
function setEvent(animate) {
  selected = []; setOccupancy(EVENTS.indexOf(event) * 977 + 13); paintAll(); placeMarkers();
  performers.teatro.visible = event.id === 'teatro'; performers.danza.visible = event.id === 'danza';
  renderEvents(); renderLegend(); drawScreen(0);
  if (animate) gsap.fromTo('#evTitle, #evSub', { y: 10, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, stagger: 0.06, ease: 'power3.out' });
  if (mode === 'seat') exitSeatView(); else setUI();
}
function renderLegend() {
  const free = (k) => seats.filter((s) => s.sector === k && !s.taken).length;
  $('legend').innerHTML = Object.entries(SECTORS).map(([k, s]) =>
    `<button class="lg${filter === k ? ' on' : ''}" data-k="${k}"><i style="background:${s.color}"></i><b>${s.name}</b><span>${money(s.price)}</span><em>${free(k)} libres</em></button>`).join('')
    + `<span class="lg static"><i style="background:#2a2224"></i><span>Ocupada</span></span>`;
}
$('legend').addEventListener('click', (e) => { const b = e.target.closest('button.lg'); if (!b) return; filter = filter === b.dataset.k ? null : b.dataset.k; paintAll(); renderLegend(); Snd.tick(); });
function setWant(n) { want = clamp(n, 1, 6); $('qty').textContent = want; while (selected.length > want) selected.shift(); paintAll(); placeMarkers(); fillSheet(); setUI(); }
$('qMinus').onclick = () => { setWant(want - 1); Snd.tick(); };
$('qPlus').onclick = () => { setWant(want + 1); Snd.tick(); };
$('bBest').onclick = bestSeats;
$('bView').onclick = enterSeatView;
$('bBack').onclick = exitSeatView;
$('bBook').onclick = showTicket;
$('bClose').onclick = () => { $('ticket').classList.remove('show'); };
$('bSound').onclick = () => { Snd.init(); const on = Snd.toggle(); $('bSound').classList.toggle('off', !on); };

function drawQR(cv, seed) {
  const g = cv.getContext('2d'), N = 25, u = cv.width / (N + 2), r = rng(seed);
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#120c0c';
  const fin = (x, y) => { for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) if (i === 0 || j === 0 || i === 6 || j === 6 || (i > 1 && i < 5 && j > 1 && j < 5)) g.fillRect((x + i + 1) * u, (y + j + 1) * u, u, u); };
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const f = (i < 8 && j < 8) || (i > N - 9 && j < 8) || (i < 8 && j > N - 9); if (!f && r() < 0.47) g.fillRect((i + 1) * u, (j + 1) * u, u, u); }
  fin(0, 0); fin(N - 7, 0); fin(0, N - 7);
}
function showTicket() {
  if (!selected.length) return;
  const s0 = seats[selected[0]], total = selected.reduce((t, i) => t + SECTORS[seats[i].sector].price, 0);
  $('tPoster').style.backgroundImage = `url(${poster(event.id, 640, 290, 5)})`;
  $('tKind').textContent = event.kind; $('tEvent').textContent = event.title; $('tSub').textContent = event.sub;
  $('tDate').textContent = event.date; $('tTime').textContent = event.time + ' hs'; $('tSector').textContent = SECTORS[s0.sector].name;
  $('tSeats').textContent = selected.map((i) => `F${seats[i].row}·${seats[i].num}`).join('  ');
  $('tQty').textContent = selected.length; $('tTotal').textContent = money(total);
  $('tCode').textContent = 'DEMO-' + (100000 + selected[0] * 37 + EVENTS.indexOf(event) * 7919).toString(36).toUpperCase();
  drawQR($('qr'), selected[0] * 31 + 7);
  $('ticket').classList.add('show'); Snd.chime();
  gsap.fromTo('.pass', { rotateX: 55, y: 80, opacity: 0 }, { rotateX: 0, y: 0, opacity: 1, duration: 0.9, ease: 'expo.out' });
  gsap.fromTo('.pass .shine', { x: '-120%' }, { x: '220%', duration: 1.4, delay: 0.4, ease: 'power2.inOut' });
}
function revealUI() {
  gsap.fromTo(['.brand', '.ev-title', '#events', '#dock'], { y: 18, opacity: 0 }, { y: 0, opacity: 1, duration: 0.8, stagger: 0.09, ease: 'power3.out' });
}

/* =====================================================================
   Bucle
   ===================================================================== */
function drawScreen(t) { DRAW[event.id](sg, screenCanvas.width, screenCanvas.height, t); screenTex.needsUpdate = true; }
function resize() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); composer.setSize(w, h);
  camera.aspect = w / h; if (mode === 'overview') camera.fov = baseFov(); camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const timer = new THREE.Timer(); let screenAcc = 0, perf = { n: 0, sum: 0, done: false };
function frame() {
  timer.update(); const dt = Math.min(0.05, timer.getDelta()), t = timer.getElapsed();
  if (mode === 'overview') { controls.update(); look.copy(controls.target); }
  if (mode === 'seat') {
    const s = seats[selected[0]];
    if (!down) { yawV *= 0.9; pitchV *= 0.9; yaw = clamp(yaw + yawV, -1.15, 1.15); pitch = clamp(pitch + pitchV, -0.45, 0.55); }
    const dir = baseDir.clone().applyAxisAngle(V(0, 1, 0), yaw); const side = V(0, 0, 0).crossVectors(dir, V(0, 1, 0)).normalize(); dir.applyAxisAngle(side, pitch);
    camera.position.copy(s.eye).add(V(0, Math.sin(t * 0.8) * 0.006, 0)); camera.lookAt(s.eye.clone().add(dir));
  }
  // telón
  const sx = 1 - 0.84 * fx.curtain, w = CW * sx;
  curtL.scale.x = curtR.scale.x = sx; curtL.position.x = -PW - 0.2 + w / 2; curtR.position.x = PW + 0.2 - w / 2;
  // luces de sala
  hall.forEach((l, i) => (l.intensity = hallBase[i] * fx.dim));
  hemi.intensity = 0.1 + 0.22 * fx.dim;
  wallMats.forEach((m) => (m.emissiveIntensity = 0.5 + 1.9 * fx.dim));
  const cine = event.id === 'cine';
  projBeam.material.uniforms.uStrength.value = cine ? 0.05 + 0.2 * fx.beam : 0;
  dust.material.uniforms.uA.value = cine ? 0.15 + 0.85 * fx.beam : 0; dust.material.uniforms.uT.value = t;
  stageBeams.forEach((b) => (b.material.uniforms.uStrength.value = cine ? 0 : 0.12 * fx.curtain));
  stageSpots.forEach((s, i) => { s.intensity = cine ? 0 : (event.id === 'danza' ? 14 : 18 + (i === 1 ? 8 : 0)) * fx.curtain; if (event.id === 'danza') s.color.setHSL((t * 0.05 + i * 0.3) % 1, 0.6, 0.6); else s.color.set(0xffeedd); });
  screenGlow.intensity = cine ? 18 * fx.curtain : 4 * fx.curtain;
  screenMat.color.setScalar(cine ? 1.25 + 0.35 * fx.curtain : 0.9);
  // techo
  const op = clamp((H + 4.5 - camera.position.y) / 3, 0, 1);
  ceilMat.opacity = op; ceilGroup.userData.line.opacity = op; ceilGroup.visible = op > 0.01; ceilMat.depthWrite = op > 0.99;
  // pantalla animada
  if (fx.curtain > 0.02) { screenAcc += dt; if (screenAcc > 1 / 30) { screenAcc = 0; drawScreen(t); } }
  // artistas
  if (fx.curtain > 0.02 || mode === 'seat') {
    mixers.forEach((m) => m.update(dt));
    actorCycles.forEach((c) => { c.t += dt; if (c.t > 3.6) { c.t = 0; const a = c.acts[c.i], b = c.acts[(c.i + 1) % c.acts.length]; b.reset().play(); a.crossFadeTo(b, 0.5, false); c.i = (c.i + 1) % c.acts.length; } });
  }
  markers.forEach((m, k) => { if (m.visible) { m.position.y = m.userData.base + Math.sin(t * 3 + k) * 0.08; m.rotation.y = t * 1.5; } });
  composer.render(dt);
  // calidad adaptativa
  if (!perf.done && mode === 'overview') { perf.n++; perf.sum += dt; if (perf.n === 90) { perf.done = true; if (perf.sum / perf.n > 1 / 28) { ao.enabled = false; pixelRatio = Math.min(pixelRatio, 1.25); renderer.setPixelRatio(pixelRatio); resize(); } } }
  requestAnimationFrame(frame);
}

/* =====================================================================
   Arranque
   ===================================================================== */
setEvent(false); setWant(2);
requestAnimationFrame(frame);
const bar = $('lbar');
Promise.all([document.fonts ? document.fonts.ready : Promise.resolve(), loadModels((p) => { bar.style.transform = `scaleX(${0.15 + 0.85 * p})`; })]).then(() => {
  performers.teatro.visible = event.id === 'teatro'; performers.danza.visible = event.id === 'danza';
  renderEvents(); bar.style.transform = 'scaleX(1)';
  gsap.to('#loader', { opacity: 0, duration: 1.1, delay: 0.35, ease: 'power2.inOut', onComplete: () => ($('loader').style.display = 'none') });
  setTimeout(intro, 350);
});
$('loader').addEventListener('click', () => {});
window.__demo = { seats, toggleSeat, bestSeats, enterSeatView, exitSeatView, showTicket, setEvent: (id) => { event = EVENTS.find((e) => e.id === id); setEvent(true); }, get mode() { return mode; }, ao };
