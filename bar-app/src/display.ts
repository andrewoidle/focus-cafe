// Sends the scene to the bar: only the layers whose key or position changed, in one request, never two at once.
// XPM text is cached by key, so a breathing loop costs no pixel work after its first cycle (NOTES.md: JS pixel
// work is the bar's bottleneck, about 30 ms per draw request is the other).
import type { Layer } from "./core/scene.ts";
import { HIDDEN_XPM, toXpm } from "./core/xpm.ts";
import { COLORS } from "./core/palette.ts";
import { APP, api, report } from "./bar.ts";

export interface TextItem {
  id: string;
  display: "front" | "back";
  x: number;
  y: number;
  z?: number;
  text: string;
  font: "small" | "bold" | "large";
  color: string;
  align?: "top_left" | "top_mid";
}

/** Bitmaps kept as XPM text (NOTES.md, Memory: 64 cost about 13 KiB of the heap). */
const CACHE_MAX = 24;

export class Display {
  private sent = new Map<string, string>();
  private cache = new Map<string, string>();
  private busy = false;
  private failures = 0;
  private skipUntil = 0;
  private colors: string[] = COLORS;

  /** The front's colors (the brightness and theme settings). Cached bitmaps are made again in the new colors. */
  setColors(colors: string[]): void {
    this.colors = colors;
    this.cache.clear();
    this.sent.clear();
  }

  /** Sends what changed. Returns at once if a request is still in flight: the next tick sends the newest state. */
  flush(layers: Layer[], texts: TextItem[], nowMs: number): void {
    if (this.busy || nowMs < this.skipUntil) {
      return;
    }
    const elements: Record<string, unknown>[] = [];
    const pending: [string, string][] = [];
    for (const l of layers) {
      const sig = l.key + "@" + l.x + "," + l.y;
      if (this.sent.get(l.id) === sig) {
        continue;
      }
      const el: Record<string, unknown> = { id: l.id, type: "xpmbitmap", x: l.x, y: l.y, z_index: l.z, data: this.xpmFor(l) };
      if (l.display === "back") {
        el.display = "back";
      }
      elements.push(el);
      pending.push([l.id, sig]);
    }
    for (const t of texts) {
      const sig = t.text + "|" + t.x + "," + t.y + "|" + t.color + "|" + t.font;
      if (this.sent.get(t.id) === sig) {
        continue;
      }
      elements.push({
        id: t.id,
        type: "text",
        display: t.display,
        x: t.x,
        y: t.y,
        z_index: t.z ?? 6,
        align: t.align ?? "top_left",
        text: t.text === "" ? " " : t.text,
        font: t.font,
        color: t.color,
      });
      pending.push([t.id, sig]);
    }
    if (elements.length === 0) {
      return;
    }
    this.busy = true;
    api("POST", "/display/draw", { application_name: APP, priority: 50, elements })
      .then((r) => {
        if (r.status === 200) {
          for (const [id, sig] of pending) {
            this.sent.set(id, sig);
          }
          this.failures = 0;
        } else {
          this.backoff(nowMs);
          report("draw " + r.status, r.text.slice(0, 120));
        }
      })
      .catch((e) => {
        this.backoff(nowMs);
        report("draw", e);
      })
      .then(() => {
        this.busy = false;
      });
  }

  /** Forgets what was sent, so the next flush draws everything again (firmware 1.3.1 clears the screen on Back). */
  reset(): void {
    this.sent.clear();
  }

  private backoff(nowMs: number): void {
    this.failures = Math.min(this.failures + 1, 6);
    this.skipUntil = nowMs + 250 * (1 << this.failures);
  }

  private xpmFor(l: Layer): string {
    if (l.key === "hidden") {
      return HIDDEN_XPM;
    }
    let s = this.cache.get(l.key);
    if (s !== undefined) {
      // Least recently used goes first: a Map keeps insertion order, so a hit moves to the end.
      this.cache.delete(l.key);
    } else {
      if (this.cache.size >= CACHE_MAX) {
        this.cache.delete(this.cache.keys().next().value!);
      }
      s = toXpm(l.w, l.h, l.draw(), this.colors);
    }
    this.cache.set(l.key, s);
    return s;
  }
}
