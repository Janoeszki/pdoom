import { loadConfig } from "../config.js";
import { openDatabase } from "../db/database.js";
import { seedDatabase } from "../db/seeder.js";
import { runAndPersistPipeline } from "./pipeline.js";

function parseCliArgs(argv) {
  const opts = {
    trigger: "cli",
    usePresetFallback: false
  };
  for (const arg of argv) {
    if (arg === "--preset") {
      opts.usePresetFallback = true;
    } else if (arg.startsWith("--provider=")) {
      opts.provider = arg.slice("--provider=".length);
    } else if (arg.startsWith("--theme=")) {
      opts.theme = arg.slice("--theme=".length);
    } else if (arg.startsWith("--query=")) {
      opts.themeQuery = arg.slice("--query=".length);
    } else if (arg.startsWith("--limit=")) {
      opts.limit = Number(arg.slice("--limit=".length));
    }
  }
  return opts;
}

async function main() {
  const cfg = loadConfig();
  const db = openDatabase(cfg.dbPath);
  try {
    const themeCount = db.prepare("SELECT COUNT(*) AS count FROM themes").get().count;
    if (themeCount === 0) {
      seedDatabase(db);
    }
    const opts = parseCliArgs(process.argv.slice(2));
    const result = await runAndPersistPipeline(db, cfg, opts);
    console.log(JSON.stringify(result, null, 2));
    if (result.status === "error") {
      process.exitCode = 1;
    }
  } finally {
    db.close();
  }
}

main();
