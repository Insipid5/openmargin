import { createServer } from "node:http";
import { ConfigError, loadConfig } from "./config.js";
import { Controller } from "./controller.js";
import { createApp, nodeHandler } from "./http.js";
import { createLogger } from "./log.js";
import { makeMailer, type Mailer } from "./mail.js";
import { DryRunRailway, fetchTransport, RailwayClient, type RailwayApi } from "./railway.js";
import { MemoryStore, PgStore, type Store } from "./store.js";
import { Worker } from "./worker.js";

const log = createLogger({ service: "cloud-control" });

async function main() {
  let cfg;
  try {
    cfg = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      log.error("configuration invalid, not starting", { problems: err.problems });
      process.exit(1);
    }
    throw err;
  }

  const store: Store = cfg.databaseUrl ? new PgStore(cfg.databaseUrl, cfg.dbSchema) : new MemoryStore();
  await store.init();
  const railway: RailwayApi = cfg.dryRun
    ? new DryRunRailway(log)
    : new RailwayClient({
        projectToken: cfg.railway.projectToken,
        apiToken: cfg.railway.apiToken,
        projectId: cfg.railway.projectId,
        environmentId: cfg.railway.environmentId,
        transport: fetchTransport(cfg.railway.endpoint),
        log,
      });
  if (!cfg.dryRun) {
    const target = await railway.target();
    log.info("railway target", { projectId: target.projectId, environmentId: target.environmentId, tokenKind: cfg.railway.projectToken ? "project" : "workspace" });
  }
  const mailer: Mailer = makeMailer(cfg.mail, log);
  const controller = new Controller({ cfg, store, railway, mailer, log });
  const worker = new Worker(store, controller, log);
  const server = createServer(nodeHandler(createApp({ cfg, store, controller, log }), cfg, log));
  server.requestTimeout = 30_000;
  server.listen(cfg.port, () => log.info("listening", { port: cfg.port, dryRun: cfg.dryRun, store: cfg.databaseUrl ? "postgres" : "memory", graceDays: cfg.graceDays }));
  // Pick up where a restart or redeploy left off (open jobs run now; stuck customers get a job).
  await controller.resumeOnBoot().catch((err) => log.error("resume on boot failed", { err }));
  worker.start(cfg.workerIntervalMs, cfg.sweepIntervalMs);

  const shutdown = () => {
    log.info("shutting down");
    worker.stop();
    server.close(() => void store.close().finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 10_000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((err) => {
  log.error("fatal", { err });
  process.exit(1);
});
