// Prashant Sawale portfolio — one WebGL canvas, every section seen through CRT glass.
// Pipeline: section 3D scene -> rtScene; 2D UI canvas drawn per frame; compose (scene + UI + phosphor
// afterglow from last frame) -> ping-pong RT; CRT pass (curve, rounded glass, fringe, scanlines) -> screen.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as O from './objects.js';
import { PROJECTS } from './data.js';
import { SFX, unlock, isMuted, setMuted, level as audioLevel } from './audio.js';

const CYAN = '#a6ebff', GREEN = '#6dff9c', DIM = 'rgba(166,235,255,.78)';
await Promise.race([document.fonts.load('40px VT'), new Promise((r) => setTimeout(r, 1500))]);
const MONO = 'VT, "Cascadia Mono", Consolas, monospace';   // VT323: DEC VT320 terminal face
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
// phones / touch devices get a portrait layout and lighter effects
const MOBILE = matchMedia('(pointer: coarse)').matches || innerWidth < 760;
let PORTRAIT = false, menuOpen = false;
const CURVE = 0.16;
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, t) => a + (b - a) * t;

// ------------------------------------------------------------------ renderer
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(1);
const rtScene = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: MOBILE ? 0 : 4 });
let rtA = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType });
let rtB = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType });
const ui = document.createElement('canvas');
const ctx = ui.getContext('2d');
function makeUITex() { const t = new THREE.CanvasTexture(ui); t.colorSpace = THREE.NoColorSpace; t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; return t; }
let uiTex = makeUITex();
let W = 2, H = 2, S = 1, PIX = 1, CSSPX = 1; // CSSPX = UI pixels per CSS pixel

const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const composeMat = new THREE.ShaderMaterial({
  depthTest: false, depthWrite: false,
  uniforms: { tScene: { value: null }, tUI: { value: uiTex }, tPrev: { value: null }, decay: { value: 0.5 }, flash: { value: 0 },
    tVid: { value: null }, tBA: { value: null }, baSplit: { value: -1 }, vRect: { value: new THREE.Vector4() }, vAmt: { value: 0 }, lRect: { value: new THREE.Vector4() }, lC: { value: new THREE.Vector2(.5, .5) }, lZ: { value: 3 }, lAmt: { value: 0 } },
  vertexShader: VS,
  fragmentShader: /* glsl */`
    uniform sampler2D tScene, tUI, tPrev, tVid, tBA; uniform float decay, flash, vAmt, lZ, lAmt, baSplit; uniform vec4 vRect, lRect; uniform vec2 lC; varying vec2 vUv;
    vec3 vid(vec2 q){ return pow(texture2D(tVid,q).rgb,vec3(1./2.2)); }
    vec3 vid2(vec2 q){ return pow(texture2D(tBA,q).rgb,vec3(1./2.2)); }
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
    void main(){
      vec3 s=pow(aces(texture2D(tScene,vUv).rgb*1.05),vec3(1./2.2));
      vec4 u=texture2D(tUI,vUv);
      // project player / channel / before-after frame, drawn here at full resolution, UNDER the 2D layer
      vec2 vs=vRect.zw-vRect.xy, q=(vUv-vRect.xy)/vs;
      if(vAmt>0.&&q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.){
        vec3 v=vid(q);
        if(baSplit>=0.&&q.x<baSplit) v=vid2(q);          // left of the scan line: the raw frame
        s=mix(s,v,vAmt);
      }
      vec2 ls=lRect.zw-lRect.xy, q2=(vUv-lRect.xy)/ls;
      if(lAmt>0.&&q2.x>0.&&q2.x<1.&&q2.y>0.&&q2.y<1.){
        vec2 src=lC+(q2-.5)*ls/vs/lZ;
        vec3 z=vid(clamp(src,0.,1.));
        vec2 g=abs(fract(q2*vec2(8.,6.))-.5);
        z+=vec3(1.,.6,.25)*.12*step(.48,max(g.x,g.y));
        s=mix(s,z*vec3(1.05,.98,.9),lAmt);
      }
      vec3 c=mix(s,u.rgb,u.a);
      c+=flash;
      vec3 p=texture2D(tPrev,vUv).rgb;
      c=max(c,p*decay);                       // phosphor afterglow
      gl_FragColor=vec4(c,1.);
    }`,
});
const crtMat = new THREE.ShaderMaterial({
  depthTest: false, depthWrite: false,
  uniforms: { dg: { value: 0 }, tDiffuse: { value: null }, tUI: { value: uiTex }, res: { value: new THREE.Vector2() }, dev: { value: new THREE.Vector2(1, 1) }, pix: { value: 1 }, time: { value: 0 }, chroma: { value: 1.5 }, power: { value: 1 } },
  vertexShader: VS,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse, tUI; uniform vec2 res, dev; uniform float time, chroma, power, pix, dg; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
    float rbox(vec2 p, vec2 b, float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
    vec3 tap(vec2 uv, vec2 off){ return vec3(texture2D(tDiffuse,uv+off).r, texture2D(tDiffuse,uv).g, texture2D(tDiffuse,uv-off).b); }
    void main(){
      vec2 cc0=vUv-.5; float d=dot(cc0,cc0);
      vec2 uv=vUv+cc0*d*${CURVE.toFixed(3)};
      // DEGAUSS: the coil shakes the beam, colours swirl, then it all settles
      uv+=dg*vec2(sin(uv.y*22.+time*35.)*.014+sin(uv.y*7.-time*9.)*.01, cos(uv.x*17.+time*29.)*.008);
      // rare horizontal tracking wobble, like a real tube losing sync for a moment
      float roll=fract(time*.07);
      float tear=smoothstep(.012,0.,abs(uv.y-roll))*step(.82,fract(sin(floor(time*.07)*91.7)*437.));
      uv.x+=tear*.006*sin(uv.y*300.+time*40.);
      vec2 cc=uv-.5;
      float edge=rbox(cc*res, .5*res-vec2(4.), min(res.x,res.y)*.035);
      float mask=1.-smoothstep(-1.5,1.5,edge);
      // text mask: where the 2D layer has text (grown by one interface pixel), the tube effects back off
      vec2 tp=vec2(pix)/res;
      float tx=max(max(texture2D(tUI,uv).a,texture2D(tUI,uv+vec2(tp.x,0.)).a),max(texture2D(tUI,uv-vec2(0.,tp.y)).a,texture2D(tUI,uv+vec2(0.,tp.y)).a));
      tx=smoothstep(.1,.5,tx);
      vec2 off=cc*chroma*(1.+length(cc)*2.)/res.x*2.*(1.-tx*.85);
      vec3 c=tap(uv,off);
      // glow only AROUND bright things; the letters themselves stay razor sharp
      vec3 b1=vec3(0.), b2=vec3(0.);
      for(int i=0;i<10;i++){ float a=float(i)*.628+.3; vec2 dir=vec2(cos(a),sin(a));
        b1+=texture2D(tDiffuse,uv+dir*(2.*pix)/res).rgb; b2+=texture2D(tDiffuse,uv+dir*(7.*pix)/res).rgb; }
      c+=max(b1/10.-.45,0.)*.45+max(b2/10.-.4,0.)*.3;
      // hard scanlines: one dark gap under every interface pixel row, in real screen pixels
      float lum=clamp(dot(c,vec3(.3,.59,.11)),0.,1.);
      float period=max(pix,2.);
      float row=mod(gl_FragCoord.y,period);
      float gap=step(period-max(1.,floor(period*.4)),row);
      c*=mix(mix(1.12,1.04,tx),mix(mix(.42,.7,lum),.9,tx),gap);
      // RGB phosphor stripes
      float px=mod(gl_FragCoord.x,3.);
      vec3 grille=px<1.?vec3(1.,.78,.78):px<2.?vec3(.78,1.,.78):vec3(.78,.78,1.);
      c*=mix(grille*1.12,vec3(1.04),tx*.75);
      // rolling refresh bar and mains flicker
      c*=1.+.04*smoothstep(.08,0.,abs(fract(uv.y*.5-time*.12)-.5))+.01*sin(time*120.);
      c+=tear*.06;
      c+=dg*.38*(.5+.5*cos(6.2832*(length(cc)*2.6-time*1.6+vec3(0.,.33,.67))));
      // glass: vignette, inner bezel shadow, soft reflection top-left
      c*=1.-dot(cc,cc)*.75*(1.-tx*.7);
      c*=smoothstep(-34.,-6.,edge)*.35+.65;
      c+=vec3(.55,.75,.9)*.04*smoothstep(.55,0.,length(cc-vec2(-.28,.3)))*smoothstep(.0,.3,length(cc-vec2(-.24,.27)));
      c+=(hash(floor(gl_FragCoord.xy/pix)+fract(time)*91.)-.5)*.03;
      float h=max(power,.003);
      float band=1.-smoothstep(h*.5,h*.5+.004,abs(uv.y-.5));
      float w=clamp(power*4.,.01,1.); band*=1.-smoothstep(w*.5,w*.5+.004,abs(uv.x-.5));
      c=c*band+vec3(.7,1.,.95)*band*(1.-power)*1.6;
      gl_FragColor=vec4(c*mask,1.);
    }`,
});
const quadScene = new THREE.Scene();
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), composeMat);
quad.frustumCulled = false; quadScene.add(quad);
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

function barrel(u, v) { const cx = u - 0.5, cy = v - 0.5, d = cx * cx + cy * cy; return [u + cx * d * CURVE, v + cy * d * CURVE]; }

// ------------------------------------------------------------------ assets
let loaded = 0, total = 0;
const tick = () => { loaded++; };
const vids = {};
function video(id, src, lazy) {
  if (!lazy) total++;
  const v = document.createElement('video');
  Object.assign(v, { src, muted: true, loop: true, playsInline: true, preload: lazy ? 'metadata' : 'auto', crossOrigin: 'anonymous' });
  v.setAttribute('playsinline', ''); v.setAttribute('muted', '');
  if (!lazy) v.addEventListener('loadeddata', tick, { once: true });
  const tex = new THREE.VideoTexture(v); tex.colorSpace = THREE.SRGBColorSpace;
  vids[id] = { v, tex, frame: false };
  const mark = () => { vids[id].frame = true; };
  if ('requestVideoFrameCallback' in v) v.requestVideoFrameCallback(mark); else v.addEventListener('playing', mark, { once: true });
  return vids[id];
}
// ---------------- "View original": plain HTML player over the canvas, so the footage shows clean
let origOpen = false;
const orig = (() => {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;inset:0;z-index:50;background:#000;display:none;flex-direction:column;align-items:center;justify-content:center;font:400 20px/1.2 VT,monospace;color:#cfe8f2';
  const bar = document.createElement('div');
  bar.style.cssText = 'position:absolute;top:0;left:0;right:0;display:flex;justify-content:space-between;align-items:center;padding:14px 18px;gap:12px;background:linear-gradient(#000c,#0000)';
  const title = document.createElement('div'); title.style.cssText = 'letter-spacing:.08em;text-transform:uppercase;opacity:.85;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
  const back = document.createElement('button'); back.textContent = '✕  BACK TO CRT';
  back.style.cssText = 'font:400 20px VT,monospace;letter-spacing:.08em;color:#ffb347;background:#000a;border:2px solid #ffb347;padding:10px 16px;cursor:pointer;min-height:44px';
  const vid = document.createElement('video'); vid.controls = true; vid.playsInline = true; vid.loop = true; vid.setAttribute('playsinline', '');
  vid.style.cssText = 'max-width:100vw;max-height:calc(100vh - 80px);margin-top:40px;background:#000;outline:none';
  bar.append(title, back); wrap.append(bar, vid); document.body.append(wrap);
  back.onclick = () => closeOriginal();
  return { wrap, title, vid };
})();
function openOriginal(p, src) {
  orig.title.textContent = p.title + '  ·  original';
  orig.vid.src = src.currentSrc || src.src; orig.vid.currentTime = src.currentTime || 0; orig.vid.muted = false;
  orig.wrap.style.display = 'flex'; origOpen = true; src.pause(); SFX.duck(true);
  orig.vid.play().catch(() => { orig.vid.muted = true; orig.vid.play().catch(() => {}); });
}
function closeOriginal() { orig.vid.pause(); orig.vid.removeAttribute('src'); orig.vid.load(); orig.wrap.style.display = 'none'; origOpen = false; SFX.duck(false); }
const texLoader = new THREE.TextureLoader();
function image(src) { total++; const t = texLoader.load(src, tick, undefined, tick); t.colorSpace = THREE.SRGBColorSpace; return t; }
const heroVid = video('hero', 'media/hero_reel.mp4');
PROJECTS.forEach((p) => { video(p.id, `media/${p.id}.mp4`, true); p.poster = image(`media/${p.id}.jpg`); p.aspect = p.portrait ? 9 / 16 : 16 / 9; });
const meImg = new Image(); total++; meImg.onload = tick; meImg.src = 'media/me_holo.png';
total++; Promise.all([document.fonts.load('40px VT')]).then(() => { tick(); dotCache.clear(); }, tick);
function playAll(list) { list.forEach((v) => v.paused && v.play().catch(() => {})); }

document.getElementById('a11y-work').innerHTML = PROJECTS.map((p) => `<li>${p.title} — ${p.cat}. ${p.brief}</li>`).join('');

// ------------------------------------------------------------------ UI helpers
let regions = [];
const SERIF = 'Georgia, "Times New Roman", serif';
function font(px, kind = 'mono', weight = 700) {
  // one terminal face for everything; VT323 draws small for its size, so each role gets a boost
  const boost = kind === 'bs' ? 1.12 : kind === 'serif' ? 1.2 : px <= 18 ? 1.5 : 1.3;
  const z = Math.max(Math.round(px * S * boost), 14);
  ctx.font = `400 ${z}px ${MONO}`;
}
// down-pointing hand, drawn as hard pixels
const HAND = ['....##......', '...#..#.....', '...#..#.....', '...#..#####.', '...#..#.#..#', '.###..#.#..#', '#..#.......#', '#..........#', '#..........#', '.#........#.', '..#......#..', '..########..'].reverse();
function drawHand(x, y, c, color) {
  ctx.fillStyle = color;
  HAND.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '#') ctx.fillRect(Math.round(x + i * c), Math.round(y + j * c), c, c); }));
}
// Big display titles are drawn as dot-matrix phosphor dots, like the CRT*DISPLAY reference.
// Each string is rasterised once into dots and cached; drawing is then a single drawImage.
const dotCache = new Map();
function dotText(t, size, kind, weight, color) {
  const key = t + '|' + size + '|' + weight + '|' + color + '|' + S.toFixed(3);
  let e = dotCache.get(key); if (e) return e;
  if (dotCache.size > 120) dotCache.clear();
  const px = size * S, pad = Math.ceil(px * 0.3);
  const src = document.createElement('canvas'), sc = src.getContext('2d');
  sc.font = kind === 'bs' ? `400 ${Math.round(px * 1.12)}px ${MONO}` : `${weight} ${px}px ${MONO}`;
  const w = Math.ceil(sc.measureText(t).width) + pad * 2, h = Math.ceil(px * 1.1) + pad * 2;
  src.width = w; src.height = h;
  sc.font = kind === 'bs' ? `400 ${Math.round(px * 1.12)}px ${MONO}` : `${weight} ${px}px ${MONO}`;
  sc.fillStyle = '#fff'; sc.textBaseline = 'alphabetic'; sc.fillText(t, pad, pad + px * 0.88);
  const data = sc.getImageData(0, 0, w, h).data;
  const out = document.createElement('canvas'); out.width = w; out.height = h; const oc = out.getContext('2d');
  const cell = Math.max(2, Math.round(px / 13));
  oc.fillStyle = color;
  for (let cy = 0; cy < h; cy += cell) for (let cx = 0; cx < w; cx += cell) {
    let sum = 0, n = 0;
    for (let yy = 0; yy < cell; yy += 2) for (let xx = 0; xx < cell; xx += 2) {
      const X = Math.min(w - 1, Math.floor(cx + xx)), Y = Math.min(h - 1, Math.floor(cy + yy)); sum += data[(Y * w + X) * 4 + 3]; n++;
    }
    const cov = sum / n / 255; if (cov < 0.12) continue;
    if (cov < 0.28) continue; const g = cell > 3 ? 1 : 0; oc.fillRect(cx, cy, cell - g, cell - g);
  }
  e = { c: out, w, h, pad, asc: px * 0.88, tw: w - pad * 2 };
  dotCache.set(key, e); return e;
}
function text(t, x, y, { size = 26, kind = 'mono', color = CYAN, align = 'left', glow = 14, alpha = 1, weight = 700, base = 'alphabetic', dots = false, halo = 0, fit = 0 } = {}) {
  if (fit) { font(size, kind, weight); const w0 = ctx.measureText(t).width; if (w0 > fit) size *= fit / w0; }
  if (dots && base === 'alphabetic') {
    const e = dotText(t, size, kind, weight, color);
    const ox = align === 'center' ? e.tw / 2 : align === 'right' ? e.tw : 0;
    ctx.save(); ctx.globalAlpha *= alpha; ctx.imageSmoothingEnabled = false;
    // phosphor halo underneath, sharp dots on top
    ctx.save(); ctx.globalAlpha *= 0.55; ctx.shadowColor = color; ctx.shadowBlur = Math.max(4, glow * S * 0.6); ctx.drawImage(e.c, Math.round(x - ox - e.pad), Math.round(y - e.asc - e.pad)); ctx.restore();
    ctx.drawImage(e.c, Math.round(x - ox - e.pad), Math.round(y - e.asc - e.pad));
    ctx.restore(); return e.tw;
  }
  ctx.save(); ctx.globalAlpha *= alpha; font(size, kind, weight); ctx.textAlign = align; ctx.textBaseline = base;
  ctx.fillStyle = color;
  if (halo) { ctx.save(); ctx.globalAlpha *= 0.7; ctx.shadowColor = '#7fd6ff'; ctx.shadowBlur = halo * S; ctx.fillText(t, Math.round(x), Math.round(y)); ctx.restore(); }
  ctx.fillText(t, Math.round(x), Math.round(y)); ctx.restore();
  font(size, kind, weight); return ctx.measureText(t).width;
}
function wrap(t, x, y, maxW, lh, opts) {
  font(opts.size || 26, opts.kind, opts.weight); const words = t.split(' '); let line = '', yy = y;
  for (const w of words) { const test = line ? line + ' ' + w : w; if (ctx.measureText(test).width > maxW && line) { text(line, x, yy, opts); line = w; yy += lh; } else line = test; }
  if (line) text(line, x, yy, opts); return yy + lh;
}
function region(x, y, w, h, onClick, label = '') { regions.push({ x, y, w, h, onClick, label }); }
function hoverIn(x, y, w, h) { return pointer.px > x && pointer.px < x + w && pointer.py > y && pointer.py < y + h; }
function link(label, x, y, onClick, opts = {}) {
  const size = opts.size || 22; font(size, opts.kind, opts.weight || 700);
  const w = ctx.measureText(label).width, h = size * S * 1.3, x0 = opts.align === 'center' ? x - w / 2 : opts.align === 'right' ? x - w : x;
  const padX = MOBILE ? Math.max(8, 16 * CSSPX) : 8, hitH = MOBILE ? Math.max(h + 10, 48 * CSSPX) : h + 10;
  const hy = y - h / 2 + 5 - hitH / 2, hov = hoverIn(x0 - padX, hy, w + 2 * padX, hitH);
  text(label, x, y, { ...opts, color: hov ? '#ffffff' : opts.color || CYAN, glow: hov ? 26 : 14 });
  if (hov) { ctx.save(); ctx.fillStyle = opts.color || CYAN; ctx.globalAlpha = 0.8; ctx.fillRect(x0, y + 6 * S, w, 2 * S); ctx.restore(); }
  region(x0 - padX, hy, w + 2 * padX, hitH, onClick, label); return w;
}
function box(x, y, w, h, { color = CYAN, lw = 2, dash = null, alpha = 1 } = {}) {
  ctx.save(); ctx.globalAlpha *= alpha; ctx.strokeStyle = color; ctx.lineWidth = lw * S; ctx.shadowBlur = 0;
  if (dash) ctx.setLineDash(dash.map((d) => d * S)); ctx.strokeRect(x, y, w, h); ctx.restore();
}

// ------------------------------------------------------------------ input state
const pointer = { u: 0.5, v: 0.5, px: 0, py: 0, ndc: new THREE.Vector2(), down: false, sx: 0, sy: 0, moved: 0, lx: 0, ly: 0 };
const raycaster = new THREE.Raycaster();
function pick(camera, objs) { raycaster.setFromCamera(pointer.ndc, camera); return raycaster.intersectObjects(objs, true)[0]; }
let wantPointer = false;

// ------------------------------------------------------------------ sections
const sections = {};
const order = ['hero', 'work', 'tv', 'process', 'about', 'interlude', 'trick', 'contact', 'void'];
const navNames = { work: 'WORK', about: 'ABOUT', contact: 'CONTACT' };
let cur = 'boot', trans = null, swap = null, time = 0, flashV = 0, degaussV = 0;

function go(to, opts = {}) {
  if (trans || swap || to === cur || !sections[to]) return;
  trans = { from: cur, to, t: 0, dur: opts.dur || (REDUCED ? 0.5 : 1.25), dir: order.indexOf(to) >= order.indexOf(cur) ? 1 : -1 };
  sections[to].enter?.(trans);
  SFX.thunk();
  if (!REDUCED) { transRain.burst(); transRain2.burst(); }
}
function step(dir) { const i = order.indexOf(cur); if (i < 0) return; const j = i + dir; if (j >= 0 && j < order.length) go(order[j]); }

function persp(fov = 45) { const c = new THREE.PerspectiveCamera(fov, W / H, 0.05, 200); return c; }

// ---------------- BOOT: our own PRASH-OS start-up, green terminal
// ---------------- digital rain (used by the loader and by section transitions)
const AMBER = '#ffb347';
const GLYPHS = 'ｦｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789Z:.=*+-<>¦';
const rg = () => GLYPHS[(Math.random() * GLYPHS.length) | 0];
function makeRain(cell = 15) {
  let cols = 0, rows = 0, cw = 0, grid = [], drops = [], key = '';
  function setup() {
    cw = Math.max(8, Math.round(cell * S)); cols = Math.ceil(W / cw); rows = Math.ceil(H / cw) + 1; key = W + 'x' + H;
    grid = Array.from({ length: cols }, () => Array.from({ length: rows }, rg));
    drops = Array.from({ length: cols }, () => ({ y: -Math.random() * rows * 1.5, v: 9 + Math.random() * 22, len: 8 + ((Math.random() * 22) | 0) }));
  }
  return {
    // fill the screen at once: heads already spread down the screen, long tails (used for section changes)
    burst() { if (!cols || key !== W + 'x' + H) setup(); drops.forEach((d) => { d.y = Math.random() * rows * 0.9 - rows * 0.15; d.v = 16 + Math.random() * 26; d.len = 14 + ((Math.random() * 30) | 0); }); },
    get cw() { return cw; }, get cols() { return cols; }, get rows() { return rows; }, drops,
    heads() { return drops; },
    update(dt) {
      if (key !== W + 'x' + H) setup();
      drops.forEach((d, c) => { d.y += d.v * dt; if (d.y - d.len > rows) { d.y = -Math.random() * 10; d.v = 9 + Math.random() * 22; d.len = 8 + ((Math.random() * 22) | 0); } });
      for (let i = 0; i < cols * 0.6; i++) grid[(Math.random() * cols) | 0][(Math.random() * rows) | 0] = rg();
    },
    // colorOf(c) -> [r,g,b] 0-255 for column c; without it the rain is the classic green
    draw(alpha = 1, skip = null, colorOf = null) {
      if (!cols) return;
      ctx.save(); ctx.font = `700 ${cw}px ${MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let c = 0; c < cols; c++) {
        const d = drops[c], hy = Math.floor(d.y);
        for (let k = 0; k < d.len; k++) {
          const r = hy - k; if (r < 0 || r >= rows) continue;
          if (skip && skip(c, r)) continue;
          const f = 1 - k / d.len;
          ctx.globalAlpha = alpha * (k === 0 ? 1 : f * 0.85);
          if (colorOf) { const [cr, cg, cb] = colorOf(c), m = k === 0 ? 0.75 : k < 3 ? 0.35 : 0, dk = f > 0.5 ? 1 : 0.55;
            ctx.fillStyle = `rgb(${(cr + (255 - cr) * m) * dk | 0},${(cg + (255 - cg) * m) * dk | 0},${(cb + (255 - cb) * m) * dk | 0})`; }
          else ctx.fillStyle = k === 0 ? '#eafff0' : k < 3 ? '#9dffb8' : f > 0.5 ? '#3dff7a' : '#1f9e47';
          ctx.fillText(grid[c][r], c * cw + cw / 2, r * cw);
        }
      }
      ctx.restore();
    },
  };
}
const transRain = makeRain(12), transRain2 = makeRain(17);   // two layers of different glyph size = dense rain
// each section's phosphor colour; the transition rain turns from one to the next, column by column
const TINT = { boot: [61, 255, 122], hero: [255, 154, 77], work: [63, 162, 255], tv: [255, 179, 71], process: [127, 214, 255], project: [127, 214, 255], about: [61, 255, 122], interlude: [61, 255, 122], trick: [110, 255, 170], contact: [61, 255, 122], void: [255, 90, 74] };
const colHash = (c) => { const x = Math.sin(c * 127.1) * 43758.5453; return x - Math.floor(x); };

