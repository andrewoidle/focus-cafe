// The bar's own HTTP API, called with plain fetch: on firmware 1.4.1 busy-lib's 3 s timeout fires on slow calls and
// its errors come out as `TypeError: Expected a function`, and BUSY suggests fetch until that is fixed (NOTES.md,
// JavaScript). Note: passing `headers: undefined` makes the bar's fetch throw, so headers are only set with a body.
import manifest from "./appmeta/manifest.json";

export const APP = manifest.id;
const API = "http://" + __BUSY_ADDR__ + "/api";

export interface ApiResult {
  status: number;
  text: string;
}

export async function api(method: string, path: string, body?: unknown): Promise<ApiResult> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }
  const res = await fetch(API + path, init);
  return { status: res.status, text: await res.text() };
}

export function errText(e: unknown): string {
  return String((e as { message?: string } | null)?.message ?? e);
}

export function report(where: string, e: unknown): void {
  console.error("focus-cafe: " + where + ": " + errText(e));
}

/** The bar's UTC offset in minutes, from its local time ("2026-12-03T10:53:18+01:00"). 0 when the bar does not say. */
export async function tzOffsetMin(): Promise<number> {
  try {
    const r = await api("GET", "/time");
    const m = /([+-])(\d\d):(\d\d)"/.exec(r.text);
    if (m === null) {
      return 0;
    }
    const v = Number(m[2]) * 60 + Number(m[3]);
    return m[1] === "-" ? -v : v;
  } catch (e) {
    report("time", e);
    return 0;
  }
}

/** The app's settings, or {} when the bar does not answer. */
export async function loadSettings(): Promise<Record<string, unknown>> {
  try {
    const r = await api("GET", "/apps/settings?app_id=" + APP);
    if (r.status !== 200) {
      return {};
    }
    const j = JSON.parse(r.text) as { values?: Record<string, unknown> };
    return j.values ?? {};
  } catch (e) {
    report("settings", e);
    return {};
  }
}
