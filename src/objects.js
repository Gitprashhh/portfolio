// Procedural retro props: CRT monitor, keyboard, floppy disk, curved film strip.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const SCREEN_W = 1.42, SCREEN_H = 1.065;
const MONO = '"Cascadia Mono", Consolas, "Courier New", monospace';

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------- monitor
const screenVS = /* glsl */`varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`;
const screenFS = /* glsl */`
uniform sampler2D map; uniform sampler2D overlay;
uniform float time, power, overlayAmt, texAspect, hasMap, phosphor, bright;
varying vec2 vUv;
void main(){
  vec2 uv=vUv; float sa=${(SCREEN_W / SCREEN_H).toFixed(4)};
  vec2 t=uv-.5; if(texAspect>sa) t.x*=sa/texAspect; else t.y*=texAspect/sa; t+=.5;
  vec3 c = hasMap>.5 ? texture2D(map,t).rgb : vec3(0.);
  if(phosphor>.5){                         // green vertical-line phosphor, like the Matrix ref
    float L=dot(c,vec3(.3,.59,.11)); L=smoothstep(.06,.8,L);
    float m=smoothstep(.42,.18,abs(fract(uv.x*150.)-.5));
    c=vec3(.25,1.,.5)*L*(m*1.2+.25);
  }
  c*=1.-overlayAmt*.92;
  vec4 o=texture2D(overlay,uv); c+=o.rgb*o.a*overlayAmt*1.8;
  c*=.84+.16*sin(uv.y*760.+time*4.);
  vec2 cc=uv-.5; c*=1.-dot(cc,cc)*1.3;
  float h=max(power,.004);
  float band=1.-smoothstep(h*.5,h*.5+.012,abs(uv.y-.5));
  float w=clamp(power*5.,.015,1.); band*=1.-smoothstep(w*.5,w*.5+.012,abs(uv.x-.5));
  c=c*band+vec3(.6,1.,.95)*band*(1.-power)*2.;
  gl_FragColor=vec4(c*bright,1.);
}`;

export function makeMonitor({ body = 0x1b1e23, stand = true } = {}) {
  const g = new THREE.Group();
  const plastic = new THREE.MeshStandardMaterial({ color: body, roughness: 0.46, metalness: 0.05 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.3, metalness: 0.2 });

  const front = new THREE.Mesh(new RoundedBoxGeometry(1.86, 1.5, 0.42, 5, 0.08), plastic);
  front.position.z = 0.21; g.add(front);

  const hoodGeo = new THREE.BoxGeometry(1.7, 1.38, 1.1);
  const hp = hoodGeo.attributes.position;
  for (let i = 0; i < hp.count; i++) if (hp.getZ(i) < 0) { hp.setX(i, hp.getX(i) * 0.6); hp.setY(i, hp.getY(i) * 0.62 + 0.06); }
  hoodGeo.computeVertexNormals();
  const hood = new THREE.Mesh(hoodGeo, plastic); hood.position.z = -0.55; g.add(hood);

  // vent slots on the hood
  for (let i = 0; i < 7; i++) {
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.012, 0.05), dark);
    v.position.set(0, 0.62 - i * 0.0, -0.3 - i * 0.09); v.rotation.x = 0.11; v.position.y = 0.66 - i * 0.012; g.add(v);
  }

  const bez = new THREE.Mesh(new RoundedBoxGeometry(1.56, 1.2, 0.06, 4, 0.03), dark);
  bez.position.set(0, 0.06, 0.42); g.add(bez);

  const sg = new THREE.PlaneGeometry(SCREEN_W, SCREEN_H, 40, 30);
  const sp = sg.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i) / (SCREEN_W / 2), y = sp.getY(i) / (SCREEN_H / 2);
    sp.setZ(i, 0.05 * (1 - 0.5 * x * x - 0.5 * y * y));
  }
  const uniforms = {
    map: { value: null }, overlay: { value: null }, time: { value: 0 }, power: { value: 1 },
    overlayAmt: { value: 0 }, texAspect: { value: 4 / 3 }, hasMap: { value: 0 }, phosphor: { value: 0 }, bright: { value: 1.3 },
  };
  const screen = new THREE.Mesh(sg, new THREE.ShaderMaterial({ uniforms, vertexShader: screenVS, fragmentShader: screenFS, toneMapped: false }));
  screen.position.set(0, 0.06, 0.455); g.add(screen);

  // glass reflection sheen over the screen
  const glass = new THREE.Mesh(sg.clone(), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.08, metalness: 0, transmission: 0, transparent: true, opacity: 0.06, envMapIntensity: 2 }));
  glass.position.copy(screen.position); glass.position.z += 0.004; g.add(glass);

  const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 24), new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.35 }));
  btn.rotation.x = Math.PI / 2; btn.position.set(0.72, -0.64, 0.43); g.add(btn);
  const ledMat = new THREE.MeshBasicMaterial({ color: 0x3dff7a, toneMapped: false });
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 12), ledMat); led.position.set(0.6, -0.64, 0.425); g.add(led);

  const badge = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.07), new THREE.MeshBasicMaterial({
    transparent: true, toneMapped: false,
    map: canvasTex(512, 78, (c, w, h) => { c.fillStyle = '#9fb4c4'; c.font = `bold 52px ${MONO}`; c.textBaseline = 'middle'; c.fillText('PRASH-OS', 8, h / 2 + 2); }),
  }));
  badge.position.set(-0.55, -0.64, 0.422); g.add(badge);

  if (stand) {
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.42), plastic); neck.position.set(0, -0.82, -0.2); g.add(neck);
    const st = new THREE.Mesh(new RoundedBoxGeometry(1.0, 0.1, 0.95, 3, 0.04), plastic); st.position.set(0, -0.95, -0.2); g.add(st);
  }

  return { group: g, screen, uniforms, powerBtn: btn, led, ledMat, plastic, badge };
}

