// The live darkroom on Chitra's page. The photos were developed by the app at fixed dial positions;
// here they are blended, and the dial's burning edge runs on through the picture as a beam of light:
// developed on the left of it, untouched on the right.
import * as THREE from 'three';

export const TOOLS = [
  { id: 'glow', tab: 'GLOW', file: 'chitra_glow', cols: 3, rows: 2, n: 6, focus: 0.6, name: 'HALATION', note: 'Red glow around lights', demo: 0.8 },
  { id: 'film', tab: 'FILM', file: 'chitra_film', cols: 4, rows: 3, n: 12, focus: 0.7, demo: 9 / 11,
    films: ['No film', 'Neon 800', 'Blue hour 400', 'Pocket 2004', 'Violet 400', 'Velvet 50', 'Underground 800', 'Two-strip 1926', 'Disposable 800', 'Gold 200', 'Faded print', 'Press 400'] },
  { id: 'depth', tab: 'DEPTH', file: 'chitra_depth', cols: 3, rows: 2, n: 6, focus: 0.68, name: 'BACKGROUND BLUR', note: 'Far goes soft, she stays sharp', demo: 1 },
];
const clamp01 = (x) => Math.min(1, Math.max(0, x));

export function makeDarkroom({ renderer, tick, reduced }) {
  const rt = new THREE.WebGLRenderTarget(640, 800, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const mat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { t: { value: null }, grid: { value: new THREE.Vector2(3, 2) }, a: { value: new THREE.Vector3() }, b: { value: new THREE.Vector3() }, beam: { value: 0 }, lit: { value: 0 }, asp: { value: 0.8 }, focus: { value: 0.6 }, time: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: /* glsl */`
      uniform sampler2D t; uniform vec2 grid; uniform vec3 a,b; uniform float beam,lit,asp,focus,time; varying vec2 vUv;
      vec3 tile(float i, vec2 q){ q=clamp(q,vec2(.004),vec2(.996)); return texture2D(t,(vec2(mod(i,grid.x),grid.y-1.-floor(i/grid.x))+q)/grid).rgb; }
      vec3 pic(vec3 s, vec2 q){ return mix(tile(s.x,q),tile(s.y,q),s.z); }
      void main(){
        // the sheet's tiles are 4:5; fill the frame and keep the face in view
        vec2 q=vUv; float k=asp/.8; if(k>1.) q.y=(q.y-.5)/k+clamp(focus,.5/k,1.-.5/k); else q.x=(q.x-.5)*k+.5;
        vec2 p=vec2((vUv.x-.5)*asp,vUv.y+.0005); float r=length(p), an=atan(p.y,-p.x), d=(beam-an)*r;
        vec3 c=mix(pic(a,q),pic(b,q),smoothstep(-.003,.003,d));
        float fl=.92+.08*sin(time*31.)*sin(time*17.);
        c+=lit*fl*(vec3(1.,.86,.62)*exp(-abs(d)*260.)*1.6+vec3(1.,.22,.04)*exp(-max(d,0.)*16.)*step(0.,d)*.55+vec3(1.,.35,.1)*exp(-max(-d,0.)*70.)*step(d,0.)*.5);
        gl_FragColor=vec4(c,1.);
      }`,
  });
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  let asked = false;
  const load = () => {
    if (asked) return; asked = true; const L = new THREE.TextureLoader();
    TOOLS.forEach((o) => { L.load(`media/${o.file}.webp`, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; o.tex = t; }); });
  };
  // v: where the needle is (0-1). shown / was: what the picture shows behind and ahead of the beam
  const s = { tool: 0, v: 0, target: 0, touched: false, drag: false, t: 0, beam: 0, lit: 0, shown: 0, was: 0, sweeping: false, detent: 0 };
  const cell = (o, v) => { const x = clamp01(v) * (o.n - 1), i = Math.min(o.n - 2, Math.floor(x)); return [i, i + 1, x - i]; };
  const film = () => TOOLS[s.tool].id === 'film';
  const snap = (v) => { const n = TOOLS[s.tool].n - 1; return film() ? Math.round(clamp01(v) * n) / n : clamp01(v); };
  const click = () => { const n = film() ? 11 : 20, d = Math.round(s.v * n); if (d !== s.detent) { s.detent = d; if (s.touched) tick(); return true; } return false; };

  return {
    s, rt, load, TOOLS,
    get ready() { return !!TOOLS[s.tool].tex; },
    get tool() { return TOOLS[s.tool]; },
    pick(i, byHand = true) { s.tool = (i + TOOLS.length) % TOOLS.length; Object.assign(s, { v: 0, target: 0, t: 0, detent: 0, shown: 0, was: 0, beam: 0, sweeping: false, drag: false }); if (byHand) { s.touched = true; s.target = snap(TOOLS[s.tool].demo); } },
    reset() { this.pick(0, false); s.touched = false; },
    to(v) { s.touched = true; s.target = snap(v); },
    nudge(d) { this.to(s.target + d * (film() ? 1 / 11 : 0.1)); },
    turn(v) { s.touched = true; s.drag = true; s.v = s.target = clamp01(v); },
    release() { s.drag = false; s.target = snap(s.v); },
    update(dt, time, asp) {
      const o = TOOLS[s.tool]; if (!o.tex) return;
      s.t += dt;
      // nobody has touched it: show each tool in turn
      if (!s.touched) {
        const k = clamp01((s.t - 0.7) / (film() ? 4.2 : 2.6)), e = k * k * (3 - 2 * k); s.target = s.v = snap(e * o.demo);
        if (s.t > (film() ? 6.6 : 5.6)) { this.pick(s.tool + 1, false); return this.update(0, time, asp); }
      } else if (!s.drag) s.v += (s.target - s.v) * (1 - Math.exp(-dt * (reduced ? 60 : 9)));
      click();
      const moving = s.drag || Math.abs(s.target - s.v) > 0.004 || (!s.touched && s.t < 3.3);
      if (film()) {
        // each new film burns across the whole frame
        const now = Math.round(s.v * 11) / 11;
        if (now !== s.shown) { s.was = s.shown; s.shown = now; s.beam = reduced ? Math.PI : 0; s.sweeping = true; }
        if (s.sweeping) { s.beam += dt * Math.PI / 0.34; if (s.beam >= Math.PI) { s.beam = Math.PI; s.sweeping = false; } }
      } else {
        // the beam follows the needle while it turns, then finishes its way across
        s.shown = s.v; s.was = 0; const want = s.v * Math.PI;
        if (moving) s.beam += (want - s.beam) * (1 - Math.exp(-dt * 22)); else if (s.beam < Math.PI && s.v > 0.02) s.beam = Math.min(Math.PI, s.beam + dt * 2.6);
        s.sweeping = moving || (s.beam < Math.PI && s.v > 0.02);
      }
      s.lit += ((s.sweeping && s.beam > 0.01 && s.beam < Math.PI ? 1 : 0) - s.lit) * (1 - Math.exp(-dt * 12));
      const h = Math.max(64, Math.round(640 / asp)); if (Math.abs(rt.height - h) > 2) rt.setSize(640, h);
      const U = mat.uniforms; U.t.value = o.tex; U.grid.value.set(o.cols, o.rows); U.a.value.set(...cell(o, s.was)); U.b.value.set(...cell(o, s.shown));
      U.beam.value = s.beam; U.lit.value = s.lit; U.asp.value = asp; U.focus.value = o.focus; U.time.value = time;
      const old = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(old);
    },
  };
}

