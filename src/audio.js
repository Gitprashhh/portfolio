// PRASH-OS sound: an original night-drive synthwave score + CRT sound effects, all synthesised with Web Audio.
// Nothing is downloaded. Browsers only allow sound after the visitor touches, clicks, scrolls or types,
// so playback starts on that first gesture. Music is on by default; the visitor can mute it (remembered).
//
// How it stays rock-steady: the band is NOT played note by note while the site runs (that put every note at the
// mercy of the WebGL frame rate and made it jitter). Instead, a few seconds after load each stem (drums, bass,
// pads, arp, lead) is "bounced" once in an OfflineAudioContext, with its reverbs and delays baked in, and the
// reverb tail folded back onto the start so the loop is seamless. Playback is then five sample-locked looping
// buffers. Every section of the site is a mix "scene": stems fade in or out on the next bar line, and the
// master filter + room move with it. At the end of the site the band sounds as if heard from outside the hall.

let meter = null, ac = null, master, music, mixIn, outLP, dry, roomSend, sfx, NOISE, hiss = null, hum = null, charge = null;
let started = false, muted = false, playing = false, t0 = 0, stemBufs = null, rendering = null;
const errors = [], stems = {}, renderMs = {}, ready = {};
try { muted = localStorage.getItem('ps_snd') === 'off'; } catch (_) { /* private mode */ }

// ------------------------------------------------------------------ the song
// F minor, 86 BPM. i – VI – iv – V (Fm, Db, Bbm, C major): the C major chord's E natural gives the late-night,
// cinematic pull back home instead of the bright "pop axis" loop.
const BPM = 86, STEP = 60 / BPM / 4, BAR = STEP * 16, LOOP_STEPS = 128, LOOP = LOOP_STEPS * STEP, TAIL = 4, SR = 32000;
const CHORDS = [[53, 56, 60, 65], [53, 56, 61, 65], [53, 58, 61, 65], [52, 55, 60, 64]];
const ROOT = [41, 37, 34, 36];
const MELODY = [[0, 72, 10], [10, 75, 2], [12, 77, 4], [16, 75, 6], [22, 72, 2], [24, 68, 8],
  [32, 73, 12], [44, 72, 4], [48, 68, 14], [62, 67, 2],
  [64, 70, 10], [74, 72, 2], [76, 73, 4], [80, 77, 8], [88, 75, 8],
  [96, 76, 12], [108, 79, 4], [112, 76, 6], [118, 72, 2], [120, 71, 8]];
const ARP = [0, 1, 2, 3, 1, 2, 3, 4, 2, 3, 4, 5, 3, 4, 5, 4];
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const STEMS = ['drums', 'bass', 'pad', 'arp', 'lead'];

const SCENES = {
  boot:      { drums: 0, bass: 0, pad: 1, arp: 0, lead: 0, lp: 1200, dry: 0.85, room: 0.5 },
  hero:      { drums: 0, bass: 1, pad: 1, arp: 0.8, lead: 0, lp: 5200, dry: 1, room: 0.16 },
  work:      { drums: 1, bass: 1, pad: 0.85, arp: 0.8, lead: 0, lp: 16000, dry: 1, room: 0.08 },
  project:   { drums: 0, bass: 0.7, pad: 0.8, arp: 0.45, lead: 0, lp: 950, dry: 0.75, room: 0.25 },   // step back while a film plays
  about:     { drums: 0, bass: 0.55, pad: 1, arp: 0.4, lead: 1, lp: 4200, dry: 1, room: 0.22 },       // intimate: just the melody
  interlude: { drums: 0, bass: 1, pad: 1, arp: 1, lead: 0, lp: 2200, dry: 1, room: 0.3, riser: true },  // the build
  trick:     { drums: 1, bass: 1, pad: 0.9, arp: 0.8, lead: 1, lp: 16000, dry: 1, room: 0.08 },       // the drop
  contact:   { drums: 1, bass: 1, pad: 1, arp: 0.9, lead: 1, lp: 16000, dry: 1, room: 0.12 },
  void:      { drums: 1, bass: 1, pad: 1, arp: 0.8, lead: 1, lp: 330, dry: 0.42, room: 1.25, slow: true }, // outside the hall
};
let scene = 'hero';

