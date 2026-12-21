// PRASH-OS sound: an original night-drive synthwave score + CRT sound effects, all synthesised live with Web Audio.
// Nothing is downloaded. Browsers only allow sound after the visitor touches, clicks, scrolls or types,
// so everything starts on that first gesture. Music is on by default; the visitor can mute it (remembered).
//
// The score is mixed like a small live set: five stems (drums, bass, pads, arp, lead) feed one mix bus, and every
// section of the site is a "scene" that brings stems in or out on the next bar and moves the mix. At the end of
// the site the whole band is heard through a wall: low-passed, far away, drowned in a big dark room.

let meter = null, ac = null, master, music, mixIn, outLP, dry, roomSend, plate, gate, pp, sfx, NOISE, hiss = null, hum = null, charge = null;
let started = false, muted = false;
const errors = [];
try { muted = localStorage.getItem('ps_snd') === 'off'; } catch (_) { /* private mode */ }

// ------------------------------------------------------------------ the song
// F minor, 86 BPM. i – VI – iv – V (Fm, Db, Bbm, C major): the C major chord's E natural is what gives it the
// late-night, cinematic pull back home instead of the bright "pop axis" loop.
const BPM = 86, STEP = 60 / BPM / 4;
const CHORDS = [[53, 56, 60, 65], [53, 56, 61, 65], [53, 58, 61, 65], [52, 55, 60, 64]];
const ROOT = [41, 37, 34, 36];
// lead melody over the 8-bar cycle: [16th step, midi, length in 16ths]
const MELODY = [[0, 72, 10], [10, 75, 2], [12, 77, 4], [16, 75, 6], [22, 72, 2], [24, 68, 8],
  [32, 73, 12], [44, 72, 4], [48, 68, 14], [62, 67, 2],
  [64, 70, 10], [74, 72, 2], [76, 73, 4], [80, 77, 8], [88, 75, 8],
  [96, 76, 12], [108, 79, 4], [112, 76, 6], [118, 72, 2], [120, 71, 8]];
const ARP = [0, 1, 2, 3, 1, 2, 3, 4, 2, 3, 4, 5, 3, 4, 5, 4];
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

// every section of the site is a mix scene. Stem levels change on the next bar; tone and space glide.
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
let scene = 'hero', pending = null;
const stems = {}, level = { drums: 0, bass: 0, pad: 0, arp: 0, lead: 0 };

