// Machines that come apart: the computer's insides, the floppy, film reels, the reactor, city traffic.
// Everything is generated here from a few numbers, so none of it adds a file to download.
import * as THREE from 'three';

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const m4 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), v0 = new THREE.Vector3(), v1 = new THREE.Vector3();
const place = (im, i, x, y, z, sx = 1, sy = sx, sz = sx, q = q0.identity()) => im.setMatrixAt(i, m4.compose(v0.set(x, y, z), q, v1.set(sx, sy, sz)));

function rrect(p, x, y, w, h, r) {
  p.moveTo(x + r, y); p.lineTo(x + w - r, y); p.quadraticCurveTo(x + w, y, x + w, y + r); p.lineTo(x + w, y + h - r); p.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  p.lineTo(x + r, y + h); p.quadraticCurveTo(x, y + h, x, y + h - r); p.lineTo(x, y + r); p.quadraticCurveTo(x, y, x + r, y); return p;
}
// a rounded picture-frame solid: outer w x h, hole hw x hh lifted by hy
export function frameGeo(w, h, hw, hh, hy, depth, r, bevel = 0.02) {
  const s = rrect(new THREE.Shape(), -w / 2 + bevel, -h / 2 + bevel, w - 2 * bevel, h - 2 * bevel, r);
  s.holes.push(rrect(new THREE.Path(), -hw / 2 - bevel, hy - hh / 2 - bevel, hw + 2 * bevel, hh + 2 * bevel, 0.06));
  const g = new THREE.ExtrudeGeometry(s, { depth: depth - 2 * bevel, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 6 });
  g.translate(0, 0, bevel); return g;
}
// skin stretched over a list of outlines { z, w, h, p }; p = 2 is an ellipse, higher is squarer
function loft(secs, seg = 48) {
  const pos = [], idx = [];
  secs.forEach(({ z, w, h, p }) => { for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); pos.push(Math.sign(c) * Math.pow(Math.abs(c), 2 / p) * w / 2, Math.sign(s) * Math.pow(Math.abs(s), 2 / p) * h / 2, z); } });
  for (let j = 0; j < secs.length - 1; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

// ---------------------------------------------------------------- circuit board
export function makeBoard(w = 2, d = 1.5, seed = 1) {
  const g = new THREE.Group(); let s = seed * 9301 + 7; const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * d / w); const x = c.getContext('2d');
  x.fillStyle = '#0b3a2a'; x.fillRect(0, 0, c.width, c.height); x.strokeStyle = '#2f8f62'; x.lineWidth = 2;
  for (let i = 0; i < 90; i++) { let px = rnd() * 512, py = rnd() * c.height; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 4; k++) { const l = 14 + rnd() * 60, a = Math.floor(rnd() * 8) * Math.PI / 4; px += Math.cos(a) * l; py += Math.sin(a) * l; x.lineTo(px, py); } x.stroke(); x.fillStyle = '#d9b45a'; x.fillRect(px - 3, py - 3, 6, 6); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const pcb = new THREE.Mesh(new THREE.BoxGeometry(w, 0.025, d), std(0xffffff, 0.55, 0.1, { map: t })); g.add(pcb);
  const chips = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), std(0x15171b, 0.35, 0.2), 16);
  for (let i = 0; i < 16; i++) { const big = i === 0; place(chips, i, big ? 0 : (((i - 1) % 5) - 2) * w * 0.18, 0.04, big ? -d * 0.05 : (Math.floor((i - 1) / 5) - 1) * d * 0.33 + (rnd() - 0.5) * 0.05, big ? w * 0.17 : w * (0.07 + rnd() * 0.06), big ? 0.07 : 0.05, big ? w * 0.17 : 0.09); }
  g.add(chips);
  const caps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 0.15, 14), std(0x2c62c9, 0.35, 0.35), 14);
  for (let i = 0; i < 14; i++) place(caps, i, (rnd() - 0.5) * w * 0.86, 0.09, (rnd() > 0.5 ? 1 : -1) * d * (0.36 + rnd() * 0.08), 0.8 + rnd() * 0.7, 0.7 + rnd() * 0.8);
  g.add(caps);
  const fins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.012, 0.16, 0.26), std(0xc3cad2, 0.3, 0.9), 11);
  for (let i = 0; i < 11; i++) place(fins, i, w * 0.32 + (i - 5) * 0.03, 0.1, -d * 0.02);
  g.add(fins);
  const leds = new THREE.InstancedMesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), 8), col = new THREE.Color();
  for (let i = 0; i < 8; i++) { place(leds, i, -w * 0.42 + i * 0.05, 0.03, d * 0.44); leds.setColorAt(i, col.set(0x3dff7a)); }
  g.add(leds);
  return { group: g, update(tm) { for (let i = 0; i < 8; i++) leds.setColorAt(i, col.set(Math.sin(tm * (5 + i * 1.7) + i * 2) > 0 ? 0x4dffa0 : 0x0a2a18)); leds.instanceColor.needsUpdate = true; } };
}