function noiseBuf(ctx, sec = 2) {
  const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
// synthetic impulse responses: a plate, a gated 80s snare room, and a big dark hall
function ir(ctx, sec, decay, { dark = 0, gateAt = 0, pre = 0 } = {}) {
  const sr = ctx.sampleRate, len = Math.floor(sr * sec), p = Math.floor(sr * pre), b = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c); let lp = 0;
    for (let i = p; i < len; i++) {
      const x = (i - p) / (len - p); let n = Math.random() * 2 - 1;
      if (dark) { lp += (n - lp) * (1 - dark); n = lp * (1 + dark * 2.5); }
      d[i] = n * (gateAt ? (x < gateAt ? 0.9 : Math.pow(Math.max(0, 1 - (x - gateAt) / (1 - gateAt)), 6)) : Math.pow(1 - x, decay));
    }
  }
  return b;
}

// ------------------------------------------------------------------ instruments (built into C, routed through B)
let C = null, B = null;
function env(g, t, a, peak, d, sus = 0.0001) {
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sus), t + a + d);
}
function osc(type, f, t, stop, dest, detune = 0, X = C) { const o = X.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune; o.connect(dest); o.start(t); o.stop(stop); return o; }
function noise(t, stop, dest, X = C, buf = B.noise) { const n = X.createBufferSource(); n.buffer = buf; n.connect(dest); n.start(t, Math.random()); n.stop(stop); return n; }
function filt(type, f, q = 0.7, X = C) { const b = X.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
const gain = (v = 1, X = C) => { const g = X.createGain(); g.gain.value = v; return g; };

function pumpAt(t) { const g = B.pump.gain; g.setValueAtTime(0.28, t); g.linearRampToValueAtTime(1, t + STEP * 3.2); }
function kick(t, v = 1) {
  const g = gain(); env(g, t, 0.004, 0.95 * v, 0.42); g.connect(B.out);
  const o = osc('sine', 150, t, t + 0.5, g); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.13);
  const cg = gain(); env(cg, t, 0.001, 0.25 * v, 0.012); cg.connect(B.out); const hp = filt('highpass', 3000); hp.connect(cg); noise(t, t + 0.03, hp);
}
function snare(t, v = 1) {
  const bp = filt('bandpass', 1700, 0.6), g = gain(); env(g, t, 0.002, 0.5 * v, 0.2); bp.connect(g); noise(t, t + 0.3, bp);
  const tg = gain(); env(tg, t, 0.002, 0.35 * v, 0.09); const o = osc('triangle', 200, t, t + 0.15, tg); o.frequency.exponentialRampToValueAtTime(150, t + 0.08);
  [g, tg].forEach((n) => { n.connect(B.out); n.connect(B.gate); });
}
function hat(t, open, v = 1) {
  const hp = filt('highpass', 7500), bp = filt('bandpass', 10500, 0.8), g = gain();
  env(g, t, 0.001, (open ? 0.09 : 0.05) * v, open ? 0.26 : 0.035); hp.connect(bp); bp.connect(g); g.connect(B.out); noise(t, t + 0.35, hp);
}
function tom(t, m) {
  const g = gain(); env(g, t, 0.003, 0.45, 0.5); g.connect(B.out); g.connect(B.gate);
  const o = osc('sine', hz(m) * 1.7, t, t + 0.6, g); o.frequency.exponentialRampToValueAtTime(hz(m), t + 0.18);
}
function bass(t, m, len, v = 1) {
  const lp = filt('lowpass', 900, 4), g = gain();
  lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(230, t + len * 0.85);
  env(g, t, 0.006, 0.3 * v, len * 0.9); lp.connect(g); g.connect(B.out);
  osc('sawtooth', hz(m), t, t + len + 0.05, lp, -5); osc('sawtooth', hz(m), t, t + len + 0.05, lp, 5);
  const sg = gain(); env(sg, t, 0.006, 0.28 * v, len * 0.9); sg.connect(B.out); osc('sine', hz(m - 12), t, t + len + 0.05, sg);
}
function pad(t, chord, len) {
  const lp = filt('lowpass', 700, 0.4), g = gain();
  lp.frequency.setValueAtTime(600, t); lp.frequency.linearRampToValueAtTime(1900, t + len * 0.55); lp.frequency.linearRampToValueAtTime(900, t + len);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 1.1); g.gain.setValueAtTime(0.05, t + len - 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 1.4);
  lp.connect(g); g.connect(B.out); g.connect(B.plate);
  chord.forEach((m) => { [-11, 0, 11].forEach((c) => osc('sawtooth', hz(m), t, t + len + 1.5, lp, c)); });
  osc('triangle', hz(chord[0] + 12), t, t + len + 1.5, lp);
}
function arp(t, m, v, cut) {
  const lp = filt('lowpass', cut, 5), g = gain();
  env(g, t, 0.002, 0.06 * v, 0.16); lp.connect(g); g.connect(B.out); g.connect(B.pp);
  osc('square', hz(m), t, t + 0.22, lp); osc('sawtooth', hz(m + 12), t, t + 0.22, lp, 4);
}
let lastLead = 0;
function lead(t, m, len) {
  const lp = filt('lowpass', 2600, 1.5), g = gain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.075, t + 0.05); g.gain.setValueAtTime(0.075, t + len * 0.85); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.35);
  lp.connect(g); g.connect(B.out); const s1 = gain(0.6); g.connect(s1); s1.connect(B.plate); const s2 = gain(0.35); g.connect(s2); s2.connect(B.pp);
  const vib = C.createOscillator(), vg = gain(0); vib.frequency.value = 5.4; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(14, t + Math.min(0.6, len)); vib.connect(vg); vib.start(t); vib.stop(t + len + 0.4);
  [[-7, 'sawtooth'], [7, 'sawtooth'], [0, 'square']].forEach(([c, type], i) => {
    const o = osc(type, hz(m - (i === 2 ? 12 : 0)), t, t + len + 0.4, lp, c); vg.connect(o.detune);
    if (lastLead && Math.abs(lastLead - m) < 8) { o.frequency.setValueAtTime(hz(lastLead - (i === 2 ? 12 : 0)), t); o.frequency.exponentialRampToValueAtTime(hz(m - (i === 2 ? 12 : 0)), t + 0.07); }   // glide
  });
  lastLead = m;
}

