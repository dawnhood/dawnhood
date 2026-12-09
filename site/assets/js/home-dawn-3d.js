/* DAWNHOOD home · the LIVE 3D mark in the hero (logo C "Sunrise Breakout").
   The exact scene of dawnhood-tools/logo3d/render.html?v=3: three concentric arches (glowing tosca, brushed light metal, tosca glass),
   a glowing price line that breaks out through them and ends in an arrow, a neon horizon and a soft pool of light under it, with
   bloom. Here it also: rises in on first view (arches grow, the line draws itself, the arrow lands), floats slowly, leans toward the
   pointer, and pauses whenever it is off screen or the tab is hidden. One renderer, devicePixelRatio ≤ 1.5 (1 on slow frames).
   The canvas is drawn on black and blended with `mix-blend-mode: screen` (home-dawn.css), so the night sky and the giant serif
   word show through every dark pixel.
   usage: import { startMark } from 'home-dawn-3d.js'; const m = startMark(hostEl, { still }); m.stop() / m.start() / m.dispose() */
import * as THREE from '/vendor/three/three.module.min.js';
import { EffectComposer } from '/vendor/three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '/vendor/three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '/vendor/three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '/vendor/three/addons/postprocessing/OutputPass.js';

const TOSCA = new THREE.Color('#12c2b0'), TOSCA_L = new THREE.Color('#7ff2e0');
const easeOut = (k) => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 4);
const easeBack = (k) => { k = Math.min(1, Math.max(0, k)); const c = 1.6; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };

