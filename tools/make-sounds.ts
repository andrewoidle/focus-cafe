// Synthesizes the app's two sounds as .snd files: headerless 16-bit little-endian mono PCM at 44.1 kHz, the
// format the bar plays (NOTES.md, Audio). Both are quiet on purpose: sounds are off by default, and soft when on.
//
//   node tools/make-sounds.ts        writes bar-app/src/sounds/bell.snd and clink.snd
import fs from "node:fs";
import path from "node:path";

const RATE = 44100;
const OUT = path.join(import.meta.dirname, "..", "bar-app", "src", "sounds");

interface Strike {
  at: number;
  partials: [number, number][];
  decay: number;
  gain: number;
}

function render(seconds: number, strikes: Strike[], volume: number): Buffer {
  const n = Math.floor(RATE * seconds);
  const buf = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let v = 0;
    for (const s of strikes) {
      const u = t - s.at;
      if (u < 0) {
        continue;
      }
      // A 4 ms attack, so the strike does not click.
      const env = Math.min(1, u / 0.004) * Math.exp(-u * s.decay) * s.gain;
      for (const [f, a] of s.partials) {
        v += a * env * Math.sin(2 * Math.PI * f * u);
      }
    }
    // Fade the last 30 ms to silence.
    const tail = Math.min(1, (seconds - t) / 0.03);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * volume * tail)) * 32767), i * 2);
  }
  return buf;
}

// A small shop-door bell: a high strike and a softer second one as the door settles.
const BELL_PARTIALS: [number, number][] = [
  [1568, 0.55],
  [2350, 0.25],
  [3900, 0.12],
  [5210, 0.06],
];
const bell = render(
  1.1,
  [
    { at: 0, partials: BELL_PARTIALS, decay: 4.5, gain: 1 },
    { at: 0.16, partials: BELL_PARTIALS.map(([f, a]) => [f * 1.06, a] as [number, number]), decay: 5.5, gain: 0.55 },
  ],
  0.22,
);

// Two ceramic cups touching: short, bright, inharmonic, two quick taps.
const CUP: [number, number][] = [
  [2630, 0.5],
  [4170, 0.3],
  [6020, 0.15],
];
const clink = render(
  0.6,
  [
    { at: 0, partials: CUP, decay: 14, gain: 1 },
    { at: 0.085, partials: CUP.map(([f, a]) => [f * 0.97, a] as [number, number]), decay: 16, gain: 0.6 },
  ],
  0.2,
);

fs.mkdirSync(OUT, { recursive: true });
for (const [name, data] of [
  ["bell.snd", bell],
  ["clink.snd", clink],
] as const) {
  fs.writeFileSync(path.join(OUT, name), data);
  console.log(name + ": " + data.length + " bytes, " + (data.length / 2 / RATE).toFixed(2) + " s");
}