// one 16th-note step of one stem
function playStep(name, s, t) {
  const inBar = s & 15, cyc = (s >> 4) % 8, ci = cyc >> 1, ch = CHORDS[ci];
  const kickHere = inBar === 0 || inBar === 8 || (inBar === 10 && cyc % 2 === 1);
  if (name === 'drums') {
    if (kickHere) kick(t, inBar === 10 ? 0.7 : 1);
    if ((inBar === 4 || inBar === 12) && !(cyc === 7 && inBar === 12)) snare(t);
    if (inBar % 2 === 0) hat(t, false, inBar % 4 === 2 ? 1 : 0.6);
    if (inBar === 14) hat(t, true);
    if (cyc === 7 && inBar >= 12) tom(t, [50, 47, 43, 40][inBar - 12]);   // 80s tom fill into the next phrase
  }
  if ((name === 'pad' || name === 'arp') && kickHere) pumpAt(t);   // sidechain: pads and arp breathe with the kick
  if (name === 'bass' && inBar % 2 === 0) bass(t, ROOT[ci] + (inBar % 4 === 2 ? 12 : 0), STEP * 2, inBar % 4 === 0 ? 1 : 0.8);
  if (name === 'pad' && s % 32 === 0) pad(t, ch, STEP * 32);
  if (name === 'arp') { const a = ARP[inBar], cut = 900 + 2200 * (0.5 - 0.5 * Math.cos(s / LOOP_STEPS * Math.PI * 2)); arp(t, ch[a % 4] + 12 * (a / 4 | 0), inBar % 4 === 0 ? 1 : 0.7, cut); }
  if (name === 'lead') MELODY.forEach(([p, m, l]) => { if (p === s) lead(t, m, l * STEP); });
}