// ---------------------------------------------------------------- what is inside a picture tube
export function makeTube(sw, sh) {
  const g = new THREE.Group();
  const glass = new THREE.Mesh(loft([{ z: 0.02, w: sw * 1.03, h: sh * 1.03, p: 7 }, { z: -0.12, w: sw * 1.01, h: sh, p: 6 }, { z: -0.32, w: sw * 0.78, h: sh * 0.78, p: 3.4 }, { z: -0.52, w: 0.62, h: 0.52, p: 2.3 }, { z: -0.68, w: 0.3, h: 0.28, p: 2 }, { z: -0.78, w: 0.22, h: 0.22, p: 2 }, { z: -1.25, w: 0.22, h: 0.22, p: 2 }]),
    std(0x7fb3b8, 0.08, 0.2, { transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 2.4 }));
  g.add(glass);
  const band = new THREE.Mesh(loft([{ z: 0, w: sw * 1.05, h: sh * 1.05, p: 7 }, { z: -0.07, w: sw * 1.05, h: sh * 1.05, p: 7 }]), std(0xa9b2ba, 0.3, 0.9, { side: THREE.DoubleSide })); g.add(band);
  // electron gun: three stacked grids and a hot cathode
  const metal = std(0xc9b27c, 0.25, 0.95);
  const gun = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.07, 1, 20), metal, 4), qx = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
  [[-0.82, 0.12], [-0.94, 0.06], [-1.03, 0.05], [-1.12, 0.07]].forEach(([z, l], i) => gun.setMatrixAt(i, m4.compose(v0.set(0, 0, z), qx, v1.set(1, l, 1)))); g.add(gun);
  const hot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 10), new THREE.MeshBasicMaterial({ color: 0xffa040, toneMapped: false })); hot.position.z = -0.75; g.add(hot);
  // the beam: a fan of lines chasing the raster across the back of the screen
  const n = 22, bp = new Float32Array(n * 6), bc = new Float32Array(n * 6), bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.BufferAttribute(bp, 3)); bg.setAttribute('color', new THREE.BufferAttribute(bc, 3));
  const beam = new THREE.LineSegments(bg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); beam.frustumCulled = false; g.add(beam);
  for (let i = 0; i < n; i++) { const k = Math.pow(1 - i / n, 1.6); bc.set([k, k * 0.8, k * 0.45, k * 0.25, k, k * 0.85], i * 6); }
  // deflection yoke: ferrite ring plus copper windings that follow the funnel
  const yoke = new THREE.Group(), ferrite = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.07, 14, 40), std(0x24262b, 0.6, 0.3)); ferrite.position.z = -0.52; yoke.add(ferrite);
  const wind = new THREE.InstancedMesh(new THREE.TorusGeometry(1, 0.035, 8, 48), std(0xd9773a, 0.28, 0.95), 15);
  for (let i = 0; i < 15; i++) { const k = i / 14, r = 0.17 + Math.pow(k, 1.7) * 0.27; place(wind, i, 0, 0, -0.68 + k * 0.29, r, r, 0.5); }
  yoke.add(wind);
  const saddle = new THREE.InstancedMesh(new THREE.TorusGeometry(0.2, 0.012, 6, 28), std(0xf09a55, 0.25, 0.95), 12);
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; saddle.setMatrixAt(i, m4.compose(v0.set(Math.cos(a) * 0.3, Math.sin(a) * 0.3, -0.52), q0.setFromEuler(new THREE.Euler(Math.PI / 2, a, 0, 'ZXY')), v1.set(0.6, 0.6, 0.6))); }
  yoke.add(saddle);
  return { group: g, yoke, hot, update(t) {
    for (let i = 0; i < n; i++) { const u = t * 1.9 - i * 0.012, fx = Math.abs(((u * 2.7) % 2 + 2) % 2 - 1) * 2 - 1, fy = 1 - 2 * ((u * 0.6) % 1 + 1) % 2; bp.set([0, 0, -0.75, fx * sw * 0.47, fy * sh * 0.47, 0.01], i * 6); }
    bg.attributes.position.needsUpdate = true; hot.scale.setScalar(1 + Math.sin(t * 9) * 0.12);
  } };
}