// ---------------------------------------------------------------- keyboard
export function makeKeyboard() {
  const g = new THREE.Group();
  const plastic = new THREE.MeshStandardMaterial({ color: 0x202428, roughness: 0.55 });
  const base = new THREE.Mesh(new RoundedBoxGeometry(2.1, 0.1, 0.78, 3, 0.03), plastic); g.add(base);

  const rows = ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
  const chars = rows.join('') + ' ';
  const cols = 8, cell = 64;
  const atlas = canvasTex(cols * cell, Math.ceil(chars.length / cols) * cell, (c) => {
    c.fillStyle = '#2b3037'; c.fillRect(0, 0, 9999, 9999);
    c.fillStyle = '#c9d6df'; c.font = `bold 30px ${MONO}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    [...chars].forEach((ch, i) => c.fillText(ch === ' ' ? '' : ch, (i % cols) * cell + cell / 2, Math.floor(i / cols) * cell + cell / 2));
  });
  const nRows = Math.ceil(chars.length / cols);
  const keyGeo = new RoundedBoxGeometry(0.15, 0.07, 0.14, 2, 0.022);
  const keys = {};
  const addKey = (ch, x, z, w = 0.15) => {
    const mat = new THREE.MeshStandardMaterial({ color: 0x2b3037, roughness: 0.55, emissive: 0x000000 });
    const m = new THREE.Mesh(w === 0.15 ? keyGeo : new RoundedBoxGeometry(w, 0.07, 0.14, 2, 0.022), mat);
    m.position.set(x, 0.085, z); g.add(m);
    const i = chars.indexOf(ch);
    const lg = new THREE.PlaneGeometry(0.1, 0.1); const uv = lg.attributes.uv;
    const u0 = (i % cols) / cols, v0 = 1 - (Math.floor(i / cols) + 1) / nRows;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) / cols, v0 + uv.getY(k) / nRows);
    const legend = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ map: atlas, toneMapped: false, color: 0x8a96a0 }));
    legend.rotation.x = -Math.PI / 2; legend.position.y = 0.036; m.add(legend);
    keys[ch] = { m, mat, press: 0 };
  };
  rows.forEach((r, ri) => [...r].forEach((ch, ci) => addKey(ch, (ci - (r.length - 1) / 2) * 0.172 + ri * 0.035, -0.26 + ri * 0.15)));
  addKey(' ', 0.05, 0.34, 0.95);
  g.rotation.x = 0.08;

  return {
    group: g, keys,
    press(ch) { const k = keys[ch.toUpperCase()]; if (k) k.press = 1; },
    update(dt) {
      for (const k of Object.values(keys)) {
        k.press = Math.max(0, k.press - dt * 3.2);
        const p = Math.min(1, k.press * 1.6);
        k.m.position.y = 0.085 - 0.032 * p;
        k.mat.emissive.setRGB(0.05 * p, 0.55 * p, 0.42 * p);
      }
    },
  };
}

// ---------------------------------------------------------------- floppy disk
export function makeFloppy() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new RoundedBoxGeometry(1, 1, 0.045, 4, 0.02), new THREE.MeshStandardMaterial({ color: 0x14171d, roughness: 0.38, metalness: 0.05 }));
  g.add(body);
  const metal = new THREE.MeshStandardMaterial({ color: 0xc3cad2, roughness: 0.28, metalness: 0.95 });
  const shutter = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.36, 0.052), metal); shutter.position.set(0.05, 0.31, 0); g.add(shutter);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.25, 0.056), new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.6 }));
  slot.position.set(0.16, 0.31, 0); g.add(slot);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 32), metal); hub.rotation.x = Math.PI / 2; hub.position.set(0, 0, -0.004); g.add(hub);
  const notch = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.05), new THREE.MeshStandardMaterial({ color: 0x2a2f37 })); notch.position.set(-0.43, -0.43, 0.003); g.add(notch);

  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.5), new THREE.MeshStandardMaterial({
    roughness: 0.8,
    map: canvasTex(800, 500, (c, w, h) => {
      c.fillStyle = '#ece8dc'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#2c6fd6'; c.fillRect(0, 0, w, 46);
      c.strokeStyle = 'rgba(40,80,160,.35)'; c.lineWidth = 2;
      for (let y = 120; y < h; y += 58) { c.beginPath(); c.moveTo(24, y); c.lineTo(w - 24, y); c.stroke(); }
      c.fillStyle = '#fff'; c.font = `bold 26px ${MONO}`; c.fillText('PRASH-OS   1.44 MB   HD', 24, 32);
      c.fillStyle = '#1b1b22'; c.font = `bold 50px ${MONO}`; c.fillText('PRASHANT_SAWALE', 30, 108);
      c.font = `bold 44px ${MONO}`; c.fillText('.REEL  (2026)', 30, 166);
      c.fillStyle = '#1b1b22'; c.font = `bold 30px ${MONO}`; c.fillText('WRITE TO:', 30, 274);
      c.font = `bold 33px ${MONO}`; c.fillText('prashantsawale81@gmail.com', 30, 330);
      c.fillStyle = '#c43a2e'; c.font = `italic bold 40px ${MONO}`; c.fillText('✉ tap to email me →', 30, 446);
    }),
  }));
  label.position.set(0, -0.19, 0.0235); g.add(label);
  return { group: g };
}

// ---------------------------------------------------------------- curved strip
// convex: wrapped on the outside of a cylinder centred at the group origin, front at +z
export function bentPlane(w, h, R, theta0, segs = 36) {
  const g = new THREE.PlaneGeometry(w, h, segs, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const th = theta0 + p.getX(i) / R;
    p.setXYZ(i, R * Math.sin(th), p.getY(i), R * Math.cos(th));
  }
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}

const panelVS = /* glsl */`
uniform float time, wave; varying vec2 vUv;
void main(){ vUv=uv; vec3 p=position; float a=atan(p.x,p.z); p.y+=sin(a*2.4+time*.6)*wave;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`;
const panelFS = /* glsl */`
uniform sampler2D map; uniform float texAspect, aspect, bright, hover, opacity, radius; varying vec2 vUv;
float rbox(vec2 p, vec2 b, float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
void main(){
  vec2 t=vUv-.5; if(texAspect>aspect) t.x*=aspect/texAspect; else t.y*=texAspect/aspect; t+=.5;
  vec3 c=texture2D(map,t).rgb*bright;
  float d=rbox((vUv-.5)*vec2(aspect,1.), vec2(aspect,1.)*.5, radius);
  if(d>0.) discard;
  c*=.9+.1*sin(vUv.y*400.);
  c*=smoothstep(0.,-.02,d)*.25+.75;
  c+=vec3(.35,.85,1.)*(.18+hover)*smoothstep(-.012,0.,d)*1.1;
  gl_FragColor=vec4(c,opacity);
}`;
const bandFS = /* glsl */`
uniform float len, h, opacity, time; uniform sampler2D edgeTex; varying vec2 vUv;
void main(){
  float s=vUv.x*len, t=vUv.y*h;
  float row=step(h-.19,t)*step(t,h-.07)+step(.07,t)*step(t,.19);
  vec2 hp=vec2(fract(s/.17),0.);
  float hole=step(.12,hp.x)*step(hp.x,.6);
  if(row*hole>.5) discard;
  vec3 c=vec3(.016,.02,.028);
  // rounded glow rim around each sprocket hole
  float rim=row*(smoothstep(.05,.12,hp.x)-smoothstep(.12,.13,hp.x)+smoothstep(.6,.61,hp.x)-smoothstep(.61,.68,hp.x));
  c+=vec3(.25,.7,.9)*rim*.25;
  // printed edge codes, like real film stock
  float tz=(t-.205)/.05, bz=(t-(h-.255))/.05;
  if(tz>0.&&tz<1.) c+=texture2D(edgeTex,vec2(fract(s/3.2),tz)).rgb*.9;
  if(bz>0.&&bz<1.) c+=texture2D(edgeTex,vec2(fract(s/3.2+.37),bz)).rgb*.6;
  float edge=smoothstep(.02,0.,abs(t-.015))+smoothstep(.02,0.,abs(t-(h-.015)));
  c+=vec3(.3,.8,1.)*edge*.75;
  gl_FragColor=vec4(c,opacity);
}`;

let edgeTexCache = null;
function edgeTex() {
  if (edgeTexCache) return edgeTexCache;
  edgeTexCache = canvasTex(1024, 48, (c, w, h) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#ff9f43'; c.font = `bold 30px ${MONO}`; c.textBaseline = 'middle';
    c.fillText('PRASH-OS 5219  ▸ 24  ▸  2026  ◂ 25A', 10, h / 2 + 2);
  });
  edgeTexCache.wrapS = THREE.RepeatWrapping;
  return edgeTexCache;
}

// Each item gets a frame in its own aspect ratio: 16:9 reels wide, 9:16 reels tall.
export function makeStrip(items, { R = 5, h = 1.6, gap = 0.3, opacity = 1, wave = 0.05 } = {}) {
  const g = new THREE.Group();
  const sizes = items.map((it) => {
    const ph = it.aspect < 1 ? h * 1.14 : h;
    return { w: ph * it.aspect, h: ph };
  });
  const thetas = [];
  sizes.forEach((sz, i) => { thetas.push(i === 0 ? 0 : thetas[i - 1] + (sizes[i - 1].w / 2 + gap + sz.w / 2) / R); });
  const panels = items.map((it, i) => {
    const { w, h: ph } = sizes[i];
    const uniforms = { map: { value: it.tex }, texAspect: { value: it.aspect }, aspect: { value: w / ph }, bright: { value: 1 }, hover: { value: 0 }, opacity: { value: opacity }, time: { value: 0 }, wave: { value: wave }, radius: { value: it.aspect < 1 ? 0.075 : 0.045 } };
    const m = new THREE.Mesh(bentPlane(w, ph, R + 0.02, thetas[i], it.aspect < 1 ? 16 : 36), new THREE.ShaderMaterial({ uniforms, vertexShader: panelVS, fragmentShader: panelFS, transparent: opacity < 1, depthWrite: opacity >= 1, toneMapped: false }));
    m.userData = { index: i, uniforms, w, h: ph, theta: thetas[i] };
    g.add(m);
    return m;
  });
  const t0 = thetas[0] - (sizes[0].w / 2 + 0.6) / R, t1 = thetas[thetas.length - 1] + (sizes[sizes.length - 1].w / 2 + 0.6) / R;
  const len = (t1 - t0) * R, bh = Math.max(...sizes.map((s) => s.h)) + 0.52;
  const bandU = { len: { value: len }, h: { value: bh }, opacity: { value: opacity }, time: { value: 0 }, wave: { value: wave }, edgeTex: { value: edgeTex() } };
  const band = new THREE.Mesh(bentPlane(len, bh, R, (t0 + t1) / 2, 200), new THREE.ShaderMaterial({
    uniforms: bandU, vertexShader: panelVS, fragmentShader: bandFS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  band.renderOrder = -1; g.add(band);
  return { group: g, panels, thetas, band, bandU, R };
}

// Glowing phosphor grid floor that fades into the distance.
export function makeGridFloor({ color = 0x58d8ff, size = 1, y = -2, extent = 120, fade = 28, opacity = 0.5 } = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(extent, extent), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { color: { value: new THREE.Color(color) }, size: { value: size }, fade: { value: fade }, opacity: { value: opacity }, time: { value: 0 } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform vec3 color; uniform float size, fade, opacity, time; varying vec3 vW;
      void main(){ vec2 p=vW.xz/size+vec2(0.,time*.15); vec2 g=abs(fract(p-.5)-.5)/fwidth(p);
        float line=1.-min(min(g.x,g.y),1.);
        float d=length(vW.xz-cameraPosition.xz); float f=exp(-d*d/(fade*fade));
        gl_FragColor=vec4(color*(line*1.4+.02), (line*.9+.04)*f*opacity); }`,
  }));
  m.rotation.x = -Math.PI / 2; m.position.y = y;
  return m;
}

// Soft contact shadow under objects.
export function makeBlobShadow(w = 2, d = 1.4, strength = 0.65) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { s: { value: strength } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform float s; varying vec2 vUv; void main(){ vec2 c=(vUv-.5)*2.; float a=exp(-dot(c,c)*2.6)*s; gl_FragColor=vec4(0.,0.,0.,a); }`,
  }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

// Drifting dust motes that catch the screen light.
export function makeDust(n = 260, spread = 9, color = 0x9fe6ff) {
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) pos.set([(Math.random() - 0.5) * spread, Math.random() * 4 - 1.4, (Math.random() - 0.5) * spread * 0.6], i * 3);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color, size: 0.018, transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  return { points: pts, update(dt, t) { const p = geo.attributes.position; for (let i = 0; i < n; i++) { let y = p.getY(i) + dt * 0.05; if (y > 2.6) y = -1.4; p.setY(i, y); p.setX(i, p.getX(i) + Math.sin(t * 0.3 + i) * dt * 0.02); } p.needsUpdate = true; } };
}

// Coiled cable between two points.
export function makeCable(a, b, sag = 0.5, color = 0x15181c) {
  const mid = a.clone().lerp(b, 0.5); mid.y -= sag;
  const curve = new THREE.CatmullRomCurve3([a, a.clone().lerp(mid, 0.5).add(new THREE.Vector3(0.1, -sag * 0.4, 0)), mid, mid.clone().lerp(b, 0.5).add(new THREE.Vector3(-0.15, -sag * 0.2, 0)), b]);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.022, 10), new THREE.MeshStandardMaterial({ color, roughness: 0.45 }));
}

// Wireframe globe with latitude/longitude rings.
export function makeWireGlobe(r = 1.6, color = 0x6dff9c) {
  const g = new THREE.Group();
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.75, toneMapped: false });
  for (let i = -5; i <= 5; i++) {
    const lat = (i / 6) * Math.PI / 2, rr = Math.cos(lat) * r, y = Math.sin(lat) * r;
    const pts = []; for (let k = 0; k <= 96; k++) { const a = k / 96 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr)); }
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
  }
  for (let i = 0; i < 12; i++) {
    const lon = i / 12 * Math.PI, pts = [];
    for (let k = 0; k <= 96; k++) { const a = k / 96 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r * Math.cos(lon), Math.sin(a) * r, Math.cos(a) * r * Math.sin(lon))); }
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
  }
  return g;
}

// ---------------------------------------------------------------- environment bits
export function makeSky(top = 0x010208, horizon = 0x0a1e33) {
  return new THREE.Mesh(new THREE.SphereGeometry(80, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    uniforms: { top: { value: new THREE.Color(top) }, hor: { value: new THREE.Color(horizon) } },
    vertexShader: `varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform vec3 top,hor; varying vec3 vP; void main(){ float y=vP.y; vec3 c=mix(hor,top,smoothstep(-.05,.6,y)); c+=hor*.8*exp(-abs(y)*9.); gl_FragColor=vec4(c,1.); }`,
  }));
}

export function makeStars(n = 1400, r = 60) {
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    pos.set([Math.cos(a) * s * r, Math.abs(u) * r * 0.9 + 2, Math.sin(a) * s * r], i * 3);
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xbfe8ff, size: 0.12, sizeAttenuation: true, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }));
}

const noise = /* glsl */`
float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*vnoise(p); p*=2.03; a*=.5; } return s; }`;

export function makeClouds(layers = 4) {
  const g = new THREE.Group(); const mats = [];
  for (let i = 0; i < layers; i++) {
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false,
      uniforms: { time: { value: 0 }, seed: { value: i * 7.3 }, k: { value: 1 - i * 0.15 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: noise + `uniform float time, seed, k; varying vec2 vUv;
        void main(){ vec2 p=vUv*7.+seed+vec2(time*.025,time*.012);
          float n=fbm(p)*.7+fbm(p*2.2-time*.03)*.45;
          float a=smoothstep(.42,1.,n)*(1.-smoothstep(.12,.5,length(vUv-.5)));
          vec3 c=mix(vec3(.03,.05,.09),vec3(.42,.6,.78),n*.75)*k;
          gl_FragColor=vec4(c,a*.75); }`,
    });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), m);
    p.rotation.x = -Math.PI / 2; p.position.y = -1.55 + i * 0.22; g.add(p); mats.push(m);
  }
  return { group: g, update(t) { mats.forEach((m) => (m.uniforms.time.value = t)); } };
}

export function makeWireStars(n = 46) {
  const g = new THREE.Group(); const items = [];
  const geos = [new THREE.OctahedronGeometry(0.4), new THREE.IcosahedronGeometry(0.35), new THREE.TetrahedronGeometry(0.42)];
  for (let i = 0; i < n; i++) {
    const geo = new THREE.EdgesGeometry(geos[i % 3]);
    const mat = new THREE.LineBasicMaterial({ color: i % 4 ? 0x52ff8a : 0x8fe3ff, transparent: true, opacity: 0.9, toneMapped: false });
    const m = new THREE.LineSegments(geo, mat);
    m.userData = { v: 3 + Math.random() * 5, rs: new THREE.Vector3(Math.random(), Math.random(), Math.random()).multiplyScalar(2) };
    m.position.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 10, -Math.random() * 40);
    m.scale.setScalar(0.5 + Math.random() * 1.2);
    g.add(m); items.push(m);
  }
  return { group: g, items };
}

// All-in-one home computer: the monitor sits on a sloped wedge with the keyboard built in.
export function makeConsole({ body = 0xb9b09f, trim = 0x1d1b19 } = {}) {
  const g = new THREE.Group();
  const mon = makeMonitor({ body, stand: false });
  mon.badge.visible = false;
  mon.group.position.set(0, 0.56, -0.15); g.add(mon.group);
  const plastic = mon.plastic;
  // wedge: tall at the back, low at the front
  const wg = new THREE.BoxGeometry(2.3, 0.62, 2.0, 1, 1, 1);
  const wp = wg.attributes.position;
  for (let i = 0; i < wp.count; i++) if (wp.getY(i) > 0 && wp.getZ(i) > 0) wp.setY(i, wp.getY(i) - 0.38);
  wg.computeVertexNormals();
  const wedge = new THREE.Mesh(wg, plastic); wedge.position.set(0, -0.4, 0.45); g.add(wedge);
  const lip = new THREE.Mesh(new RoundedBoxGeometry(2.36, 0.08, 2.06, 3, 0.03), new THREE.MeshStandardMaterial({ color: 0x8f877a, roughness: 0.6 })); lip.position.set(0, -0.69, 0.45); g.add(lip);
  // dark name strip across the top of the wedge, under the screen
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.17), new THREE.MeshBasicMaterial({
    toneMapped: false,
    map: canvasTex(1024, 80, (c, w, h) => {
      c.fillStyle = '#141312'; c.fillRect(0, 0, w, h);
      ['#ff5d5d', '#ffb347', '#ffe45c', '#6dff9c', '#58d8ff'].forEach((col, i) => { c.fillStyle = col; c.fillRect(30, 18 + i * 9, 56, 6); });
      c.fillStyle = '#e8e1d2'; c.font = `italic 900 40px ${MONO}`; c.textBaseline = 'middle'; c.fillText('PRASH-OS', 104, h / 2 + 2);
      c.font = `bold 26px ${MONO}`; c.textAlign = 'right'; c.fillStyle = '#b7ad9b'; c.fillText('PERSONAL MOTION COMPUTER   PS-2026', w - 30, h / 2 + 2);
    }),
  }));
  const slope = Math.atan2(0.38, 2.0);
  const topY = (z) => -0.09 - 0.38 * (z + 0.55) / 2.0;
  strip.position.set(0, topY(0.36) + 0.006, 0.36); strip.rotation.x = slope - Math.PI / 2;
  g.add(strip);
  const kb = makeKeyboard();
  kb.group.scale.setScalar(0.92);
  kb.group.rotation.x = slope;
  kb.group.position.set(0, topY(1.06) + 0.03, 1.06);
  g.add(kb.group);
  return { group: g, mon, kb, strip, slope };
}

// Billowing smoke: soft noise cards at different depths that drift and swirl.
export function makeSmoke(n = 9, color = 0x6f86a8) {
  const g = new THREE.Group(); const cards = [];
  const mat = (seed) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { time: { value: 0 }, seed: { value: seed }, color: { value: new THREE.Color(color) }, opacity: { value: 0.75 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform float time, seed, opacity; uniform vec3 color; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float v=0., a=.5; for(int i=0;i<5;i++){ v+=a*n(p); p=p*2.03+vec2(1.7,9.2); a*=.5; } return v; }
      void main(){
        vec2 p=vUv*vec2(2.6,1.6)+seed*7.;
        vec2 q=vec2(fbm(p+time*.03), fbm(p+vec2(5.2,1.3)-time*.025));
        float d=fbm(p+q*1.6+vec2(time*.02,0.));
        vec2 c=(vUv-.5)*2.; float fall=smoothstep(1.,.15,length(c*vec2(1.,1.3)));
        float a=smoothstep(.42,.85,d)*fall*opacity;
        vec3 col=color*(.55+.9*smoothstep(.5,.95,d)*(.6+.4*vUv.y));
        gl_FragColor=vec4(col,a); }`,
  });
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(9, 5), mat(i * 1.37));
    const side = i % 2 ? 1 : -1;
    m.position.set(side * (1.2 + Math.random() * 3), -0.9 + Math.random() * 1.5, -1.2 - i * 0.75);
    m.userData.base = m.position.clone(); m.userData.ph = Math.random() * 6;
    g.add(m); cards.push(m);
  }
  return { group: g, update(t) { cards.forEach((m) => { m.material.uniforms.time.value = t; m.position.x = m.userData.base.x + Math.sin(t * 0.07 + m.userData.ph) * 0.5; }); } };
}