function noiseBuf(sec = 2) {
  const b = ac.createBuffer(1, ac.sampleRate * sec, ac.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
// synthetic impulse responses: a plate, a gated 80s snare room, and a big dark hall
function ir(sec, decay, { dark = 0, gateAt = 0, pre = 0 } = {}) {
  const sr = ac.sampleRate, len = Math.floor(sr * sec), p = Math.floor(sr * pre), b = ac.createBuffer(2, len, sr);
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

function init() {
  if (ac) return;
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ac = new AC();
  NOISE = noiseBuf(2);
  master = ac.createGain(); master.gain.value = muted ? 0 : 1;
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.2;
  master.connect(comp); comp.connect(ac.destination);
  meter = ac.createAnalyser(); meter.fftSize = 2048; comp.connect(meter);
  music = ac.createGain(); music.gain.value = 0; music.connect(master);
  sfx = ac.createGain(); sfx.gain.value = 0.5; sfx.connect(master);

  // mix bus → "where are we standing" filter → dry + big room
  mixIn = ac.createGain(); mixIn.gain.value = 0.8;
  outLP = ac.createBiquadFilter(); outLP.type = 'lowpass'; outLP.Q.value = 0.6; outLP.frequency.value = 16000;
  dry = ac.createGain(); roomSend = ac.createGain(); roomSend.gain.value = 0.1;
  const room = ac.createConvolver(); room.buffer = ir(5.5, 2.6, { dark: 0.55, pre: 0.045 });
  mixIn.connect(outLP); outLP.connect(dry); dry.connect(music); outLP.connect(roomSend); roomSend.connect(room); room.connect(music);

  // shared plate reverb and gated snare room, both inside the band (so they get muffled with it)
  plate = ac.createGain(); const pc = ac.createConvolver(); pc.buffer = ir(3.2, 2.4, { dark: 0.3, pre: 0.02 }); const pg = ac.createGain(); pg.gain.value = 0.5;
  plate.connect(pc); pc.connect(pg); pg.connect(mixIn);
  gate = ac.createGain(); const gc = ac.createConvolver(); gc.buffer = ir(0.42, 1, { gateAt: 0.62 }); const gg = ac.createGain(); gg.gain.value = 0.55;
  gate.connect(gc); gc.connect(gg); gg.connect(mixIn);

  // dotted-8th ping-pong delay for the arp and lead
  pp = ac.createGain();
  const dl = ac.createBiquadFilter(); dl.type = 'lowpass'; dl.frequency.value = 2400;
  const dL = ac.createDelay(2), dR = ac.createDelay(2); dL.delayTime.value = dR.delayTime.value = STEP * 3;
  const fL = ac.createGain(), fR = ac.createGain(); fL.gain.value = fR.gain.value = 0.42;
  const pan = (v) => { if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = v; return p; } return ac.createGain(); };
  const pL = pan(-0.75), pR = pan(0.75), dOut = ac.createGain(); dOut.gain.value = 0.55;
  pp.connect(dl); dl.connect(dL); dL.connect(pL); dL.connect(fL); fL.connect(dR); dR.connect(pR); dR.connect(fR); fR.connect(dL);
  pL.connect(dOut); pR.connect(dOut); dOut.connect(mixIn); dOut.connect(plate);

  // stems; pads and arp breathe with the kick (sidechain pump)
  ['drums', 'bass', 'pad', 'arp', 'lead'].forEach((k) => { const g = ac.createGain(); g.gain.value = 0; g.connect(mixIn); stems[k] = { g }; });
  ['pad', 'arp'].forEach((k) => { const p = ac.createGain(); p.connect(stems[k].g); stems[k].pump = p; });
}

// ------------------------------------------------------------------ instruments
function env(g, t, a, peak, d, sus = 0.0001) {
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sus), t + a + d);
}
function osc(type, f, t, stop, dest, detune = 0) { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune; o.connect(dest); o.start(t); o.stop(stop); return o; }
function noise(t, stop, dest) { const n = ac.createBufferSource(); n.buffer = NOISE; n.connect(dest); n.start(t, Math.random()); n.stop(stop); return n; }
function filt(type, f, q = 0.7) { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }

