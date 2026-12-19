// PRASH-OS sound: an original synthwave loop + CRT sound effects, all synthesised live with Web Audio.
// Nothing is downloaded. Browsers only allow sound after the visitor touches, clicks, scrolls or types,
// so everything starts on that first gesture. Music is on by default; the visitor can mute it (remembered).

let meter = null, ac = null, master, music, sfx, verb, delay, hum = null, charge = null, started = false;
let muted = false;
try { muted = localStorage.getItem('ps_snd') === 'off'; } catch (_) { /* private mode */ }

const BPM = 100, STEP = 60 / BPM / 4;            // 16th-note length
// A minor: Am – F – C – G, two bars each (16 bars = one loop)
const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
const BASS = [45, 41, 48, 43];
// arp patterns (index into chord + octave) and a sparse lead that enters on the second half
const ARP = [0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 4, 3, 2, 1, 2, 3];
const LEAD = [[0, 76, 6], [8, 74, 2], [10, 72, 6], [24, 69, 4], [28, 72, 4],    // [16th in 2 bars, midi, length in 16ths]
  [32, 71, 6], [40, 72, 2], [42, 74, 6], [56, 67, 8]];
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

function noiseBuf(sec = 1) {
  const b = ac.createBuffer(1, ac.sampleRate * sec, ac.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
let NOISE;
function impulse(sec, decay) {   // simple synthetic room, for the big 80s snare
  const len = ac.sampleRate * sec, b = ac.createBuffer(2, len, ac.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); }
  return b;
}

function init() {
  if (ac) return;
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ac = new AC();
  NOISE = noiseBuf(2);
  master = ac.createGain(); master.gain.value = muted ? 0 : 1;
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3;
  master.connect(comp); comp.connect(ac.destination);
  meter = ac.createAnalyser(); meter.fftSize = 2048; comp.connect(meter);
  music = ac.createGain(); music.gain.value = 0.0; music.connect(master);
  sfx = ac.createGain(); sfx.gain.value = 0.55; sfx.connect(master);
  verb = ac.createConvolver(); verb.buffer = impulse(1.6, 3); const vg = ac.createGain(); vg.gain.value = 0.28; verb.connect(vg); vg.connect(music);
  delay = ac.createDelay(1); delay.delayTime.value = STEP * 3; const fb = ac.createGain(); fb.gain.value = 0.38; const dl = ac.createBiquadFilter(); dl.type = 'lowpass'; dl.frequency.value = 2600;
  delay.connect(dl); dl.connect(fb); fb.connect(delay); const dg = ac.createGain(); dg.gain.value = 0.35; dl.connect(dg); dg.connect(music);
}

// ------------------------------------------------------------------ instruments
function env(g, t, a, peak, d, sus = 0) {
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sus), t + a + d);
}
function kick(t) {
  const o = ac.createOscillator(), g = ac.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
  env(g, t, 0.003, 0.9, 0.32); o.connect(g); g.connect(music); o.start(t); o.stop(t + 0.4);
}
function snare(t) {
  const n = ac.createBufferSource(); n.buffer = NOISE; const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 0.7;
  const g = ac.createGain(); env(g, t, 0.002, 0.45, 0.22); n.connect(f); f.connect(g); g.connect(music); g.connect(verb); n.start(t, Math.random()); n.stop(t + 0.3);
  const o = ac.createOscillator(), og = ac.createGain(); o.frequency.setValueAtTime(210, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.1);
  env(og, t, 0.002, 0.3, 0.12); o.connect(og); og.connect(music); o.start(t); o.stop(t + 0.2);
}
function hat(t, open) {
  const n = ac.createBufferSource(); n.buffer = NOISE; const f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 8000;
  const g = ac.createGain(); env(g, t, 0.001, open ? 0.12 : 0.07, open ? 0.18 : 0.04); n.connect(f); f.connect(g); g.connect(music); n.start(t, Math.random()); n.stop(t + 0.25);
}
function bass(t, m, len) {
  const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(m);
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 6; f.frequency.setValueAtTime(1400, t); f.frequency.exponentialRampToValueAtTime(220, t + len * 0.9);
  const g = ac.createGain(); env(g, t, 0.005, 0.28, len * 0.9, 0.0001); o.connect(f); f.connect(g); g.connect(music); o.start(t); o.stop(t + len + 0.05);
}
function pad(t, chord, len) {
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1500; f.Q.value = 0.5;
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.6); g.gain.setValueAtTime(0.06, t + len - 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.3);
  f.connect(g); g.connect(music); g.connect(verb);
  chord.forEach((m) => [-7, 7].forEach((cents) => { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(m); o.detune.value = cents; o.connect(f); o.start(t); o.stop(t + len + 0.4); }));
}
function pluck(t, m, vol = 0.07, dest = music) {
  const o = ac.createOscillator(); o.type = 'square'; o.frequency.value = hz(m);
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(3600, t); f.frequency.exponentialRampToValueAtTime(700, t + 0.15);
  const g = ac.createGain(); env(g, t, 0.003, vol, 0.16); o.connect(f); f.connect(g); g.connect(dest); g.connect(delay); o.start(t); o.stop(t + 0.25);
}
function lead(t, m, len) {
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.04); g.gain.setValueAtTime(0.07, t + len * 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.2);
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2400; f.connect(g); g.connect(music); g.connect(verb); g.connect(delay);
  const vib = ac.createOscillator(), vg = ac.createGain(); vib.frequency.value = 5.2; vg.gain.value = 6; vib.connect(vg);
  [0, 12].forEach((oct, i) => { const o = ac.createOscillator(); o.type = i ? 'triangle' : 'sawtooth'; o.frequency.value = hz(m + oct); vg.connect(o.detune); o.connect(f); o.start(t); o.stop(t + len + 0.3); });
  vib.start(t); vib.stop(t + len + 0.3);
}