// ------------------------------------------------------------------ bounce stems
async function renderStem(name) {
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const chs = name === 'drums' || name === 'bass' ? 1 : 2, n = Math.round(LOOP * SR);
  const off = new OAC(chs, n + Math.round(TAIL * SR), SR);
  C = off; lastLead = 0;
  const out = off.createGain(); out.connect(off.destination);
  // the stem's own reverbs and delay, baked in
  const usePlate = name === 'pad' || name === 'arp' || name === 'lead', useGate = name === 'drums', usePP = name === 'arp' || name === 'lead';
  const plate = gain(), gate = gain(), pp = gain();
  if (usePlate) { const pc = off.createConvolver(), pg = gain(0.5); pc.buffer = ir(off, 3.2, 2.4, { dark: 0.3, pre: 0.02 }); plate.connect(pc); pc.connect(pg); pg.connect(out); }
  if (useGate) { const gc = off.createConvolver(), gg = gain(0.55); gc.buffer = ir(off, 0.42, 1, { gateAt: 0.62 }); gate.connect(gc); gc.connect(gg); gg.connect(out); }
  if (usePP) { const dl = filt('lowpass', 2400), dL = off.createDelay(2), dR = off.createDelay(2), fL = gain(0.42), fR = gain(0.42), dOut = gain(0.55);
  dL.delayTime.value = dR.delayTime.value = STEP * 3;
  const pan = (v) => { if (off.createStereoPanner) { const p = off.createStereoPanner(); p.pan.value = v; return p; } return gain(); };
  const pL = pan(-0.75), pR = pan(0.75);
  pp.connect(dl); dl.connect(dL); dL.connect(pL); dL.connect(fL); fL.connect(dR); dR.connect(pR); dR.connect(fR); fR.connect(dL);
  pL.connect(dOut); pR.connect(dOut); dOut.connect(out); dOut.connect(plate); }
  const pump = gain(); pump.connect(out);
  B = { out: name === 'pad' || name === 'arp' ? pump : out, plate, gate, pp, pump, noise: noiseBuf(off) };
  for (let s = 0; s < LOOP_STEPS; s++) playStep(name, s, s * STEP);
  C = B = null;
  const buf = await new Promise((res, rej) => { off.oncomplete = (e) => res(e.renderedBuffer); const p = off.startRendering(); if (p && p.then) p.then(res, rej); });
  // fold the reverb/delay tail back onto the start: the loop point becomes inaudible
  const loop = off.createBuffer(chs, n, SR);
  for (let c = 0; c < chs; c++) {
    const src = buf.getChannelData(c), dst = loop.getChannelData(c);
    dst.set(src.subarray(0, n)); for (let i = n; i < buf.length; i++) dst[i - n] += src[i];
  }
  return loop;
}
// bounce once, in order (keeps memory and CPU low); about 15 MB in total
export function prerender() {
  if (rendering) return rendering;
  rendering = (async () => {
    const out = {};
    for (const name of ['pad', 'bass', 'arp', 'drums', 'lead']) {
      const t = performance.now(); out[name] = await renderStem(name); renderMs[name] = Math.round(performance.now() - t);
      stemReady(name, out[name]); await new Promise((r) => setTimeout(r, 30));
    }
    stemBufs = out; return out;
  })().catch((e) => { errors.push(String(e)); rendering = null; return null; });
  return rendering;
}

