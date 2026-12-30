// Prashant Sawale portfolio — one WebGL canvas, every section seen through CRT glass.
// Pipeline: section 3D scene -> rtScene; 2D UI canvas drawn per frame; compose (scene + UI + phosphor
// afterglow from last frame) -> ping-pong RT; CRT pass (curve, rounded glass, fringe, scanlines) -> screen.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as O from './objects.js';
import * as M from './machines.js';
import { PROJECTS } from './data.js';
import { makeDarkroom, drawDial } from './darkroom.js';
import { SFX, unlock, isMuted, setMuted, setScene, wake, stats as audioStats, level as audioLevel } from './audio.js';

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
const rtScene = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: MOBILE ? 0 : 2 });
let rtA = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType });
let rtB = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType });
const rtGlow = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false });   // quarter size: soft light never needs more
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
    tVid: { value: null }, vRect: { value: new THREE.Vector4() }, vAmt: { value: 0 }, vTame: { value: 0 }, lRect: { value: new THREE.Vector4() }, lC: { value: new THREE.Vector2(.5, .5) }, lZ: { value: 3 }, lAmt: { value: 0 } },
  vertexShader: VS,
  fragmentShader: /* glsl */`
    uniform sampler2D tScene, tUI, tPrev, tVid; uniform float decay, flash, vAmt, vTame, lZ, lAmt; uniform vec4 vRect, lRect; uniform vec2 lC; varying vec2 vUv;
    vec3 vid(vec2 q){ return pow(texture2D(tVid,q).rgb,vec3(1./2.2)); }
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
    void main(){
      vec3 s=pow(aces(texture2D(tScene,vUv).rgb*1.32),vec3(1./2.2));
      vec4 u=texture2D(tUI,vUv);
      // project player, drawn here at full resolution, UNDER the 2D layer
      vec2 vs=vRect.zw-vRect.xy, q=(vUv-vRect.xy)/vs;
      if(vAmt>0.&&q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.){
        vec3 f=vid(q); s=mix(s,mix(f,f*(.62+.26*f),vTame),vAmt);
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
const glowMat = new THREE.ShaderMaterial({
  depthTest: false, depthWrite: false, uniforms: { t: { value: null }, res: { value: new THREE.Vector2() }, pix: { value: 1 } }, vertexShader: VS,
  fragmentShader: /* glsl */`uniform sampler2D t; uniform vec2 res; uniform float pix; varying vec2 vUv;
    void main(){ vec3 b1=vec3(0.), b2=vec3(0.);
      for(int i=0;i<10;i++){ float a=float(i)*.628+.3; vec2 dir=vec2(cos(a),sin(a)); b1+=texture2D(t,vUv+dir*(2.*pix)/res).rgb; b2+=texture2D(t,vUv+dir*(7.*pix)/res).rgb; }
      gl_FragColor=vec4(max(b1/10.-.45,0.)*.45+max(b2/10.-.4,0.)*.3,1.); }`,
});
const crtMat = new THREE.ShaderMaterial({
  depthTest: false, depthWrite: false,
  uniforms: { dg: { value: 0 }, tDiffuse: { value: null }, tGlow: { value: rtGlow.texture }, tUI: { value: uiTex }, res: { value: new THREE.Vector2() }, dev: { value: new THREE.Vector2(1, 1) }, pix: { value: 1 }, time: { value: 0 }, chroma: { value: 1.5 }, power: { value: 1 } },
  vertexShader: VS,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse, tUI, tGlow; uniform vec2 res, dev; uniform float time, chroma, power, pix, dg; varying vec2 vUv;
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
      c+=texture2D(tGlow,uv).rgb;
      // hard scanlines: one dark gap under every interface pixel row, in real screen pixels
      float lum=clamp(dot(c,vec3(.3,.59,.11)),0.,1.);
      float period=max(pix,2.);
      float row=mod(gl_FragCoord.y,period);
      float gap=step(period-max(1.,floor(period*.4)),row);
      c*=mix(mix(1.12,1.04,tx),mix(mix(.56,.8,lum),.9,tx),gap);
      // RGB phosphor stripes
      float px=mod(gl_FragCoord.x,3.);
      vec3 grille=px<1.?vec3(1.,.78,.78):px<2.?vec3(.78,1.,.78):vec3(.78,.78,1.);
      c*=mix(grille*1.12,vec3(1.04),tx*.75);
      // rolling refresh bar and mains flicker
      c*=1.+.04*smoothstep(.08,0.,abs(fract(uv.y*.5-time*.12)-.5))+.01*sin(time*120.);
      c+=tear*.06;
      c+=dg*.38*(.5+.5*cos(6.2832*(length(cc)*2.6-time*1.6+vec3(0.,.33,.67))));
      // glass: vignette, inner bezel shadow, soft reflection top-left
      c*=1.-dot(cc,cc)*.5*(1.-tx*.7);
      c*=smoothstep(-34.,-6.,edge)*.25+.75;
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

document.getElementById('a11y-work').innerHTML = PROJECTS.map((p) => `<li>${p.title} — ${p.cat}. ${p.brief}${p.app ? ` <a href="${p.app.page}" tabindex="-1">Download ${p.title}</a>` : ''}</li>`).join('');

// ------------------------------------------------------------------ UI helpers
let regions = [];
function font(px, kind = 'mono', weight = 700) {
  // one terminal face for everything; VT323 draws small for its size, so each role gets a boost
  const boost = kind === 'bs' ? 1.12 : kind === 'serif' ? 1.2 : px <= 18 ? 1.5 : 1.3;
  const z = Math.max(Math.round(px * S * boost), 14);
  ctx.font = `400 ${z}px ${MONO}`;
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
  if (fit) { font(size, kind, weight); const w0 = ctx.measureText(t).width; if (w0 > fit) { size *= fit / w0; font(size, kind, weight);
    for (let i = 0; i < 8 && ctx.measureText(t).width > fit; i++) { size *= 0.96; font(size, kind, weight); }   // whole-pixel sizes can land one step too wide
    // the pixel font stops shrinking at its smallest size; past that, cut the words instead of spilling over
    if (ctx.measureText(t).width > fit * 1.02) { while (t.length > 2 && ctx.measureText(t + '…').width > fit) t = t.slice(0, -1); t = t.trimEnd() + '…'; } } }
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
function lines(t, maxW, opts) { font(opts.size || 26, opts.kind, opts.weight); let n = 1, line = ''; for (const w of t.split(' ')) { const test = line ? line + ' ' + w : w; if (ctx.measureText(test).width > maxW && line) { n++; line = w; } else line = test; } return n; }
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
const order = ['hero', 'work', 'about', 'contact', 'void'];
const navNames = { work: 'WORK', about: 'ABOUT', contact: 'CONTACT' };
let cur = 'boot', trans = null, swap = null, time = 0, flashV = 0, degaussV = 0;

function go(to, opts = {}) {
  if (trans || swap || to === cur || !sections[to]) return;
  trans = { from: cur, to, t: 0, dur: opts.dur || (REDUCED ? 0.5 : 1.25), dir: order.indexOf(to) >= order.indexOf(cur) ? 1 : -1 };
  sections[to].enter?.(trans);
  SFX.thunk(); setScene(to);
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
const TINT = { boot: [61, 255, 122], hero: [255, 154, 77], work: [63, 162, 255], project: [127, 214, 255], about: [61, 255, 122], contact: [61, 255, 122], void: [255, 90, 74] };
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
  const traffic = M.makeTraffic(MOBILE ? 44 : 90); scene.add(traffic.group);
  const amber = new THREE.PointLight(0xff8a3d, 6, 9, 1.4); amber.position.set(3.2, 1.2, -0.6); scene.add(amber);
  const smokeAmber = O.makeSmoke(4, 0x9a6440); smokeAmber.group.position.set(2.5, 0.2, -2); scene.add(smokeAmber.group);
  const clouds = O.makeClouds(); scene.add(clouds.group);
  const dust = O.makeDust(MOBILE ? 90 : 220, 8); scene.add(dust.points);
  const smoke = O.makeSmoke(MOBILE ? 5 : 10); scene.add(smoke.group);
  const smokeFront = O.makeSmoke(3, 0x4d6283); smokeFront.group.position.set(0, -1.3, 4.2); smokeFront.group.scale.setScalar(0.6); scene.add(smokeFront.group);
  const rig = new THREE.Group(); scene.add(rig);
  const pc = O.makeConsole(); rig.add(pc.group); const mon = pc.mon, kb = pc.kb;
  const parts = M.makeExploder(pc, O.SCREEN_W, O.SCREEN_H);
  let open = 0, openT = 0, hold = 0;   // 0 = shut, 1 = taken apart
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
  const base = new THREE.Vector3(0, 1.3, 6.0), look = new THREE.Vector3(0, 1.14, 0);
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
    toggle() { openT = openT ? 0 : 1; hold = 0; SFX.thunk(); },
    get open() { return openT; },
    // arriving from the loader, the machine flies in as parts and builds itself
    enter(tr) { this.from = tr ? tr.from : 'boot'; const fly = this.from === 'boot' && !REDUCED; open = fly ? 1 : 0; openT = 0; hold = fly ? 1.0 : 0; this.t0 = time + (fly ? 1.7 : 0); },
    update(dt, { tin, tout }) {
      clouds.update(time); kb.update(dt); dust.update(dt, time); smoke.update(time); smokeFront.update(time + 40); smokeAmber.update(time + 80); city.update(dt, time); amber.intensity = 6 + Math.sin(time * 1.7) * 0.8 + (Math.random() < 0.01 ? -4 : 0);
      traffic.update(time);
      hold = Math.max(0, hold - dt); if (!hold) open = clamp01(open + Math.sign(openT - open) * Math.min(Math.abs(openT - open), dt / (REDUCED ? 0.01 : 1.5)));
      const ok = ease(open); parts.set(open, time);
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
      rig.rotation.set(rot.y + ok * 0.1, rot.x - ok * (0.92 + Math.sin(time * 0.35) * 0.08), 0); rig.position.y = -0.12 + Math.sin(time * 0.8) * 0.035 + ok * (PORTRAIT ? 2.5 : 0.62);
      // camera: crane in from boot, or dive in/out of the screen
      mon.screen.getWorldPosition(screenW);
      const dive = tmp.copy(screenW).add(new THREE.Vector3(0, 0, 0.62));
      let k = tout > 0 ? ease(tout) : this.from === 'boot' ? 0 : 1 - ease(tin);
      const b2 = PORTRAIT ? tmp2.set(0, 1.6, 10.5) : base;
      camera.position.lerpVectors(b2, dive, k); camera.position.z += ok * (PORTRAIT ? 6.2 : 2.5) * (1 - k); camera.position.y += ok * 0.5 * (1 - k); cast.material.opacity = 1 - ok;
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
      const it = time - (this.t0 || 0), shut = 1 - ease(clamp01(open * 1.6));
      this.drawParts(ease(clamp01((open - 0.6) / 0.4)) * openT);
      ctx.globalAlpha = a * (openT || this.from !== 'boot' ? shut : 1); if (openT && open > 0.7) { ctx.restore(); return; }
      const lines = ['A Motion Designer,', 'Broadcasting Stories', 'from the Future'];
      const size = PORTRAIT ? 70 : W / H < 1.35 ? 64 : 80, lh = size * 1.02 * S;
      const y0 = H * (PORTRAIT ? 0.13 : 0.115) + size * 0.62 * S;
      lines.forEach((l, i) => {
        const k = ease(clamp01((it - 0.15 - i * 0.14) / 0.7));
        text(l, W / 2, y0 + i * lh + (1 - k) * 26 * S, { size, kind: 'serif', weight: 400, align: 'center', color: '#f2fbff', halo: 24, alpha: k, fit: W * 0.9 });
      });
      const kR = ease(clamp01((it - 0.6) / 0.6)), u = PORTRAIT ? CSSPX : S;
      const ry = y0 + 2 * lh + (PORTRAIT ? 32 * CSSPX : 52 * S);
      text(PORTRAIT ? 'SaaS films, explainers and 3D worlds' : 'SaaS motion designer. Product films, explainers and 3D worlds.', W / 2, ry, { size: 24, align: 'center', color: AMBER, alpha: kR, fit: W * 0.88 });
      // two ways in: the work, or a message
      const k4 = ease(clamp01((it - 0.8) / 0.6)), bh = PORTRAIT ? 52 * CSSPX : 62 * S, g = PORTRAIT ? 10 * CSSPX : 18 * S, by = ry + (PORTRAIT ? 20 * CSSPX : 26 * S);
      const w1 = PORTRAIT ? W * 0.5 : 300 * S, w2 = PORTRAIT ? W * 0.88 - w1 - g : 210 * S, bx = W / 2 - (w1 + w2 + g) / 2;
      ctx.save(); ctx.globalAlpha *= k4;
      button('▶  SEE THE WORK', bx, by, w1, bh, () => go('work'), { color: AMBER, solid: true, size: 24, id: 'hero-work' });
      button('SAY HELLO', bx + w1 + g, by, w2, bh, () => go('contact'), { color: '#eaf9ff', size: 24, id: 'hero-contact' });
      // the invitation to open the machine
      const oh = PORTRAIT ? 46 * CSSPX : 58 * S, ow = PORTRAIT ? W * 0.56 : 270 * S, ox = PORTRAIT ? W / 2 - ow / 2 : W * 0.735, oy = PORTRAIT ? barTop() - oh - 4 * CSSPX : H * 0.6;
      if (!PORTRAIT) { ctx.strokeStyle = 'rgba(166,235,255,.6)'; ctx.lineWidth = Math.max(1, 1.5 * S); ctx.beginPath(); ctx.moveTo(ox, oy + oh / 2); ctx.lineTo(ox - 46 * S, oy + oh / 2); ctx.lineTo(ox - 80 * S, oy + oh / 2 + 30 * S); ctx.stroke(); }
      button('◈  TAKE IT APART', ox, oy, ow, oh, () => this.toggle(), { size: 20, id: 'take-apart' });
      ctx.restore();
      if (this.hoverScreen && pointer.seen && !MOBILE) { text('click the screen to dive in', pointer.px + 18 * S, pointer.py - 14 * S, { size: 18, color: GREEN }); text('or type anything · drag it · power button', pointer.px + 18 * S, pointer.py + 12 * S, { size: 14, color: DIM }); }
      ctx.restore();
    },
    // exploded view: each layer gets a label on a leader line
    drawParts(k) {
      if (k <= 0.01) return;
      ctx.save(); ctx.globalAlpha *= k;
      const u = PORTRAIT ? CSSPX : S, L = W * (PORTRAIT ? 0.06 : 0.05), pts = parts.labels.map((l, i) => { const v = parts.anchor(i).project(camera); return { l, x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H }; });
      if (PORTRAIT) {
        // phones: numbered dots on the machine, the list underneath
        const lh = 27 * u, y0 = barTop() - 62 * u - pts.length * lh; shade(H, y0 - 60 * u, 0.95);
        pts.forEach((p, i) => { ctx.fillStyle = 'rgba(2,8,13,.85)'; ctx.fillRect(p.x - 10 * u, p.y - 11 * u, 20 * u, 21 * u); box(p.x - 10 * u, p.y - 11 * u, 20 * u, 21 * u, { color: AMBER, lw: 1.5 }); text(String(i + 1), p.x, p.y + 5 * u, { size: 18, align: 'center', color: AMBER });
          text((i + 1) + '  ' + p.l.a, L, y0 + i * lh, { size: 19, color: '#f2fbff', fit: W * 0.42 }); text(p.l.b, W - L, y0 + i * lh, { size: 17, align: 'right', color: DIM, fit: W * 0.44 }); });
      } else [0, 1].forEach((side) => pts.filter((p) => (p.x > W * 0.5) === !!side).sort((p, q) => p.y - q.y).forEach((p, i, arr) => {
        // laptops: two columns, ordered by height so the lines never cross
        font(19); const tw = ctx.measureText(p.l.b).width; font(28); const lw = Math.max(tw, ctx.measureText(p.l.a).width), y = H * (arr.length > 1 ? 0.25 + i * 0.5 / (arr.length - 1) : 0.45), x = side ? W - L - lw : L, ex = side ? x - 18 * S : x + lw + 18 * S;
        ctx.fillStyle = 'rgba(1,5,10,.8)'; ctx.fillRect(x - 14 * S, y - 34 * S, lw + 28 * S, 78 * S);
        ctx.strokeStyle = 'rgba(255,179,71,.75)'; ctx.lineWidth = Math.max(1, 1.5 * S); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(ex + (side ? -40 : 40) * S, y); ctx.lineTo(ex, y); ctx.stroke();
        ctx.fillStyle = AMBER; ctx.fillRect(p.x - 4 * S, p.y - 4 * S, 8 * S, 8 * S);
        text(p.l.a, x, y - 2 * S, { size: 28, color: '#f2fbff' }); text(p.l.b, x, y + 30 * S, { size: 19, color: DIM });
      }));
      const t0y = PORTRAIT ? 92 * u : 150 * S; text('ANATOMY OF A MOTION DESIGNER', W / 2, t0y, { size: 44, kind: 'bs', align: 'center', color: AMBER, fit: W * 0.88 });
      const bw = PORTRAIT ? W * 0.56 : 300 * S, bh = PORTRAIT ? 46 * u : 58 * S; button('PUT IT BACK', W / 2 - bw / 2, PORTRAIT ? barTop() - bh - 4 * u : H - 80 * S - bh / 2 + 23 * S, bw, bh, () => this.toggle(), { color: AMBER, solid: true, size: 22, id: 'put-back' });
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
      if (e.key === 'Escape' && openT) { this.toggle(); return true; }
      if (e.key.length === 1) { typed += e.key; kb.press(e.key); lastType = time; return true; }
      if (e.key === 'Backspace') { typed = typed.slice(0, -1); lastType = time; return true; }
      if (e.key === 'Enter') { typed += '\n'; lastType = time; kb.press(' '); return true; }
      return false;
    },
  };
})();

// ---------------- WORK: a film strip you browse, in a room lit by the project on screen
const dark = makeDarkroom({ renderer, reduced: REDUCED, tick: () => { SFX.tick(); if (pointer.touch && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(4); } });
sections.work = (() => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x02040a);
  const camera = persp(52); camera.position.set(0, 0, 0);
  const sky = O.makeSky(0x02030b, 0x0b2a4a); scene.add(sky);
  scene.add(O.makeStars(MOBILE ? 300 : 700, 50));
  const grid = O.makeGridFloor({ y: -2.3, size: 0.8, fade: 16, opacity: 0.55 }); scene.add(grid);
  const dust = O.makeDust(MOBILE ? 80 : 200, 10); dust.points.position.z = -4; scene.add(dust.points);
  // light spill: the poster's smallest mip levels, stretched behind the film
  const spill = new THREE.Mesh(new THREE.PlaneGeometry(26, 15), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
    uniforms: { a: { value: PROJECTS[0].poster }, b: { value: PROJECTS[0].poster }, k: { value: 1 }, acc: { value: new THREE.Color() } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform sampler2D a,b; uniform float k; uniform vec3 acc; varying vec2 vUv;
      vec3 soft(sampler2D t, vec2 u){ vec3 s=vec3(0.); for(int i=0;i<6;i++){ float r=float(i)*1.047; s+=textureLod(t,u+vec2(cos(r),sin(r))*.07,7.).rgb; } return s/6.; }
      void main(){ vec3 c=mix(soft(a,vUv),soft(b,vUv),k); float l=dot(c,vec3(.3,.59,.11));
        c=c*.45+acc*(.10+l*.35); float f=smoothstep(.5,.0,length(vUv-.5)); gl_FragColor=vec4(c*f*f*.34,1.); }`,
  }));
  spill.position.set(0, 0.4, -9); scene.add(spill);
  const strip = O.makeStrip(PROJECTS.map((p) => ({ tex: p.poster, aspect: p.aspect, tame: p.tame })), { R: 6, h: 1.5 });
  scene.environment = envTex; scene.environmentIntensity = 0.55;
  const reelLight = new THREE.DirectionalLight(0xffffff, 1.6); reelLight.position.set(-2, 4, 5); scene.add(reelLight);
  const reels = strip.ends.map((th, i) => { const r = M.makeReel(1.12), a = th + (i ? 0.13 : -0.13); r.group.position.set(Math.sin(a) * 5.75, -0.12, Math.cos(a) * 5.75); r.group.rotation.y = a; strip.group.add(r.group); return r; });
  const holder = new THREE.Group(); holder.add(strip.group); strip.group.position.z = -6; scene.add(holder);
  holder.rotation.z = -0.045; holder.rotation.x = 0.03;
  const acc = new THREE.Color(PROJECTS[0].accent), accT = new THREE.Color(), night = new THREE.Color(0x061222);
  let idx = 0, off = 0, offV = 0, drag = null, titleT = 1, hovered = -1, D = 0, stripY = 0.4, vel = 0, lastOff = 0, reelA = 0;
  // the browse hint stays until the visitor has moved the film once
  let coach = (() => { try { return !localStorage.getItem('ps_browsed'); } catch (_) { return true; } })(), nudgeT = 0;
  const browsed = () => { if (!coach) return; coach = false; try { localStorage.setItem('ps_browsed', '1'); } catch (_) {} };
  const setIdx = (i) => {
    const n = Math.max(0, Math.min(PROJECTS.length - 1, i)); if (n === idx) return;
    idx = n; titleT = 0; const u = spill.material.uniforms; u.a.value = u.b.value; u.b.value = PROJECTS[n].poster; u.k.value = 0;
  };

  // phone layout: words and buttons take what they need from the bottom up, the film fills everything above.
  // Spare height goes to the project's description, so no gap opens up and nothing can collide.
  const BAND = 2.23, BRIEF = { size: 19, color: '#cfe6f0' };
  const phone = () => {
    const u = CSSPX, p = PROJECTS[idx], cw = W * 0.88, railY = barTop() - 20 * u, by = railY - 74 * u, my = by - 20 * u, head = (p.portrait ? 76 : 66) * u;
    const need = p.portrait ? W * 1.15 : W * 0.735, most = p.portrait ? W * 1.53 : W * 0.75;
    // gaps follow the real letter heights, so bigger text (tablets) gets bigger gaps
    font(92, 'bs'); const m = ctx.measureText(p.title), tg = Math.max(44 * u, m.actualBoundingBoxAscent * Math.min(1, cw / m.width) + 16 * u);
    font(20); const ca = ctx.measureText('H').actualBoundingBoxAscent, lh = Math.max(20 * u, ca * 1.6), cg = Math.max(24 * u, ca + 14 * u);
    let brief = '', n = 0, titleY, iy, room;
    for (const t of [p.brief, p.brief.split(/[.:] /)[0].replace(/\.?$/, '.'), '']) {
      brief = t; n = t ? lines(t, cw, BRIEF) : 0; titleY = my - lh - 6 * u - cg - (n ? n * lh + 12 * u : 0); iy = titleY - tg; room = iy - 20 * u - head;
      if (room >= need) break;
    }
    const band = Math.min(room, most);
    return { railY, by, my, brief, lh, cg, n, titleY, iy, top: iy - 20 * u, y: (head + room / 2) / H, D: BAND * H / (2 * Math.tan(THREE.MathUtils.degToRad(26)) * band) };
  };

  return {
    scene, camera,
    get idx() { return idx; }, setIdx,
    enter() { nudgeT = coach ? 0 : 99; },
    update(dt, { tin, tout }) {
      nudgeT += dt;
      const nudge = nudgeT > 0.9 && nudgeT < 2.6 ? Math.sin((nudgeT - 0.9) * 7.4) * 0.06 * (1 - (nudgeT - 0.9) / 1.7) : 0;
      const target = -strip.thetas[idx] + (drag ? drag.extra : 0) + nudge;
      if (drag) off = target; else { offV += (target - off) * 90 * dt; offV *= Math.exp(-dt * 11); off += offV * dt; }
      const sp = drag ? (off - lastOff) / Math.max(dt, 1e-3) : offV; lastOff = off; vel = lerp(vel, Math.max(-1, Math.min(1, sp * 0.22)), 1 - Math.exp(-dt * 9));
      strip.velU.value = REDUCED ? 0 : vel; strip.curlU.value = REDUCED ? 0 : Math.pow(1 - tin, 2) + tout * tout * 0.7;
      reelA += dt * (0.35 + vel * 9); reels.forEach((r) => { r.group.rotation.z = reelA; r.edge.material.color.copy(acc); });
      strip.group.rotation.y = off;
      strip.panels.forEach((m) => { m.material.uniforms.time.value = time; });
      strip.bandU.time.value = time; grid.material.uniforms.time.value = time; dust.update(dt, time);
      // the project's colour washes over the sky, the floor and the light behind the film
      const soft = 1 - Math.exp(-dt * 3.5);
      if (PROJECTS[idx].app && tin >= 1) dark.load();   // his photos are ready by the time the page opens
      acc.lerp(accT.set(PROJECTS[idx].accent), soft);
      sky.material.uniforms.hor.value.copy(night).lerp(acc, 0.13);
      grid.material.uniforms.color.value.copy(acc);
      spill.material.uniforms.acc.value.copy(acc); spill.material.uniforms.k.value = lerp(spill.material.uniforms.k.value, 1, soft);
      // live video only on the 3 nearest panels
      const near = [];
      strip.panels.forEach((m, i) => {
        const p = PROJECTS[i], u = m.material.uniforms, v = vids[p.id];
        const close = Math.abs(i - idx) <= 1;
        if (close) { near.push(v.v); u.map.value = v.frame ? v.tex : p.poster; } else { if (!v.v.paused && cur !== 'project') v.v.pause(); u.map.value = p.poster; }
        const hov = i === hovered ? 1 : 0;
        u.hover.value = lerp(u.hover.value, hov, 1 - Math.exp(-dt * 10));
        u.bright.value = lerp(u.bright.value, i === idx ? 1.12 : 0.3 + hov * 0.4, 1 - Math.exp(-dt * 8));
        const s = 1 + u.hover.value * 0.03; m.scale.set(s, s, s);
      });
      playAll(near);
      titleT = Math.min(1, titleT + dt * 2.6);
      // the camera distance suits the project's shape, so tall videos are as big as wide ones on a phone
      const tan = Math.tan(THREE.MathUtils.degToRad(26)), ph = PORTRAIT ? phone() : null;
      const want = PORTRAIT ? ph.D : Math.max(3.55, 2.67 / (0.62 * 2 * tan * W / H));
      D = D ? lerp(D, want, 1 - Math.exp(-dt * 5)) : want;
      const vis = 2 * tan * D, e = ease(tin), x = ease(tout); stripY = PORTRAIT ? (stripY && tin > 0.6 ? lerp(stripY, ph.y, 1 - Math.exp(-dt * 5)) : ph.y) : 0.4;
      holder.position.set(0, (0.5 - stripY) * vis + x * 1.6, -D + (1 - e) * Math.min(2.6, D * 0.6) - x * 1.5);
      holder.rotation.y = (1 - e) * 0.6; holder.scale.setScalar(lerp(0.55, 1, e));
      camera.rotation.x = -x * 0.2;
      const h = pick(camera, strip.panels);
      hovered = h && !(MOBILE && !pointer.down) ? h.object.userData.index : -1;
      wantPointer = wantPointer || hovered >= 0 || !!drag;
    },
    drawUI(a) {
      const p = PROJECTS[idx], t = ease(titleT), n = PROJECTS.length, c = '#' + acc.getHexString();
      const L = W * (PORTRAIT ? 0.06 : 0.05), R = W - L;
      ctx.save(); ctx.globalAlpha = a; const ph = PORTRAIT ? phone() : null; shade(H, PORTRAIT ? ph.top - 24 * CSSPX : H * 0.58, 0.95); shade(0, H * 0.14, 0.7);
      // everything is stacked upwards from the bottom bar, so nothing can collide with it
      const railY = barTop() - (PORTRAIT ? 20 * CSSPX : 34 * S), seg = (R - L) / n;
      PROJECTS.forEach((q, i) => {
        const x = L + i * seg, on = i === idx, hv = hot(x, railY - 14 * S, seg, 28 * S), hh = Math.max(2, Math.round((on ? 6 : hv ? 5 : 3) * S));
        ctx.fillStyle = on ? c : i < idx ? 'rgba(234,249,255,.55)' : hv ? '#fff' : 'rgba(166,235,255,.28)';
        ctx.fillRect(Math.round(x), Math.round(railY - hh / 2), Math.round(seg - 6 * S), hh);
        region(x, railY - Math.max(14 * S, 12 * CSSPX), seg, Math.max(28 * S, 24 * CSSPX), () => { browsed(); setIdx(i); }, 'rail:' + i);
      });
      const count = String(idx + 1).padStart(2, '0') + ' / ' + String(n).padStart(2, '0');
      const meta = (p.client ? p.client + '  ·  ' : '') + p.year;
      const hint = MOBILE ? '⟵  SWIPE TO BROWSE  ⟶' : '⟵  DRAG, SCROLL OR ARROW KEYS  ⟶';
      const blink = coach ? 0.65 + 0.35 * Math.sin(time * 4) : 0;
      if (PORTRAIT) {
        const { by, my, iy, brief } = ph, u = CSSPX;
        button('▶  ' + (p.cta || 'WATCH THIS PROJECT'), L, by, R - L, 52 * u, () => openProject(idx), { color: c, solid: true, size: 26, id: 'View project' });
        text(meta, L, my, { size: 18, color: '#9fd4ea', alpha: t, fit: R - L });
        if (brief) wrap(brief, L, my - ph.n * ph.lh - 6 * u, R - L, ph.lh, { ...BRIEF, alpha: t });
        text(p.cat, L, ph.titleY + ph.cg, { size: 20, color: '#f2fbff', alpha: t, fit: R - L });
        text(p.title, L, ph.titleY + (1 - t) * 14 * S, { size: 92, kind: 'bs', color: '#f2fbff', alpha: t, fit: R - L });
        text(count, L, iy, { size: 18, color: '#f2fbff' });
        if (coach) text(hint, R, iy, { size: 18, align: 'right', color: AMBER, alpha: blink, fit: W * 0.6 });
      } else {
        const my = railY - 44 * S, ty = my - 46 * S;
        const bw = 330 * S, bh = 72 * S;
        button('▶  ' + (p.cta || 'WATCH PROJECT'), R - bw, my - bh + 8 * S, bw, bh, () => openProject(idx), { color: c, solid: true, size: 26, id: 'View project' });
        text(p.title, L, ty + (1 - t) * 24 * S, { size: 100, kind: 'bs', color: '#f2fbff', alpha: t, fit: W * 0.62 });
        const w1 = text(p.cat, L, my, { size: 22, color: '#f2fbff', alpha: t });
        text(meta, L + w1 + 36 * S, my, { size: 22, color: DIM, alpha: t });
        const w2 = text(count, L, ty - 88 * S, { size: 20, color: c });
        if (coach) text(hint, L + w2 + 36 * S, ty - 88 * S, { size: 18, color: AMBER, alpha: blink });
      }
      // previous / next sit on the film itself, at its own height
      const aw = PORTRAIT ? 40 * CSSPX : 64 * S, ah = PORTRAIT ? 64 * CSSPX : 104 * S, ay = H * stripY - ah / 2, ex = PORTRAIT ? W * 0.025 : W * 0.03;
      if (idx > 0) button('◂', ex, ay, aw, ah, () => { browsed(); setIdx(idx - 1); }, { size: 34, id: 'prev' });
      if (idx < n - 1) button('▸', W - ex - aw, ay, aw, ah, () => { browsed(); setIdx(idx + 1); }, { size: 34, id: 'next' });
      ctx.restore();
    },
    atEnd() { return idx === PROJECTS.length - 1; },
    onWheel(dir) {
      if ((dir > 0 && idx < PROJECTS.length - 1) || (dir < 0 && idx > 0)) { browsed(); setIdx(idx + dir); return true; }
      return false;
    },
    onDown() { drag = { x: pointer.px, start: idx, extra: 0 }; },
    onMove() { if (!drag) return; const dpx = (pointer.px - drag.x) / CSSPX; drag.extra = Math.abs(dpx) < 14 && !drag.live ? 0 : (drag.live = true, (pointer.px - drag.x) / W * (PORTRAIT ? 1.1 : 1.6)); },
    onUp() {
      if (!drag) return;
      const { extra: moved, live } = drag; drag = null; if (!live) return;
      browsed(); off = -strip.thetas[idx] + moved; offV = 0;
      let best = 0; strip.thetas.forEach((t, i) => { if (Math.abs(t + off) < Math.abs(strip.thetas[best] + off)) best = i; });
      // a short flick still moves one project
      if (best === idx && Math.abs(moved) > 0.09) best = idx - Math.sign(moved);
      setIdx(best);
    },
    onClick() {
      const h = pick(camera, strip.panels); if (!h) return;
      const i = h.object.userData.index; if (i === idx) openProject(i); else { browsed(); setIdx(i); }
    },
    onKey(e) { if (e.key === 'ArrowRight') { browsed(); setIdx(idx + 1); return true; } if (e.key === 'ArrowLeft') { browsed(); setIdx(idx - 1); return true; } if (e.key === 'Enter') { openProject(idx); return true; } return false; },
  };
})();