function pumpAt(t) {   // every kick pushes the pads and arp down and lets them swell back
  ['pad', 'arp'].forEach((k) => { const g = stems[k].pump.gain; g.setValueAtTime(0.28, t); g.linearRampToValueAtTime(1, t + STEP * 3.2); });
}
function kick(t, v = 1) {
  const g = ac.createGain(); env(g, t, 0.004, 0.95 * v, 0.42); g.connect(stems.drums.g);
  const o = osc('sine', 150, t, t + 0.5, g); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.13);
  const cg = ac.createGain(); env(cg, t, 0.001, 0.25 * v, 0.012); cg.connect(stems.drums.g); const hp = filt('highpass', 3000); hp.connect(cg); noise(t, t + 0.03, hp);
  pumpAt(t);
}
function snare(t, v = 1) {
  const bp = filt('bandpass', 1700, 0.6), g = ac.createGain(); env(g, t, 0.002, 0.5 * v, 0.2); bp.connect(g); noise(t, t + 0.3, bp);
  const tg = ac.createGain(); env(tg, t, 0.002, 0.35 * v, 0.09); const o = osc('triangle', 200, t, t + 0.15, tg); o.frequency.exponentialRampToValueAtTime(150, t + 0.08);
  [g, tg].forEach((n) => { n.connect(stems.drums.g); n.connect(gate); });
}
function hat(t, open, v = 1) {
  const hp = filt('highpass', 7500), bp = filt('bandpass', 10500, 0.8), g = ac.createGain();
  env(g, t, 0.001, (open ? 0.09 : 0.05) * v, open ? 0.26 : 0.035); hp.connect(bp); bp.connect(g); g.connect(stems.drums.g); noise(t, t + 0.35, hp);
}
function tom(t, m) {
  const g = ac.createGain(); env(g, t, 0.003, 0.45, 0.5); g.connect(stems.drums.g); g.connect(gate);
  const o = osc('sine', hz(m) * 1.7, t, t + 0.6, g); o.frequency.exponentialRampToValueAtTime(hz(m), t + 0.18);
}
function bass(t, m, len, v = 1) {
  const lp = filt('lowpass', 900, 4), g = ac.createGain();
  lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(230, t + len * 0.85);
  env(g, t, 0.006, 0.3 * v, len * 0.9); lp.connect(g); g.connect(stems.bass.g);
  osc('sawtooth', hz(m), t, t + len + 0.05, lp, -5); osc('sawtooth', hz(m), t, t + len + 0.05, lp, 5);
  const sg = ac.createGain(); env(sg, t, 0.006, 0.28 * v, len * 0.9); sg.connect(stems.bass.g); osc('sine', hz(m - 12), t, t + len + 0.05, sg);
}
function pad(t, chord, len) {
  const lp = filt('lowpass', 700, 0.4), g = ac.createGain();
  lp.frequency.setValueAtTime(600, t); lp.frequency.linearRampToValueAtTime(1900, t + len * 0.55); lp.frequency.linearRampToValueAtTime(900, t + len);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 1.1); g.gain.setValueAtTime(0.05, t + len - 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 1.4);
  lp.connect(g); g.connect(stems.pad.pump); g.connect(plate);
  chord.forEach((m) => { [-11, 0, 11].forEach((c) => osc('sawtooth', hz(m), t, t + len + 1.5, lp, c)); });
  osc('triangle', hz(chord[0] + 12), t, t + len + 1.5, lp);
}
function arp(t, m, v, cut) {
  const lp = filt('lowpass', cut, 5), g = ac.createGain();
  env(g, t, 0.002, 0.06 * v, 0.16); lp.connect(g); g.connect(stems.arp.pump); g.connect(pp);
  osc('square', hz(m), t, t + 0.22, lp); osc('sawtooth', hz(m + 12), t, t + 0.22, lp, 4);
}
let lastLead = 0;
function lead(t, m, len) {
  const lp = filt('lowpass', 2600, 1.5), g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.075, t + 0.05); g.gain.setValueAtTime(0.075, t + len * 0.85); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.35);
  lp.connect(g); g.connect(stems.lead.g); const s1 = ac.createGain(); s1.gain.value = 0.6; g.connect(s1); s1.connect(plate); const s2 = ac.createGain(); s2.gain.value = 0.35; g.connect(s2); s2.connect(pp);
  const vib = ac.createOscillator(), vg = ac.createGain(); vib.frequency.value = 5.4; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(14, t + Math.min(0.6, len)); vib.connect(vg); vib.start(t); vib.stop(t + len + 0.4);
  [[-7, 'sawtooth'], [7, 'sawtooth'], [0, 'square']].forEach(([c, type], i) => {
    const o = osc(type, hz(m - (i === 2 ? 12 : 0)), t, t + len + 0.4, lp, c); vg.connect(o.detune);
    if (lastLead && Math.abs(lastLead - m) < 8) { o.frequency.setValueAtTime(hz(lastLead - (i === 2 ? 12 : 0)), t); o.frequency.exponentialRampToValueAtTime(hz(m - (i === 2 ? 12 : 0)), t + 0.07); }   // glide
  });
  lastLead = m;
}
function riser(t, dur) {   // the build before the drop: filtered noise sweeping up
  const bp = filt('bandpass', 300, 1.2), g = ac.createGain();
  bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(7000, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + dur); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08);
  bp.connect(g); g.connect(mixIn); g.connect(plate); const n = ac.createBufferSource(); n.buffer = NOISE; n.loop = true; n.connect(bp); n.start(t); n.stop(t + dur + 0.1);
}

