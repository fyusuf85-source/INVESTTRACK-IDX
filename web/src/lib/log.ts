import { appendFile, mkdir, readdir, stat, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

type LogLevel = "info" | "warn" | "error";

const SENSITIVE_KEY = /password|passwd|secret|token|authorization|cookie|credential/i;
const MAX_STRING_LENGTH = 2000;
const MAX_STACK_LENGTH = 8000;
const RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

let directoryReady = false;
let cleanupStarted = false;

/**
 * Logs live next to the repository, not inside `web`, so `npm run dev` and the
 * scheduled scripts all write to the same ignored `logs/` directory.
 */
export function logDirectory(): string {
  if (process.env.APP_LOG_DIR) return process.env.APP_LOG_DIR;
  const cwd = process.cwd();
  const base = basename(cwd).toLowerCase() === "web" ? dirname(cwd) : cwd;
  return join(base, "logs");
}

function truncate(value: string, limit: number): string {
  return value.length <= limit ? value : `${value.slice(0, limit - 1)}…`;
}

function redact(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return truncate(value, MAX_STRING_LENGTH);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function") return "[function]";
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: truncate(value.message, MAX_STRING_LENGTH),
      stack: value.stack ? truncate(value.stack, MAX_STACK_LENGTH) : undefined,
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redact(item, depth + 1));
  }
  if (typeof value === "object") {
    if (depth > 4) return "[depth limit]";
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      output[key] = SENSITIVE_KEY.test(key) ? "[redacted]" : redact(item, depth + 1);
    }
    return output;
  }
  return String(value);
}

async function pruneOldLogs(directory: string): Promise<void> {
  try {
    const entries = await readdir(directory);
    const cutoff = Date.now() - RETENTION_DAYS * DAY_MS;
    await Promise.all(
      entries
        .filter((name) => /^app-\d{4}-\d{2}-\d{2}\.log$/.test(name))
        .map(async (name) => {
          const path = join(directory, name);
          const info = await stat(path).catch(() => null);
          if (info && info.mtimeMs < cutoff) await unlink(path).catch(() => undefined);
        }),
    );
  } catch {
    // Cleanup is best-effort; logging must never fail because of it.
  }
}

async function write(level: LogLevel, event: string, context: Record<string, unknown>): Promise<void> {
  const directory = logDirectory();
  try {
    if (!directoryReady) {
      await mkdir(directory, { recursive: true });
      directoryReady = true;
    }
    if (!cleanupStarted) {
      cleanupStarted = true;
      void pruneOldLogs(directory);
    }
    const timestamp = new Date().toISOString();
    const line = JSON.stringify({
      time: timestamp,
      level,
      event,
      ...(redact(context) as Record<string, unknown>),
    });
    await appendFile(
      join(directory, `app-${timestamp.slice(0, 10)}.log`),
      `${line}\n`,
      "utf8",
    );
  } catch (error) {
    // Falling back to stderr keeps the information visible in development even
    // when the log directory is not writable.
    console.error(`[${level}] ${event}`, redact(context), error);
  }
}

export function logInfo(event: string, context: Record<string, unknown> = {}): Promise<void> {
  return write("info", event, context);
}

export function logWarn(event: string, context: Record<string, unknown> = {}): Promise<void> {
  return write("warn", event, context);
}

export async function logError(
  event: string,
  error: unknown,
  context: Record<string, unknown> = {},
): Promise<void> {
  const detail =
    error instanceof Error
      ? {
          name: error.name,
          message: truncate(error.message, MAX_STRING_LENGTH),
          stack: error.stack ? truncate(error.stack, MAX_STACK_LENGTH) : undefined,
        }
      : { message: truncate(String(error), MAX_STRING_LENGTH) };
  await write("error", event, { ...context, error: detail });
}
