// Writes PNGs of the sample scenes to tools/snapshots/ (not committed), to look at the renderer without a bar.
// Run: npm run snapshots
import fs from "node:fs";
import path from "node:path";
import { HEIGHT, WIDTH, render } from "../bar-app/src/core/scene.ts";
import { encodePng } from "./png.ts";
import { SAMPLES } from "./samples.ts";

const out = path.join(import.meta.dirname, "snapshots");
fs.mkdirSync(out, { recursive: true });
for (const [name, { state, t }] of Object.entries(SAMPLES)) {
  const frame = render(state, t);
  const file = path.join(out, name + "@8x.png");
  fs.writeFileSync(file, encodePng(WIDTH, HEIGHT, frame, 8));
  console.log("wrote " + path.relative(process.cwd(), file));
}