// ------------------------------------------------------------------ live mixer
function init() {
  if (ac) return;
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ac = new AC({ latencyHint: 'playback' });   // larger buffers: no crackle while the page is busy drawing
  NOISE = noiseBuf(ac);
  master = ac.createGain(); master.gain.value = muted ? 0 : 1;
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.2;
  master.connect(comp); comp.connect(ac.destination);
  meter = ac.createAnalyser(); meter.fftSize = 2048; comp.connect(meter);
  music = ac.createGain(); music.gain.value = 0; music.connect(master);
  sfx = ac.createGain(); sfx.gain.value = 0.5; sfx.connect(master);
  // mix bus → "where are we standing" filter → dry + big dark room
  mixIn = ac.createGain(); mixIn.gain.value = 0.8;
  outLP = ac.createBiquadFilter(); outLP.type = 'lowpass'; outLP.Q.value = 0.6; outLP.frequency.value = 16000;
  dry = ac.createGain(); roomSend = ac.createGain(); roomSend.gain.value = 0.1;
  const room = ac.createConvolver(); room.buffer = ir(ac, 4.5, 2.6, { dark: 0.55, pre: 0.045 });
  mixIn.connect(outLP); outLP.connect(dry); dry.connect(music); outLP.connect(roomSend); roomSend.connect(room); room.connect(music);
  STEMS.forEach((k) => { const g = ac.createGain(); g.gain.value = 0; g.connect(mixIn); stems[k] = { gain: g.gain, node: g, src: null }; });
}
const nextBar = () => { const now = ac.currentTime + 0.05; return t0 + Math.ceil((now - t0) / BAR) * BAR; };
function moveMix(t, sc) {   // tone and space: felt right on the cut
  const k = sc.slow ? 1.4 : 0.5;
  outLP.frequency.cancelScheduledValues(t); outLP.frequency.setTargetAtTime(sc.lp, t, k);
  dry.gain.setTargetAtTime(sc.dry, t, k); roomSend.gain.setTargetAtTime(sc.room, t, k);
}
function applyStems(t, sc) {   // arrangement: on the bar line
  STEMS.forEach((s) => { if (!stems[s].src) return; stems[s].gain.cancelScheduledValues(t); stems[s].gain.setTargetAtTime(sc[s], t, 0.15); });
  if (sc.riser) riser(t, BAR * 4);
}
function riser(t, dur) {   // the build before the drop: filtered noise sweeping up (a one-shot, played live)
  const bp = filt('bandpass', 300, 1.2, ac), g = gain(0, ac);
  bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(7000, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + dur); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08);
  bp.connect(g); g.connect(mixIn); const n = ac.createBufferSource(); n.buffer = NOISE; n.loop = true; n.connect(bp); n.start(t); n.stop(t + dur + 0.1);
}
// a stem joins the band the moment it has been bounced, locked to the same loop clock as the others
function launch(name, buf) {
  if (!playing || !ac || stems[name].src) return;
  const src = ac.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(stems[name].node);
  const now = ac.currentTime + 0.06;
  if (!t0) { t0 = now; src.start(t0); }
  else { const at = nextBar(), off = ((at - t0) % LOOP + LOOP) % LOOP; src.start(at, off); }   // enter on a bar line, in sync
  stems[name].src = src;
  const sc = SCENES[scene] || SCENES.hero; stems[name].gain.setValueAtTime(0, ac.currentTime); stems[name].gain.setTargetAtTime(sc[name], t0 === now ? now : nextBar(), 0.15);
}
function stemReady(name, buf) { ready[name] = buf; launch(name, buf); }
function startMusic() {
  if (playing) return; playing = true;
  const sc = SCENES[scene] || SCENES.hero; moveMix(ac.currentTime, sc);
  music.gain.setTargetAtTime(0.6, ac.currentTime, 1.2);
  ['pad', 'bass', 'arp', 'drums', 'lead'].forEach((k) => { if (ready[k]) launch(k, ready[k]); });
  prerender();
}
// the site calls this on every section change
export function setScene(name) {
  scene = name; const sc = SCENES[name]; if (!sc || !ac || !playing || !t0) return;
  moveMix(ac.currentTime, sc); applyStems(nextBar(), sc);
}