// ---------------- PROJECT page (overlay, not in the scroll order)
const hexRGB = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function openProject(i) { sections.project.set(i, true); go('project', { dur: REDUCED ? 0.4 : 0.9 }); }
sections.project = (() => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x020409);
  const camera = persp(50); camera.position.set(0, 0, 5);
  const grid = O.makeGridFloor({ y: -1.7, size: 0.6, fade: 7, opacity: 0.3 }); scene.add(grid);
  const mmss = (s) => { s = Math.max(0, s | 0); return ((s / 60) | 0) + ':' + String(s % 60).padStart(2, '0'); };
  const N = PROJECTS.length;
  // the photo in the darkroom lights the room behind it
  const spill = new THREE.Mesh(new THREE.PlaneGeometry(15, 8.6), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: dark.rt.texture }, k: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform sampler2D t; uniform float k; varying vec2 vUv;
      void main(){ vec3 s=vec3(0.); for(int i=0;i<6;i++){ float r=float(i)*1.047; s+=textureLod(t,vUv+vec2(cos(r),sin(r))*.08,6.).rgb; } float f=smoothstep(.5,.0,length(vUv-.5)); gl_FragColor=vec4(s/6.*f*f*k,1.); }`,
  }));
  spill.position.set(0, 0.2, -1.5); spill.visible = false; scene.add(spill);
  let openT = 0, turn = null, turned = false, dialAt = null, sentT = -99, asked = false;
  // the newest beta on GitHub, so the button never goes stale
  const latest = (app) => {
    if (asked) return; asked = true;
    fetch(app.releases).then((q) => q.json()).then((list) => {
      for (const rel of list) {
        const f = !rel.draft && rel.assets.find((x) => x.name.endsWith('.apk') && x.browser_download_url.startsWith(app.page + '/releases/download/')); if (!f) continue;
        app.apk = f.browser_download_url; app.mb = Math.round(f.size / 1048576 / 10) * 10; app.version = rel.tag_name.replace(/^v/, '').replace('-', ' ').toUpperCase(); return;
      }
    }).catch(() => {});
  };
  // where the pointer is on the dial: 0 at the left end, 1 at the right
  const angleAt = (x, y) => clamp01(Math.atan2(Math.max(0, dialAt.cy - y), -(x - dialAt.cx)) / Math.PI);
  const onDial = () => dialAt && Math.hypot(pointer.px - dialAt.cx, pointer.py - dialAt.cy) < dialAt.R * 1.2 && pointer.py < dialAt.cy + 14 * CSSPX;
  const onPhoto = () => dialAt && hoverIn(dialAt.x, dialAt.y, dialAt.w, dialAt.h);
  // the name arrives in Devanagari, then glitches into Latin letters, as it does when the app opens
  const nameNow = (p) => { if (REDUCED || openT > 1.5) return p.title; if (openT < 0.95) return 'चित्र'; return p.title.split('').map((q) => (Math.random() < (openT - 0.95) / 0.55 ? q : rg())).join(''); };

  // ---- the app's own page: a photo, the dial that develops it, and the download
  function drawApp(p, { T, B, L, R, u, narrow }) {
    const c = p.accent, app = p.app, s = dark.s, tool = dark.tool, U = composeMat.uniforms;
    let hasQR = !MOBILE && !narrow; const started = time - sentT < 14;
    let x, y, w, h, cy, rad, tabY, tabH, rows = null, side = 0;
    if (narrow) {
      const sec = 46 * u, dl = 60 * u, g = 8 * u, cw = R - L; tabH = 44 * u;
      const low = sec + g + dl + 14 * u, name = 44 * u, room = B - T; let brief = p.brief, n = lines(brief, cw, { size: 20 });
      let fixed = low + name + tabH + 34 * u; const fits = () => room - fixed - (n ? n * 21 * u + 8 * u : 0);
      if (fits() < Math.min(cw * 0.95, 340 * u)) { brief = p.brief.split('. ')[0].replace(/\.?$/, '.'); n = lines(brief, cw, { size: 20 }); }
      // short screens: the tools stand beside the photo, so it stays tall and the dial never hides the face
      if (fits() < cw * 0.84) { fixed -= tabH; side = Math.max(76 * u, cw * 0.24); brief = p.brief; n = lines(brief, cw, { size: 20 }); for (const b of [p.brief.split('. ')[0].replace(/\.?$/, '.'), '']) if (fits() < (cw - side) * 1.12) { brief = b; n = b ? lines(b, cw, { size: 20 }) : 0; } }
      w = side ? cw - side - 8 * u : cw; h = Math.min(fits(), w * 1.25); x = L; y = T; cy = y + h; rad = Math.min(118 * u, w * 0.33, h * (side ? 0.4 : 0.42));
      const air = Math.min(16 * u, (fits() - h) / 4); tabY = cy + 24 * u + air; const ny = (side ? cy + 24 * u : tabY + tabH) + 38 * u + air;
      rows = { brief, name: ny, text: ny + air + 26 * u, dy: B - sec - g - dl, dl, sy: B - sec, sec };
    } else {
      tabH = Math.max(50 * S, 34 * CSSPX); tabY = B - tabH; cy = tabY - 38 * S; y = T; h = cy - y; w = h * 0.8; x = L + 190 * S; rad = Math.min(w * 0.4, h * 0.42);
    }
    dialAt = { cx: x + w / 2, cy, R: rad, x, y, w, h };
    U.tVid.value = dark.ready ? dark.rt.texture : p.poster; U.vRect.value.set(x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H); U.vTame.value = 0; U.vAmt.value = ctx.globalAlpha; box(x, y, w, h, { color: c, lw: 2 });

    // the roll beside the photo: every frame of it can be picked
    if (!narrow && tool.tex) {
      const im = tool.tex.image, tw = im.width / tool.cols, tth = im.height / tool.rows, sw = 116 * S, sh = sw * 1.25, step = sh + 10 * S, sx = L + 22 * S, pos = s.v * (tool.n - 1);
      ctx.save(); ctx.beginPath(); ctx.rect(L, y, 160 * S, h); ctx.clip(); ctx.fillStyle = '#0b0909'; ctx.fillRect(L, y, 160 * S, h);
      ctx.fillStyle = '#cfc9bd'; const hole = 22 * S, off = (((pos * step) % hole) + hole) % hole;
      for (let q = y - off; q < y + h; q += hole) { ctx.fillRect(Math.round(L + 6 * S), Math.round(q), Math.round(9 * S), Math.round(12 * S)); ctx.fillRect(Math.round(L + 145 * S), Math.round(q), Math.round(9 * S), Math.round(12 * S)); }
      for (let i = 0; i < tool.n; i++) {
        const ty = y + h / 2 - sh / 2 + (i - pos) * step; if (ty > y + h || ty + sh < y) continue;
        const on = Math.abs(i - pos) < 0.5, hv = hot(sx, ty, sw, sh); ctx.save(); ctx.globalAlpha *= on || hv ? 1 : 0.5;
        ctx.drawImage(im, (i % tool.cols) * tw, Math.floor(i / tool.cols) * tth, tw, tth, sx, ty, sw, sh); ctx.restore();
        if (on || hv) box(sx, ty, sw, sh, { color: on ? c : '#fff', lw: 3 });
        const a0 = Math.max(y, ty), a1 = Math.min(y + h, ty + sh); if (a1 - a0 > 20 * S) region(sx, a0, sw, a1 - a0, () => dark.to(i / (tool.n - 1)), 'frame:' + i);
      }
      ctx.restore();
    }

    // the dial
    const film = tool.id === 'film', num = film ? Math.round(s.v * 11) : Math.round(s.v * 100), over = turn || onDial();
    drawDial(ctx, dialAt.cx, cy, rad, s.v, { hot: over, n: film ? 11 : 40 });
    const ink = '#0b0504';
    if (film) { text(num ? tool.films[num].toUpperCase() : 'NO FILM', dialAt.cx, cy - rad * 0.36, { size: 34 * rad / (150 * S), kind: 'bs', align: 'center', color: ink, fit: rad * 1.45 }); text(num ? '36 FILMS IN THE APP' : 'TURN TO LOAD ONE', dialAt.cx, cy - rad * 0.13, { size: 11 * rad / (100 * S), align: 'center', color: ink, fit: rad * 1.6 }); }
    else { text(String(num), dialAt.cx, cy - rad * 0.4, { size: 62 * rad / (130 * S), kind: 'bs', align: 'center', color: ink }); text(tool.name, dialAt.cx, cy - rad * 0.2, { size: 13 * rad / (105 * S), align: 'center', color: ink, fit: rad * 1.45 }); if (rad > 86) text(tool.note, dialAt.cx, cy - rad * 0.05, { size: 11 * rad / (105 * S), align: 'center', color: ink, fit: rad * 1.7 }); }
    // under the baseline: the scale, and what to do with it
    const ly = cy + (narrow ? 17 * u : 26 * S), live = s.touched;
    text(film ? 'PLAIN' : '0', dialAt.cx - rad * 1.08, ly, { size: 15, align: 'center', color: DIM }); text(film ? 'B&W' : '100', dialAt.cx + rad * 1.08, ly, { size: 15, align: 'center', color: DIM });
    text(rad < 86 ? (live ? 'LIVE' : 'TURN IT') : live ? 'DEVELOPING LIVE' : MOBILE ? '⟵ TURN THE DIAL ⟶' : '⟵ DRAG THE DIAL ⟶', dialAt.cx, ly, { size: 17, align: 'center', color: live ? c : AMBER, alpha: live ? 0.9 : 0.65 + 0.35 * Math.sin(time * 4), fit: rad * 1.75 });
    // tools
    const tg = 8 * (narrow ? u : S), tw = (w - 2 * tg) / 3;
    const vh = (h - 2 * tg) / 3;
    dark.TOOLS.forEach((o, i) => button(o.tab, side ? x + w + 8 * u : x + i * (tw + tg), side ? y + i * (vh + tg) : tabY, side || tw, side ? vh : tabH, () => { dark.pick(i); SFX.key(); }, { color: i === s.tool ? c : DIM, solid: i === s.tool, size: 21, id: 'tool:' + o.id }));

    // words and buttons
    const get = () => { sentT = time; SFX.thunk(); location.href = app.apk; }, reel = () => openOriginal(p, vids[p.id].v), git = () => window.open(app.page, '_blank', 'noopener');
    const dlab = started ? 'DOWNLOAD STARTED' : '▼  DOWNLOAD FOR ANDROID', dsub = started ? 'IF YOUR BROWSER WARNS YOU, TAP DOWNLOAD ANYWAY' : app.version + '  ·  ' + app.mb + ' MB  ·  ANDROID 10 OR NEWER';
    if (narrow) {
      const cw = R - L, nw = text(nameNow(p), L, rows.name, { size: 64, kind: 'bs', color: '#f2fbff' });
      text(p.cat, R, rows.name - 2 * u, { size: 19, align: 'right', color: '#ffc2a3', fit: cw - nw - 16 * u });
      if (rows.brief) wrap(rows.brief, L, rows.text, cw, 21 * u, { size: 20, color: '#d5f3ff' });
      button(dlab, L, rows.dy, cw, rows.dl, get, { color: c, solid: true, size: 25, id: 'download', sub: dsub });
      const bw = (cw - 8 * u) / 2; button('▶  WATCH THE FILM', L, rows.sy, bw, rows.sec, reel, { color: AMBER, size: 20, id: 'view-original' }); button('INSTALL HELP  ↗', L + bw + 8 * u, rows.sy, bw, rows.sec, git, { size: 20, id: 'app-page' });
      return;
    }
    const tx = x + w + W * 0.055, all = R - tx, q = app.qr.length, m = Math.max(2, Math.round(6.2 * S)), qs = (q + 6) * m, bh = Math.max(84 * S, 44 * CSSPX), sh = Math.max(56 * S, 38 * CSSPX);
    hasQR &&= all > qs + 380 * S;
    let ty = T + 78 * S;
    text(nameNow(p), tx, ty, { size: 118, kind: 'bs', color: '#f2fbff' }); ty += 44 * S;
    text(p.cat, tx, ty, { size: 22, color: c, fit: all }); ty += 50 * S;
    ty = wrap(p.brief, tx, ty, all, 34 * S, { size: 22, color: '#d5f3ff' }) + 16 * S;
    const by = B - (hasQR ? Math.max(qs, bh + 14 * S + sh) : bh + 14 * S + sh), bw = hasQR ? all - qs - 34 * S : Math.min(all, Math.max(640 * S, 350 * CSSPX));
    // four things it does, as many as there is room for
    const facts = ['36 film looks, with real grain and halation', 'Copies the look of any photo you like', 'Names what is wrong, fixes it in one tap', 'Grades video too'], fl = 36 * S, nf = Math.min(facts.length, Math.floor((by - 20 * S - ty) / fl));
    facts.slice(0, Math.max(0, nf)).forEach((f) => { ctx.fillStyle = c; ctx.fillRect(Math.round(tx), Math.round(ty - 12 * S), Math.round(9 * S), Math.round(9 * S)); text(f, tx + 24 * S, ty, { size: 20, color: '#d5f3ff', fit: all - 24 * S }); ty += fl; });
    button(dlab, tx, by, bw, bh, get, { color: c, solid: true, size: 26, id: 'download', sub: dsub });
    const hw = (bw - 14 * S) / 2, sy = by + bh + 14 * S; button('▶  WATCH THE FILM', tx, sy, hw, sh, reel, { color: AMBER, size: 20, id: 'view-original' }); button('INSTALL HELP  ↗', tx + hw + 14 * S, sy, hw, sh, git, { size: 20, id: 'app-page' });
    if (hasQR) {
      const qx = Math.round(R - qs), qy = Math.round(by); ctx.fillStyle = '#f4efe6'; ctx.fillRect(qx, qy, qs, qs); ctx.fillStyle = '#120603';
      app.qr.forEach((row, j) => { for (let i = 0; i < q; i++) if (row[i] === '1') ctx.fillRect(qx + (i + 3) * m, qy + (j + 3) * m, m, m); });
      text('ON A LAPTOP? SCAN IT WITH YOUR PHONE', tx, sy + sh + 34 * S, { size: 17, color: DIM, fit: bw });
    }
  }
  return {
    scene, camera, i: 0, get dialAt() { return dialAt; },
    set(i, quiet) {
      this.i = (i + N) % N; sections.work.setIdx(this.i); TINT.project = hexRGB(PROJECTS[this.i].accent);
      const app = PROJECTS[this.i].app; dialAt = turn = null; if (app) { openT = quiet ? -0.5 : 0; sentT = -99; dark.load(); dark.reset(); latest(app); }
      if (!quiet) { flashV = 0.35; lastVel = 1; SFX.thunk(); }
    },
    update(dt) {
      const app = PROJECTS[this.i].app; openT += dt; spill.visible = !!app;
      if (app) { if (dialAt) { dark.update(dt, time, dialAt.w / dialAt.h); spill.position.x = (dialAt.cx / W - 0.5) * 11.5 * W / H * 0.55; } spill.material.uniforms.k.value = !dark.ready ? 0 : W / H < 1.2 ? 0.3 : 0.85; wantPointer = wantPointer || !!turn || (!MOBILE && (onDial() || onPhoto())); }
      grid.material.uniforms.time.value = time; grid.material.uniforms.color.value.set(PROJECTS[this.i].accent);
      PROJECTS.forEach((p, i) => { if ((app || i !== this.i) && !vids[p.id].v.paused) vids[p.id].v.pause(); });
      if (!origOpen && !app) playAll([vids[PROJECTS[this.i].id].v]);
    },
    drawUI(a) {
      const p = PROJECTS[this.i], v = vids[p.id].v, c = p.accent, narrow = W / H < 1.35, tall = !!p.portrait;
      const L = W * (PORTRAIT ? 0.06 : 0.05), R = W - L, u = PORTRAIT ? Math.max(CSSPX, S / 0.62) : S;   // u: phones measure in thumbs, laptops in design px; tablets grow with their text
      ctx.save(); ctx.globalAlpha = a;
      // top row: the way back, and where you are
      const th = PORTRAIT ? 44 * u : 54 * S, ty0 = PORTRAIT ? 22 * u : 40 * S;
      button('◂  ALL WORK', L, ty0, PORTRAIT ? 124 * u : Math.max(200 * S, 118), th, () => go('work', { dur: 0.8 }), { size: 20, id: 'close' });
      text(String(this.i + 1).padStart(2, '0') + ' / ' + String(N).padStart(2, '0'), R, ty0 + th * 0.64, { size: 20, align: 'right', color: c });
      // bottom row: previous and next project, each with its own frame
      const nh = PORTRAIT ? (62 + Math.max(0, Math.min(26, (H / CSSPX - 720) * 0.13))) * u : 112 * S, nb = H - (PORTRAIT ? 22 * u : 40 * S), ny = nb - nh, gap = PORTRAIT ? 8 * u : 20 * S, nw = (R - L - gap) / 2;
      [[-1, L, '◂ PREVIOUS'], [1, L + nw + gap, 'NEXT ▸']].forEach(([d, x, lab]) => {
        const q = PROJECTS[(this.i + d + N) % N], hv = hot(x, ny, nw, nh), img = q.poster.image, pad = 6 * u, ih = nh - 2 * pad, iw = PORTRAIT ? ih * 0.9 : ih * 1.5;
        ctx.save(); plate(x, ny, nw, nh, 12 * u); ctx.fillStyle = hv ? 'rgba(166,235,255,.16)' : 'rgba(6,16,24,.82)'; ctx.fill();
        ctx.strokeStyle = hv ? '#fff' : 'rgba(166,235,255,.4)'; ctx.lineWidth = Math.max(1, 1.5 * S); ctx.stroke(); ctx.clip();
        const ix = d < 0 ? x + pad : x + nw - pad - iw;
        if (img && img.width) { const s = Math.max(iw / img.width, ih / img.height), sw = iw / s, sh = ih / s; ctx.globalAlpha *= hv ? 1 : 0.75; ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, ix, ny + pad, iw, ih); }
        ctx.restore();
        const tx = d < 0 ? ix + iw + 12 * u : ix - 12 * u, al = d < 0 ? 'left' : 'right', fw = nw - iw - 26 * u;
        text(lab, tx, ny + nh * 0.4, { size: 16, align: al, color: q.accent, fit: fw });
        text(PORTRAIT ? q.short : q.title, tx, ny + nh * 0.74, { size: PORTRAIT ? 30 : 38, kind: 'bs', align: al, color: hv ? '#fff' : '#eaf9ff', fit: fw });
        region(x, ny, nw, nh, () => this.set(this.i + d), d < 0 ? 'prev-project' : 'next-project');
      });

      // player
      const T = ty0 + th + (PORTRAIT ? 18 * u : 34 * S), B = ny - (PORTRAIT ? 14 * u : 34 * S), scrub = PORTRAIT ? 30 * u : 46 * S;
      if (p.app) { drawApp(p, { T, B, L, R, u, narrow: W / H < 1.2 }); ctx.restore(); return; }
      const spec = [['CLIENT', p.client], ['ROLE', p.role], ['CRAFT', p.tools], ['YEAR', p.year]].filter((r) => r[1]);
      let mw, mh, mx = L, pl = null;
      if (narrow) {
        // phones: the video gets its full size first, then the longest set of words that still fits.
        // Whatever is left over becomes line spacing, so short and tall phones both end exactly at the bottom cards.
        const cw = R - L, AV = B - T, brief1 = p.brief.split(/[.:] /)[0].replace(/\.?$/, '.'), pickS = (...ks) => spec.filter((q) => ks.includes(q[0]));
        font(17); const kw = ctx.measureText('CLIENT  ').width, rowsOf = (l) => l.reduce((n, q) => n + lines(q[1], cw - kw, { size: 17 }), 0);
        const want = tall ? cw * (AV > cw * 2 ? 0.64 : 0.6) * 16 / 9 : Math.min(cw * 9 / 16, AV * 0.55), sets = tall ? [pickS('ROLE', 'CRAFT'), pickS('ROLE')] : [spec, pickS('CLIENT', 'ROLE', 'CRAFT'), pickS('CLIENT', 'ROLE')];
        const tries = [[p.brief, sets[0]], [brief1, sets[0]], ...sets.slice(1).map((l) => [brief1, l]), ['', sets[sets.length - 1]]];
        for (const [b, l] of tries) {
          const n = b ? lines(b, cw, { size: 20 }) : 0, rs = rowsOf(l), words = scrub + (tall ? 24 : 78) * u + n * 21 * u + rs * 20.5 * u + l.length * 6 * u + (tall ? 0 : 62 * u);
          pl = { b, l, n, rows: n + rs + l.length * 0.5, room: AV - words };
          if (pl.room >= want * (u > CSSPX * 1.05 ? 0.72 : tall ? 0.86 : 0.995)) break;   // tablets have width to spare: keep the words
        }
        mh = Math.min(want, pl.room); mw = tall ? mh * 9 / 16 : mh * 16 / 9; mx = L;
        pl.air = Math.max(0, Math.min(22 * u, (pl.room - mh) / Math.max(1, pl.l.length + 1.5 + pl.n * 0.3)));
      }
      else if (tall) { mh = B - T - scrub; mw = mh * 9 / 16; mx = W * 0.17; }
      else { mw = Math.min(W * 0.58, (B - T - scrub) * 16 / 9); mh = mw * 9 / 16; }
      const my = narrow || tall ? T : T + (B - T - scrub - mh) / 2;
      const U = composeMat.uniforms, live = v.readyState >= 2 && vids[p.id].frame;
      U.tVid.value = live ? vids[p.id].tex : p.poster; U.vRect.value.set(mx / W, 1 - (my + mh) / H, (mx + mw) / W, 1 - my / H); U.vTame.value = p.tame || 0; U.vAmt.value = a;   // poster until the clip streams in
      box(mx - 4 * S, my - 4 * S, mw + 8 * S, mh + 8 * S, { color: c, lw: 2 });
      // ENHANCE: hover the footage to scan it with a magnifier, like an old photo analyser
      if (pointer.seen && !MOBILE && hoverIn(mx, my, mw, mh)) {
        const Z = 3, lw = Math.round(mw * (tall ? 0.62 : 0.34)), lh = Math.round(lw * 0.75);
        const corner = pointer.px > mx + mw - lw - 30 * S && pointer.py > my + mh - lh - 30 * S;
        const lx = corner ? mx + 12 * S : mx + mw - lw - 12 * S, ly = corner ? my + 12 * S : my + mh - lh - 12 * S;
        U.lRect.value.set(lx / W, 1 - (ly + lh) / H, (lx + lw) / W, 1 - ly / H); U.lZ.value = Z; U.lAmt.value = a;
        U.lC.value.set((pointer.px - mx) / mw, 1 - (pointer.py - my) / mh);
        ctx.save(); ctx.fillStyle = 'rgba(255,179,71,.55)';
        ctx.fillRect(Math.round(mx), Math.round(pointer.py), Math.round(mw), 1); ctx.fillRect(Math.round(pointer.px), Math.round(my), 1, Math.round(mh));
        ctx.restore();
        box(pointer.px - lw / Z / 2, pointer.py - lh / Z / 2, lw / Z, lh / Z, { color: AMBER, lw: 1.5 });
        box(lx, ly, lw, lh, { color: AMBER, lw: 2 });
        text('ENHANCE  x' + Z.toFixed(1), lx, ly - 8 * S, { size: 14, color: AMBER });
      }
      // scrubber: click anywhere on the line to jump there
      const sy = my + mh + scrub * 0.55, dur = v.duration || 0, pr = dur ? v.currentTime / dur : 0;
      font(16); const tmw = mw > 200 * u ? ctx.measureText('0:00 / 0:00').width + 16 * u : 0, sw = mw - tmw;
      ctx.fillStyle = 'rgba(166,235,255,.28)'; ctx.fillRect(Math.round(mx), Math.round(sy), Math.round(sw), Math.max(2, Math.round(3 * S)));
      ctx.fillStyle = c; ctx.fillRect(Math.round(mx), Math.round(sy), Math.round(sw * pr), Math.max(2, Math.round(3 * S)));
      ctx.fillRect(Math.round(mx + sw * pr - 3 * u), Math.round(sy - 6 * u), Math.round(6 * u), Math.round(13 * u));
      if (tmw) text(mmss(v.currentTime) + ' / ' + mmss(dur), mx + mw, sy + 6 * u, { size: 16, align: 'right', color: DIM });
      region(mx, sy - 16 * u, sw, 32 * u, () => { if (dur) v.currentTime = clamp01((pointer.px - mx) / sw) * dur; }, 'scrub');

      // words
      const specs = (x, y, w, lh, list = spec) => {
        font(17); const kw = ctx.measureText('CLIENT  ').width;
        list.forEach(([k, val]) => {
          ctx.fillStyle = 'rgba(166,235,255,.2)'; ctx.fillRect(Math.round(x), Math.round(y - lh * 0.72), Math.round(w), 1);
          text(k, x, y, { size: 17, color: c }); y = wrap(val, x + kw, y, w - kw, lh * 0.82, { size: 17, color: '#d5f3ff' }) + lh * 0.24;
        });
        return y;
      };
      const orig2 = (x, y, w, h) => button(w < 150 * u ? '⤢ ORIGINAL' : '⤢  VIEW ORIGINAL', x, y, w, h, () => openOriginal(p, v), { color: AMBER, size: 22, id: 'view-original' });
      if (!narrow) {
        const tx = mx + mw + W * 0.045, tw = Math.min(R - tx, W * 0.46), lh = 34 * S; let y = T + 62 * S;
        y = wrap(p.title, tx, y, tw, 70 * S, { size: tall ? 92 : 78, kind: 'bs', color: '#f2fbff' }) - 22 * S;
        y = wrap(p.cat, tx, y, tw, 32 * S, { size: 21, color: c }) + 18 * S;
        y = wrap(p.brief, tx, y, tw, lh, { size: 22, color: '#d5f3ff' }) + 20 * S;
        y = specs(tx, y, tw, 38 * S);
        orig2(tx, Math.min(y + 2 * S, B - 60 * S), Math.min(tw, Math.max(330 * S, 168)), 60 * S);
      } else if (tall) {
        // vertical video: title, client, year and the button use the space beside it
        const tx = mx + mw + 16 * u, tw = R - tx; let y = my + 28 * u, ts = 70;
        font(ts, 'bs'); const longest = Math.max(...p.title.split(' ').map((q) => ctx.measureText(q).width)); if (longest > tw) ts *= tw / longest * 0.97;
        y = wrap(p.title, tx, y, tw, 34 * u, { size: ts, kind: 'bs', color: '#f2fbff' }) - 6 * u;
        y = wrap(p.cat, tx, y, tw, 20 * u, { size: 19, color: c }) + 14 * u;
        const oh = 52 * u, oy = my + mh - oh;
        [['CLIENT', p.client], ['YEAR', p.year]].forEach(([k, val]) => {
          if (!val || y + 26 * u > oy) return;
          ctx.fillStyle = 'rgba(166,235,255,.2)'; ctx.fillRect(Math.round(tx), Math.round(y - 14 * u), Math.round(tw), 1);
          text(k, tx, y + 2 * u, { size: 15, color: c }); y = wrap(val, tx, y + 20 * u, tw, 18 * u, { size: 17, color: '#d5f3ff' }) + 10 * u;
        });
        orig2(tx, oy, tw, oh);
        y = my + mh + scrub + 14 * u + pl.air * 0.5;
        if (pl.b) y = wrap(pl.b, L, y, R - L, 21 * u + Math.min(5 * u, pl.air), { size: 20, color: '#d5f3ff' }) + 6 * u + pl.air;
        specs(L, y, R - L, 25 * u + pl.air, pl.l);
      } else {
        let y = my + mh + scrub + 28 * u;
        text(p.title, L, y, { size: 74, kind: 'bs', color: '#f2fbff', fit: R - L }); y += 24 * u;
        text(p.cat, L, y, { size: 20, color: c, fit: R - L }); y += 26 * u;
        if (pl.b) y = wrap(pl.b, L, y, R - L, 21 * u + Math.min(5 * u, pl.air), { size: 20, color: '#d5f3ff' }) + 6 * u + pl.air;
        specs(L, y, R - L, 25 * u + pl.air, pl.l);
        orig2(L, B - 50 * u, R - L, 50 * u);
      }
      ctx.restore();
    },
    onWheel(d) { if (PROJECTS[this.i].app) dark.nudge(d); return true; },
    onSwipe(d) { if (!turned) this.set(this.i + d); },
    onDown() { turned = false; turn = null; if (!PROJECTS[this.i].app || !dark.ready) return; const d = onDial(); if (d || onPhoto()) turn = { dial: d, x: pointer.px, v: dark.s.v, a: d ? angleAt(pointer.px, pointer.py) : 0, live: false }; },
    onMove() {
      if (!turn) return; const by = (pointer.px - turn.x) / dialAt.w;
      if (!turn.live && Math.abs(pointer.px - turn.x) < 5 * CSSPX && !(turn.dial && Math.abs(angleAt(pointer.px, pointer.py) - turn.a) > 0.03)) return;
      turn.live = turned = true; dark.turn(turn.v + (turn.dial ? angleAt(pointer.px, pointer.py) - turn.a : by * 1.15));
    },
    onUp() { if (!turn) return; const t = turn; turn = null; if (t.live) dark.release(); },
    onClick() { if (PROJECTS[this.i].app && dark.ready && !turned && onDial()) dark.to(angleAt(pointer.px, pointer.py)); },
    onKey(e) {
      if (PROJECTS[this.i].app && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { dark.nudge(e.key === 'ArrowUp' ? 1 : -1); return true; }
      if (e.key === 'Escape' || e.key === 'Backspace') { go('work', { dur: 0.8 }); return true; }
      if (e.key === 'ArrowRight') { this.set(this.i + 1); return true; }
      if (e.key === 'ArrowLeft') { this.set(this.i - 1); return true; }
      if (e.key === ' ') return true;
      return false;
    },
  };
})();

// ---------------- the one button used across the site: a plate with two clipped corners
function plate(x, y, w, h, k) {
  ctx.beginPath(); ctx.moveTo(x + k, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h - k); ctx.lineTo(x + w - k, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + k); ctx.closePath();
}
// on a touch screen nothing "hovers" after the finger has left
function hot(x, y, w, h) { return hoverIn(x, y, w, h) && (!pointer.touch || pointer.down); }
function button(label, x, y, w, h, onClick, { color = CYAN, solid = false, size = 20, id = label, sub = '' } = {}) {
  const hv = hot(x, y, w, h), full = solid !== hv, ink = full ? '#02080c' : hv ? '#fff' : color;
  ctx.save(); plate(x, y, w, h, Math.min(h * 0.24, 16 * S));
  ctx.fillStyle = full ? (hv && !solid ? '#eaf9ff' : color) : 'rgba(2,8,13,.82)'; ctx.fill();
  ctx.strokeStyle = hv ? '#fff' : color; ctx.lineWidth = Math.max(1, 2 * S); ctx.stroke(); ctx.restore();
  font(size); const m = ctx.measureText('H'), cap = (m.actualBoundingBoxAscent || size * S * 0.7) / 2;
  text(label, x + w / 2, y + h * (sub ? 0.36 : 0.5) + cap, { size, align: 'center', color: ink, fit: w - 18 * S });
  if (sub) text(sub, x + w / 2, y + h * 0.72 + cap * 0.7, { size: size * 0.72, align: 'center', color: ink, fit: w - 18 * S });
  const pad = MOBILE ? 4 * CSSPX : 0; region(x - pad, y - pad, w + 2 * pad, h + 2 * pad, onClick, id);
}
// dark fade behind text; y0 is the solid end, y1 the clear end
function shade(y0, y1, a = 0.8) { const g = ctx.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, `rgba(1,4,9,${a})`); g.addColorStop(1, 'rgba(1,4,9,0)'); ctx.fillStyle = g; ctx.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0)); }
// top edge of the bottom bar: every section stacks its content upwards from here
function barTop() { return PORTRAIT ? H - 78 * CSSPX : H - 100 * S; }

// ---------------- ABOUT: whoami portrait on a monitor you can turn
const SERVICES = [['PRODUCT FILMS', 'ZOLL, Philips', 'zoll'], ['EXPLAINERS', 'SCBA, Did You Know?', 'scba'], ['3D + DATA', 'Pan-India, Wrapped', 'pan'], ['DOCUMENTARY', 'Titles, maps, type', 'doc']].map(([n, eg, id]) => [n, eg, PROJECTS.findIndex((p) => p.id === id)]);
sections.about = (() => {
  const scene = new THREE.Scene(); scene.environment = envTex; scene.environmentIntensity = 0.3; scene.background = new THREE.Color(0x010304);
  const camera = persp(38); camera.position.set(0, 0.2, 5.4);
  // the portrait is a hologram: a point cloud of Prashant projected out of an emitter
  const holo = O.makeHologram({ height: 2.05, color: 0x5ff6ff, step: 1 }); scene.add(holo.group);
  const proj = M.makeProjector(0x5ff6ff); holo.group.add(proj.group);
  const grid = O.makeGridFloor({ color: 0x5dff9a, y: -1.25, size: 0.5, fade: 7, opacity: 0.4 }); scene.add(grid);
  const dust = O.makeDust(160, 7, 0x8dffb4); scene.add(dust.points);
  const key = new THREE.DirectionalLight(0xe6fff0, 1.4); key.position.set(-3, 3, 4); scene.add(key);
  const glow = new THREE.PointLight(0x5ff6ff, 4, 4, 1.6); glow.position.set(0, -0.6, 0.6); scene.add(glow);
  let built = false, t0 = 0, drag = null, spin = 0, spinV = 0, anchor = null;
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(), hit = new THREE.Vector3(), tmpV = new THREE.Vector3();
  // phone layout: measured from the bottom bar up (services, bio, name, hint); the bust gets everything that is left
  const BIO = "I'm a SaaS motion designer who builds with code and 3D, mostly for brands in health and safety. Every frame here is my own work.", BIO_S = 'SaaS motion designer. I build with code and 3D, mostly for health and safety brands.';
  const PH = { scale: 1, base: 0.3, bio: BIO };
  const solvePH = () => {
    const u = CSSPX, cw = W * 0.88, short = H / u < 720, head = 70 * u; PH.bio = short ? BIO_S : BIO; PH.grid = short;
    font(120, 'bs'); const m = ctx.measureText('PRASHANT SAWALE'), nameH = m.actualBoundingBoxAscent * Math.min(1, cw / m.width), n = lines(PH.bio, cw, { size: 22 });
    const place = (rh) => { PH.rh = rh; PH.y1 = barTop() - 10 * u - (short ? 2 : 4) * rh; PH.bioY = PH.y1 - (n * 20 - 6) * u; PH.nameY = PH.bioY - 28 * u; PH.hintY = PH.nameY - nameH - 16 * u; return PH.hintY - 18 * u - head; };
    const most = W * 1.08, lo = (short ? 48 : 46) * u, room0 = place(lo); if (room0 > most) place(Math.min(60 * u, lo + (room0 - most) / 4));
    const wpp = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 8 / H, room = PH.hintY - 18 * u - head, size = Math.min(room, most);
    PH.scale = size * wpp / 2.3;
    PH.base = (H / 2 - (head + (room + size) / 2)) * wpp + 0.2 * PH.scale;
  };
  const rescan = () => { t0 = time - 0.2; holo.uniforms.glitch.value = 1; };
  return {
    scene, camera,
    // builds the figure while another page is showing, so opening About never waits for it
    prep() { if (!built && meImg.complete && meImg.naturalWidth) { holo.build(meImg); built = true; } return built; },
    enter() { t0 = time + 0.35; holo.uniforms.build.value = 0; },
    update(dt, { tin, tout }) { grid.material.uniforms.time.value = time * 0.5; dust.update(dt, time);
      if (PORTRAIT) solvePH();
      this.prep();
      holo.update(dt, time); proj.update(dt, time); proj.U.alpha.value = 1 - ease(tout); proj.U.px.value = 3 * renderer.domElement.height / 1080;
      holo.uniforms.build.value = clamp01((time - t0) / 2.4);
      holo.uniforms.px.value = 2.0 * (renderer.domElement.height / 1080) * (MOBILE ? 1.36 : 1);
      holo.setAlpha(1 - ease(tout));
      if (Math.random() < dt * 0.25) holo.uniforms.glitch.value = Math.max(holo.uniforms.glitch.value, 0.5);
      if (!drag) { spinV *= Math.exp(-dt * 2); spin += spinV * dt; spin = lerp(spin, Math.sin(time * 0.45) * 0.28 + pointer.ndc.x * 0.18, 1 - Math.exp(-dt * 1.2)); }
      spin = Math.max(-0.45, Math.min(0.45, spin));
      if (dbg.pose !== undefined) spin = dbg.pose;
      const g = holo.group; g.rotation.y = spin; g.rotation.x = Math.sin(time * 0.3) * 0.06 - pointer.ndc.y * 0.08;
      if (PORTRAIT) { const k = PH.scale; g.position.set(0, PH.base + Math.sin(time) * 0.02, -ease(tout) * 3); g.scale.setScalar(k); }
      else { g.position.set(W / H < 1.35 ? 1.0 : 1.35, -1.18 + Math.sin(time) * 0.02, -ease(tout) * 3); g.scale.setScalar(1.16); }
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
      tmpV.set(0.42, 1.7, 0); g.localToWorld(tmpV); tmpV.project(camera);
      anchor = [(tmpV.x + 1) / 2 * W, (1 - tmpV.y) / 2 * H];
      const lp = holo.uniforms.ptr.value; wantPointer = wantPointer || (on && Math.abs(lp.x) < 0.8 && lp.y > 0 && lp.y < 2.1) || !!drag;
    },
    drawUI(a) {
      ctx.save(); ctx.globalAlpha = a;
      const x = W * (PORTRAIT ? 0.06 : 0.05), cw = PORTRAIT ? W * 0.88 : W * 0.46, u = PORTRAIT ? CSSPX : S;
      if (PORTRAIT) solvePH(); let y = PORTRAIT ? PH.nameY : H * 0.185;
      if (PORTRAIT) { text('PRASHANT SAWALE', x, y, { size: 120, kind: 'bs', color: GREEN, fit: cw }); y = PH.bioY; }
      else {
        text('C:\\> whoami', x, y, { size: 22, color: DIM }); y += 112 * S;
        text('PRASHANT', x, y, { size: 136, kind: 'bs', color: GREEN }); y += 104 * S;
        text('SAWALE', x, y, { size: 136, kind: 'bs', color: GREEN }); y += 54 * S;
      }
      y = wrap(PORTRAIT ? PH.bio : BIO, x, y, cw, PORTRAIT ? 20 * u : 34 * S, { size: 22, color: '#d8ffe4' });
      // what I do; every line opens a real piece of it
      const y1 = PORTRAIT ? PH.y1 : y, rh = PORTRAIT ? PH.rh : 60 * S;
      SERVICES.forEach(([name, eg, pi], i) => {
        if (PORTRAIT && PH.grid) {   // short screens: two by two, so the hologram keeps its size
          const g = 8 * u, w = (cw - g) / 2; ctx.save(); ctx.globalAlpha *= ease(clamp01((time - t0 - 0.3 - i * 0.12) / 0.5));
          button(name, x + (i % 2) * (w + g), y1 + (i >> 1) * rh + 2 * u, w, rh - 7 * u, () => openProject(pi), { color: GREEN, size: 22, id: 'service:' + i }); ctx.restore(); return;
        }
        const ry = y1 + i * rh, hv = hot(x, ry, cw, rh), kk = ease(clamp01((time - t0 - 0.3 - i * 0.12) / 0.5));
        ctx.save(); ctx.globalAlpha *= kk;
        if (hv) { ctx.fillStyle = 'rgba(109,255,156,.16)'; ctx.fillRect(x, ry, cw, rh); }
        ctx.fillStyle = 'rgba(109,255,156,.35)'; ctx.fillRect(Math.round(x), Math.round(ry), Math.round(cw), 1);
        const ty = ry + rh * 0.64, sl = (hv ? 14 : 0) * S;
        const nw = text(name, x + sl, ty, { size: PORTRAIT ? 22 : 28, color: hv ? '#fff' : GREEN, fit: cw * 0.56 });
        text(eg + '  ▸', x + cw - 4 * S, ty, { size: 19, align: 'right', color: hv ? '#fff' : PORTRAIT ? '#b6dccb' : DIM, fit: cw - nw - 30 * S });
        ctx.restore(); region(x, ry, cw, rh, () => openProject(pi), 'service:' + i);
      });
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
      text(hint, PORTRAIT ? W / 2 : W * 0.74, PORTRAIT ? PH.hintY : barTop() - 6 * S, { size: 16, color: 'rgba(95,246,255,.75)', align: 'center', fit: W * 0.9 });
      ctx.restore();
    },
    onDown() { drag = { x: pointer.px, s: spin, last: pointer.px, moved: 0 }; },
    onMove() { if (drag) { const nx = pointer.px; drag.moved += Math.abs(nx - drag.last); spin = drag.s + (nx - drag.x) / W * 4; spinV = (nx - drag.last) / W * 4 * 60; drag.last = nx; } },
    onUp() { drag = null; },
    onClick() { rescan(); },
  };
})();

// ---------------- CONTACT: one message, one big button, and a floppy addressed to the inbox
sections.contact = (() => {
  const scene = new THREE.Scene(); scene.environment = envTex; scene.environmentIntensity = 0.7; scene.background = new THREE.Color(0x01040a);
  const camera = persp(36); camera.position.set(0, 0, 4.6);
  const sky = O.makeSky(0x010308, 0x07301f); scene.add(sky);
  const stars = O.makeStars(MOBILE ? 300 : 600, 30); scene.add(stars);
  const globe = O.makeWireGlobe(2.1); globe.rotation.z = 0.35; scene.add(globe);
  globe.children[0].material.opacity = MOBILE ? 0.22 : 0.4; globe.children[0].material.color.multiplyScalar(0.5);
  const grid = O.makeGridFloor({ color: 0x5dff9a, y: -1.5, size: 0.45, fade: 7, opacity: 0.4 }); scene.add(grid);
  const fl = O.makeFloppy(); scene.add(fl.group);
  const key = new THREE.SpotLight(0xffffff, 55, 14, 0.7, 0.6); key.position.set(-1, 3, 5); scene.add(key); scene.add(key.target);
  const rim = new THREE.DirectionalLight(0x4fb8ff, 3); rim.position.set(2, 1, -3); scene.add(rim);
  const rim2 = new THREE.DirectionalLight(0x52ff8a, 2.4); rim2.position.set(-3, -1, -2); scene.add(rim2);
  const av = new THREE.Vector2(), q = new THREE.Quaternion(), rest = new THREE.Quaternion(), eu = new THREE.Euler(), ax = new THREE.Vector3();
  const EMAIL = 'prashantsawale81@gmail.com';
  let t0 = 0, copiedT = -9, sentT = -9, drag = null, idle = 9, hover = false, open = 0;
  // phone layout: buttons and headline stack up from the bar; the disk is centred in what is left and sized to stay on screen when open
  const phone = () => {
    const u = CSSPX, cw = W * 0.88, big = 62 * u, small = 48 * u, g = 10 * u, yb = barTop() - 26 * u - small - g - big, h2 = yb - 58 * u;
    font(124, 'bs'); const m = ctx.measureText('GOT A PROJECT?'), cap = m.actualBoundingBoxAscent * Math.min(1, cw / m.width), h1 = h2 - cap - 18 * u;
    const head = 70 * u, room = h1 - cap - 14 * u - head, wpp = 2 * Math.tan(THREE.MathUtils.degToRad(18)) * 4.6 / H;
    const k = Math.min(W * 0.84 * wpp / 1.43, room * 0.94 * wpp / 1.12), size = 1.12 * k / wpp, hint = room - size > 44 * u;
    return { u, big, small, g, yb, h1, h2, k, y: (H / 2 - (head + (room - (hint ? 24 * u : 0)) / 2)) * wpp, hintY: hint ? h1 - cap - 20 * u : 0 };
  };
  const send = () => { sentT = time; av.set(0, 14); idle = 0; location.href = MAILTO; };
  return {
    scene, camera,
    enter() { t0 = time; },
    busyDrag() { return !!drag; },
    update(dt, { tin, tout }) {
      stars.rotation.y += dt * 0.01; globe.rotation.y += dt * 0.18; grid.material.uniforms.time.value = time * 0.4;
      const e = ease(tin), ph = PORTRAIT ? phone() : null, x = PORTRAIT ? 0.06 * ph.k * open : Math.min(1.35, 0.82 * W / H), y = PORTRAIT ? ph.y : 0.08, k = PORTRAIT ? ph.k : 1.18;
      globe.position.set(PORTRAIT ? 0 : 1.6, PORTRAIT ? 0.8 : 0.1, -3);
      fl.group.position.set(x, y + Math.sin(time * 1.2) * 0.04 - (1 - e) * 1.6, -ease(tout) * 4); fl.group.scale.setScalar(k * lerp(0.5, 1, e)); key.target.position.set(x, y, 0);
      // it can be spun by hand; left alone it turns back so the address on the label stays readable
      idle = drag ? 0 : idle + dt;
      const sp = av.length();
      if (!drag) av.multiplyScalar(Math.exp(-dt * 1.6));
      if (sp > 0.02) { ax.set(av.y, av.x, 0).normalize(); q.setFromAxisAngle(ax, sp * dt); fl.group.quaternion.premultiply(q); }
      // opens into its layers on hover, and by itself every few seconds
      const cyc = (time - t0) % 9, want = time - sentT < 2 ? 0 : hover || (cyc > 2.4 && cyc < 6.4) ? 1 : 0;
      open = clamp01(open + Math.sign(want - open) * Math.min(Math.abs(want - open), dt / 1.1)); fl.update(dt, open);
      if (idle > 0.8) { const o = ease(open); rest.setFromEuler(eu.set(0.1 + Math.sin(time * 0.7) * 0.08 + o * 0.16, -0.3 + Math.sin(time * 0.5) * 0.2 - o * 0.62, 0.06)); fl.group.quaternion.slerp(rest, 1 - Math.exp(-dt * 2.2 * Math.min(1, idle - 0.8))); }
      hover = !!pick(camera, [fl.group]); wantPointer = wantPointer || hover || !!drag;
    },
    drawUI(a) {
      ctx.save(); ctx.globalAlpha = a;
      const el = time - t0, k = (d, len = 0.5) => ease(clamp01((el - d) / len)), L = W * (PORTRAIT ? 0.06 : 0.07);
      const cx = PORTRAIT ? W / 2 : L, al = PORTRAIT ? 'center' : 'left', cw = PORTRAIT ? W - 2 * L : Math.min(W * 0.46, 860 * S);
      const u = PORTRAIT ? CSSPX : S, big = PORTRAIT ? 62 * CSSPX : 96 * S, small = PORTRAIT ? 48 * CSSPX : 60 * S, g = PORTRAIT ? 10 * CSSPX : 16 * S;
      // the buttons: phones stack up from the bar, laptops sit under the headline
      const ph = PORTRAIT ? phone() : null, yb = PORTRAIT ? ph.yb : H * 0.56, bx = L;
      const n = Math.floor(clamp01((el - 0.6) / 1) * EMAIL.length);
      ctx.save(); ctx.globalAlpha *= k(0.35);
      button('✉  EMAIL ME', bx, yb, cw, big, send, { color: GREEN, solid: true, size: PORTRAIT ? 34 : 36, id: 'contact-mail', sub: time - sentT < 2.5 ? 'opening your mail app…' : EMAIL.slice(0, n) || ' ' });
      const hw = (cw - g) / 2, y2 = yb + big + g;
      button(copiedT > time - 2 ? '✓  COPIED' : '⧉  COPY EMAIL', bx, y2, hw, small, () => { navigator.clipboard?.writeText(EMAIL).catch(() => {}); copiedT = time; }, { size: 20, id: 'contact-copy' });
      button('◎  INSTAGRAM', bx + hw + g, y2, hw, small, () => window.open('https://instagram.com/prashfeels', '_blank'), { size: 20, id: 'contact-ig' });
      ctx.restore();
      // headline
      const hs = PORTRAIT ? 124 : 150, lh = 136 * S, hy = H * 0.3;
      const h1 = PORTRAIT ? ph.h1 : hy, h2 = PORTRAIT ? ph.h2 : hy + lh;
      if (PORTRAIT && ph.hintY) text('tap the disk to write to me', cx, ph.hintY, { size: 16, align: 'center', color: '#9fe8b8', alpha: k(0.6), fit: cw });
      text('GOT A PROJECT?', cx, h1 + (1 - k(0.05)) * 20 * S, { size: hs, kind: 'bs', align: al, color: '#f2fbff', alpha: k(0.05), fit: cw });
      text("LET'S TALK.", cx, h2 + (1 - k(0.15)) * 20 * S, { size: hs, kind: 'bs', align: al, color: GREEN, alpha: k(0.15), fit: cw });
      text(PORTRAIT ? 'Product films, explainers, 3D and data stories.' : 'Product films, explainers, 3D worlds and data stories.', cx, h2 + (PORTRAIT ? 28 * CSSPX : 54 * S), { size: 21, align: al, color: '#d5f3ff', alpha: k(0.25), fit: cw });
      if (!PORTRAIT) text(hover ? 'click to write to me' : 'this disk is addressed to my inbox  ·  spin it', W * 0.74, H * 0.8, { size: 18, align: 'center', color: hover ? GREEN : DIM });
      text('© 2026 Prashant Sawale', cx, PORTRAIT ? barTop() - 8 * CSSPX : y2 + small + 54 * S, { size: 16, align: al, color: DIM });
      ctx.restore();
    },
    onDown() { if (!pick(camera, [fl.group])) return; drag = { x: pointer.px, y: pointer.py, t: performance.now() }; av.set(0, 0); },
    onMove() {
      if (!drag) return;
      const dx = (pointer.px - drag.x) / W, dy = (pointer.py - drag.y) / H, dtm = Math.max(8, performance.now() - drag.t) / 1000;
      av.set(dx * 5 / dtm, dy * 5 / dtm).clampLength(0, 22);
      if (av.length() > 1e-4) { ax.set(av.y, av.x, 0).normalize(); q.setFromAxisAngle(ax, Math.hypot(dx, dy) * 6); fl.group.quaternion.premultiply(q); }
      drag.x = pointer.px; drag.y = pointer.py; drag.t = performance.now();
    },
    onUp() { drag = null; },
    onClick() { if (pick(camera, [fl.group])) send(); },
  };
})();

// ---------------- VOID: a secret last section. A red button nobody should press.
// Pressing it starts a countdown (abortable), then plays one of four random endings and reboots to home.
sections.void = (() => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x000000);
  const camera = persp(60); camera.position.set(0, 0, 5);
  scene.environment = envTex; scene.environmentIntensity = 0.35;
  const stars = O.makeStars(MOBILE ? 400 : 900, 30); scene.add(stars);
  const core = M.makeReactor(MOBILE); scene.add(core.group); let heat = 0;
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
      heat = lerp(heat, state === 'count' ? 1 : state === 'idle' ? hold * 0.8 : 1, 1 - Math.exp(-dt * 6)); core.group.visible = state !== 'fx';
      core.group.position.set(0, PORTRAIT ? 1.15 : 1.0, -1.4 + heat * 0.6); core.group.scale.setScalar(PORTRAIT ? Math.min(0.72, 1.5 * W / H) : 0.86); core.update(dt, time, heat);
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
      const cx = W / 2, cy = H * (PORTRAIT ? 0.66 : 0.745), t = time - st, R = PORTRAIT ? W * 0.29 : Math.min(W, H) * 0.19;
      if (state === 'idle' || state === 'count') {
        // hazard stripes behind the button
        if (state === 'count') { ctx.fillStyle = `rgba(255,30,30,${0.18 + 0.16 * Math.sin(time * 18)})`; ctx.fillRect(0, 0, W, H); }
        if (state === 'count') text('SELF-DESTRUCT SEQUENCE ARMED', cx, H * 0.17, { size: 24, align: 'center', color: '#ff5a5a', fit: W * 0.9 });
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

// ------------------------------------------------------------------ chrome: header + one bottom bar
const hudNames = { hero: 'HOME', work: 'SELECTED WORK', about: 'ABOUT', contact: 'CONTACT', void: '??? CLASSIFIED' };
const MAILTO = 'mailto:prashantsawale81@gmail.com?subject=' + encodeURIComponent('Project enquiry via your portfolio');
const nextNames = { hero: 'MY WORK', work: 'ABOUT ME', about: 'CONTACT', contact: '??? CLASSIFIED' };
const doDegauss = () => { degaussV = 1; SFX.degauss(); flashV = Math.max(flashV, 0.25); };
function drawBar(a) {
  const L = W * (PORTRAIT ? 0.06 : 0.05), R = W - L, bh = PORTRAIT ? 46 * CSSPX : 46 * S, y = H - bh - (PORTRAIT ? 20 * CSSPX : 34 * S), g = PORTRAIT ? 8 * CSSPX : 12 * S;
  const snd = isMuted() ? '♪ OFF' : '♪ ON', sw = PORTRAIT ? 74 * CSSPX : 110 * S;
  button(snd, R - sw, y, sw, bh, () => setMuted(!isMuted()), { size: 18, color: isMuted() ? 'rgba(166,235,255,.6)' : GREEN, id: 'sound' });
  if (!PORTRAIT) {
    const dw = 140 * S; button('DEGAUSS', R - sw - g - dw, y, dw, bh, doDegauss, { size: 18, color: AMBER, id: 'degauss' });
    const i = order.indexOf(cur); font(18);
    const w = text(String(i + 1).padStart(2, '0') + ' / ' + String(order.length).padStart(2, '0'), L, y + bh * 0.66, { size: 18, color: GREEN });
    text(hudNames[cur] || '', L + w + 20 * S, y + bh * 0.66, { size: 18, color: DIM });
  }
  // "what's next": the written instruction and the button for it, in one
  const nx = nextNames[cur]; if (!nx || trans || swap || menuOpen || (cur === 'hero' && !PORTRAIT && sections.hero.open)) return;
  const last = cur === 'work' && sections.work.atEnd(), browse = cur === 'work' && !last && !MOBILE;
  const label = MOBILE ? (last ? "SWIPE UP: " : 'SWIPE UP: ') + nx : (browse ? 'SKIP TO ' : 'SCROLL: ') + nx, col = last ? AMBER : CYAN;
  const cw = PORTRAIT ? R - L - sw - g : 380 * S, x = PORTRAIT ? L : W / 2 - cw / 2, hv = hot(x, y, cw, bh), bob = Math.sin(time * 4) * 2.5 * S;
  ctx.save(); ctx.globalAlpha = a; plate(x, y, cw, bh, 12 * S);
  ctx.fillStyle = hv ? 'rgba(166,235,255,.2)' : last ? 'rgba(255,179,71,.18)' : 'rgba(2,8,13,.82)'; ctx.fill(); ctx.strokeStyle = hv ? '#fff' : col; ctx.lineWidth = Math.max(1, (last ? 2.5 : 1.5) * S); ctx.stroke();
  const ch = 8 * S, ax = x + 26 * S, d = MOBILE ? -1 : 1;
  ctx.lineWidth = Math.max(1.5, 2.5 * S);
  [0, 1].forEach((k) => { const ay = y + bh / 2 + d * (k * 8 * S - 8 * S + bob); ctx.beginPath(); ctx.moveTo(ax - ch, ay); ctx.lineTo(ax, ay + d * ch); ctx.lineTo(ax + ch, ay); ctx.stroke(); });
  text(label, x + 26 * S + (cw - 26 * S) / 2, y + bh * 0.66, { size: 18, align: 'center', color: hv ? '#fff' : col, fit: cw - 70 * S });
  ctx.restore();
  region(x, y, cw, bh, () => step(1), 'next-section');
}
function drawChrome(a) {
  if (cur === 'boot' || cur === 'project' || (cur === 'void' && sections.void.busy())) return;
  ctx.save(); ctx.globalAlpha = a;
  const y = PORTRAIT ? 46 * CSSPX : 74 * S, L = W * (PORTRAIT ? 0.06 : 0.05), R = W - L;
  if (!menuOpen) drawBar(a);
  if (PORTRAIT && menuOpen) {
    regions = [];   // the page underneath must not take taps
    ctx.fillStyle = 'rgba(0,4,8,.94)'; ctx.fillRect(0, 0, W, H);
    ['hero', 'work', 'about', 'contact'].forEach((k, i) => {
      const ly = H * 0.26 + i * 74 * CSSPX, on = cur === k;
      ctx.fillStyle = 'rgba(166,235,255,.2)'; ctx.fillRect(L, Math.round(ly + 22 * CSSPX), R - L, 1);
      text('0' + (i + 1), L, ly, { size: 18, color: AMBER });
      text(k === 'hero' ? 'HOME' : navNames[k], L + 40 * CSSPX, ly, { size: 88, kind: 'bs', color: on ? GREEN : '#f2fbff' });
      region(L, ly - 48 * CSSPX, R - L, 70 * CSSPX, () => { menuOpen = false; go(k); }, 'menu:' + k);
    });
    const bh = 48 * CSSPX, by = H - 24 * CSSPX - bh, g = 8 * CSSPX, bw = (R - L - g) / 2;
    button(isMuted() ? '♪ SOUND OFF' : '♪ SOUND ON', L, by, bw, bh, () => setMuted(!isMuted()), { size: 18, color: isMuted() ? CYAN : GREEN, id: 'sound' });
    button('DEGAUSS', L + bw + g, by, bw, bh, () => { menuOpen = false; doDegauss(); }, { size: 18, color: AMBER, id: 'degauss' });
    button('✉  EMAIL ME', L, by - g - bh, R - L, bh, () => { location.href = MAILTO; }, { size: 20, color: GREEN, solid: true, id: 'menu-mail' });
  }
  link('PRASHANT*SAWALE', L, y, () => { menuOpen = false; go('hero'); }, { size: PORTRAIT ? 48 : 40, kind: 'bs', color: '#f2fbff' });
  if (PORTRAIT) {
    // menu button, big enough to hit with a thumb; turns into a cross when open
    const bw = 28 * CSSPX, bx = R - bw, cy = y - 7 * CSSPX, lw = Math.max(2, Math.round(3 * CSSPX));
    ctx.strokeStyle = menuOpen ? GREEN : CYAN; ctx.lineWidth = lw; ctx.beginPath();
    if (menuOpen) { const r = 9 * CSSPX, mx = bx + bw / 2; ctx.moveTo(mx - r, cy - r); ctx.lineTo(mx + r, cy + r); ctx.moveTo(mx + r, cy - r); ctx.lineTo(mx - r, cy + r); }
    else [-8, 0, 8].forEach((o) => { ctx.moveTo(bx, Math.round(cy + o * CSSPX)); ctx.lineTo(bx + bw, Math.round(cy + o * CSSPX)); });
    ctx.stroke();
    region(bx - 14 * CSSPX, cy - 26 * CSSPX, bw + 28 * CSSPX, 52 * CSSPX, () => { menuOpen = !menuOpen; }, 'menu');
    ctx.restore(); return;
  }
  let x = R;
  ['contact', 'about', 'work'].forEach((k) => { const w = link(navNames[k], x, y, () => go(k), { size: 24, align: 'right', color: cur === k ? GREEN : CYAN }); x -= w + 44 * S; });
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
  rtScene.setSize(DW, DH); rtA.setSize(DW, DH); rtB.setSize(DW, DH); rtGlow.setSize(DW >> 2, DH >> 2); glowMat.uniforms.res.value.set(DW, DH); glowMat.uniforms.pix.value = PIX;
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
  pointer.seen = true; pointer.touch = e.pointerType === 'touch'; pointer.u = cu; pointer.v = cv; pointer.px = cu * W; pointer.py = (1 - cv) * H; pointer.ndc.set(cu * 2 - 1, cv * 2 - 1);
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
// iPhone Safari only unlocks audio on touchend/click, so listen to those too
['pointerdown', 'pointerup', 'click', 'keydown', 'wheel', 'touchstart', 'touchend'].forEach((t) => addEventListener(t, () => { if (!isMuted()) { const first = !audioStats().state; unlock(); wake(); if (first) setScene(trans ? trans.to : cur); } }, { capture: true, passive: true }));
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
  if (e.pointerType === 'touch' && s.onSwipe && Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) { s.onSwipe(dx < 0 ? 1 : -1); return; }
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
window.__dbg = Object.assign(dbg, { dark, dialAt: () => sections.project.dialAt, audioLevel, audioStats, renderer, quality: () => QUALITY, raw: () => regions, ui: () => [W, H], go: (s, o) => go(s, o), sections, openProject, frame: () => frame(true), state: () => ({ dg: degaussV, cur, trans: !!trans, k: trans ? trans.t : -1, swap: !!swap, menuOpen }),
  // test helper: every clickable area this frame, with the on-screen (CSS px) point at its centre
  regions: () => regions.map((r) => {
    const tu = (r.x + r.w / 2) / W, tv = 1 - (r.y + r.h / 2) / H; let u = tu, v = tv;
    for (let i = 0; i < 20; i++) { const [bu, bv] = barrel(u, v); u += tu - bu; v += tv - bv; }
    return { cx: u * VW, cy: (1 - v) * VH, label: r.label, fn: r.onClick.toString().slice(0, 70) };
  }) });
if (new URLSearchParams(location.search).has('skip')) { cur = 'hero'; sections.hero.enter(null); sections.hero.from = 'work'; }
{ const q = new URLSearchParams(location.search), ss = q.get('s'); if (ss && sections[ss]) { cur = ss; sections[ss].enter?.(null); if (ss === 'project') sections.project.set(+q.get('p') || 0, true); if (ss === 'work' && q.get('p')) sections.work.setIdx(+q.get('p')); }
  if (q.has('warm')) setTimeout(() => { dbg.fixedDt = 1 / 30; for (let i = 0; i < 90; i++) frame(true); dbg.fixedDt = 0; }, 2500); }
// watch the real frame time; if the page can't hold ~50 fps, render fewer pixels (the CRT look hides it)
const pf = { acc: 0, n: 0, wait: 2.5, before: 0, capped: false };
function perf(raw) {
  if (dbg.fixedDt || document.hidden || raw > 0.25) return;
  pf.wait -= raw; if (pf.wait > 0) return;            // ignore the first seconds (loading, shader compile)
  pf.acc += raw; pf.n++;
  if (pf.acc < 1.5) return;
  const avg = pf.acc / pf.n; pf.acc = 0; pf.n = 0;
  if (pf.capped) return;
  // a cut that did not make frames faster means something else sets the pace (battery saver, a capped
  // screen): give the sharpness back and leave it alone
  if (pf.before && avg > pf.before * 0.92) { pf.capped = true; QUALITY = 1; resize(); return; }
  pf.before = avg > 1 / 45 ? avg : 0;
  const q = avg > 1 / 45 ? Math.max(0.5, QUALITY * 0.8) : avg < 1 / 58 && QUALITY < 1 ? Math.min(1, QUALITY * 1.1) : QUALITY;
  if (Math.abs(q - QUALITY) > 0.01) { QUALITY = q; resize(); pf.wait = 1; }
}
// First visits used to freeze while the graphics driver compiled that page's shaders. Compile them ahead of time in the
// background, one page after another, then draw each page once at 4x4 px so its geometry is already on the card.
const ahead = { q: ['work', 'about', 'contact', 'project', 'void'].filter((n) => sections[n]?.scene), busy: false, wait: 20, rt: null };
function warmAhead() {
  if (ahead.busy || !ahead.q.length || trans || swap || ahead.wait-- > 0) return;
  const n = ahead.q[0], sec = sections[n]; if (n === 'about' && !sec.prep()) { if (ahead.q.length > 1) ahead.q.push(ahead.q.shift()); return; }
  ahead.busy = true; ahead.rt ||= new THREE.WebGLRenderTarget(4, 4, { type: rtScene.texture.type });
  renderer.setRenderTarget(rtScene); const done = renderer.compileAsync(sec.scene, sec.camera); renderer.setRenderTarget(null);
  done.then(() => { renderer.setRenderTarget(ahead.rt); renderer.render(sec.scene, sec.camera); renderer.setRenderTarget(null); }).catch(() => {}).finally(() => { ahead.q.shift(); ahead.busy = false; ahead.wait = 6; });
}
function frame(manual) {
  const t0 = performance.now();
  const rawDt = clock.getDelta(); perf(rawDt); const dt = dbg.fixedDt || Math.min(rawDt, 1 / 20); time += dt;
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
  if (active !== 'about') sections.about.prep();
  warmAhead();
  renderer.setRenderTarget(rtScene); renderer.setClearColor(0x000000, 1); renderer.clear();
  renderer.render(sec.scene, sec.camera);

  ctx.clearRect(0, 0, W, H);
  composeMat.uniforms.vAmt.value = 0; composeMat.uniforms.lAmt.value = 0;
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
  glowMat.uniforms.t.value = rtA.texture; quad.material = glowMat; renderer.setRenderTarget(rtGlow); renderer.render(quadScene, quadCam);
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