// ------------------------------------------------------------------ sequencer
let step = 0, nextT = 0, timer = 0, playing = false;
function moveMix(t, sc) {   // tone and space: felt on the cut
  const k = sc.slow ? 1.4 : 0.5;
  outLP.frequency.cancelScheduledValues(t); outLP.frequency.setTargetAtTime(sc.lp, t, k);
  dry.gain.setTargetAtTime(sc.dry, t, k); roomSend.gain.setTargetAtTime(sc.room, t, k);
}
function applyStems(t, sc) {   // arrangement: on the bar line
  Object.keys(level).forEach((s) => { level[s] = sc[s]; stems[s].g.gain.setTargetAtTime(sc[s], t, 0.12); });
  if (sc.riser) riser(t, STEP * 16 * 4);
}
let stalls = 0;
function schedule() {
  if (ac.state !== 'running') return;
  if (nextT < ac.currentTime + 0.01) {   // we fell behind: jump to the next grid step instead of firing a burst of late notes
    const skip = Math.ceil((ac.currentTime + 0.03 - nextT) / STEP); nextT += skip * STEP; step += skip; stalls++;
  }
  let guard = 0;
  while (nextT < ac.currentTime + 0.15 && guard++ < 8) {
    const t = nextT, s = step, inBar = s & 15, bar = s >> 4, cyc = bar % 8, ci = cyc >> 1, ch = CHORDS[ci];
    if (inBar === 0 && pending) { applyStems(t, pending); pending = null; }
    const L = level;
    if (L.drums) {
      if (inBar === 0 || inBar === 8 || (inBar === 10 && cyc % 2 === 1)) kick(t, inBar === 10 ? 0.7 : 1);
      if ((inBar === 4 || inBar === 12) && !(cyc === 7 && inBar === 12)) snare(t);
      if (inBar % 2 === 0) hat(t, false, inBar % 4 === 2 ? 1 : 0.6);
      if (inBar === 14) hat(t, true);
      if (cyc === 7 && inBar >= 12) tom(t, [50, 47, 43, 40][inBar - 12]);   // 80s tom fill into the next phrase
    }
    if (L.bass && inBar % 2 === 0) bass(t, ROOT[ci] + (inBar % 4 === 2 ? 12 : 0), STEP * 2, inBar % 4 === 0 ? 1 : 0.8);
    if (L.pad && s % 32 === 0) pad(t, ch, STEP * 32);
    if (L.arp) { const a = ARP[inBar], cut = 900 + 2200 * (0.5 - 0.5 * Math.cos((s % 128) / 128 * Math.PI * 2)); arp(t, ch[a % 4] + 12 * (a / 4 | 0), inBar % 4 === 0 ? 1 : 0.7, cut); }
    if (L.lead) { const pos = s % 128; MELODY.forEach(([p, m, l]) => { if (p === pos) lead(t, m, l * STEP); }); }
    nextT += STEP; step++;
  }
}
function startMusic() {
  if (playing) return; playing = true; nextT = ac.currentTime + 0.1; step = 0;
  const sc = SCENES[scene] || SCENES.hero; moveMix(ac.currentTime, sc); applyStems(ac.currentTime, sc);
  music.gain.setTargetAtTime(0.6, ac.currentTime, 1.5);
  const tick = () => { try { schedule(); } catch (e) { errors.push(String(e)); } };
  timer = setInterval(tick, 25); tick();
}
// the site calls this on every section change
export function setScene(name) {
  scene = name; const sc = SCENES[name]; if (!sc || !ac || !playing) return;
  pending = sc; moveMix(ac.currentTime, sc);
}