// Turns the closed console into an exploded view. k: 0 = shut, 1 = every layer apart.
export function makeExploder(con, SCREEN_W, SCREEN_H) {
  const { mon, kb } = con;
  const tube = makeTube(SCREEN_W, SCREEN_H); tube.group.position.set(0, 0.06, 0.44); tube.yoke.position.copy(tube.group.position); mon.group.add(tube.group, tube.yoke);
  const neck = makeBoard(0.6, 0.5, 3); neck.group.rotation.x = Math.PI / 2; neck.group.position.set(0, 0.06, -0.92); mon.group.add(neck.group);
  const main = makeBoard(2, 1.7, 1); main.group.position.set(0, -0.6, 0.45); con.group.add(main.group);
  const inside = [tube.group, tube.yoke, neck.group, main.group];
  // [object, x, y, z travel, start delay]
  const parts = [[mon.hood, 0, 0.1, -1.5, 0], [neck.group, 0, 0.06, -0.95, 0.08], [tube.yoke, 0, 0.03, -0.42, 0.14], [mon.tubeFace, 0, 0, 0, 0], [mon.bezel, 0, 0, 0.6, 0.16], [mon.frame, 0, 0, 1.1, 0.08],
    [mon.group, 0, 0.42, 0, 0.05], [kb.group, 0, 0.3, 1.0, 0.2], [con.strip, 0, 0.12, 0.3, 0.2], [main.group, 0, -0.42, 0.1, 0.1], [con.lip, 0, -0.78, 0.1, 0.05]].map(([o, x, y, z, d]) => ({ o, d, p: o.position.clone(), v: new THREE.Vector3(x, y, z) }));
  const labels = [[mon.frame, [0.93, 0.6, 0.2], 'THE FRAME', 'what the client sees'], [mon.tubeFace, [0, 0.62, 0.45], 'PICTURE TUBE', 'where the story lands'], [tube.yoke, [0, 0.42, -0.5], 'COPPER COILS', 'timing, rhythm, easing'],
    [mon.hood, [0, 0.55, -0.7], 'BACK SHELL', 'details nobody sees'], [kb.group, [-0.9, 0.05, 0.3], 'KEYBOARD', 'type on it, it works'], [main.group, [-0.9, 0, 0.6], 'MOTHERBOARD', '3D, data, sound, edit']].map(([o, p, a, b]) => ({ o, p: new THREE.Vector3(...p), a, b }));
  const w = new THREE.Vector3();
  return {
    k: 0, labels,
    set(k, t) {
      this.k = k; const on = k > 0.002; inside.forEach((o) => (o.visible = on));
      parts.forEach(({ o, d, p, v }) => { const e = ease(clamp01((k * 1.25 - d) / (1.25 - 0.25))); o.position.set(p.x + v.x * e, p.y + v.y * e + Math.sin(t * 1.3 + d * 20) * 0.012 * e, p.z + v.z * e); });
      if (on) { tube.update(t); neck.update(t); main.update(t); }
      kb.lift = k;
    },
    anchor(i) { const l = labels[i]; return l.o.localToWorld(w.copy(l.p)); },
  };
}

