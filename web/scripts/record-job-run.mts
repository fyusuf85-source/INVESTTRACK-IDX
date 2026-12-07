import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool } from "mysql2/promise";
import { getDatabasePool } from "@/lib/db";
import {
  JOB_DEFINITIONS,
  recordJobRun,
  type JobRunStatus,
} from "@/lib/jobs";

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
for (const line of (await readFile(join(webRoot, ".env.local"), "utf8")).split(/\r?\n/)) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
}

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log(`Penggunaan: npx tsx scripts/record-job-run.mts [opsi]

Opsi:
  --payload-file=<path>  File JSON berisi job, status, startedAt, finishedAt,
                         exitCode, message, dan summary
  --job=<nama>           sync_prices | backup | restore_drill
  --status=<status>      success | partial | failed
  --started-at=<iso>     Waktu mulai dalam format ISO 8601
  --finished-at=<iso>    Waktu selesai (default: sekarang)
  --exit-code=<angka>    Exit code proses
  --message=<teks>       Ringkasan kegagalan
  --summary=<json>       Data ringkasan tambahan
  --help                 Tampilkan bantuan ini`);
  process.exit(0);
}

function option(name: string): string | undefined {
  const prefix = `--${name}=`;
  return args.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

type Payload = {
  job?: unknown;
  status?: unknown;
  startedAt?: unknown;
  finishedAt?: unknown;
  exitCode?: unknown;
  message?: unknown;
  summary?: unknown;
};

function parseDate(value: unknown, label: string): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new Error(`${label} harus berupa string ISO 8601.`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`${label} bukan tanggal yang valid: ${value}`);
  return date;
}

function parseExitCode(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) throw new Error("exitCode harus bilangan bulat.");
  return parsed;
}

function parseSummary(value: unknown): unknown {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    throw new Error("summary harus JSON yang valid.");
  }
}

const payloadFile = option("payload-file");
let payload: Payload = {};
if (payloadFile) {
  try {
    const raw = await readFile(payloadFile, "utf8");
    payload = JSON.parse(raw.replace(/^\uFEFF/, "")) as Payload;
  } catch (error) {
    console.error(
      "Payload job tidak dapat dibaca:",
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  }
}

const jobName = String(payload.job ?? option("job") ?? "");
const status = String(payload.status ?? option("status") ?? "") as JobRunStatus;
const startedAt = parseDate(payload.startedAt ?? option("started-at"), "startedAt");
const finishedAt = parseDate(payload.finishedAt ?? option("finished-at"), "finishedAt");
const exitCode = parseExitCode(payload.exitCode ?? option("exit-code"));
const message =
  typeof payload.message === "string"
    ? payload.message
    : (option("message") ?? null);
const summary = parseSummary(payload.summary ?? option("summary"));

const knownJobs = new Set<string>(JOB_DEFINITIONS.map((definition) => definition.name));
const allowedStatuses = new Set<string>(["success", "partial", "failed"]);

if (!knownJobs.has(jobName)) {
  console.error(
    `Nama job tidak dikenal: ${JSON.stringify(jobName)}. Pilihan: ${[...knownJobs].join(", ")}.`,
  );
  process.exit(1);
}
if (!allowedStatuses.has(status)) {
  console.error(
    `Status job tidak valid: ${JSON.stringify(status)}. Pilihan: ${[...allowedStatuses].join(", ")}.`,
  );
  process.exit(1);
}
if (!startedAt) {
  console.error("startedAt wajib diisi.");
  process.exit(1);
}

let pool: Pool | undefined;
try {
  pool = getDatabasePool();
  const id = await recordJobRun(pool, {
    jobName,
    status,
    startedAt,
    finishedAt,
    exitCode,
    summary,
    message,
  });
  console.log(`Job run #${id} dicatat: ${jobName} ${status}.`);
} catch (error) {
  console.error(
    "Riwayat job tidak dapat dicatat:",
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
} finally {
  await pool?.end();
}
