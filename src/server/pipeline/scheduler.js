import { runAndPersistPipeline } from "./pipeline.js";

const CHECK_INTERVAL_MS = 60 * 1000;
const SCHEDULE_HOUR_CET = 4;
const SCHEDULE_MINUTE_CET = 30;

const state = {
  enabled: false,
  running: false,
  lastRunAt: null,
  nextScheduledNote: "Uitgeschakeld"
};

function getBrusselsDateParts(date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Brussels",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).formatToParts(date);

    const map = {};
    for (const p of parts) {
      map[p.type] = p.value;
    }
    return {
      dateStr: `${map.year}-${map.month}-${map.day}`,
      hour: Number(map.hour) % 24,
      minute: Number(map.minute)
    };
  } catch {
    return {
      dateStr: date.toISOString().slice(0, 10),
      hour: date.getHours(),
      minute: date.getMinutes()
    };
  }
}

function hasDailyRunSucceededToday(db, brusselsDateStr) {
  const row = db.prepare(`
    SELECT id, started_at
    FROM pipeline_runs
    WHERE run_type = 'daily' AND status = 'success'
      AND substr(started_at, 1, 10) = ?
    LIMIT 1
  `).get(brusselsDateStr);
  return Boolean(row);
}

/**
 * Start the daily 04:30 CET news ingestion scheduler with mutex protection.
 */
export function startScheduler(db, config = {}, onComplete = null) {
  if (config.schedulerEnabled === false) {
    state.enabled = false;
    state.nextScheduledNote = "Uitgeschakeld via configuratie (SCHEDULER_ENABLED=false)";
    return { stop() {} };
  }

  state.enabled = true;
  state.nextScheduledNote = "Dagelijks om 04:30 CET (Europe/Brussels)";

  const lastRow = db.prepare(`
    SELECT finished_at, started_at
    FROM pipeline_runs
    WHERE run_type = 'daily' AND status = 'success'
    ORDER BY id DESC
    LIMIT 1
  `).get();
  if (lastRow) {
    state.lastRunAt = lastRow.finished_at || lastRow.started_at;
  }

  let stopped = false;

  async function tick() {
    if (stopped || state.running) return;
    const nowParts = getBrusselsDateParts(new Date());
    const pastTargetTime =
      nowParts.hour > SCHEDULE_HOUR_CET ||
      (nowParts.hour === SCHEDULE_HOUR_CET && nowParts.minute >= SCHEDULE_MINUTE_CET);

    if (!pastTargetTime) return;
    if (hasDailyRunSucceededToday(db, nowParts.dateStr)) return;

    state.running = true;
    try {
      const result = await runAndPersistPipeline(db, config, {
        trigger: "daily",
        limit: 6
      });
      state.lastRunAt = new Date().toISOString();
      if (typeof onComplete === "function") {
        await onComplete(result);
      }
    } catch {
      // Errors are recorded in pipeline_runs by runAndPersistPipeline
    } finally {
      state.running = false;
    }
  }

  const timer = setInterval(tick, CHECK_INTERVAL_MS);
  if (typeof timer.unref === "function") {
    timer.unref();
  }

  return {
    stop() {
      stopped = true;
      clearInterval(timer);
      state.enabled = false;
      state.nextScheduledNote = "Gestopt";
    }
  };
}

/**
 * Return current scheduler runtime status for /api/v1/admin/overview.
 */
export function getSchedulerStatus() {
  return {
    enabled: state.enabled,
    running: state.running,
    lastRunAt: state.lastRunAt,
    nextScheduledNote: state.nextScheduledNote
  };
}