// ------------------------------------------------------------------ sequencer (16 bars, loops)
let step16 = 0, nextT = 0, timer = 0, playing = false;
function schedule() {
  while (nextT < ac.currentTime + 0.12) {
    const s = step16 % 256, bar = (s >> 4), inBar = s & 15, ci = (bar >> 1) % 4, ch = CHORDS[ci], t = nextT;
    const intro = bar < 2, full = bar >= 4;
    if (inBar % 4 === 0 && !intro) kick(t);
    if ((inBar === 4 || inBar === 12) && !intro) snare(t);
    if (inBar % 2 === 1 && bar >= 1) hat(t, inBar % 4 === 3 && full);
    if (inBar % 2 === 0) bass(t, BASS[ci] + (inBar % 4 === 2 ? 12 : 0), STEP * 2);
    if (s % 32 === 0) pad(t, ch, STEP * 32);
    if (full) { const a = ARP[inBar], note = ch[a % 3] + 12 * (1 + (a / 3 | 0)); pluck(t, note, bar >= 8 ? 0.06 : 0.045); }
    if (bar >= 8) { const pos = (s - 128) % 64; LEAD.forEach(([p, m, l]) => { if (p === pos) lead(t, m, l * STEP); }); }   // 4-bar melody, twice
    nextT += STEP; step16++;
  }
}
function startMusic() {
  if (playing) return; playing = true; nextT = ac.currentTime + 0.1;
  music.gain.setTargetAtTime(0.55, ac.currentTime, 1.2);
  timer = setInterval(schedule, 25); schedule();
}