// ---------------------------------------------------------------- 3.5" floppy in seven layers
export function makeFloppyLayers(labelMat) {
  const g = new THREE.Group(), shell = std(0x171b22, 0.36, 0.08, { envMapIntensity: 1.3 }), metal = std(0xd0d7de, 0.24, 0.95), T = 0.024;
  const half = (win) => {
    const s = new THREE.Shape(), a = 0.49; s.moveTo(-a, -a); s.lineTo(a, -a); s.lineTo(a, a - 0.07); s.lineTo(a - 0.07, a); s.lineTo(-a, a); s.closePath();
    s.holes.push(rrect(new THREE.Path(), 0.09, 0.17, 0.15, 0.29, 0.015));
    s.holes.push(rrect(new THREE.Path(), -0.45, -0.45, 0.06, 0.06, 0.004)); s.holes.push(rrect(new THREE.Path(), 0.39, -0.45, 0.06, 0.06, 0.004));
    if (win) { const c = new THREE.Path(); c.absarc(0, -0.02, 0.15, 0, Math.PI * 2, true); s.holes.push(c); }
    const e = new THREE.ExtrudeGeometry(s, { depth: T - 0.012, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 24 }); e.translate(0, 0, -T / 2 + 0.006); return new THREE.Mesh(e, shell);
  };
  const front = new THREE.Group(); front.add(half(false));
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.5), labelMat); label.position.set(0, -0.19, T / 2 + 0.002); front.add(label);
  const ridge = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.006, 0.006), shell, 24); for (let i = 0; i < 24; i++) place(ridge, i, i < 12 ? -0.42 : 0.42, 0.12 + (i % 12) * 0.025, T / 2 + 0.002); front.add(ridge);
  const back = half(true);
  const plate = () => { const s = rrect(new THREE.Shape(), -0.28, -0.18, 0.56, 0.36, 0.012); s.holes.push(rrect(new THREE.Path(), 0.04, -0.14, 0.15, 0.28, 0.01)); return new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: false }), metal); };
  const sf = plate(), sb = plate();
  // the magnetic disk: brushed rings that catch the light as it turns
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); x.translate(128, 128);
  for (let i = 0; i < 180; i++) { const a = i / 180 * Math.PI * 2, l = 0.16 + 0.55 * Math.pow(Math.abs(Math.sin(a * 2 + 0.4)), 12); x.fillStyle = `hsl(${200 + 60 * Math.sin(a * 3)},35%,${l * 70}%)`; x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, 128, a, a + 0.04); x.fill(); }
  x.strokeStyle = 'rgba(0,0,0,.35)'; for (let r = 34; r < 126; r += 5) { x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke(); }
  const dt = new THREE.CanvasTexture(c); dt.colorSpace = THREE.SRGBColorSpace;
  const disk = new THREE.Group(), film = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.43, 72), std(0xffffff, 0.25, 0.5, { map: dt, side: THREE.DoubleSide, envMapIntensity: 1.8 })); disk.add(film);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.02, 36), metal); hub.rotation.x = Math.PI / 2; disk.add(hub);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.024), std(0x0a0c10, 0.6)); disk.add(slot);
  const slot2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.06, 0.024), slot.material); slot2.position.set(0.08, 0, 0); disk.add(slot2);
  const liner = () => new THREE.Mesh(new THREE.RingGeometry(0.15, 0.45, 48), std(0xdfe6ea, 0.95, 0, { side: THREE.DoubleSide, transparent: true, opacity: 0.55, depthWrite: false }));
  const l1 = liner(), l2 = liner();
  const pts = []; for (let i = 0; i <= 90; i++) { const a = i / 90 * Math.PI * 14; pts.push(new THREE.Vector3(-0.4 + i / 90 * 0.22, 0.42 + Math.cos(a) * 0.012, Math.sin(a) * 0.012)); }
  const spring = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 180, 0.003, 5), metal);
  g.add(front, back, sf, sb, disk, l1, l2, spring);
  return { group: g, k: 0, update(dtm, k, spin = 1) {
    this.k = k; const e = ease(k), in2 = k > 0.01; [l1, l2, spring].forEach((o) => (o.visible = in2)); disk.visible = true;
    front.position.z = 0.013 + e * 0.42; back.position.z = -0.013 - e * 0.42; l1.position.z = 0.004 + e * 0.2; l2.position.z = -0.004 - e * 0.2; disk.position.z = 0; disk.position.y = -0.02 * (1 - e);
    const sl = ease(clamp01(k * 2.2)); sf.position.set(0.05 - 0.21 * sl, 0.31, 0.027 + e * 0.62); sb.position.set(0.05 - 0.21 * sl, 0.31, -0.033 - e * 0.62); spring.position.z = e * 0.06;
    disk.rotation.z -= dtm * (0.4 + 7 * e) * spin;
  } };
}