// ------------------------------------------------------------------ CRT ambience + sound effects (live, few nodes)
function startAmbience() {
  if (hum) return;
  const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 50; const f = filt('lowpass', 160, 0.7, ac); const g = gain(0.012, ac);
  o.connect(f); f.connect(g); g.connect(sfx); o.start(); hum = o;
  const n = ac.createBufferSource(); n.buffer = NOISE; n.loop = true; const hp = filt('highpass', 1800, 0.7, ac), lp = filt('lowpass', 7000, 0.7, ac), hg = gain(0.012, ac);   // tape hiss
  n.connect(hp); hp.connect(lp); lp.connect(hg); hg.connect(music); n.start(); hiss = n;
}
const lo = (type, f, t, stop, dest, det = 0) => osc(type, f, t, stop, dest, det, ac);
const ln = (t, stop, dest) => noise(t, stop, dest, ac, NOISE);
const lf = (type, f, q = 0.7) => filt(type, f, q, ac);
const lg = (v = 1) => gain(v, ac);
export const SFX = {
  thunk() {   // section change: relay click + low thump + a breath of hiss
    if (!ac || muted) return; const t = ac.currentTime;
    const bp = lf('bandpass', 3200), g = lg(); env(g, t, 0.001, 0.3, 0.03); bp.connect(g); g.connect(sfx); ln(t, t + 0.06, bp);
    const og = lg(); env(og, t, 0.004, 0.45, 0.3); og.connect(sfx); const o = lo('sine', 90, t, t + 0.35, og); o.frequency.exponentialRampToValueAtTime(38, t + 0.25);
    const hp = lf('highpass', 3000), rg = lg(); env(rg, t + 0.02, 0.15, 0.05, 0.5); hp.connect(rg); rg.connect(sfx); ln(t, t + 0.8, hp);
  },
  key() {
    if (!ac || muted) return; const t = ac.currentTime; const bp = lf('bandpass', 2500 + Math.random() * 1500, 3), g = lg(); env(g, t, 0.001, 0.16, 0.025); bp.connect(g); g.connect(sfx); ln(t, t + 0.04, bp);
  },
  tick() {
    if (!ac || muted) return; const t = ac.currentTime; const g = lg(); env(g, t, 0.001, 0.05, 0.02); g.connect(sfx); lo('square', 1800, t, t + 0.04, g);
  },
  degauss() {   // the BWOMM + buzz of a degaussing coil
    if (!ac || muted) return; const t = ac.currentTime;
    const f = lf('lowpass', 900), g = lg(); f.frequency.exponentialRampToValueAtTime(120, t + 1.2);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.6, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4); f.connect(g); g.connect(sfx); lo('sawtooth', 50, t, t + 1.5, f);
    const kg = lg(); env(kg, t, 0.003, 0.7, 0.6); kg.connect(sfx); const k = lo('sine', 70, t, t + 0.7, kg); k.frequency.exponentialRampToValueAtTime(30, t + 0.5);
  },
  charge(level01) {   // hold-to-execute: a rising whine while charging; 0 stops it
    if (!ac) return;
    if (level01 <= 0 || muted) { if (charge) { charge.g.gain.setTargetAtTime(0.0001, ac.currentTime, 0.05); const c = charge; setTimeout(() => { try { c.o.stop(); } catch (_) { /* stopped */ } }, 300); charge = null; } return; }
    if (!charge) { const o = ac.createOscillator(); o.type = 'sawtooth'; const f = lf('bandpass', 400, 4); const g = lg(0.0001); o.connect(f); f.connect(g); g.connect(sfx); o.start(); charge = { o, f, g }; }
    const t = ac.currentTime; charge.o.frequency.setTargetAtTime(110 + level01 * 700, t, 0.03); charge.f.frequency.setTargetAtTime(400 + level01 * 2400, t, 0.03); charge.g.gain.setTargetAtTime(0.05 + level01 * 0.12, t, 0.03);
  },
  beep(m = 81, len = 0.12) {
    if (!ac || muted) return; const t = ac.currentTime; const g = lg(); env(g, t, 0.002, 0.12, len); g.connect(sfx); lo('square', hz(m), t, t + len + 0.05, g);
  },
  crash() {   // kernel panic: the music dies at once
    if (!ac || muted) return; const t = ac.currentTime;
    music.gain.cancelScheduledValues(t); music.gain.setValueAtTime(music.gain.value, t); music.gain.linearRampToValueAtTime(0, t + 0.05);
    const g = lg(); g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2); g.connect(sfx); ln(t, t + 1.3, g);
    const og = lg(); env(og, t, 0.002, 0.15, 0.9); og.connect(sfx); const o = lo('square', 880, t, t + 1, og); o.frequency.exponentialRampToValueAtTime(40, t + 0.9);
  },
  musicBack() { if (ac && !muted) music.gain.setTargetAtTime(0.6, ac.currentTime, 1.5); },
  duck(on) { if (ac && !muted) music.gain.setTargetAtTime(on ? 0.0 : 0.6, ac.currentTime, 0.2); },
};

// first gesture: create the live mixer and start the score
export function unlock() {
  init(); if (!ac) return;
  if (ac.state === 'suspended') ac.resume();
  if (!started) { started = true; startMusic(); startAmbience(); }
}
export function isMuted() { return muted; }
export function isStarted() { return started; }
export function setMuted(m) {
  muted = m; try { localStorage.setItem('ps_snd', m ? 'off' : 'on'); } catch (_) { /* private mode */ }
  if (!m) unlock();
  if (ac) {
    master.gain.setTargetAtTime(m ? 0 : 1, ac.currentTime, 0.08); if (m) SFX.charge(0);
    if (m) setTimeout(() => { if (muted && ac.state === 'running') ac.suspend(); }, 150); else if (ac.state !== 'running') ac.resume();
  }
}
document.addEventListener('visibilitychange', () => { if (!ac) return; if (document.hidden) ac.suspend(); else if (started && !muted) ac.resume(); });
// iPhone Safari can drop the audio session (calls, other apps); bring it back on the next touch
export function wake() { if (ac && started && !muted && ac.state !== 'running') ac.resume(); }
// bounce the stems a few seconds after the page loads, so they are ready by the visitor's first tap
if (!muted && (window.OfflineAudioContext || window.webkitOfflineAudioContext)) setTimeout(prerender, 2500);

// debug, used by tests
function peak() { if (!meter) return -1; const d = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(d); return d.reduce((m, v) => Math.max(m, Math.abs(v)), 0); }
export { peak as level };
export function stats() { return { state: ac?.state, ready: !!stemBufs, playing, renderMs, live: STEMS.filter((k) => stems[k]?.src), errors: errors.slice() }; }
