// Start-up: configuration, database, routes, background jobs, graceful shutdown.
import { buildApp, loadConfig } from "./app.ts";
import { openDb } from "./db.ts";
import { capEvents, runRetention, sweepPresence } from "./cafe.ts";

const config = loadConfig();
const db = openDb(config.DATABASE_PATH);
const app = buildApp(config, db);

const presence = setInterval(() => {
  try {
    sweepPresence(db, Date.now(), config.PRESENCE_TIMEOUT_MS);
    capEvents(db);
  } catch (err) {
    app.log.error({ err }, "presence sweep failed");
  }
}, 5000);

const retention = setInterval(() => {
  try {
    app.log.info(runRetention(db, Date.now()), "retention");
  } catch (err) {
    app.log.error({ err }, "retention failed");
  }
}, 3600000);
runRetention(db, Date.now());

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) {
    return;
  }
  closing = true;
  app.log.info({ signal }, "shutting down");
  clearInterval(presence);
  clearInterval(retention);
  // Stops accepting connections and waits for the requests in flight.
  await app.close();
  db.close();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

await app.listen({ port: config.PORT, host: config.HOST });
