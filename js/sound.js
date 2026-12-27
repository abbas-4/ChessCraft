// The sounds a move makes. Nothing is recorded: each one is worked out here with Web Audio, as a
// piece of wood being tapped (a few low tones that die quickly, and a click where it touches).
let ctx, out, hiss, last = 0;

// f: pitch in Hz, v: loudness, len: seconds until it's gone
function tone(t, f, v, len) {
  const o = new OscillatorNode(ctx, { frequency: f }), g = new GainNode(ctx, { gain: 0 });
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(v, t + 0.002); // starting at full volume would crackle
  g.gain.exponentialRampToValueAtTime(0.0005, t + len);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + len);
}
function click(t, f, v, len) {
  const s = new AudioBufferSourceNode(ctx, { buffer: hiss }), b = new BiquadFilterNode(ctx, { type: "bandpass", frequency: f, Q: 0.8 }), g = new GainNode(ctx);
  g.gain.setValueAtTime(v, t);
  g.gain.exponentialRampToValueAtTime(0.0005, t + len);
  s.connect(b).connect(g).connect(out);
  s.start(t); s.stop(t + len);
}
// up: how much higher than a normal tap
function knock(t, v = 1, up = 1) {
  tone(t, 162 * up, 0.72 * v, 0.105);
  tone(t, 365 * up, 0.5 * v, 0.07);
  tone(t, 905 * up, 0.19 * v, 0.032);
  click(t, 1850 * up, 0.72 * v, 0.02);
}
const bells = (t, notes, gap, v, len) => notes.forEach((f, i) => { tone(t + i * gap, f, v, len); tone(t + i * gap, f * 2, v * 0.25, len * 0.6); });

export const SOUNDS = {
  move: (t) => knock(t),
  capture: (t) => { click(t, 2800, 1.05, 0.032); knock(t, 0.8, 1.45); knock(t + 0.045, 1, 1.05); }, // the pieces hit, then yours lands
  castle: (t) => { knock(t); knock(t + 0.13, 0.9, 1.12); }, // king, then rook
  check: (t) => { knock(t, 1, 1.25); bells(t + 0.02, [784, 1047], 0.075, 0.24, 0.2); },
  promote: (t) => { knock(t); bells(t + 0.05, [523, 659, 784, 1047], 0.07, 0.2, 0.3); },
  end: (t) => { knock(t); bells(t + 0.12, [392, 523, 659], 0.13, 0.26, 0.7); },
};

// Which sound goes with a move, from how it's written: "Nxe5+", "O-O", "e8=Q#"
export const soundOf = (san) => (/#/.test(san) ? "end" : /\+/.test(san) ? "check" : /=/.test(san) ? "promote" : /x/.test(san) ? "capture" : /^O-O/.test(san) ? "castle" : "move");

// Each sound is worked out once, into memory, and then only played back. Building it at the moment
// of the move was too slow the first time: the knock is so short that its start got cut off.
const RATE = 44100, made = {};
function build(name) {
  if (!hiss) {
    hiss = new AudioBuffer({ length: RATE * 0.45, sampleRate: RATE });
    const d = hiss.getChannelData(0);
    for (let i = 0, n = 7; i < d.length; i++) { n = (n * 16807) % 2147483647; d[i] = n / 1073741823.5 - 1; } // the same noise every time, so a move always sounds the same
  }
  ctx = new OfflineAudioContext(1, RATE * 1.1, RATE); // long enough for the longest
  out = new GainNode(ctx, { gain: 0.58 });
  out.connect(ctx.destination);
  SOUNDS[name](0);
  return ctx.startRendering();
}
export const sound = (name) => (made[name] ||= build(name));

let live;
async function wake() {
  live ||= new AudioContext({ latencyHint: "interactive" });
  if (live.state !== "running") await live.resume();
}
const quiet = (e) => console.warn("ChessCraft sound:", e); // no sound device: the move still counts
if (globalThis.OfflineAudioContext) { // not in the tests
  for (const name in SOUNDS) sound(name).catch(quiet);
  addEventListener("pointerdown", () => { if (navigator.userActivation?.hasBeenActive) wake().catch(quiet); }, { once: true }); // ready before the first move is made
}

// wait: ms from now
export async function play(name, wait = 0) {
  if (!navigator.userActivation?.hasBeenActive) return; // the browser keeps a page quiet until it has been clicked
  try {
    const [buffer] = await Promise.all([sound(name), wake()]);
    const s = new AudioBufferSourceNode(live, { buffer });
    s.connect(live.destination);
    s.start(live.currentTime + wait / 1000);
  } catch (e) { quiet(e); }
}
export function playMove(san) {
  const now = performance.now();
  if (now - last < 70) return; // racing through a game would turn into one long rattle
  last = now;
  play(soundOf(san));
}