// ------------------------------------------------------------------ CRT sound effects
function startHum() {
  if (hum) return;
  const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 50;
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 180;
  const w = ac.createOscillator(); w.frequency.value = 15734;   // the line-scan whine every CRT made
  const g = ac.createGain(); g.gain.value = 0.018; const wg = ac.createGain(); wg.gain.value = 0.0035;
  o.connect(f); f.connect(g); g.connect(sfx); w.connect(wg); wg.connect(sfx); o.start(); w.start(); hum = { o, w };
}
export const SFX = {
  thunk() {   // section change: relay click + low thump
    if (!ac || muted) return; const t = ac.currentTime;
    const n = ac.createBufferSource(); n.buffer = NOISE; const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 3200; const g = ac.createGain(); env(g, t, 0.001, 0.35, 0.03);
    n.connect(f); f.connect(g); g.connect(sfx); n.start(t, Math.random()); n.stop(t + 0.06);
    const o = ac.createOscillator(); o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.25); const og = ac.createGain(); env(og, t, 0.004, 0.5, 0.3);
    o.connect(og); og.connect(sfx); o.start(t); o.stop(t + 0.35);
    const r = ac.createBufferSource(); r.buffer = NOISE; const rf = ac.createBiquadFilter(); rf.type = 'highpass'; rf.frequency.value = 3000; const rg = ac.createGain(); env(rg, t + 0.02, 0.15, 0.06, 0.5);
    r.connect(rf); rf.connect(rg); rg.connect(sfx); r.start(t, Math.random()); r.stop(t + 0.8);   // the rain's hiss
  },
  key() {   // boot typing
    if (!ac || muted) return; const t = ac.currentTime;
    const n = ac.createBufferSource(); n.buffer = NOISE; const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2500 + Math.random() * 1500; f.Q.value = 3;
    const g = ac.createGain(); env(g, t, 0.001, 0.18, 0.025); n.connect(f); f.connect(g); g.connect(sfx); n.start(t, Math.random()); n.stop(t + 0.04);
  },
  tick() {   // small UI tick (channel knob, tabs)
    if (!ac || muted) return; const t = ac.currentTime; const o = ac.createOscillator(); o.type = 'square'; o.frequency.value = 1800; const g = ac.createGain(); env(g, t, 0.001, 0.05, 0.02);
    o.connect(g); g.connect(sfx); o.start(t); o.stop(t + 0.04);
  },
  static(sec = 0.35) {   // channel change
    if (!ac || muted) return; const t = ac.currentTime;
    const n = ac.createBufferSource(); n.buffer = NOISE; const f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 900; const g = ac.createGain();
    g.gain.setValueAtTime(0.22, t); g.gain.setValueAtTime(0.22, t + sec * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + sec);
    n.connect(f); f.connect(g); g.connect(sfx); n.start(t, Math.random()); n.stop(t + sec + 0.05);
  },
  degauss() {   // the big BWOMM + buzz of a degaussing coil
    if (!ac || muted) return; const t = ac.currentTime;
    const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 50; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(120, t + 1.2);
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.7, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
    o.connect(f); f.connect(g); g.connect(sfx); o.start(t); o.stop(t + 1.5);
    const k = ac.createOscillator(); k.frequency.setValueAtTime(70, t); k.frequency.exponentialRampToValueAtTime(30, t + 0.5); const kg = ac.createGain(); env(kg, t, 0.003, 0.8, 0.6);
    k.connect(kg); kg.connect(sfx); k.start(t); k.stop(t + 0.7);
  },
  charge(level) {   // hold-to-execute: a rising whine while charging; level 0 stops it
    if (!ac) return;
    if (level <= 0 || muted) { if (charge) { charge.g.gain.setTargetAtTime(0.0001, ac.currentTime, 0.05); const c = charge; setTimeout(() => { try { c.o.stop(); } catch (_) { /* stopped */ } }, 300); charge = null; } return; }
    if (!charge) { const o = ac.createOscillator(); o.type = 'sawtooth'; const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 4; const g = ac.createGain(); g.gain.value = 0.0001;
      o.connect(f); f.connect(g); g.connect(sfx); o.start(); charge = { o, f, g }; }
    const t = ac.currentTime; charge.o.frequency.setTargetAtTime(110 + level * 700, t, 0.03); charge.f.frequency.setTargetAtTime(400 + level * 2400, t, 0.03); charge.g.gain.setTargetAtTime(0.05 + level * 0.12, t, 0.03);
  },
  beep(m = 81, len = 0.12) {   // countdown / alarm
    if (!ac || muted) return; const t = ac.currentTime; const o = ac.createOscillator(); o.type = 'square'; o.frequency.value = hz(m); const g = ac.createGain(); env(g, t, 0.002, 0.12, len);
    o.connect(g); g.connect(sfx); o.start(t); o.stop(t + len + 0.05);
  },
  crash() {   // kernel panic: everything dies at once
    if (!ac || muted) return; const t = ac.currentTime;
    music.gain.cancelScheduledValues(t); music.gain.setValueAtTime(music.gain.value, t); music.gain.linearRampToValueAtTime(0, t + 0.05);
    const n = ac.createBufferSource(); n.buffer = NOISE; const g = ac.createGain(); g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2); n.connect(g); g.connect(sfx); n.start(t); n.stop(t + 1.3);
    const o = ac.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(880, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.9); const og = ac.createGain(); env(og, t, 0.002, 0.15, 0.9);
    o.connect(og); og.connect(sfx); o.start(t); o.stop(t + 1);
  },
  musicBack() { if (ac && !muted) music.gain.setTargetAtTime(0.55, ac.currentTime, 1.5); },
  duck(on) { if (ac && !muted) music.gain.setTargetAtTime(on ? 0.0 : 0.55, ac.currentTime, 0.2); },
};

// first gesture: create the audio graph and start the track
export function unlock() {
  init(); if (!ac) return;
  if (ac.state === 'suspended') ac.resume();
  if (!started) { started = true; startMusic(); startHum(); }
}
export function isMuted() { return muted; }
export function isStarted() { return started; }
export function setMuted(m) {
  muted = m; try { localStorage.setItem('ps_snd', m ? 'off' : 'on'); } catch (_) { /* private mode */ }
  if (!m) unlock();
  if (ac) { master.gain.setTargetAtTime(m ? 0 : 1, ac.currentTime, 0.08); if (m) SFX.charge(0); }
}
// pause everything while the tab is hidden
document.addEventListener('visibilitychange', () => { if (!ac) return; if (document.hidden) ac.suspend(); else if (started) ac.resume(); });

// debug: current output peak (0..1), used by tests
export function level() { if (!meter) return -1; const d = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(d); return d.reduce((m, v) => Math.max(m, Math.abs(v)), 0); }
