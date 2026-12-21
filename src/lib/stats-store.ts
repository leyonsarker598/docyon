import { promises as fs } from "node:fs";
import path from "node:path";

export interface AppStatsSnapshot {
  currentVisitors: number;
  totalVisitors: number;
  totalPdfsGenerated: number;
}

interface PersistedStats {
  totalVisitors: number;
  totalPdfsGenerated: number;
}

interface GlobalStatsState {
  persisted: PersistedStats;
  loaded: boolean;
  activeSessions: Map<string, number>;
  writeQueue: Promise<void>;
}

const ACTIVE_TTL_MS = 45_000;
const MAX_SESSION_ID_LENGTH = 128;
const DATA_DIR = path.join(process.cwd(), "data");
const STATS_FILE = path.join(DATA_DIR, "stats.json");

const globalForStats = globalThis as typeof globalThis & {
  __imageToPdfStats?: GlobalStatsState;
};

function getState(): GlobalStatsState {
  if (!globalForStats.__imageToPdfStats) {
    globalForStats.__imageToPdfStats = {
      persisted: {
        totalVisitors: 0,
        totalPdfsGenerated: 0,
      },
      loaded: false,
      activeSessions: new Map(),
      writeQueue: Promise.resolve(),
    };
  }
  return globalForStats.__imageToPdfStats;
}

function sanitizeCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
}

export function normalizeSessionId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_SESSION_ID_LENGTH) return null;
  if (!/^[a-zA-Z0-9_-]+$/.test(trimmed)) return null;
  return trimmed;
}

async function ensureLoaded(state: GlobalStatsState): Promise<void> {
  if (state.loaded) return;
  state.loaded = true;
  try {
    const raw = await fs.readFile(STATS_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<PersistedStats>;
    state.persisted = {
      totalVisitors: sanitizeCount(parsed.totalVisitors),
      totalPdfsGenerated: sanitizeCount(parsed.totalPdfsGenerated),
    };
  } catch {
    // File does not exist yet or is unreadable — start from 0 cleanly
    state.persisted = {
      totalVisitors: 0,
      totalPdfsGenerated: 0,
    };
  }
}

function persistStats(state: GlobalStatsState): Promise<void> {
  const snapshot = { ...state.persisted };
  state.writeQueue = state.writeQueue
    .catch(() => {
      // Keep write queue alive after any transient write failure
    })
    .then(async () => {
      await fs.mkdir(DATA_DIR, { recursive: true });
      const tmpPath = `${STATS_FILE}.tmp`;
      await fs.writeFile(tmpPath, JSON.stringify(snapshot, null, 2), "utf8");
      await fs.rename(tmpPath, STATS_FILE);
    });
  return state.writeQueue;
}

function pruneInactiveSessions(state: GlobalStatsState, now = Date.now()): void {
  for (const [id, lastSeen] of state.activeSessions.entries()) {
    if (now - lastSeen > ACTIVE_TTL_MS) {
      state.activeSessions.delete(id);
    }
  }
}

function buildSnapshot(state: GlobalStatsState): AppStatsSnapshot {
  pruneInactiveSessions(state);
  return {
    currentVisitors: state.activeSessions.size,
    totalVisitors: state.persisted.totalVisitors,
    totalPdfsGenerated: state.persisted.totalPdfsGenerated,
  };
}

export async function getStatsSnapshot(): Promise<AppStatsSnapshot> {
  const state = getState();
  await ensureLoaded(state);
  return buildSnapshot(state);
}

export async function recordVisitorHeartbeat(
  sessionId: string | null,
  isNewVisitor: boolean
): Promise<AppStatsSnapshot> {
  const state = getState();
  await ensureLoaded(state);

  const now = Date.now();
  if (sessionId) {
    state.activeSessions.set(sessionId, now);
  }

  if (isNewVisitor) {
    state.persisted.totalVisitors += 1;
    await persistStats(state);
  }

  return buildSnapshot(state);
}

export async function recordVisitorLeave(
  sessionId: string | null
): Promise<AppStatsSnapshot> {
  const state = getState();
  await ensureLoaded(state);

  if (sessionId) {
    state.activeSessions.delete(sessionId);
  }

  return buildSnapshot(state);
}

export async function incrementPdfGeneratedCount(): Promise<AppStatsSnapshot> {
  const state = getState();
  await ensureLoaded(state);

  state.persisted.totalPdfsGenerated += 1;
  await persistStats(state);

  return buildSnapshot(state);
}
