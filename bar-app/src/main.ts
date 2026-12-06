// Focus Cafe: a cozy café table on the BUSY Bar. This file only starts and stops the app.
//
//   main.ts     reads the settings and the timezone, then ticks the App four times a second and passes it every input
//   app.ts      the app: the owner's controls, the table and the demo, the menu, the sync with the server
//   display.ts  sends the layers and texts that changed to the bar, one request at a time
//   net.ts      the Focus Cafe server: register, sync, start a private table
//   bar.ts      the bar's own HTTP API: draw, sound, time, settings
//   core/       no BUSY Bar APIs, shared with the server and the tools: table model, replay, scene, sprites, words
import { App } from "./app.ts";
import type { Rhythm, Settings } from "./app.ts";
import { THEME_NAMES } from "./core/palette.ts";
import type { Brightness, Theme } from "./core/palette.ts";
import { MAX_MINUTES, MIN_MINUTES, STEP_MINUTES } from "./core/timer.ts";
import { loadSettings, report, tzOffsetMin } from "./bar.ts";

const TICK_MS = 250;

function oneOf<T extends string>(v: unknown, options: T[], fallback: T): T {
  return typeof v === "string" && (options as string[]).indexOf(v) >= 0 ? (v as T) : fallback;
}

/** The settings as the bar gives them (src/appmeta/settings.json), checked. */
function settingsFrom(values: Record<string, unknown>): Settings {
  const minutes = typeof values.focus_minutes === "number" ? Math.round(values.focus_minutes / STEP_MINUTES) * STEP_MINUTES : 25;
  return {
    // Typed as the bar shows it ("ABCD EFGH") or with a dash: the same rule as normalizeCode in core/wire.ts,
    // without its length check, so a mistyped code still gets the server's "table code not found".
    tableCode: typeof values.table_code === "string" ? values.table_code.toUpperCase().replace(/[^A-Z0-9]/g, "") : "",
    demo: values.demo === true,
    // No answer from the bar's settings means no server: nothing is sent that the owner may have turned off.
    serverUrl: typeof values.server_url === "string" ? values.server_url.trim() : "",
    focusMinutes: Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, minutes)),
    rhythm: oneOf<Rhythm>(values.rhythm, ["off", "25-5", "50-10", "90-15"], "off"),
    shareFidgets: values.share_fidgets !== false,
    showSky: values.show_sky !== false,
    bell: values.sound_bell === true,
    clink: values.sound_clink === true,
    brightness: oneOf<Brightness>(values.brightness, ["low", "medium", "high"], "medium"),
    theme: oneOf<Theme>(values.theme, THEME_NAMES, "bluehour"),
  };
}

function main(): void {
  let app: App | null = null;
  let tick: ReturnType<typeof setInterval> | undefined;
  let unbind: BusyUnbind | undefined;
  let stopped = false;

  const stop = () => {
    stopped = true;
    if (tick !== undefined) {
      clearInterval(tick);
    }
    if (unbind !== undefined) {
      // Not from inside the input handler itself: the app would end while the handler still runs.
      setTimeout(unbind, 0);
    }
  };

  unbind = listen("input", (event) => {
    if (stopped) {
      return;
    }
    if (app === null) {
      // Still starting, or the start failed: Back must always leave.
      if (event.key === "back" && event.action === "short") {
        stop();
      }
      return;
    }
    try {
      app.onInput(event, Date.now());
    } catch (e) {
      report("input", e);
    }
    if (app.quit) {
      stop();
    }
  });

  // Neither call rejects: without an answer the settings are empty and the offset is 0.
  void Promise.all([loadSettings(), tzOffsetMin()])
    .then(([values, tz]) => {
      if (stopped) {
        return;
      }
      const a = new App(settingsFrom(values), tz, Date.now());
      app = a;
      tick = setInterval(() => {
        try {
          a.tick(Date.now());
        } catch (e) {
          report("tick", e);
        }
      }, TICK_MS);
    })
    .catch((e) => report("start", e));
}

main();