// The dial itself, drawn into the 2D layer: silver, with the set part burning up to a white-hot edge
let speck = null;
function grain(ctx) {
  if (speck) return speck;
  const c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d'), d = x.createImageData(96, 96);
  for (let i = 0; i < d.data.length; i += 4) { const v = Math.random(); d.data[i] = d.data[i + 1] = d.data[i + 2] = v > 0.5 ? 255 : 0; d.data[i + 3] = Math.abs(v - 0.5) * 120; }
  x.putImageData(d, 0, 0); return (speck = ctx.createPattern(c, 'repeat'));
}
export function drawDial(ctx, cx, cy, R, v, { hot = false, n = 40 } = {}) {
  const f = clamp01(v), P = Math.PI, ang = P + f * P;
  ctx.save();
  ctx.fillStyle = 'rgba(4,3,3,.72)'; ctx.beginPath(); ctx.arc(cx, cy, R * 1.16, P, 2 * P); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy, R, P, 2 * P); ctx.closePath(); ctx.clip();
  ctx.fillStyle = hot ? '#d6d7d3' : '#c3c4c0'; ctx.fillRect(cx - R, cy - R, 2 * R, R);
  if (f > 0.004) {
    let g = '#d04a16';
    if (ctx.createConicGradient) { const e = f / 2; g = ctx.createConicGradient(P, cx, cy); [[0, '#a8330c'], [0.55, '#c24212'], [0.84, '#ee6a26'], [0.955, '#ffb877'], [1, '#fff3df']].forEach(([k, c]) => g.addColorStop(e * k, c)); }
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, P, ang); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = grain(ctx); ctx.fillRect(cx - R, cy - R, 2 * R, R);
  ctx.restore();
  for (let i = 0; i <= n; i++) {
    const k = i / n, a = P + k * P, big = i % 5 === 0, r0 = R * 1.045, r1 = R * (big ? 1.13 : 1.09);
    ctx.strokeStyle = k <= f + 0.001 && f > 0.004 ? '#ff7a35' : 'rgba(214,215,211,.5)'; ctx.lineWidth = Math.max(1, R * (big ? 0.014 : 0.008));
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.stroke();
  }
  ctx.strokeStyle = '#fff3df'; ctx.lineWidth = Math.max(1.5, R * 0.02); ctx.beginPath(); ctx.moveTo(cx + Math.cos(ang) * R * 0.9, cy + Math.sin(ang) * R * 0.9); ctx.lineTo(cx + Math.cos(ang) * R * 1.15, cy + Math.sin(ang) * R * 1.15); ctx.stroke();
}