// ---------------------------------------------------------------- film reel
export function makeReel(r = 1.2) {
  const g = new THREE.Group(), s = new THREE.Shape(); s.absarc(0, 0, r, 0, Math.PI * 2);
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2, p = new THREE.Path(); p.absarc(Math.cos(a) * r * 0.58, Math.sin(a) * r * 0.58, r * 0.26, 0, Math.PI * 2, true); s.holes.push(p); const q = new THREE.Path(), b = a + Math.PI / 5; q.absarc(Math.cos(b) * r * 0.84, Math.sin(b) * r * 0.84, r * 0.06, 0, Math.PI * 2, true); s.holes.push(q); }
  const c = new THREE.Path(); c.absarc(0, 0, r * 0.09, 0, Math.PI * 2, true); s.holes.push(c);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.01, bevelSegments: 2, curveSegments: 40 });
  const mat = std(0x9fb0bd, 0.28, 0.92, { envMapIntensity: 1.6 }), a = new THREE.Mesh(geo, mat), b = new THREE.Mesh(geo, mat); a.position.z = 0.16; b.position.z = -0.2; g.add(a, b);
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r * 0.9, 0.3, 64), std(0x0b0d12, 0.4, 0.3)); roll.rotation.x = Math.PI / 2; roll.position.z = -0.01; g.add(roll);
  const edge = new THREE.Mesh(new THREE.TorusGeometry(r * 1.005, 0.012, 6, 90), new THREE.MeshBasicMaterial({ color: 0x7fd6ff, toneMapped: false })); edge.position.z = 0.19; g.add(edge);
  return { group: g, edge };
}