export function startMark(host, opts = {}) {
  const still = !!opts.still;
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  } catch (e) { return null; }
  let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(dpr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.9;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 1);
  const cv = renderer.domElement; cv.className = 'dh-mark3d__cv'; cv.setAttribute('aria-hidden', 'true');
  host.appendChild(cv);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  // environment for the glossy reflections: a room of emissive panels (as in render.html)
  {
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshBasicMaterial({ color: 0x031d1a, side: THREE.BackSide })));
    const panel = (w, h, col, x, y, z, ry = 0, rx = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); env.add(m); };
    panel(8, 3, 0xffffff, 0, 6, 4, 0, Math.PI / 2.4);
    panel(3, 8, 0x9ffff0, -9, 2, 0, Math.PI / 2);
    panel(3, 8, 0x40e0cf, 9, 1, -2, -Math.PI / 2);
    panel(10, 1.2, 0xeafffb, 0, -2, -9);
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(env, 0.02).texture; scene.environmentIntensity = 0.55; pm.dispose();
  }

  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  const CAM = { x: 0.3, y: 1.6, z: 13 }, LOOK = new THREE.Vector3(0, 1.15, 0);
  cam.position.set(CAM.x, CAM.y, CAM.z); cam.lookAt(LOOK);

  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(3, 5, 6); scene.add(key);
  const rim = new THREE.DirectionalLight(0x7ff2e0, 2.0); rim.position.set(-5, 2, -4); scene.add(rim);
  scene.add(new THREE.AmbientLight(0x2a6b64, 0.5));

  const glow = (col, k = 1.5) => new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: k, roughness: 0.35, metalness: 0.1 });
  const metal = (col, r = 0.22) => new THREE.MeshPhysicalMaterial({ color: col, metalness: 1, roughness: r, clearcoat: 1, clearcoatRoughness: 0.08 });
  const glass = (tint) => new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.04, transmission: 1, thickness: 1.2, ior: 1.45, attenuationColor: tint, attenuationDistance: 1.6, clearcoat: 1, specularIntensity: 1, envMapIntensity: 1.4 });
  const arcShape = (R, r) => { const s = new THREE.Shape(); s.absarc(0, 0, R, 0, Math.PI, false); s.lineTo(-r, 0); s.absarc(0, 0, r, Math.PI, 0, true); s.lineTo(R, 0); return s; };
  const ext = (shape, depth, bevel = 0.05) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 6, curveSegments: 64 });
  function pool(w, y, op) {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    const r = g.createRadialGradient(128, 128, 0, 128, 128, 128); r.addColorStop(0, 'rgba(127,242,224,1)'); r.addColorStop(0.35, 'rgba(18,194,176,0.45)'); r.addColorStop(1, 'rgba(18,194,176,0)'); g.fillStyle = r; g.fillRect(0, 0, 256, 256);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.32), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.rotation.x = -Math.PI / 2.05; m.position.y = y; return m;
  }

  // ---- V3: NEON ARCH GATE (render.html?v=3, unchanged geometry and materials) ----
  const root = new THREE.Group(); scene.add(root);
  const g = new THREE.Group();
  const a1 = new THREE.Mesh(ext(arcShape(2.0, 1.78), 0.28, 0.05), glow(TOSCA, 1.3)); g.add(a1);
  const a2 = new THREE.Mesh(ext(arcShape(1.55, 1.36), 0.22, 0.04), metal(0x9ff7ea, 0.14)); a2.position.z = 0.03; g.add(a2);
  const a3 = new THREE.Mesh(ext(arcShape(1.12, 0.0001), 0.18, 0.04), glass(TOSCA)); a3.position.z = 0.06; g.add(a3);
  const pts = [[-2.6, 0.25], [-1.7, 0.55], [-1.15, 0.38], [-0.4, 1.05], [0.15, 0.82], [0.95, 1.7], [1.85, 2.55]].map(([x, y]) => new THREE.Vector3(x, y, 0.55));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.05);
  const lineMat = glow(0xffffff, 1.5);
  const tubeGeo = new THREE.TubeGeometry(curve, 240, 0.05, 16, false);
  const tube = new THREE.Mesh(tubeGeo, lineMat); g.add(tube);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.36, 24), lineMat);
  const dir = pts[6].clone().sub(pts[5]).normalize(); tip.position.copy(pts[6]).add(dir.clone().multiplyScalar(0.12));
  tip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); g.add(tip);
  const hz = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.07, 0.07), glow(TOSCA_L, 1.8)); hz.position.y = 0; g.add(hz);
  root.add(g);
  const pl = pool(7, -0.02, 0.55); root.add(pl);
  const BLOOM = { s: 0.55, r: 0.45, t: 0.82 };

  const comp = new EffectComposer(renderer);
  comp.addPass(new RenderPass(scene, cam));
  const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), BLOOM.s, BLOOM.r, BLOOM.t);
  comp.addPass(bloom);
  comp.addPass(new OutputPass());

  // ---- size ----
  let W = 0, H = 0;
  function size() {
    const r = host.getBoundingClientRect();
    const w = Math.max(2, Math.round(r.width)), h = Math.max(2, Math.round(r.height));
    if (w === W && h === H) return;
    W = w; H = h;
    renderer.setPixelRatio(dpr); renderer.setSize(W, H, false); comp.setPixelRatio(dpr); comp.setSize(W, H);
    cam.aspect = W / H;
    // keep the whole gate in frame on tall/narrow boxes: widen the vertical field when the box is narrower than 1.15:1
    cam.fov = cam.aspect < 1.15 ? 30 * Math.min(1.7, 1.15 / cam.aspect) : 30;
    cam.updateProjectionMatrix();
  }

  // ---- motion state ----
  const tubeCount = tubeGeo.index ? tubeGeo.index.count : tubeGeo.attributes.position.count;
  let px = 0, py = 0, sx = 0, sy = 0, t0 = 0, last = 0, raf = 0, running = false, visible = true, slowN = 0, introDone = still;
  const onMove = (e) => { px = (e.clientX / window.innerWidth - 0.5) * 2; py = (e.clientY / window.innerHeight - 0.5) * 2; };
  if (!still) window.addEventListener('pointermove', onMove, { passive: true });

  function pose(t) { // t: seconds since the intro started
    const k = still ? 99 : t;
    const rise = (d) => easeOut((k - d) / 1.25);
    a1.scale.set(1, Math.max(0.001, easeBack((k - 0.05) / 1.1)), 1);
    a2.scale.set(1, Math.max(0.001, easeBack((k - 0.2) / 1.1)), 1);
    a3.scale.set(1, Math.max(0.001, easeBack((k - 0.35) / 1.1)), 1);
    hz.scale.set(Math.max(0.001, rise(0)), 1, 1);
    pl.material.opacity = 0.55 * rise(0.1);
    const draw = easeOut((k - 0.55) / 1.5);
    tubeGeo.setDrawRange(0, Math.max(6, Math.floor((tubeCount / 6) * draw) * 6));
    const land = easeBack((k - 1.75) / 0.55);
    tip.scale.setScalar(Math.max(0.001, land));
    bloom.strength = BLOOM.s * (0.6 + 0.4 * rise(0.4)) + (still ? 0 : 0.06 * Math.sin(t * 1.3));
    lineMat.emissiveIntensity = 1.5 + (still ? 0 : 0.18 * Math.sin(t * 2.1));
    if (!introDone && k > 2.4) introDone = true;
    // idle float + lean toward the pointer
    sx += (px - sx) * 0.06; sy += (py - sy) * 0.06;
    root.position.y = still ? 0 : Math.sin(t * 0.8) * 0.06;
    root.rotation.y = still ? 0 : Math.sin(t * 0.33) * 0.07 + sx * 0.09;
    root.rotation.x = still ? 0 : sy * 0.03;
    cam.position.set(CAM.x + sx * 0.55, CAM.y - sy * 0.32, CAM.z);
    cam.lookAt(LOOK);
  }

  function frame(now) {
    raf = 0;
    if (!running) return;
    if (!t0) t0 = now;
    const dt = last ? now - last : 16; last = now;
    // drop to dpr 1 if frames stay slow (an 8 GB Mac with a busy GPU)
    if (dt > 30) { if (++slowN > 40 && dpr > 1) { dpr = 1; W = 0; size(); } } else slowN = Math.max(0, slowN - 1);
    pose((now - t0) / 1000);
    comp.render();
    if (!host.classList.contains('is-live')) host.classList.add('is-live');
    if (still) { running = false; return; }
    raf = requestAnimationFrame(frame);
  }
  function start() { if (running || !visible || document.hidden) return; running = true; last = 0; size(); raf = requestAnimationFrame(frame); }
  function stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }

  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start(); else stop(); }, { threshold: 0.01 });
  io.observe(host);
  const onVis = () => { if (document.hidden) stop(); else start(); };
  document.addEventListener('visibilitychange', onVis);
  const ro = new ResizeObserver(() => { size(); if (!running) { pose(introDone ? 99 : 0); comp.render(); } });
  ro.observe(host);
  size();
  start();

  return {
    el: cv,
    start, stop,
    dispose() {
      stop(); io.disconnect(); ro.disconnect(); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pointermove', onMove);
      renderer.dispose(); cv.remove();
    },
  };
}
