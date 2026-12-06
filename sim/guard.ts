// The sim makes fake people. It must never reach a server real people use.

/** Hosts real people use: refused always, whatever flags are given. */
export const PRODUCTION_HOSTS = ["focus-cafe.fly.dev", "cafe-table.fly.dev"];

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/**
 * Returns why the URL is refused, or null when the sim may use it.
 * Local addresses are allowed. Anything else needs the explicit dev flag, and production never.
 */
export function refuseReason(rawUrl: string, devAllowRemote: boolean): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return "not a URL: " + rawUrl;
  }
  // Without a trailing dot: "focus-cafe.fly.dev." is the same host.
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (PRODUCTION_HOSTS.some((p) => host === p || host.endsWith("." + p))) {
    return host + " is the production server: simulated neighbors would sit with real people. Refused.";
  }
  if (LOCAL_HOSTS.has(host)) {
    return null;
  }
  if (devAllowRemote) {
    return null;
  }
  return host + " is not this computer. The sim runs only against a local server (or a dev server with --dev-allow-remote).";
}