// ---------------------------------------------------------------- the reactor behind the red button
export function makeReactor(lite = false) {
  const g = new THREE.Group();
  const U = { time: { value: 0 }, heat: { value: 0 } };
  const noise = 'float h(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));} float n(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}';
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, lite ? 14 : 28), new THREE.ShaderMaterial({ uniforms: U, toneMapped: false,
    vertexShader: noise + 'uniform float time,heat; varying float vD; varying vec3 vN,vV; void main(){ float a=n(position*2.6+time*(.35+heat*1.6)), b=n(position*7.-time*(.8+heat*3.)); vD=a*.7+b*.3; vec3 p=position*(1.+(vD-.5)*(.28+heat*.75)); vec4 mv=modelViewMatrix*vec4(p,1.); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
    fragmentShader: 'uniform float heat; varying float vD; varying vec3 vN,vV; void main(){ float f=pow(1.-max(dot(vN,vV),0.),2.2); float vein=smoothstep(.06,.0,abs(vD-.5))+smoothstep(.04,.0,abs(vD-.62)); vec3 c=vec3(.10,.008,.012)+vec3(1.,.13,.08)*vein*(.55+heat*1.6)+vec3(1.,.5,.2)*vein*vein*heat*1.4+vec3(1.,.12,.1)*f*(.55+heat); c=mix(c,vec3(1.,.86,.7),heat*heat*smoothstep(.45,.8,vD)*.8); gl_FragColor=vec4(c,1.); }' }));
  g.add(core);
  const metal = std(0x8d97a2, 0.3, 0.92), hotM = new THREE.MeshBasicMaterial({ color: 0xff4d3a, toneMapped: false }), rings = [];
  [1.45, 1.78, 2.12].forEach((r, i) => {
    const ring = new THREE.Group(); ring.add(new THREE.Mesh(new THREE.TorusGeometry(r, 0.045, 10, 110), metal), new THREE.Mesh(new THREE.TorusGeometry(r + 0.05, 0.008, 6, 110), hotM));
    const n = 10 + i * 6, teeth = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.13, 0.2), metal, n); for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; teeth.setMatrixAt(k, m4.compose(v0.set(Math.cos(a) * r, Math.sin(a) * r, 0), q0.setFromAxisAngle(v1.set(0, 0, 1), a), new THREE.Vector3(1, 1, 1))); }
    ring.add(teeth); g.add(ring); rings.push(ring);
  });
  const N = lite ? 40 : 90, shards = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.07), std(0x5a2a2a, 0.3, 0.8, { emissive: 0x7a1408 }), N), sd = Array.from({ length: N }, () => ({ a: Math.random() * 7, r: 2.5 + Math.random() * 2, y: (Math.random() - 0.5) * 3, v: 0.1 + Math.random() * 0.3, s: 0.5 + Math.random() * 1.4 }));
  shards.frustumCulled = false; g.add(shards);
  const lamp = new THREE.PointLight(0xff4a2a, 20, 12, 1.4); g.add(lamp);
  let ph = 0; const e = new THREE.Euler();
  return { group: g, update(dt, t, heat) {
    ph += dt * (0.35 + heat * 7); U.time.value += dt * (1 + heat * 2); U.heat.value = heat; lamp.intensity = 14 + heat * 90;
    rings.forEach((r, i) => r.rotation.set(ph * (0.5 + i * 0.23) + i, ph * (0.7 - i * 0.28) + i * 2, 0));
    core.scale.setScalar(1 + heat * 0.25 + Math.sin(t * (3 + heat * 26)) * (0.015 + heat * 0.03));
    sd.forEach((s, i) => { s.a += dt * s.v * (1 + heat * 12); const r = s.r * (1 - heat * 0.6); shards.setMatrixAt(i, m4.compose(v0.set(Math.cos(s.a) * r, s.y * (1 - heat * 0.6), Math.sin(s.a) * r), q0.setFromEuler(e.set(s.a * 3, s.a * 2, 0)), v1.setScalar(s.s))); }); shards.instanceMatrix.needsUpdate = true;
  } };
}

// ---------------------------------------------------------------- hologram projector base: gears, iris and rising data
export function makeProjector(color = 0x5ff6ff) {
  const g = new THREE.Group(), metal = std(0x24323a, 0.32, 0.9), glow = new THREE.MeshBasicMaterial({ color, toneMapped: false });
  const gear = new THREE.InstancedMesh(new THREE.BoxGeometry(0.075, 0.06, 0.11), metal, 36); for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2; gear.setMatrixAt(i, m4.compose(v0.set(Math.cos(a) * 0.78, 0, Math.sin(a) * 0.78), q0.setFromAxisAngle(v1.set(0, 1, 0), -a), new THREE.Vector3(1, 1, 1))); }
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.86, 0.05, 64), metal); deck.position.y = -0.14;
  const arms = new THREE.Group(); for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2, arm = new THREE.Group(); const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.26, 0.09), metal); post.position.y = 0.06; const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 10), glow); eye.position.set(-0.03, 0.19, 0); arm.add(post, eye); arm.position.set(Math.cos(a) * 0.95, -0.1, Math.sin(a) * 0.95); arm.rotation.y = -a; arms.add(arm); }
  gear.position.y = -0.1; g.add(gear, deck, arms);
  const n = 160, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([Math.random() * 6.283, 0.55 + Math.random() * 0.55, Math.random(), 0.12 + Math.random() * 0.25], i * 4);
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3)); pg.setAttribute('aD', new THREE.BufferAttribute(a, 4));
  const U = { time: { value: 0 }, col: { value: new THREE.Color(color) }, px: { value: 3 }, alpha: { value: 1 } };
  const data = new THREE.Points(pg, new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: 'attribute vec4 aD; uniform float time,px; varying float vA; void main(){ float y=fract(aD.z+time*aD.w); float an=aD.x+y*2.4; vec4 mv=modelViewMatrix*vec4(cos(an)*aD.y,y*2.2-.05,sin(an)*aD.y,1.); vA=sin(y*3.14159); gl_Position=projectionMatrix*mv; gl_PointSize=px*(5.4/-mv.z); }',
    fragmentShader: 'uniform vec3 col; uniform float alpha; varying float vA; void main(){ gl_FragColor=vec4(col*vA*alpha*.8,1.); }' })); data.frustumCulled = false; g.add(data);
  return { group: g, U, update(dt, t) { gear.rotation.y = t * 0.35; arms.rotation.y = -t * 0.22; U.time.value = t; } };
}