// ------------------------------------------------------------------ CRT ambience + sound effects
function startAmbience() {
  if (hum) return;
  const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 50; const f = filt('lowpass', 160); const g = ac.createGain(); g.gain.value = 0.012;
  o.connect(f); f.connect(g); g.connect(sfx); o.start(); hum = o;
  const n = ac.createBufferSource(); n.buffer = NOISE; n.loop = true; const hp = filt('highpass', 1800), lp = filt('lowpass', 7000), hg = ac.createGain(); hg.gain.value = 0.012;   // tape hiss
  n.connect(hp); hp.connect(lp); lp.connect(hg); hg.connect(music); n.start(); hiss = n;
}
export const SFX = {
  thunk() {   // section change: relay click + low thump + a breath of hiss
    if (!ac || muted) return; const t = ac.currentTime;
    const bp = filt('bandpass', 3200), g = ac.createGain(); env(g, t, 0.001, 0.3, 0.03); bp.connect(g); g.connect(sfx); noise(t, t + 0.06, bp);
    const og = ac.createGain(); env(og, t, 0.004, 0.45, 0.3); og.connect(sfx); const o = osc('sine', 90, t, t + 0.35, og); o.frequency.exponentialRampToValueAtTime(38, t + 0.25);
    const hp = filt('highpass', 3000), rg = ac.createGain(); env(rg, t + 0.02, 0.15, 0.05, 0.5); hp.connect(rg); rg.connect(sfx); noise(t, t + 0.8, hp);
  },
  key() {
    if (!ac || muted) return; const t = ac.currentTime; const bp = filt('bandpass', 2500 + Math.random() * 1500, 3), g = ac.createGain(); env(g, t, 0.001, 0.16, 0.025); bp.connect(g); g.connect(sfx); noise(t, t + 0.04, bp);
  },
  tick() {
    if (!ac || muted) return; const t = ac.currentTime; const g = ac.createGain(); env(g, t, 0.001, 0.05, 0.02); g.connect(sfx); osc('square', 1800, t, t + 0.04, g);
  },
  degauss() {   // the BWOMM + buzz of a degaussing coil
    if (!ac || muted) return; const t = ac.currentTime;
    const f = filt('lowpass', 900), g = ac.createGain(); f.frequency.exponentialRampToValueAtTime(120, t + 1.2);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.6, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4); f.connect(g); g.connect(sfx); osc('sawtooth', 50, t, t + 1.5, f);
    const kg = ac.createGain(); env(kg, t, 0.003, 0.7, 0.6); kg.connect(sfx); const k = osc('sine', 70, t, t + 0.7, kg); k.frequency.exponentialRampToValueAtTime(30, t + 0.5);
  },
  charge(level01) {   // hold-to-execute: a rising whine while charging; 0 stops it
    if (!ac) return;
    if (level01 <= 0 || muted) { if (charge) { charge.g.gain.setTargetAtTime(0.0001, ac.currentTime, 0.05); const c = charge; setTimeout(() => { try { c.o.stop(); } catch (_) { /* stopped */ } }, 300); charge = null; } return; }
    if (!charge) { const o = ac.createOscillator(); o.type = 'sawtooth'; const f = filt('bandpass', 400, 4); const g = ac.createGain(); g.gain.value = 0.0001; o.connect(f); f.connect(g); g.connect(sfx); o.start(); charge = { o, f, g }; }
    const t = ac.currentTime; charge.o.frequency.setTargetAtTime(110 + level01 * 700, t, 0.03); charge.f.frequency.setTargetAtTime(400 + level01 * 2400, t, 0.03); charge.g.gain.setTargetAtTime(0.05 + level01 * 0.12, t, 0.03);
  },
  beep(m = 81, len = 0.12) {
    if (!ac || muted) return; const t = ac.currentTime; const g = ac.createGain(); env(g, t, 0.002, 0.12, len); g.connect(sfx); osc('square', hz(m), t, t + len + 0.05, g);
  },
  crash() {   // kernel panic: the music dies at once
    if (!ac || muted) return; const t = ac.currentTime;
    music.gain.cancelScheduledValues(t); music.gain.setValueAtTime(music.gain.value, t); music.gain.linearRampToValueAtTime(0, t + 0.05);
    const g = ac.createGain(); g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2); g.connect(sfx); noise(t, t + 1.3, g);
    const og = ac.createGain(); env(og, t, 0.002, 0.15, 0.9); og.connect(sfx); const o = osc('square', 880, t, t + 1, og); o.frequency.exponentialRampToValueAtTime(40, t + 0.9);
  },
  musicBack() { if (ac && !muted) music.gain.setTargetAtTime(0.6, ac.currentTime, 1.5); },
  duck(on) { if (ac && !muted) music.gain.setTargetAtTime(on ? 0.0 : 0.6, ac.currentTime, 0.2); },
};

// first gesture: create the audio graph and start the score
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
// debug: current output peak (0..1), used by tests
function peak() { if (!meter) return -1; const d = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(d); return d.reduce((m, v) => Math.max(m, Math.abs(v)), 0); }
export { peak as level };
export function stats() { return { state: ac?.state, stalls, errors: errors.slice(), lag: ac ? +(nextT - ac.currentTime).toFixed(3) : null }; }
