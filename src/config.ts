import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { createHash } from "node:crypto";

export const DEFAULT_HOST = "127.0.0.1";
export const DEFAULT_PORT = Number(process.env.AGENT_BOARD_PORT ?? 4848);
export const DEFAULT_LOOP_THRESHOLD = Number(process.env.AGENT_BOARD_LOOP_THRESHOLD ?? 12);
export const CHARACTER_LIMIT = 24_000;

export function getDataDir(): string {
  const dir = process.env.AGENT_BOARD_DATA_DIR
    ? resolve(process.env.AGENT_BOARD_DATA_DIR)
    : join(homedir(), ".agent-board");
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function getDbPath(): string {
  if (process.env.AGENT_BOARD_DB_PATH) {
    return resolve(process.env.AGENT_BOARD_DB_PATH);
  }
  return join(getDataDir(), "agent-board.db");
}

export function getPidPath(): string {
  return join(getDataDir(), "daemon.pid");
}

export function getDaemonBaseUrl(port = DEFAULT_PORT): string {
  return process.env.AGENT_BOARD_URL ?? `http://${DEFAULT_HOST}:${port}`;
}

export function normalizeRepoPath(inputPath: string): string {
  return resolve(inputPath).replace(/\\/g, "/").replace(/\/+$/, "");
}

/**
 * Find the nearest enclosing git root from cwd, or fall back to cwd itself.
 */
export function detectRepoRoot(startDir = process.cwd()): string {
  let current = resolve(startDir);
  while (true) {
    if (existsSync(join(current, ".git"))) {
      return normalizeRepoPath(current);
    }
    const parent = resolve(current, "..");
    if (parent === current) {
      return normalizeRepoPath(startDir);
    }
    current = parent;
  }
}

/**
 * Deterministic, readable board slug from a repository path.
 */
export function deriveBoardId(repoPath: string): { id: string; name: string } {
  const normalized = normalizeRepoPath(repoPath);
  const rawName = basename(normalized) || "workspace";
  const cleanSlug = rawName
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32) || "board";
  const shortHash = createHash("sha256").update(normalized.toLowerCase()).digest("hex").slice(0, 6);
  return {
    id: `${cleanSlug}-${shortHash}`,
    name: rawName,
  };
}

export function makeId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
  return `${prefix}_${rand}`;
}