// ---------------------------------------------------------------- retro sci-fi city
// Distant megacity: towers with random lit windows, fading into haze.
export function makeSkyline({ n = 140, haze = 0x2a1c1a } = {}) {
  const g = new THREE.Group();
  const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
  const mat = new THREE.ShaderMaterial({
    toneMapped: false,
    uniforms: { time: { value: 0 }, haze: { value: new THREE.Color(haze) } },
    vertexShader: `varying vec3 vW; varying vec3 vN; varying float vSeed;
      void main(){ vec4 w=modelMatrix*instanceMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix*instanceMatrix)*normal);
        vSeed=instanceMatrix[3].x*13.1+instanceMatrix[3].z*7.7; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform float time; uniform vec3 haze; varying vec3 vW; varying vec3 vN; varying float vSeed;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      void main(){
        vec3 c=vec3(.012,.016,.024);
        if(abs(vN.y)<.5){
          float u=abs(vN.x)>.5?vW.z:vW.x; vec2 cell=vec2(u/.38,vW.y/.5); vec2 id=floor(cell), f=fract(cell);
          float win=step(.22,f.x)*step(f.x,.78)*step(.25,f.y)*step(f.y,.75);
          float r=h(id+vSeed);
          float lit=step(.9,r)*step(.5,h(id.yx+floor(time*.05+r*9.)));
          vec3 wc=r>.95?vec3(.3,.9,1.):r>.9?vec3(1.,.3,.7):vec3(1.,.62,.28);
          c+=wc*win*lit*1.1;
        } else c=vec3(.02,.02,.03);
        float d=length(vW-cameraPosition);
        float fog=1.-exp(-d*.022);
        c*=1.-fog*.55;
        c=mix(c,haze*.55,clamp(fog*.6,0.,1.));
        c+=haze*.5*smoothstep(4.,-6.,vW.y);
        gl_FragColor=vec4(c,1.); }`,
  });
  const im = new THREE.InstancedMesh(geo, mat, n);
  const m4 = new THREE.Matrix4(), tops = [];
  for (let i = 0; i < n; i++) {
    const z = -42 - Math.random() * 45, x = (Math.random() - 0.5) * (30 + (-z) * 1.6);
    const w = 3 + Math.random() * 6, d = 3 + Math.random() * 6, hgt = 5 + Math.pow(Math.random(), 2.2) * 14 + (Math.random() < 0.08 ? 8 : 0);
    m4.compose(new THREE.Vector3(x, -9, z), new THREE.Quaternion(), new THREE.Vector3(w, hgt, d)); im.setMatrixAt(i, m4);
    if (hgt > 14) tops.push(new THREE.Vector3(x, -9 + hgt + 0.4, z));
  }
  g.add(im);
  // blinking red aviation lights
  const lp = new THREE.BufferGeometry().setFromPoints(tops);
  const lights = new THREE.Points(lp, new THREE.PointsMaterial({ color: 0xff3030, size: 0.7, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  g.add(lights);
  // holographic billboards
  const boards = [];
  [[-30, 3, -55, 4, 8, 0xff4fd8], [34, 6, -65, 3.5, 9, 0x4ff0ff]].forEach(([x, y, z, w, hh, col], k) => {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(w, hh), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
      uniforms: { time: { value: 0 }, col: { value: new THREE.Color(col) }, k: { value: k } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform float time,k; uniform vec3 col; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
        void main(){ vec2 g=floor(vUv*vec2(6.,14.)); float on=step(.45,h(g+floor(time*1.5+k*3.)));
          vec2 f=fract(vUv*vec2(6.,14.)); float blk=step(.12,f.x)*step(f.x,.88)*step(.15,f.y)*step(f.y,.85);
          float edge=1.-step(.03,min(min(vUv.x,1.-vUv.x),min(vUv.y,1.-vUv.y)));
          float flick=.75+.25*step(.08,fract(sin(floor(time*12.+k))*91.));
          float scan=.7+.3*sin(vUv.y*120.+time*6.);
          gl_FragColor=vec4(col*(on*blk*.9+edge*1.2)*scan*flick*.55,(on*blk*.55+edge*.8)*flick*.55); }`,
    }));
    b.position.set(x, y, z); g.add(b); boards.push(b);
  });
  // flying spinner lights crossing the sky
  const sp = new Float32Array(6 * 3), spinG = new THREE.BufferGeometry(); spinG.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const spin = Array.from({ length: 6 }, () => ({ y: 6 + Math.random() * 10, z: -30 - Math.random() * 20, v: (Math.random() < 0.5 ? -1 : 1) * (3 + Math.random() * 4), x: (Math.random() - 0.5) * 100 }));
  const spinners = new THREE.Points(spinG, new THREE.PointsMaterial({ color: 0xfff0d0, size: 0.28, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  g.add(spinners);
  return {
    group: g,
    update(dt, t) {
      mat.uniforms.time.value = t; boards.forEach((b) => (b.material.uniforms.time.value = t));
      lights.material.opacity = 0.25 + 0.75 * (Math.sin(t * 2.2) > 0.6 ? 1 : 0);
      spin.forEach((s, i) => { s.x += s.v * dt; if (Math.abs(s.x) > 60) s.x = -Math.sign(s.v) * 60; sp.set([s.x, s.y + Math.sin(t + i) * 0.2, s.z], i * 3); });
      spinG.attributes.position.needsUpdate = true;
    },
  };
}

// Slanted rain streaks around the camera.
export function makeRainFX(n = 1400, box = [14, 9, 10]) {
  const pos = new Float32Array(n * 6), seeds = [];
  for (let i = 0; i < n; i++) seeds.push({ x: (Math.random() - 0.5) * box[0], y: Math.random() * box[1] - 2.5, z: (Math.random() - 0.5) * box[2], v: 9 + Math.random() * 6, l: 0.18 + Math.random() * 0.25 });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xa9c8ff, transparent: true, opacity: 0.32, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  return {
    lines,
    update(dt) {
      seeds.forEach((s, i) => {
        s.y -= s.v * dt; s.x -= s.v * dt * 0.12; if (s.y < -2.5) { s.y = box[1] - 2.5; s.x = (Math.random() - 0.5) * box[0]; }
        pos.set([s.x, s.y, s.z, s.x + s.l * 0.12, s.y + s.l, s.z], i * 6);
      });
      geo.attributes.position.needsUpdate = true;
    },
  };
}

// ---------------- HOLOGRAM: a point-cloud bust projected up from an emitter (About section)
// Built from media/me_holo.png: R = brightness, G = depth (Depth Anything V2), B = edges, A = mask.
export function makeHologram({ height = 2, color = 0x5ff6ff, step = 1 } = {}) {
  const group = new THREE.Group();
  const uniforms = {
    time: { value: 0 }, build: { value: 0 }, glitch: { value: 0 }, alpha: { value: 1 },
    ptr: { value: new THREE.Vector3(99, 99, 99) }, ptrAmt: { value: 0 }, col: { value: new THREE.Color(color) }, px: { value: 2 },
    height: { value: height },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute float aB, aE, aR; uniform float time, build, glitch, ptrAmt, px, height; uniform vec3 ptr;
      varying float vB, vE, vA, vScan;
      float h1(float n){ return fract(sin(n)*43758.5453); }
      void main(){
        vec3 p = position; float yN = p.y / height;
        // assemble bottom-up: each point flies up out of the emitter into place
        float k = clamp((build*1.3 - yN - aR*0.2) / 0.22, 0., 1.); k = k*k*(3.-2.*k);
        vec3 start = vec3((aR-.5)*0.7, -0.05, (h1(aR*91.)-.5)*0.7);
        p = mix(start, p, k);
        // horizontal slice glitch
        float band = floor(yN*26. + floor(time*8.));
        float g = step(0.95 - glitch*0.6, h1(band*12.9898));
        p.x += g * (h1(band*78.233)-.5) * 0.14 * (0.35+glitch);
        // the pointer pushes points away
        vec2 d = p.xy - ptr.xy; float dl = length(d);
        float push = ptrAmt * smoothstep(0.42, 0., dl);
        p.xy += normalize(d + 1e-4) * push * 0.22; p.z += push * 0.18;
        p += (vec3(h1(aR*13.), h1(aR*17.), h1(aR*23.)) - .5) * 0.006 * sin(time*3. + aR*40.);
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = px * (0.55 + aB*0.5 + aE*0.35) * (5.4 / -mv.z);
        vScan = smoothstep(0.035, 0., abs(yN - fract(time*0.32)));
        vB = aB; vE = aE; vA = k;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 col; uniform float time, alpha; varying float vB, vE, vA, vScan;
      void main(){
        vec2 c = gl_PointCoord - .5; float r = dot(c, c); if (r > .25) discard;
        float soft = smoothstep(.25, .02, r);
        float flick = .92 + .08*sin(time*47.) ;
        float lum = pow(vB, 1.7);
        vec3 c1 = col*(0.05 + lum*0.85) + vec3(.75,1.,1.)*(lum*lum*0.35 + vE*0.35 + vScan*0.8);
        gl_FragColor = vec4(c1 * soft * flick * vA * alpha * 0.8, 1.);
      }`,
  });
  const points = new THREE.Points(new THREE.BufferGeometry(), mat);
  points.frustumCulled = false;
  group.add(points);

  // emitter: glowing disc with tick rings, and a soft cone of light up to the bust
  const ec = document.createElement('canvas'); ec.width = ec.height = 512;
  const x = ec.getContext('2d'); x.translate(256, 256); x.strokeStyle = '#8ff8ff';
  [[250, 3], [214, 1.5], [150, 2], [96, 1]].forEach(([r, w]) => { x.lineWidth = w; x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke(); });
  for (let i = 0; i < 120; i++) { const a = i / 120 * Math.PI * 2, l = i % 10 ? 10 : 24; x.lineWidth = i % 10 ? 1.5 : 3; x.beginPath(); x.moveTo(Math.cos(a) * 230, Math.sin(a) * 230); x.lineTo(Math.cos(a) * (230 - l), Math.sin(a) * (230 - l)); x.stroke(); }
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 150); g.addColorStop(0, 'rgba(140,250,255,.55)'); g.addColorStop(1, 'rgba(140,250,255,0)'); x.fillStyle = g; x.fillRect(-256, -256, 512, 512);
  const discTex = new THREE.CanvasTexture(ec); discTex.colorSpace = THREE.SRGBColorSpace;
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7), new THREE.MeshBasicMaterial({ map: discTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color }));
  disc.rotation.x = -Math.PI / 2; disc.position.y = -0.04; group.add(disc);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.09, 48), new THREE.MeshStandardMaterial({ color: 0x0d1418, metalness: 0.8, roughness: 0.35 }));
  base.position.y = -0.1; group.add(base);
  const coneU = { time: { value: 0 }, col: { value: new THREE.Color(color) }, alpha: { value: 1 } };
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 0.5, height * 1.05, 48, 1, true), new THREE.ShaderMaterial({
    uniforms: coneU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; varying vec3 vN, vV; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
    fragmentShader: 'uniform vec3 col; uniform float time, alpha; varying vec2 vUv; varying vec3 vN, vV; void main(){ float f=1.-abs(dot(vN,vV)); float a=pow(1.-vUv.y,1.6)*.13*(.4+f) * (.85+.15*sin(vUv.x*60.+time*2.)); gl_FragColor=vec4(col*a*alpha,1.); }',
  }));
  cone.position.y = height * 0.5; group.add(cone);
  // two thin orbit rings around the head
  const rings = [0, 1].map((i) => {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.95 + i * 0.14, 0.0035, 6, 120), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
    r.position.y = height * (0.16 + i * 0.07); r.rotation.x = Math.PI / 2 + (i ? -0.25 : 0.2); group.add(r); return r;
  });

  function build(img) {
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const cx2 = c.getContext('2d'); cx2.drawImage(img, 0, 0);
    const { data } = cx2.getImageData(0, 0, c.width, c.height), Wd = c.width, Hd = c.height, s = height / Hd;
    const pos = [], aB = [], aE = [], aR = [];
    for (let y = 0; y < Hd; y += step) {
      let l = -1, r = -1;
      for (let xx = 0; xx < Wd; xx++) if (data[(y * Wd + xx) * 4 + 3] > 128) { if (l < 0) l = xx; r = xx; }
      if (l < 0) continue;
      const mid = (l + r) / 2, hw = Math.max(1, (r - l) / 2);
      for (let xx = l; xx <= r; xx += step) {
        const i = (y * Wd + xx) * 4; if (data[i + 3] < 128) continue;
        // R = brightness, G = depth from a depth model (1 = nearest), B = edges
        const b = data[i] / 255, dep = data[i + 1] / 255, e = data[i + 2] / 255, u = (xx - mid) / hw;
        const roll = Math.sqrt(Math.max(0, 1 - u * u));          // silhouette rolls away at the sides
        const z = (dep - 0.45) * height * 0.2 + roll * hw * 0.22 * s;
        pos.push((xx - Wd / 2) * s, (Hd - y) * s, z); aB.push(b); aE.push(e); aR.push(Math.random());
      }
    }
    const geo = points.geometry;
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aB', new THREE.Float32BufferAttribute(aB, 1));
    geo.setAttribute('aE', new THREE.Float32BufferAttribute(aE, 1));
    geo.setAttribute('aR', new THREE.Float32BufferAttribute(aR, 1));
    return pos.length / 3;
  }
  function update(dt, t) {
    uniforms.time.value = t; coneU.time.value = t;
    uniforms.glitch.value = Math.max(0, uniforms.glitch.value - dt * 1.5);
    rings[0].rotation.z = t * 0.5; rings[1].rotation.z = -t * 0.35;
    disc.rotation.z = t * 0.15;
  }
  function setAlpha(a) { uniforms.alpha.value = a; coneU.alpha.value = a; disc.material.opacity = a; rings.forEach((r) => (r.material.opacity = 0.45 * a)); }
  return { group, points, uniforms, build, update, setAlpha };
}