// ---------------- BOOT: Matrix-style loader. Typed lines, then digital rain that
// locks into the name once everything has loaded, then the CRT switches channel.
sections.boot = {
  scene: new THREE.Scene(), camera: persp(), t: 0, shown: 0, rain: makeRain(), mask: null, lockT: -1, lock: null,
  buildMask() {
    const r = this.rain, F = 2, cols = r.cols * F, rows = r.rows * F;
    const c = document.createElement('canvas'); c.width = cols; c.height = rows; const x = c.getContext('2d');
    const words = W / H < 1.2 ? ['PRASHANT', 'SAWALE'] : ['PRASHANT SAWALE'];
    let fs = rows * (words.length > 1 ? 0.2 : 0.26);
    x.font = `${fs}px ${MONO}`; x.letterSpacing = Math.round(fs * 0.08) + 'px';
    const wmax = Math.max(...words.map((w) => x.measureText(w).width));
    if (wmax > cols * 0.86) { fs *= cols * 0.86 / wmax; x.font = `${fs}px ${MONO}`; x.letterSpacing = Math.round(fs * 0.08) + 'px'; }
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    words.forEach((w, i) => x.fillText(w, cols / 2, rows * 0.46 + (i - (words.length - 1) / 2) * fs * 0.95));
    const d = x.getImageData(0, 0, cols, rows).data;
    this.mask = Array.from({ length: cols }, (_, ci) => Array.from({ length: rows }, (_, ri) => d[(ri * cols + ci) * 4 + 3] > 120));
    this.lock = Array.from({ length: cols }, () => new Float32Array(rows).fill(-1));
    this.glyph = Array.from({ length: cols }, () => Array.from({ length: rows }, rg));
    this.maskKey = W + 'x' + H;
  },
  // intro runs faster than real time, and faster still for someone who has seen it before
  speed: (() => { try { return localStorage.getItem('ps_seen') ? 2.8 : 1.6; } catch (_) { return 1.6; } })(),
  skip() { if (this.t > 0.15 && !swap) startSwap('hero'); },
  enter() { if (this.t === 0) return; SFX.musicBack(); Object.assign(this, { t: 0, shown: 0, lockT: -1, mask: null, rain: makeRain(), speed: 2.8 }); },
  update(dt) {
    // typed lines run fast; once the rain starts forming the name, slow to near real time so it can be seen
    dt *= this.t < 1.6 ? this.speed : Math.min(this.speed, 1.05); this.t += dt;
    const real = total ? loaded / total : 0;
    this.shown = Math.min(Math.max(this.shown, Math.min(real, this.t / 2.6)), this.shown + dt * 0.8);
    if (this.t > 1.6) this.rain.update(dt * (this.lockT > 0 ? 0.7 : 1));
    if (this.rain.cols && (!this.mask || this.maskKey !== W + 'x' + H)) this.buildMask();
    // once loaded, rain heads that pass over the name freeze into it
    if (this.lockT < 0 && (this.shown >= 0.999 || this.t > 4.6) && this.t > 3.4) this.lockT = this.t;
    if (this.lockT > 0 && this.mask) {
      const r = this.rain;
      r.drops.forEach((d, c) => { const hy = Math.floor(d.y); for (let k = 0; k < 3; k++) { const y = hy - k; if (y < 0 || y >= r.rows) continue; for (let a = 0; a < 2; a++) for (let b2 = 0; b2 < 2; b2++) { const fc = c * 2 + a, fr = y * 2 + b2; if (this.mask[fc][fr] && this.lock[fc][fr] < 0) this.lock[fc][fr] = this.t; } } });
      // force-complete after a beat so it never stalls
      if (this.t - this.lockT > 1.6) this.mask.forEach((col, c) => col.forEach((m, y) => { if (m && this.lock[c][y] < 0 && Math.random() < dt * 6) this.lock[c][y] = this.t; }));
      if (this.t - this.lockT > 3.1 && !swap) { try { localStorage.setItem('ps_seen', '1'); } catch (_) {} startSwap('hero'); }
    }
  },
  drawUI() {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    const x = W * 0.08, y0 = H * 0.16;
    // phase 1: an incoming transmission is typed out
    const intro = ['> incoming transmission . . .', '> follow the white pixel.'];
    if (this.t < 2.2) {
      let chars = Math.floor(this.t * 26);
      intro.forEach((l, i) => { const s2 = l.slice(0, Math.max(0, chars)); chars -= l.length + 6; text(s2 + (chars < 0 && chars > -l.length - 6 && Math.floor(time * 3) % 2 ? '_' : ''), x, y0 + i * 44 * S, { size: 26, color: GREEN }); });
      return;
    }
    // phase 2: rain; phase 3: the name locks in
    const fadeOut = this.lockT > 0 ? clamp01(1 - (this.t - this.lockT - 1.2) / 1.2) : 1;
    const m = this.mask, lk = this.lock;
    this.rain.draw(clamp01((this.t - 2.2) / 0.4) * (0.25 + 0.75 * fadeOut), m && this.lockT > 0 ? (c, r) => m[c * 2][r * 2] || m[c * 2 + 1][r * 2 + 1] : null);
    if (m && this.lockT > 0) {
      const cw = this.rain.cw / 2;
      ctx.save(); ctx.font = `700 ${Math.max(6, Math.round(cw * 1.15))}px ${MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let c = 0; c < m.length; c++) for (let r = 0; r < m[c].length; r++) {
        const t0 = lk[c][r]; if (t0 < 0) continue;
        const age = this.t - t0;
        if (Math.random() < 0.02) this.glyph[c][r] = rg();
        ctx.fillStyle = age < 0.12 ? '#ffffff' : age < 0.5 ? '#c9ffd9' : '#6dff9c';
        ctx.globalAlpha = 1;
        ctx.fillText(this.glyph[c][r], c * cw + cw / 2, r * cw);
      }
      ctx.restore();
      const done = clamp01((this.t - this.lockT - 1.4) / 0.6);
      text('SAAS MOTION DESIGNER  ·  3D  ·  EXPLAINERS  ·  PRODUCT FILMS', W / 2, H * 0.72, { size: 20, align: 'center', color: AMBER, alpha: done, fit: W * 0.9 });
    }
    // loading readout, bottom-left
    const by = H - W * 0.05, n = 20, filled = Math.floor(this.shown * n);
    ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.75)'; ctx.fillRect(x - 12 * S, by - 34 * S, 560 * S, 52 * S); ctx.restore();
    if (this.t > 0.4 && !swap) text((MOBILE ? 'TAP' : 'CLICK OR PRESS ANY KEY') + ' TO SKIP  ▸▸', PORTRAIT ? W / 2 : W - x, PORTRAIT ? by - 80 * S : y0, { size: PORTRAIT ? 22 : 18, align: PORTRAIT ? 'center' : 'right', color: Math.floor(time * 2) % 2 ? AMBER : 'rgba(255,179,71,.55)' });
    text('> LOADING REEL  [' + '#'.repeat(filled) + '-'.repeat(n - filled) + ']  ' + String(Math.round(this.shown * 100)).padStart(3, ' ') + '%   ' + loaded + '/' + total + ' FILES', x, by, { size: 18, color: GREEN });
  },
};

function startSwap(to) { swap = { to, t: 0 }; }   // CRT power-off to a line, cut, power-on

// ---------------- HERO: 3D CRT monitor + keyboard you can type on
sections.hero = (() => {
  const scene = new THREE.Scene(); scene.environment = envTex; scene.environmentIntensity = 0.3;
  scene.fog = new THREE.FogExp2(0x0a0b12, 0.03);
  const camera = persp(40);
  scene.add(O.makeSky(0x010309, 0x4a2a1c), O.makeStars(400));
  const city = O.makeSkyline({ n: MOBILE ? 60 : 120 }); scene.add(city.group);
  const amber = new THREE.PointLight(0xff8a3d, 6, 9, 1.4); amber.position.set(3.2, 1.2, -0.6); scene.add(amber);
  const smokeAmber = O.makeSmoke(4, 0x9a6440); smokeAmber.group.position.set(2.5, 0.2, -2); scene.add(smokeAmber.group);
  const clouds = O.makeClouds(); scene.add(clouds.group);
  const dust = O.makeDust(MOBILE ? 90 : 220, 8); scene.add(dust.points);
  const smoke = O.makeSmoke(MOBILE ? 5 : 10); scene.add(smoke.group);
  const smokeFront = O.makeSmoke(3, 0x4d6283); smokeFront.group.position.set(0, -1.3, 4.2); smokeFront.group.scale.setScalar(0.6); scene.add(smokeFront.group);
  const rig = new THREE.Group(); scene.add(rig);
  const pc = O.makeConsole(); rig.add(pc.group); const mon = pc.mon, kb = pc.kb;
  // its shadow thrown onto the smoke behind it, lit from above-right
  const cast = O.makeBlobShadow(4.2, 3.6, 0.9); cast.rotation.x = 0; cast.position.set(-1.1, 0.5, -1.8); scene.add(cast);
  const top = new THREE.SpotLight(0xfff1dc, 16, 14, 0.5, 0.8); top.position.set(0.8, 4.2, 2.6); top.target = rig; scene.add(top);
  const key = new THREE.DirectionalLight(0xdfeeff, 0.8); key.position.set(-3, 4, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(0x3a9cff, 2.4); rim.position.set(3.5, 2, -4); scene.add(rim);
  const glow = new THREE.PointLight(0x7fe0ff, 4, 5, 1.6); glow.position.set(0, 0.4, 1.3); scene.add(glow);
  scene.add(new THREE.HemisphereLight(0x27405e, 0x000000, 0.5));
  mon.uniforms.map.value = heroVid.tex; mon.uniforms.hasMap.value = 1; mon.uniforms.texAspect.value = 4 / 3;

  const ov = document.createElement('canvas'); ov.width = 640; ov.height = 480; const oc = ov.getContext('2d');
  const ovTex = new THREE.CanvasTexture(ov); mon.uniforms.overlay.value = ovTex;
  let typed = '', lastType = -99, power = 1, powerT = 1, drag = null, dragRot = new THREE.Vector2(), rot = new THREE.Vector2();
  const base = new THREE.Vector3(0, 1.15, 5.5), look = new THREE.Vector3(0, 0.98, 0);
  const screenW = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tmp3 = new THREE.Vector3();

  function drawOverlay() {
    oc.clearRect(0, 0, 640, 480);
    oc.fillStyle = '#7dffae'; oc.shadowColor = '#3f6'; oc.shadowBlur = 12; oc.font = `bold 34px ${MONO}`;
    const lines = ('C:\\> ' + typed + (Math.floor(time * 2) % 2 ? '_' : ' ')).split('\n');
    const out = []; lines.forEach((l) => { while (l.length > 26) { out.push(l.slice(0, 26)); l = l.slice(26); } out.push(l); });
    out.slice(-9).forEach((l, i) => oc.fillText(l, 40, 70 + i * 44));
    ovTex.needsUpdate = true;
  }

  return {
    scene, camera, from: 'boot',
    enter(tr) { this.from = tr ? tr.from : 'boot'; this.t0 = time; },
    update(dt, { tin, tout }) {
      clouds.update(time); kb.update(dt); dust.update(dt, time); smoke.update(time); smokeFront.update(time + 40); smokeAmber.update(time + 80); city.update(dt, time); amber.intensity = 6 + Math.sin(time * 1.7) * 0.8 + (Math.random() < 0.01 ? -4 : 0);
      mon.uniforms.time.value = time;
      power = lerp(power, powerT, 1 - Math.exp(-dt * 6)); mon.uniforms.power.value = power;
      mon.ledMat.color.setHex(powerT > 0.5 ? 0x3dff7a : 0x1a2a1e);
      const typing = time - lastType < 5 && typed.length > 0;
      mon.uniforms.overlayAmt.value = lerp(mon.uniforms.overlayAmt.value, typing ? 1 : 0, 1 - Math.exp(-dt * 5));
      if (mon.uniforms.overlayAmt.value > 0.01) drawOverlay();
      // drag rotation springs back; mouse gives gentle parallax
      if (!drag) dragRot.multiplyScalar(Math.exp(-dt * 2.5));
      const tx = dragRot.x + pointer.ndc.x * 0.22, ty = dragRot.y - pointer.ndc.y * 0.06;
      rot.x = lerp(rot.x, tx, 1 - Math.exp(-dt * 6)); rot.y = lerp(rot.y, ty, 1 - Math.exp(-dt * 6));
      rig.rotation.set(rot.y, rot.x, 0); rig.position.y = -0.12 + Math.sin(time * 0.8) * 0.035;
      // camera: crane in from boot, or dive in/out of the screen
      mon.screen.getWorldPosition(screenW);
      const dive = tmp.copy(screenW).add(new THREE.Vector3(0, 0, 0.62));
      let k = tout > 0 ? ease(tout) : this.from === 'boot' ? 0 : 1 - ease(tin);
      const b2 = PORTRAIT ? tmp2.set(0, 1.6, 10.5) : base;
      camera.position.lerpVectors(b2, dive, k);
      if (this.from === 'boot' && tin < 1) camera.position.add(new THREE.Vector3(0, 1.2, 3).multiplyScalar(1 - ease(tin)));
      const lk = new THREE.Vector3().lerpVectors(PORTRAIT ? tmp3.set(0, 1.45, 0) : look, screenW, k);
      camera.lookAt(lk); camera.fov = lerp(40, 46, k); camera.updateProjectionMatrix();
      mon.uniforms.bright.value = lerp(1.0, 0.85, k);
      heroVid.v.paused && playAll([heroVid.v]);
      const h = pick(camera, [mon.powerBtn, mon.screen]);
      wantPointer = wantPointer || !!h || !!drag;
      this.hoverScreen = h && h.object === mon.screen;
    },
    drawUI(a) {
      ctx.save(); ctx.globalAlpha = a;
      // three-line headline that settles in line by line
      const it = time - (this.t0 || 0);
      const lines = ['A Motion Designer,', 'Broadcasting Stories', 'from the Future'];
      const size = PORTRAIT ? 70 : W / H < 1.35 ? 64 : 80, lh = size * 1.02 * S;
      const y0 = H * (PORTRAIT ? 0.13 : 0.115) + size * 0.62 * S;
      lines.forEach((l, i) => {
        const k = ease(clamp01((it - 0.15 - i * 0.14) / 0.7));
        text(l, W / 2, y0 + i * lh + (1 - k) * 26 * S, { size, kind: 'serif', weight: 400, align: 'center', color: '#f2fbff', halo: 24, alpha: k, fit: W * 0.9 });
      });
      // role line in HUD amber, under the serif headline
      const kR = ease(clamp01((it - 0.6) / 0.6));
      text('[ SAAS MOTION DESIGNER ]', W / 2, y0 + 2 * lh + 50 * S, { size: 20, align: 'center', color: AMBER, alpha: kR, fit: W * 0.9 });
      // "scroll to inspect" with three pixel hands that light up one after another
      const sy = y0 + 2 * lh + 100 * S, k4 = ease(clamp01((it - 0.75) / 0.6));
      ctx.save(); ctx.globalAlpha *= k4;
      const label = MOBILE ? 'Swipe to Inspect My Work' : 'Scroll to Inspect My Work';
      font(22, 'serif', 400); const lw = ctx.measureText(label).width;
      const cell = Math.max(2, Math.round(2.6 * S)), hw = 12 * cell, gap = 20 * S;
      const total = PORTRAIT ? lw : lw + 30 * S + 3 * hw + 2 * gap, sx = W / 2 - total / 2;
      text(label, sx, sy, { size: 22, kind: 'serif', weight: 400, color: '#e8f4ff', halo: 8 });
      const shown = Math.floor(time * 2.2) % 5;
      for (let i = 0; i < 3; i++) {
        if (i >= shown) continue;
        const hx = PORTRAIT ? W / 2 - (3 * hw + 2 * gap) / 2 + i * (hw + gap) : sx + lw + 30 * S + i * (hw + gap);
        const hy = (PORTRAIT ? sy + 22 * S : sy - 24 * S) + Math.round(Math.sin(time * 6 + i) * 2 * S);
        drawHand(hx, hy, cell, '#e8f4ff');
      }
      ctx.restore();
      if (this.hoverScreen && pointer.seen) { text('click the screen to dive in', pointer.px + 18 * S, pointer.py - 14 * S, { size: 18, color: GREEN }); text('or type anything · drag it · power button', pointer.px + 18 * S, pointer.py + 12 * S, { size: 14, color: DIM }); }
      ctx.restore();
    },
    onDown() { drag = { x: pointer.px, y: pointer.py, rx: dragRot.x, ry: dragRot.y }; },
    onMove() { if (drag) { dragRot.x = drag.rx + (pointer.px - drag.x) / W * 3; dragRot.y = Math.max(-0.5, Math.min(0.5, drag.ry + (pointer.py - drag.y) / H * 1.5)); } },
    onUp() { drag = null; },
    onClick() {
      const h = pick(camera, [mon.powerBtn, mon.screen]);
      if (!h) return;
      if (h.object === mon.powerBtn) { powerT = powerT > 0.5 ? 0 : 1; return; }
      if (powerT > 0.5) go('work');
    },
    onKey(e) {
      if (e.key.length === 1) { typed += e.key; kb.press(e.key); lastType = time; return true; }
      if (e.key === 'Backspace') { typed = typed.slice(0, -1); lastType = time; return true; }
      if (e.key === 'Enter') { typed += '\n'; lastType = time; kb.press(' '); return true; }
      return false;
    },
  };
})();

// ---------------- WORK: curved film strip of live project loops
sections.work = (() => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x02040a);
  const camera = persp(52); camera.position.set(0, 0, 0);
  scene.add(O.makeSky(0x02030b, 0x0b2a4a));
  const stars = O.makeStars(MOBILE ? 400 : 900, 50); scene.add(stars);
  const grid = O.makeGridFloor({ y: -2.3, size: 0.8, fade: 16, opacity: 0.45 }); scene.add(grid);
  const dust = O.makeDust(200, 10); dust.points.position.z = -4; scene.add(dust.points);
  const items = PROJECTS.map((p) => ({ tex: p.poster, aspect: p.aspect }));
  const strip = O.makeStrip(items, { R: 6, h: 1.5 });
  const back = O.makeStrip(items.concat(items), { R: 9, h: 1.3, opacity: 0.13, wave: 0.08 });
  back.panels.forEach((m) => (m.material.uniforms.bright.value = 0.55));
  const holder = new THREE.Group(); holder.add(strip.group); strip.group.position.z = -6; scene.add(holder);
  holder.position.z = -4.3;
  const backHolder = new THREE.Group(); backHolder.add(back.group); back.group.position.z = -9; backHolder.position.set(0, 2.1, -8); backHolder.rotation.z = 0.12; scene.add(backHolder);
  holder.position.y = -0.25; holder.rotation.z = -0.09; holder.rotation.x = 0.04;
  let cueY = null, idx = 0, off = 0, offV = 0, drag = null, titleT = 1, lastIdx = 0, hovered = -1;
  // first-visit coach: a swiping hand + a little wiggle of the strip, gone after the first browse
  let coach = (() => { try { return !localStorage.getItem('ps_browsed'); } catch (_) { return true; } })(), coachT = 0, nudgeT = 0;
  const browsed = () => { if (!coach) return; coach = false; try { localStorage.setItem('ps_browsed', '1'); } catch (_) {} };
  const badge = new THREE.Box3(), bv = new THREE.Vector3(); let badgePos = null;
  const setIdx = (i) => { const n = Math.max(0, Math.min(PROJECTS.length - 1, i)); if (n !== idx) { lastIdx = idx; idx = n; titleT = 0; } };

  return {
    scene, camera,
    get idx() { return idx; }, setIdx,
    enter() { coachT = 0; nudgeT = coach ? 0 : 99; },
    update(dt, { tin, tout }) {
      coachT += dt; nudgeT += dt;
      if (coach && coachT > 9) browsed();
      const nudge = nudgeT > 0.9 && nudgeT < 2.6 ? Math.sin((nudgeT - 0.9) * 7.4) * 0.05 * (1 - (nudgeT - 0.9) / 1.7) : 0;
      const target = -strip.thetas[idx] + (drag ? drag.extra : 0) + nudge;
      if (drag) off = target; else { offV += (target - off) * 90 * dt; offV *= Math.exp(-dt * 11); off += offV * dt; }
      strip.group.rotation.y = off;
      back.group.rotation.y = -off * 0.5 - time * 0.015;
      strip.panels.forEach((m) => { m.material.uniforms.time.value = time; });
      strip.bandU.time.value = time; grid.material.uniforms.time.value = time; dust.update(dt, time);
      camera.position.z = PORTRAIT ? 4.2 : 0; camera.position.y = PORTRAIT ? 0.25 : 0;
      back.panels.forEach((m) => (m.material.uniforms.time.value = time));
      back.band.material.uniforms.time.value = time;
      // live video only on the 3 nearest panels
      const near = [];
      strip.panels.forEach((m, i) => {
        const p = PROJECTS[i], u = m.material.uniforms, v = vids[p.id];
        const close = Math.abs(i - idx) <= 1;
        if (close) { near.push(v.v); u.map.value = v.frame ? v.tex : p.poster; } else { if (!v.v.paused && cur !== 'project') v.v.pause(); u.map.value = p.poster; }
        const hov = i === hovered ? 1 : 0;
        u.hover.value = lerp(u.hover.value, hov, 1 - Math.exp(-dt * 10));
        u.bright.value = lerp(u.bright.value, i === idx ? 1.0 : 0.5 + hov * 0.4, 1 - Math.exp(-dt * 8));
        const s = 1 + u.hover.value * 0.035; m.scale.set(s, s, s);
      });
      playAll(near);
      titleT = Math.min(1, titleT + dt * 2.6);
      // entry: the strip flies out of the monitor glass; exit: it lifts away
      const e = ease(tin), x = ease(tout);
      holder.position.z = -4.3 + (1 - e) * 3.2 - x * 1.5; holder.position.y = -0.25 + x * 1.6;
      holder.rotation.y = (1 - e) * 0.6; holder.scale.setScalar(lerp(0.55, 1, e));
      camera.rotation.x = -x * 0.2;
      const h = pick(camera, strip.panels);
      hovered = h ? h.object.userData.index : -1;
      badge.setFromObject(strip.panels[idx]); bv.set((badge.min.x + badge.max.x) / 2, badge.min.y, badge.max.z).project(camera);
      badgePos = bv.z < 1 ? [(bv.x + 1) / 2 * W, (1 - bv.y) / 2 * H] : null;
      wantPointer = wantPointer || hovered >= 0 || !!drag;
    },
    drawUI(a) {
      const p = PROJECTS[idx], t = ease(titleT);
      ctx.save(); ctx.globalAlpha = a;
      text(p.title, W / 2, H * 0.2 - (1 - t) * 30 * S, { size: 88, kind: 'bs', align: 'center', glow: 26, color: '#eaf9ff', alpha: t, fit: W * 0.9 });
      ctx.save(); ctx.globalAlpha *= t;
      { const bw = Math.min(W * 0.92, (PORTRAIT ? W * 0.9 : 760 * S)), by0 = H * 0.2 + 18 * S;
        ctx.save(); ctx.globalAlpha *= 0.62; ctx.fillStyle = '#01060d'; ctx.fillRect(W / 2 - bw / 2, by0, bw, 76 * S); ctx.restore(); }
      font(24); const cw = ctx.measureText(p.cat + '  •  ').width, vw = ctx.measureText('View project →').width;
      const sep = PORTRAIT ? ' · ' : '   ·   ', meta = (p.client ? 'CLIENT: ' + p.client.toUpperCase() + sep : '') + (p.portrait ? '9:16 VERTICAL' : '16:9') + sep + p.year;
      if (PORTRAIT) {
        // phones: one line each, centred, shrunk to fit the width
        text(p.cat, W / 2, H * 0.2 + 46 * S, { size: 24, align: 'center', color: CYAN, fit: W * 0.9 });
        text(meta, W / 2, H * 0.2 + 82 * S, { size: 16, align: 'center', color: DIM, fit: W * 0.8 });
        { // phones: a solid, thumb-sized button
          font(24); const lbl = '▶  VIEW PROJECT', bw2 = Math.min(W * 0.8, ctx.measureText(lbl).width + 60 * S), bh2 = Math.max(52 * S, 50 * CSSPX), bx2 = W / 2 - bw2 / 2, by2 = H * 0.71 - bh2 / 2;
          ctx.save(); ctx.globalAlpha *= 0.85 + 0.15 * Math.sin(time * 3); ctx.fillStyle = 'rgba(109,255,156,.16)'; ctx.fillRect(bx2, by2, bw2, bh2); ctx.restore();
          box(bx2, by2, bw2, bh2, { color: GREEN, lw: 2 });
          text(lbl, W / 2, H * 0.71 + 8 * S, { size: 24, align: 'center', color: GREEN, glow: 14 });
          region(bx2 - 10 * S, by2 - 8 * S, bw2 + 20 * S, bh2 + 16 * S, () => openProject(idx), 'View project');
        }
      } else {
        const sx = W / 2 - (cw + vw) / 2;
        text(p.cat + '  •  ', sx, H * 0.2 + 46 * S, { size: 24, color: CYAN });
        link('View project →', sx + cw, H * 0.2 + 46 * S, () => openProject(idx), { size: 24, color: GREEN });
        text(meta, W / 2, H * 0.2 + 82 * S, { size: 16, align: 'center', color: DIM });
      }
      ctx.restore();
      // arrows + pager
      const ay = PORTRAIT ? H * 0.855 : H * 0.88, bh = (PORTRAIT ? 64 : 52) * S, bw = 150 * S, aby = PORTRAIT ? H * 0.785 : ay;
      [[-1, W * 0.05, '◂ PREV'], [1, W * 0.95 - bw, 'NEXT ▸']].forEach(([d, x, label]) => {
        const end = (d < 0 && idx === 0) || (d > 0 && idx === PROJECTS.length - 1);
        const hov = !end && hoverIn(x, aby - bh / 2, bw, bh);
        ctx.save(); ctx.globalAlpha *= end ? 0.3 : 1;
        if (hov) { ctx.fillStyle = 'rgba(166,235,255,.14)'; ctx.fillRect(x, aby - bh / 2, bw, bh); }
        box(x, aby - bh / 2, bw, bh, { color: hov ? '#fff' : CYAN, lw: 2 });
        text(label, x + bw / 2, aby + 7 * S, { size: 20, align: 'center', color: hov ? '#fff' : CYAN });
        ctx.restore();
        if (!end) region(x, aby - bh / 2, bw, bh, () => { browsed(); setIdx(idx + d); }, d < 0 ? 'prev' : 'next');
      });
      // OPEN badge under the centre panel: on hover with a mouse, always on touch screens
      if (badgePos && !drag && !PORTRAIT) {
        const show = MOBILE ? 1 : (hovered === idx ? 1 : 0);
        if (show) {
          const lbl = MOBILE ? 'TAP TO OPEN ▸' : '▶ OPEN PROJECT', [bx, byy] = badgePos;
          font(18); const tw = ctx.measureText(lbl).width + 28 * S, th = 34 * S, yy = Math.min(byy + 14 * S, ay - bh);
          ctx.save(); ctx.globalAlpha *= MOBILE ? 0.75 + 0.25 * Math.sin(time * 4) : 1;
          ctx.fillStyle = GREEN; ctx.fillRect(bx - tw / 2, yy, tw, th);
          text(lbl, bx, yy + th / 2 + 6 * S, { size: 18, align: 'center', color: '#02140a', glow: 0 });
          ctx.restore();
          region(bx - tw / 2, yy, tw, th, () => openProject(idx), 'open-badge');
        }
      }
      // first visit: a hand swiping across the strip
      if (coach && coachT > 0.6) {
        const k = clamp01((coachT - 0.6) / 0.4) * clamp01((9 - coachT) / 0.6);
        const cx = W / 2 + Math.sin(coachT * 2.4) * 70 * S, cy = H * 0.56;
        ctx.save(); ctx.globalAlpha *= k;
        ctx.fillStyle = 'rgba(1,6,13,.78)'; const cw2 = (PORTRAIT ? W * 0.88 : 700 * S); ctx.fillRect(W / 2 - cw2 / 2, cy - 64 * S, cw2, 128 * S);
        box(W / 2 - cw2 / 2, cy - 64 * S, cw2, 128 * S, { color: AMBER, lw: 1.5, alpha: 0.7 });
        text('⟵   ' + (MOBILE ? 'SWIPE' : 'DRAG') + ' TO BROWSE   ⟶', cx, cy - 14 * S, { size: 26, align: 'center', color: AMBER, fit: cw2 * 0.92 });
        text(MOBILE ? 'tap the centre screen to open' : 'click the centre screen to open  ·  ← → keys too', W / 2, cy + 30 * S, { size: 16, align: 'center', color: CYAN, fit: cw2 * 0.92 });
        ctx.restore();
      }
      PROJECTS.forEach((_, i) => {
        const x = W / 2 + (i - (PROJECTS.length - 1) / 2) * 22 * S;
        ctx.save(); ctx.fillStyle = i === idx ? '#fff' : DIM; ctx.shadowColor = CYAN; ctx.shadowBlur = 0;
        ctx.beginPath(); ctx.arc(x, ay, (i === idx ? 5 : 3.5) * S, 0, 7); ctx.fill(); ctx.restore();
        region(x - 9 * S, ay - 12 * S, 18 * S, 24 * S, () => setIdx(i));
      });
      const cnt = String(idx + 1).padStart(2, '0') + ' / ' + String(PROJECTS.length).padStart(2, '0');
      // counter sits beside the dots, so the row under them is free for the swipe-up instruction
      text(cnt, W / 2 - (PROJECTS.length / 2) * 22 * S - 18 * S, ay + 6 * S, { size: 16, align: 'right', color: DIM });
      cueY = PORTRAIT ? Math.min(ay + 64 * S, H - 74 * S) : ay + 52 * S;
      ctx.restore();
    },
    atEnd() { return idx === PROJECTS.length - 1; },
    cueY() { return cueY; },
    onWheel(dir) {
      if ((dir > 0 && idx < PROJECTS.length - 1) || (dir < 0 && idx > 0)) { browsed(); setIdx(idx + dir); return true; }
      return false;
    },
    onDown() { drag = { x: pointer.px, start: idx, extra: 0 }; browsed(); },
    onMove() { if (!drag) return; const dpx = (pointer.px - drag.x) / CSSPX; drag.extra = Math.abs(dpx) < 14 && !drag.live ? 0 : (drag.live = true, (pointer.px - drag.x) / W * 2.2); },
    onUp() {
      if (!drag) return;
      const moved = drag.extra; drag = null;
      off = -strip.thetas[idx] + moved; offV = 0;
      let best = 0; strip.thetas.forEach((t, i) => { if (Math.abs(t + off) < Math.abs(strip.thetas[best] + off)) best = i; }); setIdx(best);
    },
    onClick() {
      const h = pick(camera, strip.panels); if (!h) return;
      const i = h.object.userData.index; if (i === idx) openProject(i); else setIdx(i);
    },
    onKey(e) { if (e.key === 'ArrowRight') { browsed(); setIdx(idx + 1); return true; } if (e.key === 'ArrowLeft') { browsed(); setIdx(idx - 1); return true; } if (e.key === 'Enter') { openProject(idx); return true; } return false; },
  };
})();

// ---------------- PROJECT page (overlay, not in the scroll order)
function openProject(i) { sections.project.i = i; go('project', { dur: REDUCED ? 0.4 : 0.9 }); }
sections.project = (() => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x020409);
  const camera = persp();
  return {
    scene, camera, i: 0, fit: 1, fitKey: '',
    update() { if (origOpen) return; const v = vids[PROJECTS[this.i].id].v; playAll([v]); },
    drawUI(a) {
      const p = PROJECTS[this.i], v = vids[p.id].v, n = PROJECTS[(this.i + 1) % PROJECTS.length];
      ctx.save(); ctx.globalAlpha = a;
      // media frame (left)
      // wide screens: media left, text right. Narrow screens: media on top, text below.
      const narrow = W / H < 1.35;
      const mx = W * 0.06, my = H * 0.13;
      // fit: shrinks the player a little each frame while the text below would hit the next-project bar
      const key = this.i + ':' + W + 'x' + H; if (key !== this.fitKey) { this.fitKey = key; this.fit = 1; }
      let mw, mhh;
      if (narrow) { mhh = H * (p.portrait ? (PORTRAIT ? 0.34 : 0.4) : 0.34) * this.fit; mw = p.portrait ? mhh * 9 / 16 : Math.min(W * 0.88, mhh * 16 / 9); mhh = p.portrait ? mhh : mw * 9 / 16; }
      else if (p.portrait) { mhh = H * 0.7; mw = mhh * 9 / 16; }
      else { mw = Math.min(W * 0.6, H * 0.68 * 16 / 9); mhh = mw * 9 / 16; }
      // the video itself is composited at full resolution in the compose pass
      const U = composeMat.uniforms;
      const live = v.readyState >= 2 && vids[p.id].frame; U.tVid.value = live ? vids[p.id].tex : p.poster; U.vRect.value.set(mx / W, 1 - (my + mhh) / H, (mx + mw) / W, 1 - my / H); U.vAmt.value = a;   // poster until the clip streams in
      box(mx - 8 * S, my - 8 * S, mw + 16 * S, mhh + 16 * S, { color: CYAN, lw: 2 });
      // ENHANCE: hover the footage to scan it with a magnifier, like an old photo analyser
      if (pointer.seen && hoverIn(mx, my, mw, mhh)) {
        const Z = 3, lw = Math.round(mw * (p.portrait ? 0.62 : 0.34)), lh = Math.round(lw * 0.75);
        const corner = pointer.px > mx + mw - lw - 30 * S && pointer.py > my + mhh - lh - 30 * S;
        const lx = corner ? mx + 12 * S : mx + mw - lw - 12 * S, ly = corner ? my + 12 * S : my + mhh - lh - 12 * S;
        U.lRect.value.set(lx / W, 1 - (ly + lh) / H, (lx + lw) / W, 1 - ly / H); U.lZ.value = Z; U.lAmt.value = a;
        U.lC.value.set((pointer.px - mx) / mw, 1 - (pointer.py - my) / mhh);
        ctx.save(); ctx.fillStyle = 'rgba(255,179,71,.55)';
        ctx.fillRect(Math.round(mx), Math.round(pointer.py), Math.round(mw), 1); ctx.fillRect(Math.round(pointer.px), Math.round(my), 1, Math.round(mhh));
        ctx.restore();
        const tw2 = lw / Z, th2 = lh / Z;
        box(pointer.px - tw2 / 2, pointer.py - th2 / 2, tw2, th2, { color: AMBER, lw: 1.5 });
        box(lx, ly, lw, lh, { color: AMBER, lw: 2 });
        const cx = Math.round((pointer.px - mx) / mw * 999), cy = Math.round((pointer.py - my) / mhh * 999);
        text('ENHANCE  ' + String(cx).padStart(3, '0') + '-' + String(cy).padStart(3, '0') + '   x' + Z.toFixed(1), lx, ly - 8 * S, { size: 14, color: AMBER });
      }
      text('▶ PLAYBACK  ' + String(this.i + 1).padStart(2, '0') + '/' + String(PROJECTS.length).padStart(2, '0'), mx, my - 22 * S, { size: 18, color: DIM });
      let origH = 0;   // phones: space taken by the full-width button under the player
      if (PORTRAIT) { // phones: a thumb-sized, full-width button right under the player
        // vertical videos leave room beside the player: a tall button there keeps the player big; wide videos get one underneath
        const beside = mw < W * 0.55;
        const ox = beside ? mx + mw + 22 * S : mx, ow = beside ? W * 0.94 - ox : W * 0.88;
        const oh = beside ? Math.min(mhh, Math.max(150 * S, 130 * CSSPX)) : Math.max(54 * S, 52 * CSSPX), oy = beside ? my + mhh / 2 - oh / 2 : my + mhh + 18 * S;
        ctx.save(); ctx.globalAlpha *= 0.85 + 0.15 * Math.sin(time * 3); ctx.fillStyle = 'rgba(255,179,71,.14)'; ctx.fillRect(ox, oy, ow, oh); ctx.restore();
        box(ox, oy, ow, oh, { color: AMBER, lw: 2 });
        if (beside) {
          text('⤢', ox + ow / 2, oy + oh * 0.36, { size: 34, align: 'center', color: AMBER, glow: 12 });
          text('VIEW ORIGINAL', ox + ow / 2, oy + oh * 0.62, { size: 22, align: 'center', color: AMBER, glow: 12, fit: ow * 0.86 });
          text('no CRT · full size', ox + ow / 2, oy + oh * 0.8, { size: 14, align: 'center', color: DIM, fit: ow * 0.86 });
        } else text('⤢  VIEW ORIGINAL  (NO CRT)', ox + ow / 2, oy + oh / 2 + 8 * S, { size: 22, align: 'center', color: AMBER, glow: 12, fit: ow * 0.9 });
        region(ox - 8 * S, oy - 8 * S, ow + 16 * S, oh + 16 * S, () => openOriginal(p, v), 'view-original');
        origH = beside ? 0 : oh + 18 * S;
      } else { // clean, full-size copy of the video outside the CRT
        font(15); const ow = ctx.measureText('⤢ VIEW ORIGINAL').width + 28 * S, oh = Math.max(34 * S, 40 * CSSPX), lbw = (font(18), ctx.measureText('▶ PLAYBACK  00/00').width), side = (font(15), lbw + ow + 30 * S > mw + 8 * S),
          // narrow frame: phones put it beside the frame (text is below); wide screens put it on the label row above the text column
          ox = side ? (PORTRAIT ? mx + mw + 22 * S : mx + mw + W * 0.05) : mx + mw + 8 * S - ow,
          oy = side && PORTRAIT ? my : my - 16 * S - oh, ho = hoverIn(ox, oy, ow, oh);
        ctx.fillStyle = ho ? 'rgba(166,235,255,.18)' : 'rgba(0,8,12,.7)'; ctx.fillRect(ox, oy, ow, oh);
        box(ox, oy, ow, oh, { color: ho ? '#fff' : AMBER });
        text('⤢ VIEW ORIGINAL', ox + ow / 2, oy + oh * 0.66, { size: 15, align: 'center', color: ho ? '#fff' : AMBER });
        region(ox, oy, ow, oh, () => openOriginal(p, v), 'view-original');
      }
      const tx = PORTRAIT ? mx : narrow ? (p.portrait ? mx + mw + W * 0.05 : mx) : mx + mw + W * 0.05;
      const tw = W * 0.94 - tx;
      let y = PORTRAIT ? my + mhh + origH + (origH ? 66 : 80) * S : narrow ? (p.portrait ? my + 80 * S : my + mhh + 80 * S) : Math.max(H * 0.2, my + 70 * S);
      const fs = narrow ? 19 : 21, lh = (narrow ? 30 : 34) * S;
      y = wrap(p.title, tx, y, tw, 64 * S, { size: narrow ? 60 : 74, kind: 'bs', color: '#eaf9ff', glow: 24 }) - 20 * S;
      y = wrap(p.cat, tx, y, tw, 30 * S, { size: 20, color: GREEN });
      y = wrap((p.client ? 'CLIENT: ' + p.client.toUpperCase() + '  ·  ' : '') + p.year, tx, y, tw, 26 * S, { size: 15, color: DIM }) + 18 * S;
      const col2 = narrow && !p.portrait && !PORTRAIT;   // landscape on narrow: brief left, role/tools right
      const bw = col2 ? tw * 0.58 : tw;
      let y2 = y;
      text('C:\\> brief', tx, y, { size: 17, color: GREEN }); y += 30 * S;
      y = wrap(p.brief, tx, y, bw, lh, { size: fs, color: CYAN }) + 12 * S;
      const rx = col2 ? tx + tw * 0.64 : tx, rw = col2 ? tw * 0.36 : tw;
      if (!col2) y2 = y;
      text('C:\\> role', rx, y2, { size: 17, color: GREEN }); y2 += 30 * S;
      y2 = wrap(p.role, rx, y2, rw, lh, { size: fs, color: CYAN }) + 12 * S;
      text('C:\\> tools', rx, y2, { size: 17, color: GREEN }); y2 += 30 * S;
      y2 = wrap(p.tools, rx, y2, rw, lh, { size: fs, color: CYAN });
      // next project block
      const by = H * 0.84, bottom = Math.max(y, y2) - lh * 0.4;
      if (bottom > by - 56 * S && this.fit > 0.55) this.fit -= 0.05;
      ctx.save(); ctx.fillStyle = 'rgba(166,235,255,.25)'; ctx.fillRect(W * 0.06, by - 40 * S, W * 0.88, 1.5 * S); ctx.restore();
      text('NEXT PROJECT', W * 0.06, by, { size: 16, color: DIM });
      text(n.title, W * 0.06, by + 52 * S, { size: 56, kind: 'bs', color: '#eaf9ff', fit: PORTRAIT ? W * 0.56 : W * 0.6 });   // leaves room for 'Continue →'
      link('Continue →', W * 0.94, by + 44 * S, () => { sections.work.setIdx((this.i + 1) % PROJECTS.length); this.i = (this.i + 1) % PROJECTS.length; flashV = 0.35; }, { size: 26, align: 'right', color: GREEN });
      // close
      const cs = 46 * S, cx = W * 0.94 - cs, cy = H * 0.06;
      const hov = hoverIn(cx, cy, cs, cs);
      box(cx, cy, cs, cs, { color: hov ? '#fff' : CYAN });
      text('×', cx + cs / 2, cy + cs * 0.72, { size: 34, align: 'center', color: hov ? '#fff' : CYAN });
      region(cx, cy, cs, cs, () => go('work', { dur: 0.8 }));
      ctx.restore();
    },
    onWheel() { return true; },
    onKey(e) { if (e.key === 'Escape') { go('work', { dur: 0.8 }); return true; } return false; },
  };
})();

// ---------------- shared: a small boxed HUD-style button (thumb-sized on phones)
function hudButton(label, x, y, onClick, { size = 14, color = DIM, align = 'right', active = false, id = label } = {}) {
  font(size); const w = ctx.measureText(label).width + 22 * S, h = Math.max(30 * S, MOBILE ? 40 * CSSPX : 0);
  const x0 = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x, y0 = y - h / 2, hov = hoverIn(x0, y0, w, h);
  ctx.fillStyle = active ? 'rgba(255,179,71,.16)' : hov ? 'rgba(166,235,255,.14)' : 'rgba(0,6,10,.6)'; ctx.fillRect(x0, y0, w, h);
  box(x0, y0, w, h, { color: hov ? '#fff' : color, lw: 1.5 });
  text(label, x0 + w / 2, y + 5 * S, { size, align: 'center', color: hov ? '#fff' : color });
  const pad = MOBILE ? 6 * CSSPX : 0; region(x0 - pad, y0 - pad, w + 2 * pad, h + 2 * pad, onClick, id);
  return w;
}

// ---------------- ON AIR: flip through the reel like TV channels
const noiseFrames = [0, 1, 2].map(() => {
  const c = document.createElement('canvas'); c.width = 240; c.height = 150; const x = c.getContext('2d'), im = x.createImageData(240, 150);
  for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255 | 0; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
  x.putImageData(im, 0, 0); return c;
});
sections.tv = (() => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x030305);
  const camera = persp();
  let ch = 0, stat = 0, osd = 0, idle = 0, auto = true, drag = null;
  const setCh = (n, manual = true) => {
    const k = ((n % PROJECTS.length) + PROJECTS.length) % PROJECTS.length; if (k === ch && stat > 0) return;
    vids[PROJECTS[ch].id].v.pause(); ch = k; stat = 0.42; osd = 3; SFX.static(); if (manual) { auto = false; idle = 0; }
  };
  return {
    scene, camera,
    enter() { stat = 0.5; osd = 3; idle = 0; auto = true; },
    update(dt) {
      stat = Math.max(0, stat - dt); osd = Math.max(0, osd - dt); idle += dt;
      if (auto && idle > 7) { idle = 0; setCh(ch + 1, false); }
      if (!auto && idle > 14) auto = true;       // left alone long enough: start surfing again
      if (cur === 'tv' || trans?.to === 'tv') playAll([vids[PROJECTS[ch].id].v]);
    },
    drawUI(a) {
      const p = PROJECTS[ch], v = vids[p.id].v;
      ctx.save(); ctx.globalAlpha = a;
      // the picture: as large as the screen allows
      const top = PORTRAIT ? H * 0.2 : H * 0.13, avH = PORTRAIT ? H * 0.4 : H * 0.66, avW = PORTRAIT ? W * 0.94 : W * 0.9;
      const asp = p.portrait ? 9 / 16 : 16 / 9; let vh = avH, vw = vh * asp; if (vw > avW) { vw = avW; vh = vw / asp; }
      const vx = W / 2 - vw / 2, vy = PORTRAIT ? H * 0.42 - vh / 2 : top + (avH - vh) / 2;
      const U = composeMat.uniforms, live = v.readyState >= 2 && vids[p.id].frame;
      U.tVid.value = live ? vids[p.id].tex : p.poster; U.vRect.value.set(vx / W, 1 - (vy + vh) / H, (vx + vw) / W, 1 - vy / H);
      U.vAmt.value = a * (1 - Math.min(1, stat / 0.3));
      // static between channels
      if (stat > 0) {
        ctx.save(); ctx.imageSmoothingEnabled = false; ctx.globalAlpha *= Math.min(1, stat / 0.25);
        ctx.drawImage(noiseFrames[(time * 30 | 0) % 3], vx, vy, vw, vh);
        ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(vx, vy + ((time * 3) % 1) * vh, vw, 18 * S);
        ctx.restore();
      }
      box(vx - 6 * S, vy - 6 * S, vw + 12 * S, vh + 12 * S, { color: 'rgba(255,179,71,.55)', lw: 1.5 });
      // on-screen display, like an old set
      const oa = Math.min(1, 0.35 + osd);
      ctx.save(); ctx.globalAlpha *= oa;
      const oz = PORTRAIT && vh < H * 0.3 ? 0.6 : 1;
      ctx.save(); ctx.translate(vx, vy); ctx.scale(oz, oz); ctx.translate(-vx, -vy);
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(vx + 10 * S, vy + 10 * S, 170 * S, 98 * S);
      text('CH ' + String(ch + 1).padStart(2, '0'), vx + 22 * S, vy + 60 * S, { size: 58, color: '#7dff9c', glow: 22 });
      text(auto ? '● AUTO SURF' : '■ MANUAL', vx + 24 * S, vy + 96 * S, { size: 14, color: auto ? '#ff6b6b' : DIM });
      ctx.restore(); ctx.restore();
      // lower third
      const ly = vy + vh - 26 * S;
      ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(vx, ly - 58 * S, vw, 70 * S);
      text(p.title, vx + 22 * S, ly - 20 * S, { size: 34, kind: 'bs', color: '#ffffff', fit: vw * 0.6 });
      text(p.cat, vx + 22 * S, ly + 4 * S, { size: 15, color: AMBER, fit: vw * 0.6 });
      // headline + controls
      if (PORTRAIT) { text('ON AIR', W / 2, H * 0.14, { size: 44, kind: 'bs', align: 'center', color: AMBER, glow: 18 }); text('flip through the reel like TV channels', W / 2, H * 0.14 + 34 * S, { size: 16, align: 'center', color: DIM }); }
      else text('ON AIR  ·  CHANNEL SURF THE REEL', W / 2, H * 0.095, { size: 24, align: 'center', color: AMBER, glow: 14 });
      const cy = vy + vh + (PORTRAIT ? 52 : 44) * S;
      const bw = PORTRAIT ? W * 0.27 : 150 * S, bh = Math.max(48 * S, MOBILE ? 48 * CSSPX : 0);
      [[-1, '◀ CH'], [1, 'CH ▶']].forEach(([d, l]) => {
        const x = d < 0 ? W / 2 - (PORTRAIT ? W * 0.44 : 250 * S) : W / 2 + (PORTRAIT ? W * 0.44 : 250 * S) - bw, hov = hoverIn(x, cy - bh / 2, bw, bh);
        if (hov) { ctx.fillStyle = 'rgba(255,179,71,.14)'; ctx.fillRect(x, cy - bh / 2, bw, bh); }
        box(x, cy - bh / 2, bw, bh, { color: hov ? '#fff' : AMBER, lw: 2 });
        text(l, x + bw / 2, cy + 7 * S, { size: 20, align: 'center', color: hov ? '#fff' : AMBER });
        region(x, cy - bh / 2, bw, bh, () => { SFX.tick(); setCh(ch + d); }, d < 0 ? 'ch-prev' : 'ch-next');
      });
      { // open the channel's project page
        const l = '▶ WATCH', bw2 = PORTRAIT ? W * 0.3 : 170 * S, x = W / 2 - bw2 / 2, hov = hoverIn(x, cy - bh / 2, bw2, bh);
        ctx.fillStyle = hov ? 'rgba(109,255,156,.3)' : 'rgba(109,255,156,.14)'; ctx.fillRect(x, cy - bh / 2, bw2, bh);
        box(x, cy - bh / 2, bw2, bh, { color: GREEN, lw: 2 });
        text(l, W / 2, cy + 7 * S, { size: 20, align: 'center', color: GREEN });
        region(x, cy - bh / 2, bw2, bh, () => openProject(ch), 'ch-open');
      }
      // channel presets 01..08
      const py = cy + (PORTRAIT ? 58 : 50) * S, pw = Math.min(46 * S, W * 0.9 / PROJECTS.length - 6 * S);
      PROJECTS.forEach((_, i) => {
        const x = W / 2 + (i - (PROJECTS.length - 1) / 2) * (pw + 6 * S) - pw / 2, on = i === ch;
        ctx.fillStyle = on ? 'rgba(255,179,71,.85)' : 'rgba(0,6,10,.6)'; ctx.fillRect(x, py - 15 * S, pw, 30 * S);
        box(x, py - 15 * S, pw, 30 * S, { color: on ? AMBER : DIM, lw: 1 });
        text(String(i + 1).padStart(2, '0'), x + pw / 2, py + 5 * S, { size: 14, align: 'center', color: on ? '#140a00' : DIM });
        region(x, py - 18 * S, pw, 36 * S, () => { SFX.tick(); setCh(i); }, 'preset:' + i);
      });
      text(PORTRAIT ? 'swipe the picture sideways to change channel' : '←  →  keys  ·  drag the picture sideways', W / 2, py + 40 * S, { size: PORTRAIT ? 15 : 13, align: 'center', color: DIM });
      this.cy = PORTRAIT ? Math.max(py + 96 * S, H * 0.8) : py + 76 * S;
      ctx.restore();
    },
    cueY() { return this.cy; },
    onDown() { drag = { x: pointer.px }; },
    onUp() { if (!drag) return; const dx = (pointer.px - drag.x) / CSSPX; drag = null; if (Math.abs(dx) > 50) setCh(ch + (dx < 0 ? 1 : -1)); },
    onKey(e) { if (e.key === 'ArrowRight') { setCh(ch + 1); return true; } if (e.key === 'ArrowLeft') { setCh(ch - 1); return true; } if (e.key === 'Enter') { openProject(ch); return true; } return false; },
  };
})();

// ---------------- BEHIND THE FRAME: drag a scan line across raw vs finished frames
const BA = [
  { raw: 'media/ba/scba2_raw.jpg', fin: 'media/ba/scba2_final.jpg', shot: 'THE MASK', note: 'Raw shot: an unreadable label burned into the footage. Final: label painted out, replaced by a clean, accurate callout.' },
  { raw: 'media/ba/scba3_raw.jpg', fin: 'media/ba/scba3_final.jpg', shot: 'THE WALK-IN', note: 'Raw shot: garbled label and a corner watermark. Final: clean plate, teal/warm grade and a title built on top.' },
  { raw: 'media/ba/scba1_raw.jpg', fin: 'media/ba/scba1_final.jpg', shot: 'THE HOSE', note: 'Raw shot: a stray label and a watermark baked into the picture. Final: cleaned frame by frame, graded and retimed.' },
];
const lazyTex = (src) => { const t = texLoader.load(src); t.colorSpace = THREE.SRGBColorSpace; return t; };
sections.process = (() => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x020409);
  const camera = persp();
  let k = 0, split = 0.5, drag = false, idleT = 0, tex = null;
  const load = () => { if (!tex) tex = BA.map((b) => ({ raw: lazyTex(b.raw), fin: lazyTex(b.fin) })); };
  let frame = [0, 0, 1, 1];
  return {
    scene, camera,
    enter() { load(); idleT = 0; },
    update(dt) {
      load(); idleT += dt;
      if (drag && pointer.down) { split = clamp01((pointer.px - frame[0]) / frame[2]); idleT = 0; }
      else if (idleT > 2.5) split = 0.5 + Math.sin((idleT - 2.5) * 1.1) * 0.38;   // left alone: the line sweeps by itself
    },
    drawUI(a) {
      ctx.save(); ctx.globalAlpha = a;
      const b = BA[k];
      // frame (9:16 shots)
      const fh = PORTRAIT ? H * 0.5 : H * 0.72, fw = fh * 9 / 16, fx = PORTRAIT ? W / 2 - fw / 2 : W * 0.62 - fw / 2, fy = PORTRAIT ? H * 0.13 : H * 0.14;
      frame = [fx, fy, fw, fh];
      const U = composeMat.uniforms;
      U.tVid.value = tex[k].fin; U.tBA.value = tex[k].raw; U.baSplit.value = split; U.vAmt.value = a;
      U.vRect.value.set(fx / W, 1 - (fy + fh) / H, (fx + fw) / W, 1 - fy / H);
      box(fx - 6 * S, fy - 6 * S, fw + 12 * S, fh + 12 * S, { color: CYAN, lw: 2 });
      // the scan line + handle
      const lx = fx + split * fw;
      ctx.fillStyle = 'rgba(234,255,240,.95)'; ctx.fillRect(lx - 1.5 * S, fy, 3 * S, fh);
      ctx.save(); ctx.globalAlpha *= 0.35; ctx.fillStyle = GREEN; ctx.fillRect(lx - 7 * S, fy, 14 * S, fh); ctx.restore();
      const hy = fy + fh / 2, hr = 26 * S;
      ctx.fillStyle = 'rgba(0,10,6,.85)'; ctx.fillRect(lx - hr, hy - hr * 0.7, hr * 2, hr * 1.4); box(lx - hr, hy - hr * 0.7, hr * 2, hr * 1.4, { color: GREEN, lw: 2 });
      text('◀▶', lx, hy + 7 * S, { size: 18, align: 'center', color: GREEN });
      text('RAW', fx + 12 * S, fy + 28 * S, { size: 16, color: '#ff8a7a', glow: 10 });
      text('FINAL', fx + fw - 12 * S, fy + 28 * S, { size: 16, align: 'right', color: GREEN, glow: 10 });
      // text column / block
      const tx = PORTRAIT ? W * 0.07 : W * 0.08, tw = PORTRAIT ? W * 0.86 : W * 0.34;
      let y = PORTRAIT ? fy + fh + 50 * S : H * 0.24;
      if (!PORTRAIT) { text('C:\\> behind_the_frame', tx, y - 70 * S, { size: 17, color: GREEN }); y = wrap('BEHIND THE FRAME', tx, y, tw, 70 * S, { size: 76, kind: 'bs', color: '#eaf9ff', glow: 24 }) - 10 * S; }
      else text('BEHIND THE FRAME', W / 2, H * 0.1, { size: 34, kind: 'bs', align: 'center', color: '#eaf9ff', glow: 18 });
      y = wrap('SCBA Explainer  ·  shot ' + (k + 1) + ' of ' + BA.length + ': ' + b.shot, tx, y, tw, 30 * S, { size: 19, color: CYAN }) + 4 * S;
      y = wrap(b.note, tx, y, tw, (PORTRAIT ? 26 : 30) * S, { size: PORTRAIT ? 16 : 18, color: DIM }) + 14 * S;
      // shot tabs
      let bx = tx;
      BA.forEach((_, i) => { bx += hudButton('SHOT ' + String(i + 1).padStart(2, '0'), bx, y + 10 * S, () => { SFX.tick(); k = i; split = 0.5; idleT = 0; },
        { size: 15, align: 'left', color: i === k ? AMBER : DIM, active: i === k, id: 'shot:' + i }) + 10 * S; });
      if (!PORTRAIT) text('drag the line across the picture', tx, y + 62 * S, { size: 14, color: DIM });
      this.cy = PORTRAIT ? Math.min(y + 92 * S, H - 92 * S) : null;
      ctx.restore();
    },
    cueY() { return this.cy; },
    onDown() { const [fx, fy, fw, fh] = frame; if (hoverIn(fx - 30 * S, fy, fw + 60 * S, fh)) { drag = true; idleT = 0; } },
    onUp() { drag = false; },
    busyDrag() { return drag; },
    onKey(e) { if (e.key === 'ArrowRight') { k = (k + 1) % BA.length; return true; } if (e.key === 'ArrowLeft') { k = (k + BA.length - 1) % BA.length; return true; } return false; },
  };
})();

// ---------------- ABOUT: whoami portrait on a monitor you can turn
sections.about = (() => {
  const scene = new THREE.Scene(); scene.environment = envTex; scene.environmentIntensity = 0.3; scene.background = new THREE.Color(0x010304);
  const camera = persp(38); camera.position.set(0, 0.2, 5.4);
  // the portrait is a hologram: a point cloud of Prashant projected out of an emitter
  const holo = O.makeHologram({ height: 2.05, color: 0x5ff6ff, step: 1 }); scene.add(holo.group);
  const grid = O.makeGridFloor({ color: 0x5dff9a, y: -1.25, size: 0.5, fade: 7, opacity: 0.4 }); scene.add(grid);
  const dust = O.makeDust(160, 7, 0x8dffb4); scene.add(dust.points);
  const key = new THREE.DirectionalLight(0xe6fff0, 1.4); key.position.set(-3, 3, 4); scene.add(key);
  const glow = new THREE.PointLight(0x5ff6ff, 4, 4, 1.6); glow.position.set(0, -0.6, 0.6); scene.add(glow);
  let built = false, t0 = 0, drag = null, spin = 0, spinV = 0, anchor = null;
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(), hit = new THREE.Vector3(), tmpV = new THREE.Vector3();
  // phone layout: the bust fills the band from just under the header down to where the text starts
  const PH = { scale: 1, base: 0.3, textY: 0.53 };
  const solvePH = () => {
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 8, toY = (f) => 0.2 + (0.5 - f) * 2 * halfH;
    PH.textY = H / W > 2 ? 0.55 : 0.53;                              // tall phones get more room up top
    const top = 0.1, bottom = PH.textY - 0.075;                       // leave a line for the hint
    PH.scale = Math.min((toY(top) - toY(bottom)) / 2.05, (halfH * 2 * W / H) * 0.78 / 1.8);  // never wider than ~78% of the screen
    PH.base = toY(bottom) + 0.08;
  };
  const rescan = () => { t0 = time - 0.2; holo.uniforms.glitch.value = 1; };
  return {
    scene, camera,
    enter() { t0 = time + 0.35; holo.uniforms.build.value = 0; },
    update(dt, { tin, tout }) { grid.material.uniforms.time.value = time * 0.5; dust.update(dt, time);
      if (PORTRAIT) solvePH();
      if (!built && meImg.complete && meImg.naturalWidth) { holo.build(meImg); built = true; }
      holo.update(dt, time);
      holo.uniforms.build.value = clamp01((time - t0) / 2.4);
      holo.uniforms.px.value = 1.6 * (renderer.domElement.height / 1080) * (MOBILE ? 1.7 : 1);
      holo.setAlpha(1 - ease(tout));
      if (Math.random() < dt * 0.25) holo.uniforms.glitch.value = Math.max(holo.uniforms.glitch.value, 0.5);
      if (!drag) { spinV *= Math.exp(-dt * 2); spin += spinV * dt; spin = lerp(spin, Math.sin(time * 0.45) * 0.28 + pointer.ndc.x * 0.18, 1 - Math.exp(-dt * 1.2)); }
      spin = Math.max(-0.45, Math.min(0.45, spin));
      const g = holo.group; g.rotation.y = spin; g.rotation.x = Math.sin(time * 0.3) * 0.06 - pointer.ndc.y * 0.08;
      if (PORTRAIT) { const k = PH.scale; g.position.set(0, PH.base + Math.sin(time) * 0.02, -ease(tout) * 3); g.scale.setScalar(k); }
      else { g.position.set(W / H < 1.35 ? 1.0 : 1.35, -1.05 + Math.sin(time) * 0.02, -ease(tout) * 3); g.scale.setScalar(1); }
      camera.position.y = 0.2 + (1 - ease(tin)) * -1.2; camera.position.z = PORTRAIT ? 8 : 5.4;
      camera.lookAt(PORTRAIT ? 0 : 0.3, 0, 0);
      // pointer pushes the points: intersect the pointer ray with the hologram's facing plane
      g.updateMatrixWorld();
      ray.setFromCamera(pointer.ndc, camera);
      plane.setFromNormalAndCoplanarPoint(tmpV.set(0, 0, 1).applyQuaternion(camera.quaternion).negate(), g.position);
      const on = pointer.seen && ray.ray.intersectPlane(plane, hit);
      if (on) holo.uniforms.ptr.value.copy(g.worldToLocal(hit.clone()));
      holo.uniforms.ptrAmt.value = lerp(holo.uniforms.ptrAmt.value, on && (!MOBILE || pointer.down) ? 1 : 0, 1 - Math.exp(-dt * 6));
      // screen anchor beside the head for the ID tags
      tmpV.set(0.45, 1.75, 0); g.localToWorld(tmpV); tmpV.project(camera);
      anchor = [(tmpV.x + 1) / 2 * W, (1 - tmpV.y) / 2 * H];
      const lp = holo.uniforms.ptr.value; wantPointer = wantPointer || (on && Math.abs(lp.x) < 0.8 && lp.y > 0 && lp.y < 2.1) || !!drag;
    },
    drawUI(a) {
      ctx.save(); ctx.globalAlpha = a;
      const x = W * 0.08; let y = PORTRAIT ? PH.textY * H : H * 0.24;
      text('C:\\> whoami', x, y, { size: 22, color: GREEN }); y += (PORTRAIT ? 110 : 138) * S;
      text('PRASHANT', x, y, { size: 132, kind: 'bs', color: GREEN, glow: 26, fit: W * 0.84 }); y += 118 * S;
      text('SAWALE', x, y, { size: 132, kind: 'bs', color: GREEN, glow: 26, fit: W * 0.84 }); y += 66 * S;
      y = wrap("I'm a SaaS motion designer who builds with code and 3D. Product films, explainers, data-driven 3D worlds and documentary-style edits, mostly for brands in health and safety. Every frame on this site is something I made.", x, y, PORTRAIT ? W * 0.84 : W * 0.4, 34 * S, { size: 21, color: '#b9ffd0', glow: 8 });
      // ID tags hanging off the hologram, typed in as it finishes building
      const k = clamp01((holo.uniforms.build.value - 0.75) / 0.25);
      if (anchor && k > 0 && !PORTRAIT) {
        font(15); const tw = ctx.measureText('ROLE // SAAS MOTION DESIGNER').width + 60 * S;
        const [ax, ay] = anchor, lx = Math.min(ax + 70 * S, W * 0.97 - tw), ly = ay - (lx < ax + 60 * S ? 150 : 40) * S;
        ctx.save(); ctx.globalAlpha *= k; ctx.strokeStyle = 'rgba(95,246,255,.7)'; ctx.lineWidth = Math.max(1, 1.5 * S);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(lx, ly); ctx.lineTo(lx + 40 * S, ly); ctx.stroke();
        ctx.fillStyle = '#5ff6ff'; ctx.fillRect(ax - 3 * S, ay - 3 * S, 6 * S, 6 * S); ctx.restore();
        const tags = ['ID   // PRASHANT SAWALE', 'ROLE // SAAS MOTION DESIGNER', 'BASE // INDIA', 'LINK // ' + (Math.floor(time * 2) % 2 ? '● ' : '  ') + 'LIVE'];
        tags.forEach((t2, i) => { const n = Math.floor(clamp01(k * 1.4 - i * 0.12) * t2.length); text(t2.slice(0, n), lx + 50 * S, ly + 6 * S + i * 26 * S, { size: 15, color: i === 3 ? AMBER : '#9ffbff', alpha: k }); });
      }
      const hint = PORTRAIT ? 'drag to turn · tap to re-scan' : (MOBILE ? 'swipe to turn me  ·  tap to re-scan' : 'drag to turn me  ·  click to re-scan');
      text(hint, PORTRAIT ? W / 2 : W * 0.94, PORTRAIT ? (PH.textY - 0.035) * H : H * 0.18, { size: 16, color: 'rgba(95,246,255,.75)', align: PORTRAIT ? 'center' : 'right', fit: W * 0.9 });
      ctx.restore();
    },
    onDown() { drag = { x: pointer.px, s: spin, last: pointer.px, moved: 0 }; },
    onMove() { if (drag) { const nx = pointer.px; drag.moved += Math.abs(nx - drag.last); spin = drag.s + (nx - drag.x) / W * 4; spinV = (nx - drag.last) / W * 4 * 60; drag.last = nx; } },
    onUp() { drag = null; },
    onClick() { rescan(); },
  };
})();

// ---------------- INTERLUDE: phosphor wireframe stars that dodge the cursor
sections.interlude = (() => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x010206);
  const camera = persp(60); camera.position.set(0, 0, 6);
  const ws = O.makeWireStars(); scene.add(ws.group);
  const m3 = new THREE.Vector3();
  return {
    scene, camera,
    update(dt, { tin, tout }) {
      m3.set(pointer.ndc.x * 6, pointer.ndc.y * 3.5, 0);
      const speed = 1 + (1 - tin) * 6 + tout * 8;
      ws.items.forEach((m) => {
        const u = m.userData; m.position.z += u.v * dt * speed;
        if (m.position.z > 6) { m.position.z = -40; m.position.x = (Math.random() - 0.5) * 18; m.position.y = (Math.random() - 0.5) * 10; }
        m.rotation.x += u.rs.x * dt; m.rotation.y += u.rs.y * dt;
        const dx = m.position.x - m3.x, dy = m.position.y - m3.y, d = Math.hypot(dx, dy);
        if (m.position.z > -6 && d < 2.2) { m.position.x += dx / d * dt * 6; m.position.y += dy / d * dt * 6; }
      });
    },
    drawUI(a) {
      ctx.save(); ctx.globalAlpha = a;
      text('STILL NOT', W / 2, H * 0.42, { size: 150, kind: 'bs', align: 'center', color: '#eaf9ff', glow: 30, fit: W * 0.9 });
      text('CONVINCED?', W / 2, H * 0.42 + 140 * S, { size: 150, kind: 'bs', align: 'center', color: '#eaf9ff', glow: 30, fit: W * 0.9 });
      text("I've got one last trick up my sleeve ↓", W / 2, H * 0.42 + 210 * S, { size: 22, align: 'center', color: CYAN, fit: W * 0.84 });
      ctx.restore();
    },
  };
})();

// ---------------- TRICK: a floppy disk you can grab, spin and click
sections.trick = (() => {
  const scene = new THREE.Scene(); scene.environment = envTex; scene.environmentIntensity = 0.6; scene.background = new THREE.Color(0x020308);
  const camera = persp(36); camera.position.set(0, 0, 4.6);
  const fl = O.makeFloppy(); scene.add(fl.group);
  const grid = O.makeGridFloor({ y: -1.5, size: 0.45, fade: 6, opacity: 0.35 }); scene.add(grid);
  const shadow = O.makeBlobShadow(2.4, 1.2, 0.8); shadow.position.y = -1.48; scene.add(shadow);
  const key = new THREE.SpotLight(0xffffff, 40, 12, 0.6, 0.6); key.position.set(-2, 3, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(0x4fb8ff, 3); rim.position.set(2, 1, -3); scene.add(rim);
  const rim2 = new THREE.DirectionalLight(0x52ff8a, 2); rim2.position.set(-3, -1, -2); scene.add(rim2);
  const av = new THREE.Vector2(0.6, 0), q = new THREE.Quaternion(), ax = new THREE.Vector3();
  let drag = null, hover = false, sentT = -9;
  const sendMail = () => { sentT = time; av.set(0, 14); location.href = MAILTO; };
  return {
    scene, camera,
    update(dt, { tin, tout }) { grid.material.uniforms.time.value = time * 0.3;
      if (!drag) { av.multiplyScalar(Math.exp(-dt * 0.9)); if (av.length() < 0.35) av.x = lerp(av.x, 0.35, dt); }
      const sp = av.length();
      if (sp > 1e-4) { ax.set(av.y, av.x, 0).normalize(); q.setFromAxisAngle(ax, sp * dt); fl.group.quaternion.premultiply(q); }
      const e = ease(tin);
      fl.group.position.set(0, (PORTRAIT ? 0.12 : 0.22) + Math.sin(time * 1.2) * 0.05 + (1 - e) * -2, -ease(tout) * 4);
      fl.group.scale.setScalar(lerp(0.4, 1, e) * (PORTRAIT ? 1.0 : 1.02));
      hover = !!pick(camera, [fl.group]); wantPointer = wantPointer || hover || !!drag;
    },
    drawUI(a) {
      ctx.save(); ctx.globalAlpha = a;
      text('ONE LAST TRICK.', W / 2, H * 0.15, { size: 96, kind: 'bs', align: 'center', color: '#eaf9ff', glow: 28, fit: W * 0.9 });
      if (PORTRAIT) { text('This floppy is my inbox.', W / 2, H * 0.15 + 48 * S, { size: 22, align: 'center' }); text('Tap it to email me.', W / 2, H * 0.15 + 82 * S, { size: 22, align: 'center', color: GREEN }); }
      else text('This floppy is my inbox. ' + (MOBILE ? 'Tap' : 'Click') + ' it to email me.', W / 2, H * 0.15 + 48 * S, { size: 22, align: 'center', fit: W * 0.84 });
      // a plain button too, so nobody has to guess that the disk is clickable
      const bw = Math.min(W * 0.84, 440 * S), bh = 58 * S, bx = W / 2 - bw / 2, by = H * (PORTRAIT ? 0.72 : 0.71);
      const hb = hoverIn(bx, by, bw, bh) || hover;
      ctx.fillStyle = hb ? 'rgba(109,255,156,.16)' : 'rgba(0,8,12,.75)'; ctx.fillRect(bx, by, bw, bh);
      box(bx, by, bw, bh, { color: hb ? GREEN : CYAN });
      text('✉  EMAIL ME', W / 2, by + bh * 0.62, { size: 24, kind: 'bs', align: 'center', color: hb ? GREEN : '#eaf9ff' });
      region(bx, by, bw, bh, sendMail, 'email-floppy');
      text(PORTRAIT ? 'prashantsawale81@gmail.com' : 'prashantsawale81@gmail.com  ·  opens your mail app', W / 2, by + bh + 32 * S, { size: 15, align: 'center', color: DIM, fit: W * 0.9 });
      if (time - sentT < 2.5) text('> opening your mail app…', W / 2, by - 28 * S, { size: 17, align: 'center', color: GREEN });
      text(MOBILE ? 'drag to spin it' : 'drag to spin it  ·  click it to send', W / 2, H * (PORTRAIT ? 0.66 : 0.675), { size: 15, align: 'center', color: hover ? GREEN : DIM, fit: W * 0.84 });
      ctx.restore();
    },
    onDown() { drag = { x: pointer.px, y: pointer.py, t: performance.now() }; av.set(0, 0); },
    onMove() {
      if (!drag) return;
      const dx = (pointer.px - drag.x) / W, dy = (pointer.py - drag.y) / H, dtm = Math.max(8, performance.now() - drag.t) / 1000;
      av.set(dx * 9 / dtm * 0.6, dy * 9 / dtm * 0.6).clampLength(0, 25);
      if (av.length() > 1e-4) { ax.set(av.y, av.x, 0).normalize(); q.setFromAxisAngle(ax, Math.hypot(dx, dy) * 6); fl.group.quaternion.premultiply(q); }
      drag.x = pointer.px; drag.y = pointer.py; drag.t = performance.now();
    },
    onUp() { drag = null; },
    onClick() { if (pick(camera, [fl.group])) sendMail(); },
  };
})();

// ---------------- CONTACT: terminal prompt + footer
sections.contact = (() => {
  // "incoming transmission": a radar globe behind, one big email button in the middle
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x010206);
  const camera = persp(50); camera.position.set(0, 0, 5);
  const stars = O.makeStars(700, 30); scene.add(stars);
  const globe = O.makeWireGlobe(2.1); globe.position.set(0, 0, -2.5); globe.rotation.z = 0.35; scene.add(globe);
  globe.children[0].material.opacity = 0.35; globe.children[0].material.color.multiplyScalar(0.45);
  const grid = O.makeGridFloor({ color: 0x5dff9a, y: -2, size: 0.6, fade: 9, opacity: 0.3 }); scene.add(grid);
  let t0 = 0, copiedT = -9, cueYv = null;
  const EMAIL = 'prashantsawale81@gmail.com';
  return {
    scene, camera,
    enter() { t0 = time; },
    cueY() { return cueYv; },
    update(dt) { stars.rotation.y += dt * 0.01; globe.rotation.y += dt * 0.18; grid.material.uniforms.time.value = time; globe.position.y = PORTRAIT ? 0.6 : 0; },
    drawUI(a) {
      ctx.save(); ctx.globalAlpha = a;
      const el = time - t0, cx = W / 2, k = (d, len = 0.5) => ease(clamp01((el - d) / len));
      let y = H * (PORTRAIT ? 0.19 : 0.2);
      // header: blinking transmission tag + signal bars
      const on = Math.floor(time * 2) % 2;
      font(17); const hw = ctx.measureText('INCOMING TRANSMISSION').width / 2;
      ctx.fillStyle = on ? '#ff4d4d' : 'rgba(255,77,77,.3)'; ctx.beginPath(); ctx.arc(cx - hw - 22 * S, y - 6 * S, 6 * S, 0, 7); ctx.fill();
      text('INCOMING TRANSMISSION', cx, y, { size: 17, align: 'center', color: AMBER });
      for (let i = 0; i < 4; i++) { const hh = (6 + i * 5) * S, lit = i < 1 + Math.floor((Math.sin(time * 3) * 0.5 + 0.5) * 4); ctx.fillStyle = lit ? AMBER : 'rgba(255,179,71,.25)'; ctx.fillRect(cx + hw + 16 * S + i * 9 * S, y - hh, 5 * S, hh); }
      y += (PORTRAIT ? 120 : 130) * S;
      ctx.save(); ctx.globalAlpha *= k(0.1);
      text('GOT A PROJECT?', cx, y, { size: 120, kind: 'bs', align: 'center', color: '#eaf9ff', glow: 26, fit: W * 0.9 }); y += (PORTRAIT ? 100 : 112) * S;
      text("LET'S TALK.", cx, y, { size: 120, kind: 'bs', align: 'center', color: GREEN, glow: 34, fit: W * 0.9 });
      ctx.restore();
      y += (PORTRAIT ? 60 : 70) * S;
      // oscilloscope line between headline and button
      ctx.save(); ctx.strokeStyle = 'rgba(109,255,156,.55)'; ctx.lineWidth = Math.max(1, 1.5 * S); ctx.beginPath();
      const ow = Math.min(W * 0.8, 820 * S);
      for (let i = 0; i <= 120; i++) { const u = i / 120, px = cx - ow / 2 + u * ow, env = Math.sin(u * Math.PI);
        const py = y + env * (Math.sin(u * 40 - time * 7) * 7 + Math.sin(u * 13 + time * 2.3) * 5) * S * (1 + 0.6 * Math.sin(time * 1.3));
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
      ctx.stroke(); ctx.restore();
      y += (PORTRAIT ? 46 : 52) * S;
      // THE button
      const bw = Math.min(W * (PORTRAIT ? 0.88 : 0.6), 760 * S), bh = (PORTRAIT ? 118 : 112) * S, bx = cx - bw / 2, by = y, kk = k(0.45);
      const hv = hoverIn(bx, by, bw, bh), pulse = 0.5 + 0.5 * Math.sin(time * 3);
      ctx.save(); ctx.globalAlpha *= kk;
      ctx.shadowColor = GREEN; ctx.shadowBlur = (hv ? 40 : 14 + pulse * 16) * S;
      ctx.fillStyle = hv ? 'rgba(109,255,156,.92)' : 'rgba(4,22,14,.88)'; ctx.fillRect(bx, by, bw, bh); ctx.shadowBlur = 0;
      ctx.strokeStyle = GREEN; ctx.lineWidth = Math.max(2, 2.5 * S); ctx.setLineDash([14 * S, 8 * S]); ctx.lineDashOffset = -time * 40 * S;
      ctx.strokeRect(bx - 6 * S, by - 6 * S, bw + 12 * S, bh + 12 * S); ctx.setLineDash([]);
      const ink = hv ? '#02140a' : '#eaf9ff';
      text('✉  SEND ME AN EMAIL  →', cx, by + bh * 0.47, { size: 34, kind: 'bs', align: 'center', color: ink, fit: bw - 40 * S });
      const n = Math.floor(clamp01((el - 0.7) / 1.2) * EMAIL.length);
      text(EMAIL.slice(0, n) + (n < EMAIL.length && on ? '█' : ''), cx, by + bh * 0.8, { size: 18, align: 'center', color: hv ? '#02140a' : GREEN, fit: bw - 40 * S });
      ctx.restore();
      region(bx - 6 * S, by - 6 * S, bw + 12 * S, bh + 12 * S, () => { location.href = MAILTO; }, 'contact-mail');
      y = by + bh + (PORTRAIT ? 44 : 50) * S;
      // two quiet secondary options
      const opts = [
        { t: '◎  INSTAGRAM  @prashfeels', act: () => window.open('https://instagram.com/prashfeels', '_blank'), id: 'contact-ig' },
        { t: copiedT > time - 2 ? '✓  EMAIL COPIED' : '⧉  COPY EMAIL', act: () => { navigator.clipboard?.writeText(EMAIL).catch(() => {}); copiedT = time; }, id: 'contact-copy' },
      ];
      font(17); const ow2 = opts.map((o) => ctx.measureText(o.t).width + 44 * S), oh = Math.max(46 * S, 46 * CSSPX), g2 = 18 * S;
      const total = PORTRAIT ? Math.max(...ow2) : ow2[0] + ow2[1] + g2;
      opts.forEach((o, i) => {
        const w = PORTRAIT ? Math.min(bw, Math.max(...ow2)) : ow2[i];
        const ox = PORTRAIT ? cx - w / 2 : cx - total / 2 + (i ? ow2[0] + g2 : 0), oy = PORTRAIT ? y + i * (oh + 12 * S) : y;
        const h2 = hoverIn(ox, oy, w, oh);
        ctx.save(); ctx.globalAlpha *= k(0.7 + i * 0.12);
        ctx.fillStyle = h2 ? 'rgba(166,235,255,.14)' : 'rgba(2,10,16,.7)'; ctx.fillRect(ox, oy, w, oh);
        box(ox, oy, w, oh, { color: h2 ? '#fff' : (i ? AMBER : CYAN) });
        text(o.t, ox + w / 2, oy + oh * 0.64, { size: 17, align: 'center', color: h2 ? '#fff' : (i ? AMBER : CYAN) });
        ctx.restore();
        region(ox, oy, w, oh, o.act, o.id);
      });
      cueYv = PORTRAIT ? y + 2 * (oh + 12 * S) + 34 * S : null;
      // footer
      const fy = H * (PORTRAIT ? 0.92 : 0.9);
      text('© 2026 Prashant Sawale', PORTRAIT ? cx : W * 0.06, fy, { size: 15, color: DIM, align: PORTRAIT ? 'center' : 'left' });
      font(15); const tw = ctx.measureText('▲ BACK TO TOP').width + 40 * S, th = Math.max(42 * S, 44 * CSSPX), tx = PORTRAIT ? cx - tw / 2 : W * 0.94 - tw, ty = PORTRAIT ? fy - th - 34 * S : fy - th * 0.68, th2 = hoverIn(tx, ty, tw, th);
      box(tx, ty, tw, th, { color: th2 ? '#fff' : CYAN });
      text('▲ BACK TO TOP', tx + tw / 2, ty + th * 0.64, { size: 15, align: 'center', color: th2 ? '#fff' : CYAN });
      region(tx, ty, tw, th, () => go('hero'), 'back-to-top');
      ctx.restore();
    },
  };
})();

// ---------------- VOID: a secret last section. A red button nobody should press.
// Pressing it starts a countdown (abortable), then plays one of four random endings and reboots to home.
sections.void = (() => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x000000);
  const camera = persp(60); camera.position.set(0, 0, 5);
  const stars = O.makeStars(900, 30); scene.add(stars);
  const CAPS = ['DO NOT PRESS', "SERIOUSLY. DON'T.", 'PRESS FOR CHAOS', 'EXPERIMENTAL. UNSTABLE.', 'TOTALLY SAFE BUTTON'];
  const SUBS = ['this button has not been tested', 'warranty void if pressed', 'the intern built this one', 'results may vary. wildly.', 'last pressed: never'];
  const ENDS = ['panic'];   // the user's pick: kernel panic only (warp, wormhole and singularity drawings kept below, unused)
  const MSG = { warp: 'HYPERSPACE JUMP ENGAGED', panic: 'PRASH-OS KERNEL PANIC', wormhole: 'ENTERING WORMHOLE', singularity: 'SINGULARITY DETECTED' };
  let beeps = 0, state = 'idle', st = 0, end = 'panic', cap = 0, abortT = -9, wiggle = 0, hold = 0, dropT = -9, plate = null, latch = -1;
  let pts = [];
  const pick = () => {
    let last = ''; try { last = localStorage.getItem('ps_end') || ''; } catch (_) { /* private mode */ }
    const opts = ENDS.length > 1 ? ENDS.filter((e) => e !== last) : ENDS, e = opts[(Math.random() * opts.length) | 0];
    try { localStorage.setItem('ps_end', e); } catch (_) { /* private mode */ }
    return e;
  };
  const press = () => { if (state !== 'idle') return; state = 'count'; st = time; end = pick(); flashV = 0.4; hold = 0; SFX.charge(0); SFX.beep(81, 0.18); beeps = 1; };
  const abort = () => { if (state !== 'count') return; state = 'idle'; abortT = time; };
  const seedPts = () => { pts = Array.from({ length: 420 }, () => ({ a: Math.random() * 7, r: Math.random(), z: Math.random(), c: (Math.random() * 3) | 0, ch: rg() })); };
  return {
    scene, camera,
    charging() { return hold > 0.05 || state !== 'idle'; },
    enter() { state = 'idle'; hold = 0; cap = (Math.random() * CAPS.length) | 0; seedPts(); },
    update(dt) {
      stars.rotation.z += dt * (state === 'fx' && end === 'warp' ? 0.6 : 0.02);
      camera.position.z = state === 'fx' && end === 'warp' ? Math.max(-20, 5 - Math.pow(time - st, 2) * 6) : 5;
      if (state === 'count' && time - st >= beeps && beeps < 3) { beeps++; SFX.beep(81, 0.18); }
      if (state === 'count' && time - st > 3) { state = 'fx'; st = time; flashV = 0.8; SFX.crash(); }
      if (state === 'fx' && time - st > 3.6 && !swap) { state = 'done'; flashV = 1; startSwap('boot'); }
      wiggle = Math.max(0, wiggle - dt);
      // holding the plate charges it; letting go drains it
      const inside = plate && hoverIn(plate[0], plate[1], plate[2], plate[3]);
      if (pointer.down && inside && latch !== pointer.t0 && performance.now() - pointer.t0 < 400) latch = pointer.t0;   // this touch started on the plate
      const over = plate && pointer.down && (inside || (MOBILE && latch === pointer.t0));   // phones: a drifting thumb keeps charging
      SFX.charge(state === 'idle' && hold > 0.02 && cur === 'void' ? hold : 0);
      if (state === 'idle') { if (over) { hold += dt / 1.5; if (hold >= 1) press(); } else if (hold > 0) { if (hold > 0.25 && !pointer.down) dropT = time; hold = Math.max(0, hold - dt * 2.5); } }
    },
    drawUI(a) {
      ctx.save(); ctx.globalAlpha = a;
      const cx = W / 2, cy = H * (PORTRAIT ? 0.46 : 0.5), t = time - st, R = PORTRAIT ? W * 0.29 : Math.min(W, H) * 0.19;
      if (state === 'idle' || state === 'count') {
        // hazard stripes behind the button
        if (state === 'count') { ctx.fillStyle = `rgba(255,30,30,${0.18 + 0.16 * Math.sin(time * 18)})`; ctx.fillRect(0, 0, W, H); }
        text(state === 'count' ? 'SELF-DESTRUCT SEQUENCE ARMED' : (PORTRAIT ? '[ CLASSIFIED ]' : '[ CLASSIFIED ] · YOU WERE NOT SUPPOSED TO FIND THIS'), cx, H * 0.17, { size: 18, align: 'center', color: state === 'count' ? '#ff5a5a' : AMBER, fit: W * 0.9 });
        // the control: a chamfered console plate. Hold it to charge; let go early and it drains.
        const RED = '#ff4d4d', shake = (state === 'count' ? 5 : hold * 4 + Math.sin(wiggle * 40) * 6 * wiggle) * S;
        const pw = Math.min(W * (PORTRAIT ? 0.86 : 0.5), 620 * S), ph = (PORTRAIT ? 150 : 140) * S, c = 22 * S;
        const px = cx - pw / 2 + (Math.random() - 0.5) * shake, py = cy - ph / 2 + (Math.random() - 0.5) * shake;
        const pad = MOBILE ? 28 * CSSPX : 6 * S; plate = [cx - pw / 2 - pad, cy - ph / 2 - pad, pw + 2 * pad, ph + 2 * pad];   // steady, padded hit area
        const chamfer = (x, y, w, h, k) => { ctx.beginPath(); ctx.moveTo(x + k, y); ctx.lineTo(x + w - k, y); ctx.lineTo(x + w, y + k); ctx.lineTo(x + w, y + h - k); ctx.lineTo(x + w - k, y + h); ctx.lineTo(x + k, y + h); ctx.lineTo(x, y + h - k); ctx.lineTo(x, y + k); ctx.closePath(); };
        // outer bracket + labels
        ctx.save(); ctx.strokeStyle = 'rgba(166,235,255,.35)'; ctx.lineWidth = Math.max(1, 1.2 * S); chamfer(px - 14 * S, py - 14 * S, pw + 28 * S, ph + 28 * S, c + 10 * S); ctx.stroke(); ctx.restore();
        text(PORTRAIT ? 'PROTOCOL 07' : 'PROTOCOL 07 // SELF-DESTRUCT', px - 14 * S, py - 26 * S, { size: 13, color: DIM, fit: pw * 0.62 });
        text(state === 'count' ? 'ARMED' : hold > 0.02 ? 'CHARGING ' + Math.round(hold * 100) + '%' : 'STANDBY', px + pw + 14 * S, py - 26 * S, { size: 13, align: 'right', color: hold > 0.02 || state === 'count' ? RED : AMBER });
        // glass body
        ctx.save(); chamfer(px, py, pw, ph, c); ctx.fillStyle = 'rgba(30,4,6,.82)'; ctx.fill(); ctx.clip();
        // charge fill with moving hazard stripes
        const fill = state === 'count' ? 1 : hold;
        if (fill > 0) {
          ctx.fillStyle = `rgba(255,40,40,${0.35 + 0.25 * fill})`; ctx.fillRect(px, py, pw * fill, ph);
          ctx.strokeStyle = 'rgba(0,0,0,.28)'; ctx.lineWidth = 10 * S;
          for (let k = -ph; k < pw * fill + ph; k += 28 * S) { const o = (time * 60 * S) % (28 * S); ctx.beginPath(); ctx.moveTo(px + k + o, py + ph); ctx.lineTo(px + k + o + ph, py); ctx.stroke(); }
        }
        // idle shimmer sweep
        if (state === 'idle' && hold < 0.02) { const sx2 = px + ((time * 0.35) % 1.4 - 0.2) * pw; const g = ctx.createLinearGradient(sx2 - 60 * S, 0, sx2 + 60 * S, 0); g.addColorStop(0, 'rgba(255,77,77,0)'); g.addColorStop(0.5, 'rgba(255,77,77,.16)'); g.addColorStop(1, 'rgba(255,77,77,0)'); ctx.fillStyle = g; ctx.fillRect(px, py, pw, ph); }
        ctx.restore();
        // edge + segment ticks
        const hv = hoverIn(px, py, pw, ph) && state === 'idle';
        ctx.save(); ctx.shadowColor = RED; ctx.shadowBlur = (12 + (hv ? 16 : 0) + fill * 30 + 8 * Math.sin(time * 4)) * S;
        ctx.strokeStyle = RED; ctx.lineWidth = Math.max(2, 2.5 * S); chamfer(px, py, pw, ph, c); ctx.stroke(); ctx.restore();
        const segs = 24;
        for (let i = 0; i < segs; i++) { const on = i / segs < fill; ctx.fillStyle = on ? '#fff' : 'rgba(255,77,77,.35)'; ctx.fillRect(px + c + i * (pw - 2 * c) / segs, py + ph - 14 * S, (pw - 2 * c) / segs - 3 * S, 5 * S); }
        // label
        if (state === 'count') text(String(Math.max(1, 3 - Math.floor(t))), cx, py + ph * 0.66, { size: 110, kind: 'bs', align: 'center', color: '#fff', glow: 30 });
        else text(MOBILE ? 'HOLD TO EXECUTE' : 'HOLD TO EXECUTE', cx, py + ph * 0.6, { size: 64, kind: 'bs', align: 'center', color: fill > 0.5 ? '#fff' : RED, glow: 18, fit: pw - 60 * S });
        if (state === 'idle') {
          text(CAPS[cap], cx, py - 80 * S, { size: 54, kind: 'bs', align: 'center', color: '#eaf9ff', glow: 22, fit: W * 0.9 });
          const quip = time - abortT < 3 ? 'Aborted. Wise. Or are you just scared?' : time - dropT < 2.5 ? 'Chicken.' : SUBS[cap];
          text(quip, cx, py + ph + 52 * S, { size: 17, align: 'center', color: time - abortT < 3 || time - dropT < 2.5 ? GREEN : DIM, fit: W * 0.9 });
          region(px, py, pw, ph, () => {}, 'red-button');
        } else {
          const aw = 220 * S, ah = Math.max(48 * S, 48 * CSSPX), ax = cx - aw / 2, ay = py + ph + 40 * S, ha = hoverIn(ax, ay, aw, ah);
          ctx.fillStyle = ha ? 'rgba(255,255,255,.15)' : 'rgba(0,0,0,.6)'; ctx.fillRect(ax, ay, aw, ah);
          box(ax, ay, aw, ah, { color: ha ? '#fff' : RED });
          text('✕ ABORT', cx, ay + ah * 0.64, { size: 20, align: 'center', color: ha ? '#fff' : RED });
          region(ax, ay, aw, ah, abort, 'abort');
        }
      } else if (state === 'fx') {
        const k = clamp01(t / 3.2);
        ctx.fillStyle = '#000'; ctx.globalAlpha = a * Math.min(1, t * 2); ctx.fillRect(0, 0, W, H); ctx.globalAlpha = a;
        if (end === 'warp') {
          // star streaks accelerating out of the centre
          ctx.lineCap = 'round';
          pts.forEach((p) => {
            const sp = 0.2 + Math.pow(k, 2) * 3, z = (p.z + t * sp) % 1, d0 = Math.pow(z, 3) * W, d1 = Math.pow(Math.max(0, z - 0.04 - k * 0.2), 3) * W;
            ctx.strokeStyle = ['#bff6ff', '#6dff9c', '#ffffff'][p.c]; ctx.lineWidth = Math.max(1, z * 3 * S); ctx.globalAlpha = a * z;
            ctx.beginPath(); ctx.moveTo(cx + Math.cos(p.a) * d1, cy + Math.sin(p.a) * d1); ctx.lineTo(cx + Math.cos(p.a) * d0, cy + Math.sin(p.a) * d0); ctx.stroke();
          });
          ctx.globalAlpha = a; if (k > 0.85) { ctx.fillStyle = `rgba(255,255,255,${(k - 0.85) / 0.15})`; ctx.fillRect(0, 0, W, H); }
        } else if (end === 'wormhole') {
          for (let i = 0; i < 26; i++) {
            const z = ((i / 26) + t * (0.35 + k)) % 1, s = Math.pow(z, 2.4) * Math.max(W, H) * 1.2, rot = t * 1.5 + i * 0.25;
            ctx.save(); ctx.translate(cx + Math.sin(t * 2 + i) * 20 * S * k, cy + Math.cos(t * 1.7 + i) * 20 * S * k); ctx.rotate(rot);
            ctx.strokeStyle = [GREEN, CYAN, AMBER][i % 3]; ctx.lineWidth = Math.max(1, 3 * z * S); ctx.globalAlpha = a * z;
            const sides = 6; ctx.beginPath(); for (let j = 0; j <= sides; j++) { const an = j / sides * Math.PI * 2; ctx.lineTo(Math.cos(an) * s, Math.sin(an) * s); } ctx.stroke(); ctx.restore();
          }
        } else if (end === 'singularity') {
          // the page's own letters spiral into a black hole
          const hole = R * (0.25 + k * 0.6);
          pts.forEach((p) => {
            const r = (1 - Math.min(1, k * 1.3 + p.r * 0.2)) * p.r * Math.max(W, H) * 0.7 + hole, an = p.a + t * (1 + 3 / (r / R + 0.2));
            ctx.globalAlpha = a * Math.min(1, r / (hole * 2)); text(p.ch, cx + Math.cos(an) * r, cy + Math.sin(an) * r * 0.55, { size: 16, align: 'center', color: [GREEN, CYAN, AMBER][p.c] });
          });
          ctx.globalAlpha = a; ctx.strokeStyle = AMBER; ctx.lineWidth = 4 * S; ctx.shadowColor = AMBER; ctx.shadowBlur = 30 * S;
          ctx.beginPath(); ctx.ellipse(cx, cy, hole * 1.4, hole * 0.5, 0, 0, 7); ctx.stroke(); ctx.shadowBlur = 0;
          ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(cx, cy, hole, 0, 7); ctx.fill();
        } else {
          // kernel panic: hex dump racing past, screen tearing into slices
          ctx.fillStyle = '#0a1a8a'; ctx.globalAlpha = a * 0.9; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = a;
          const lh = 20 * S, rows = Math.ceil(H / lh);
          for (let r = 0; r < rows; r++) {
            const off = (Math.random() < 0.15 * k ? (Math.random() - 0.5) * 80 * S : 0);
            let line = ''; for (let j = 0; j < 8; j++) line += ((Math.random() * 0xffffffff) >>> 0).toString(16).padStart(8, '0').toUpperCase() + ' ';
            text(line, 20 * S + off, r * lh + ((t * 400 * S) % lh), { size: 13, color: 'rgba(200,220,255,.35)' });
          }
          text(':( PRASH-OS RAN INTO TOO MUCH CREATIVITY', cx, H * 0.42, { size: 34, kind: 'bs', align: 'center', color: '#fff', fit: W * 0.9 });
          text('error 0xC0FFEE · motion levels exceeded safe limits', cx, H * 0.42 + 44 * S, { size: 17, align: 'center', color: '#cfe0ff', fit: W * 0.9 });
          text('rebooting in ' + Math.max(0, 3.6 - t).toFixed(1) + 's…', cx, H * 0.42 + 80 * S, { size: 17, align: 'center', color: '#fff' });
        }
        if (end !== 'panic') text(MSG[end], cx, H * 0.86, { size: 22, align: 'center', color: '#fff', glow: 12, fit: W * 0.9 });
      }
      ctx.restore();
    },
    busy() { return state === 'fx'; },
    force(e) { end = e; state = 'fx'; st = time; },   // test hook
    onClick() { if (state === 'idle') wiggle = 0.6; },
    onKey(e) { if (e.key === 'Enter' && state === 'idle') { press(); return true; } if (e.key === 'Escape') { abort(); return true; } return false; },
  };
})();

// ------------------------------------------------------------------ chrome: header + side pager
// Thin instrument layer: crop marks, section tag, timecode, live readouts.
const hudNames = { hero: 'HOME', work: 'SELECTED WORK', tv: 'ON AIR', process: 'BEHIND THE FRAME', about: 'WHOAMI', interlude: 'INTERMISSION', trick: 'BONUS.EXE', contact: 'CONTACT', void: '??? CLASSIFIED' };
let fpsS = 60;
// sound on/off + DEGAUSS, bottom right on every page
function audioButtons(m, by) {
  const yb = PORTRAIT ? H - m - 22 * S : by - 50 * S, xr = W - m - (PORTRAIT ? 4 : 30) * S, fs = PORTRAIT ? 15 : 13;
  const w1 = hudButton(isMuted() ? '♪ SOUND OFF' : '♪ SOUND ON', xr, yb, () => setMuted(!isMuted()), { size: fs, color: isMuted() ? DIM : GREEN, id: 'sound' });
  hudButton('DEGAUSS', xr - w1 - 10 * S, yb, () => { degaussV = 1; SFX.degauss(); flashV = Math.max(flashV, 0.25); }, { size: fs, color: AMBER, id: 'degauss' });
}
function drawHUD() {
  const m = W * 0.03, L = 22 * S, lw = Math.max(1, Math.round(2 * S));
  ctx.fillStyle = 'rgba(166,235,255,.55)';
  [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]].forEach(([x, y, sx, sy]) => {
    ctx.fillRect(sx > 0 ? x : x - L, y - (sy > 0 ? 0 : lw), L, lw); ctx.fillRect(x - (sx > 0 ? 0 : lw), sy > 0 ? y : y - L, lw, L);
  });
  const i = order.indexOf(cur);
  if (PORTRAIT) { const f = Math.floor(time * 25); if (Math.floor(time * 1.4) % 2) { ctx.fillStyle = '#ff4d4d'; ctx.fillRect(Math.round(m + 4 * S), Math.round(H - m - 20 * S), 5, 5); } text('REC  ' + String(Math.floor(f / 25) % 60).padStart(2, '0') + ':' + String(f % 25).padStart(2, '0'), m + 34 * S, H - m - 12 * S, { size: 14, color: AMBER }); audioButtons(m, 0); return; }
  text('[' + String(i + 1).padStart(2, '0') + '] ' + (hudNames[cur] || ''), W * 0.05, 52 * S + 50 * S, { size: 14, color: AMBER });
  const f = Math.floor(time * 25), tc = [Math.floor(f / 90000) % 24, Math.floor(f / 1500) % 60, Math.floor(f / 25) % 60, f % 25].map((n) => String(n).padStart(2, '0')).join(':');
  const by = H - m - 10 * S;
  if (Math.floor(time * 1.4) % 2) { ctx.fillStyle = '#ff4d4d'; ctx.fillRect(Math.round(m + 30 * S), Math.round(by - 11 * S), Math.max(3, Math.round(9 * S)), Math.max(3, Math.round(9 * S))); }
  text('REC   TC ' + tc, m + 48 * S, by, { size: 14, color: AMBER });
  text(Math.round(fpsS) + ' FPS  ·  ' + crtMat.uniforms.dev.value.x + '×' + crtMat.uniforms.dev.value.y + '  ·  PG ' + String(i + 1).padStart(2, '0'), W - m - 30 * S, by, { size: 14, color: DIM, align: 'right' });
  audioButtons(m, by);
  ctx.save(); ctx.translate(m + 12 * S, H / 2); ctx.rotate(-Math.PI / 2);
  text('PRASH-OS v2.6  //  MOTION PORTFOLIO  //  2026', 0, 0, { size: 12, color: 'rgba(255,179,71,.4)', align: 'center' });
  ctx.restore();
}
// "what's next" cue at the bottom of every section: tells phone users to swipe up, desktop users to scroll.
// It is also a button. On Work it turns amber once the visitor reaches the last project.
const MAILTO = 'mailto:prashantsawale81@gmail.com?subject=' + encodeURIComponent('Project enquiry via your portfolio');
const nextNames = { work: 'ON AIR', tv: 'BEHIND THE FRAME', process: 'ABOUT ME', about: 'INTERMISSION', interlude: 'BONUS ROUND', trick: 'CONTACT', contact: '??? CLASSIFIED' };
function drawNextCue(a) {
  const nx = nextNames[cur]; if (!nx || trans || swap || menuOpen) return;
  const last = cur === 'work' && sections.work.atEnd?.();
  const col = last ? AMBER : 'rgba(166,235,255,.85)';
  const label = MOBILE ? (last ? 'SEEN THEM ALL?  SWIPE UP FOR ' + nx : 'SWIPE UP  ·  NEXT: ' + nx) : 'SCROLL  ·  NEXT: ' + nx;
  const fs = MOBILE ? 21 : 15;
  const cy = sections[cur].cueY?.() ?? (PORTRAIT ? H - 92 * S : H - 112 * S), bob = Math.sin(time * 4) * 4 * S;
  ctx.save(); ctx.globalAlpha = a * (MOBILE ? 0.9 + 0.1 * Math.sin(time * 3) : 0.75 + 0.25 * Math.sin(time * 3));
  font(fs); const tw = Math.min(ctx.measureText(label).width, W * 0.9 - 70 * S);
  const bw = tw + 70 * S, bh = (MOBILE ? 50 : 40) * S, bx = W / 2 - bw / 2, by = cy - bh / 2;
  ctx.fillStyle = 'rgba(0,6,10,.7)'; ctx.fillRect(bx, by, bw, bh);
  box(bx, by, bw, bh, { color: col });
  // chevrons
  ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.5, 2 * S);
  [0, 1].forEach((k) => { const ax = bx + 24 * S, ay = cy + (MOBILE ? 4 : -4) * S - bob * (MOBILE ? 1 : -1) + k * (MOBILE ? -7 : 7) * S, d = MOBILE ? -6 * S : 6 * S;
    ctx.beginPath(); ctx.moveTo(ax - 7 * S, ay); ctx.lineTo(ax, ay + d); ctx.lineTo(ax + 7 * S, ay); ctx.stroke(); });
  text(label, bx + 44 * S, cy + 6 * S, { size: fs, color: col, fit: tw });
  ctx.restore();
  region(bx, by, bw, bh, () => step(1), 'next-section');
}
function drawChrome(a) {
  if (cur === 'boot' || cur === 'project' || (cur === 'void' && sections.void.busy())) return;
  ctx.save(); ctx.globalAlpha = a;
  const y = 52 * S;
  link('PRASHANT*SAWALE', W * 0.05, y, () => { menuOpen = false; go('hero'); }, { size: 34, kind: 'bs', color: '#eaf9ff' });
  if (PORTRAIT) {
    // three-bar menu button, big enough to hit with a thumb
    const bw = 30 * S * 1.6, bx = W * 0.95 - bw, by = y - 20 * S * 1.4;
    ctx.fillStyle = menuOpen ? GREEN : CYAN;
    for (let i = 0; i < 3; i++) ctx.fillRect(Math.round(bx), Math.round(by + i * 10 * S * 1.4), Math.round(bw), Math.max(2, Math.round(3 * S * 1.4)));
    region(bx - 16 * S, by - 20 * S, bw + 32 * S, 70 * S, () => { menuOpen = !menuOpen; });
  } else {
    let x = W * 0.95;
    ['contact', 'about', 'work'].forEach((k) => { const w = link(navNames[k], x, y, () => go(k), { size: 18, align: 'right', color: cur === k ? GREEN : CYAN }); x -= w + 34 * S; });
  }
  ctx.fillStyle = 'rgba(166,235,255,.18)'; ctx.fillRect(W * 0.05, y + 22 * S, W * 0.9, 1.2 * S);
  drawHUD();
  drawNextCue(a);
  if (PORTRAIT && menuOpen) {
    ctx.fillStyle = 'rgba(0,4,8,.92)'; ctx.fillRect(0, y + 30 * S, W, H);
    ['hero', 'work', 'about', 'contact'].forEach((k, i) => {
      const ly = H * 0.3 + i * 120 * S;
      text('0' + (i + 1), W * 0.1, ly - 52 * S, { size: 16, color: AMBER });
      link(k === 'hero' ? 'HOME' : navNames[k], W * 0.1, ly, () => { menuOpen = false; go(k); }, { size: 84, kind: 'bs', color: cur === k ? GREEN : '#eaf9ff' });
    });
    text('prashantsawale81@gmail.com', W * 0.1, H * 0.86, { size: 18, color: DIM });
  }
  if (PORTRAIT) { ctx.restore(); return; }
  order.forEach((k, i) => {
    const px = W - 26 * S, py = H / 2 + (i - (order.length - 1) / 2) * 24 * S, on = k === cur;
    ctx.fillStyle = on ? GREEN : 'rgba(166,235,255,.4)'; ctx.fillRect(px - (on ? 6 : 3) * S, py - 1.5 * S, (on ? 12 : 6) * S, 3 * S);
    region(px - 12 * S, py - 10 * S, 24 * S, 20 * S, () => go(k), 'dot:' + k);
  });
  ctx.restore();
}

// ------------------------------------------------------------------ resize
let QUALITY = 1;   // render-resolution multiplier, tuned live from the frame rate (see perf in frame())
let VW = innerWidth, VH = innerHeight;   // the part of the screen the visitor can actually see
function resize() {
  const vv = window.visualViewport;
  const use = vv && vv.scale < 1.01;   // ignore pinch-zoom
  VW = Math.round(use ? vv.width : innerWidth); VH = Math.round(use ? vv.height : innerHeight);
  canvas.style.width = VW + 'px'; canvas.style.height = VH + 'px';
  // Real device pixels for the 3D scene and the CRT pass; the 2D interface is drawn at
  // roughly 600 rows and scaled up by a whole number with no smoothing, so every letter
  // is made of hard, visible pixels like an old terminal.
  const dpr = Math.max(0.75, Math.min(devicePixelRatio || 1, MOBILE ? 1.6 : 2560 / VW) * QUALITY);
  const DW = Math.round(VW * dpr), DH = Math.round(VH * dpr);
  PIX = Math.max(1, Math.round(DH / 600));
  CSSPX = dpr / PIX;
  W = Math.floor(DW / PIX); H = Math.floor(DH / PIX); PORTRAIT = W / H < 0.85; S = PORTRAIT ? Math.min(H / 1080, W / 700) : H / 1080;
  renderer.setSize(DW, DH, false);
  rtScene.setSize(DW, DH); rtA.setSize(DW, DH); rtB.setSize(DW, DH);
  ui.width = W; ui.height = H; uiTex.dispose(); uiTex = makeUITex(); composeMat.uniforms.tUI.value = uiTex; crtMat.uniforms.tUI.value = uiTex;
  crtMat.uniforms.res.value.set(DW, DH); crtMat.uniforms.dev.value.set(DW, DH); crtMat.uniforms.pix.value = PIX;
  dotCache.clear();
  pointer.px = pointer.u * W; pointer.py = (1 - pointer.v) * H;   // toolbar show/hide resizes mid-touch
  Object.values(sections).forEach((s) => { s.camera.aspect = W / H; s.camera.updateProjectionMatrix(); });
}
addEventListener('resize', resize); window.visualViewport?.addEventListener('resize', () => { const vv = visualViewport; if (Math.abs(vv.width - VW) > 1 || Math.abs(vv.height - VH) > 1) resize(); }); resize();

// ------------------------------------------------------------------ input
function setPointer(e) {
  const u = e.clientX / VW, v = 1 - e.clientY / VH;
  const [cu, cv] = barrel(u, v);
  pointer.seen = true; pointer.u = cu; pointer.v = cv; pointer.px = cu * W; pointer.py = (1 - cv) * H; pointer.ndc.set(cu * 2 - 1, cv * 2 - 1);
}
canvas.addEventListener('pointermove', (e) => {
  setPointer(e);
  if (pointer.down) { pointer.moved += Math.hypot(e.clientX - pointer.lx, e.clientY - pointer.ly); pointer.lx = e.clientX; pointer.ly = e.clientY; if (!trans) sections[cur].onMove?.(); }
});
canvas.addEventListener('pointerdown', (e) => {
  setPointer(e); try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* not every pointer can be captured */ }
  Object.assign(pointer, { down: true, moved: 0, lx: e.clientX, ly: e.clientY, sx: e.clientX, sy: e.clientY, t0: performance.now() });
  playAll([heroVid.v]);
  if (!trans && !regions.some((r) => hoverIn(r.x, r.y, r.w, r.h))) sections[cur].onDown?.();
});
['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((t) => addEventListener(t, () => { if (!isMuted()) unlock(); }, { capture: true, passive: true }));
canvas.addEventListener('pointercancel', () => { pointer.down = false; sections[cur].onUp?.(); });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerup', (e) => {
  const wasDown = pointer.down; setPointer(e); pointer.down = false;
  if (cur === 'boot') { sections.boot.skip(); return; }
  if (trans || !wasDown) return;
  if (menuOpen) { if (pointer.moved < (e.pointerType === 'touch' ? 30 : 7)) { const r = regions.slice().reverse().find((r) => hoverIn(r.x, r.y, r.w, r.h)); if (r) r.onClick(); else menuOpen = false; } return; }
  const s = sections[cur], held = s.busyDrag?.(); s.onUp?.();
  const dy = e.clientY - pointer.sy, dx = e.clientX - pointer.sx;
  if (e.pointerType === 'touch' && Math.abs(dy) > Math.max(90, VH * 0.12) && Math.abs(dy) > Math.abs(dx) * 2) { if (cur !== 'project' && !held && !(cur === 'void' && sections.void.charging?.())) step(dy < 0 ? 1 : -1); return; }
  const quick = performance.now() - pointer.t0 < 450;
  if (e.pointerType === 'touch' && Math.hypot(dx, dy) > (quick ? 30 : 22)) return;   // a real drag is never a tap
  const tapSlop = e.pointerType === 'touch' ? (quick ? 30 : 22) : 7;
  if (Math.hypot(dx, dy) < tapSlop || pointer.moved < 7) {
    const r = regions.slice().reverse().find((r) => hoverIn(r.x, r.y, r.w, r.h));
    if (r) r.onClick(); else if (menuOpen) menuOpen = false; else s.onClick?.();
  }
});
let wheelAcc = 0, wheelLock = 0, wheelLast = 0, wheelQuiet = false;
addEventListener('wheel', (e) => {
  if (origOpen) return;
  e.preventDefault();
  const now = performance.now(), gap = now - wheelLast; wheelLast = now;
  if (cur === 'boot') { sections.boot.skip(); wheelQuiet = true; return; }
  // trackpads keep sending momentum for a second or two: ignore it until the wheel has rested for 220 ms
  if (wheelQuiet) { if (gap < 220) { wheelAcc = 0; return; } wheelQuiet = false; }
  if (trans || swap || now < wheelLock) { wheelAcc = 0; wheelQuiet = true; return; }
  wheelAcc += e.deltaY; if (Math.abs(wheelAcc) < 40) return;
  const dir = Math.sign(wheelAcc); wheelAcc = 0;
  const s = sections[cur];
  if (s.onWheel && s.onWheel(dir)) { wheelLock = performance.now() + 420; return; }
  wheelLock = performance.now() + 900; wheelQuiet = true; step(dir);
}, { passive: false });
addEventListener('keydown', (e) => {
  if (origOpen) { if (e.key === 'Escape') closeOriginal(); return; }
  if (cur === 'boot') { sections.boot.skip(); return; }
  if (trans || swap) return;
  const s = sections[cur];
  if (s.onKey && s.onKey(e)) { e.preventDefault(); return; }
  if (['ArrowDown', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); step(1); }
  if (['ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); step(-1); }
});

// ------------------------------------------------------------------ main loop
const clock = new THREE.Clock();
let lastVel = 0;
// dev hooks: ?skip jumps past the boot; window.__dbg lets a test step time without real frames
const dbg = { ms: 0, fixedDt: 0 };
window.__dbg = Object.assign(dbg, { audioLevel, go: (s, o) => go(s, o), sections, openProject, frame: () => frame(true), state: () => ({ dg: degaussV, cur, trans: !!trans, k: trans ? trans.t : -1, swap: !!swap, menuOpen }),
  // test helper: every clickable area this frame, with the on-screen (CSS px) point at its centre
  regions: () => regions.map((r) => {
    const tu = (r.x + r.w / 2) / W, tv = 1 - (r.y + r.h / 2) / H; let u = tu, v = tv;
    for (let i = 0; i < 20; i++) { const [bu, bv] = barrel(u, v); u += tu - bu; v += tv - bv; }
    return { cx: u * VW, cy: (1 - v) * VH, label: r.label, fn: r.onClick.toString().slice(0, 70) };
  }) });
if (new URLSearchParams(location.search).has('skip')) { cur = 'hero'; sections.hero.enter(null); sections.hero.from = 'work'; }
{ const q = new URLSearchParams(location.search), ss = q.get('s'); if (ss && sections[ss]) { cur = ss; sections[ss].enter?.(null); if (ss === 'project') sections.project.i = +q.get('p') || 0; if (ss === 'work' && q.get('p')) sections.work.setIdx(+q.get('p')); }
  if (q.has('warm')) setTimeout(() => { dbg.fixedDt = 1 / 30; for (let i = 0; i < 90; i++) frame(true); dbg.fixedDt = 0; }, 2500); }
// watch the real frame time; if the page can't hold ~50 fps, render fewer pixels (the CRT look hides it)
const pf = { acc: 0, n: 0, wait: 2.5 };
function perf(raw) {
  if (dbg.fixedDt || document.hidden || raw > 0.25) return;
  pf.wait -= raw; if (pf.wait > 0) return;            // ignore the first seconds (loading, shader compile)
  pf.acc += raw; pf.n++;
  if (pf.acc < 1.5) return;
  const avg = pf.acc / pf.n; pf.acc = 0; pf.n = 0;
  const q = avg > 1 / 45 ? Math.max(0.5, QUALITY * 0.8) : avg < 1 / 58 && QUALITY < 1 ? Math.min(1, QUALITY * 1.1) : QUALITY;
  if (Math.abs(q - QUALITY) > 0.01) { QUALITY = q; resize(); pf.wait = 1; }
}
function frame(manual) {
  const t0 = performance.now();
  const rawDt = clock.getDelta(); perf(rawDt); const dt = dbg.fixedDt || Math.min(rawDt, 1 / 20); time += dt;
  if (rawDt > 0) fpsS = lerp(fpsS, 1 / rawDt, 0.05);
  regions = []; wantPointer = false;
  let active = cur, tin = 1, tout = 0, uiA = 1, decay = REDUCED ? 0 : 0.2, power = 1;

  if (trans) {
    trans.t += dt / trans.dur;
    const k = Math.min(1, trans.t);
    if (k < 0.5) { active = trans.from; tout = k * 2; uiA = 1 - ease(tout); } else { active = trans.to; tin = (k - 0.5) * 2; uiA = ease(tin); }
    flashV = Math.max(flashV, 0.22 * Math.exp(-Math.pow((k - 0.5) / 0.06, 2)));
    decay = REDUCED ? 0 : 0.88;
    lastVel = 1;
    if (trans.t >= 1) { cur = trans.to; trans = null; }
  }
  if (swap) {
    swap.t += dt;
    if (swap.t < 0.35) { power = 1 - ease(swap.t / 0.35); active = cur; }
    else { if (cur !== swap.to) { cur = swap.to; sections[cur].enter?.(null); } active = cur; tin = clamp01((swap.t - 0.35) / 1.4); power = ease(clamp01((swap.t - 0.4) / 0.45)); uiA = ease(tin); if (swap.t > 1.8) swap = null; }
  }
  lastVel *= Math.exp(-dt * 3);
  if (!trans) decay = Math.max(decay, REDUCED ? 0 : 0.2 + lastVel * 0.45);

  const sec = sections[active];
  sec.update(dt, { tin, tout });
  renderer.setRenderTarget(rtScene); renderer.setClearColor(0x000000, 1); renderer.clear();
  renderer.render(sec.scene, sec.camera);

  ctx.clearRect(0, 0, W, H);
  composeMat.uniforms.vAmt.value = 0; composeMat.uniforms.lAmt.value = 0; composeMat.uniforms.baSplit.value = -1;
  sec.drawUI(uiA);
  if (active !== 'boot') drawChrome(trans || swap ? uiA : 1);
  // section changes pass through a burst of digital rain
  if (trans && !REDUCED) { const k = Math.min(1, trans.t); transRain.update(dt * 1.6); transRain2.update(dt * 1.3);
    const A = TINT[trans.from] || TINT.boot, B = TINT[trans.to] || TINT.boot, env = Math.exp(-Math.pow((k - 0.5) / 0.22, 2));
    const tint = (seed) => (c) => { const u = clamp01((k - 0.3 - colHash(c + seed) * 0.3) / 0.12); return [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u, A[2] + (B[2] - A[2]) * u]; };
    ctx.save(); ctx.translate(transRain.cw * 0.5, 0); transRain2.draw(Math.min(1, 0.9 * env), null, tint(97)); ctx.restore();   // back layer, between the front columns
    transRain.draw(Math.min(1, 1.15 * env), null, tint(0)); }
  uiTex.needsUpdate = true;

  flashV *= Math.exp(-dt * 7);
  composeMat.uniforms.tScene.value = rtScene.texture;
  composeMat.uniforms.tPrev.value = rtB.texture;
  composeMat.uniforms.decay.value = decay;
  composeMat.uniforms.flash.value = flashV;
  quad.material = composeMat; renderer.setRenderTarget(rtA); renderer.render(quadScene, quadCam);
  crtMat.uniforms.tDiffuse.value = rtA.texture; crtMat.uniforms.time.value = time; crtMat.uniforms.power.value = power;
  crtMat.uniforms.chroma.value = 0.35 + (trans ? 3 : 0) + lastVel * 1.5 + degaussV * 6;
  degaussV *= Math.exp(-dt * 1.7); if (degaussV < 0.003) degaussV = 0; crtMat.uniforms.dg.value = degaussV;
  quad.material = crtMat; renderer.setRenderTarget(null); renderer.render(quadScene, quadCam);
  [rtA, rtB] = [rtB, rtA];

  dbg.ms = performance.now() - t0;
  const overRegion = regions.some((r) => hoverIn(r.x, r.y, r.w, r.h));
  canvas.style.cursor = overRegion || wantPointer ? (pointer.down ? 'grabbing' : 'pointer') : 'default';
  if (manual !== true) requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