// ---------------------------------------------------------------- flying traffic + searchlights, moved entirely on the GPU
export function makeTraffic(n = 90) {
  const g = new THREE.Group(), geo = new THREE.InstancedBufferGeometry(), base = new THREE.PlaneGeometry(1, 1); geo.index = base.index; geo.setAttribute('position', base.attributes.position); geo.setAttribute('uv', base.attributes.uv); geo.instanceCount = n;
  const a = new Float32Array(n * 4), b = new Float32Array(n); const lanes = [[2.2, -34, 9], [4.6, -40, -7], [7.4, -50, 11], [0.6, -30, -12]];
  for (let i = 0; i < n; i++) { const [y, z, v] = lanes[i % lanes.length]; a.set([Math.random() * 120, y + (Math.random() - 0.5) * 0.7, z + Math.random() * 5, v * (0.8 + Math.random() * 0.5)], i * 4); b[i] = Math.random(); }
  geo.setAttribute('aD', new THREE.InstancedBufferAttribute(a, 4)); geo.setAttribute('aS', new THREE.InstancedBufferAttribute(b, 1));
  const U = { time: { value: 0 } };
  const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
    vertexShader: 'attribute vec4 aD; attribute float aS; uniform float time; varying vec2 vUv; varying float vD; void main(){ vUv=uv; vD=sign(aD.w); float x=mod(aD.x+time*aD.w,120.)-60.; vec3 p=vec3(x+position.x*(1.6+aS*1.6),aD.y+sin(time*.6+aS*20.)*.12+position.y*(.10+aS*.05),aD.z); gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }',
    fragmentShader: 'varying vec2 vUv; varying float vD; void main(){ float x=vD>0.?vUv.x:1.-vUv.x; float y=1.-abs(vUv.y-.5)*2.; vec3 c=mix(vec3(1.,.12,.06),vec3(1.,.85,.6),smoothstep(.55,1.,x)); float a=pow(x,2.5)*y; a+=smoothstep(.93,.97,x)*y*1.6; gl_FragColor=vec4(c*a*1.3,1.); }' }));
  m.frustumCulled = false; g.add(m);
  const lg = new THREE.PlaneGeometry(3.2, 46); lg.translate(0, 23, 0);
  const lm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 vUv; void main(){ float w=.06+vUv.y*.44; float s=smoothstep(w,0.,abs(vUv.x-.5)); gl_FragColor=vec4(vec3(1.,.72,.5)*s*s*pow(1.-vUv.y,1.6)*.32,1.); }' });
  const beams = [[-24, -46], [15, -52], [30, -40]].map(([x, z]) => { const p = new THREE.Mesh(lg, lm); p.position.set(x, -8, z); g.add(p); return p; });
  return { group: g, update(t) { U.time.value = t; beams.forEach((p, i) => (p.rotation.z = Math.sin(t * 0.22 + i * 2.1) * 0.55)); } };
}
