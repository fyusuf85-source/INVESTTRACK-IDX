import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";

export type JobName = "sync_prices" | "backup" | "restore_drill" | "integrity_check";
export type JobRunStatus = "running" | "success" | "partial" | "failed";
export type JobHealthState = "ok" | "late" | "failed" | "partial" | "running" | "never";

export type JobDefinition = {
  name: JobName;
  label: string;
  description: string;
  /** A successful run older than this is reported as late. */
  maxAgeHours: number;
};

/**
 * Jobs the dashboard reports on. Daily jobs get two hours of slack so a run at
 * 07:00 is not marked late before the next scheduled attempt at 07:00 tomorrow.
 */
export const JOB_DEFINITIONS: JobDefinition[] = [
  {
    name: "sync_prices",
    label: "Sinkronisasi harga",
    description: "Harga pasar harian dari Yahoo Finance",
    maxAgeHours: 26,
  },
  {
    name: "backup",
    label: "Backup database",
    description: "Dump MySQL lokal dengan checksum SHA256",
    maxAgeHours: 26,
  },
  {
    name: "restore_drill",
    label: "Uji restore backup",
    description: "Restore backup terbaru ke database percobaan",
    maxAgeHours: 24 * 35,
  },
  {
    name: "integrity_check",
    label: "Pemeriksaan integritas data",
    description: "Validasi keterkaitan dan konsistensi data portofolio",
    maxAgeHours: 24 * 7,
  },
];

export type JobRun = {
  id: number;
  jobName: string;
  status: JobRunStatus;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  exitCode: number | null;
  summary: Record<string, unknown> | null;
  message: string | null;
};

export type JobHealth = {
  name: JobName;
  label: string;
  description: string;
  state: JobHealthState;
  lastRun: JobRun | null;
  lastSuccessAt: string | null;
  maxAgeHours: number;
  message: string | null;
};

export type RecordJobRunInput = {
  jobName: string;
  status: JobRunStatus;
  startedAt: Date;
  finishedAt?: Date;
  exitCode?: number | null;
  summary?: unknown;
  message?: string | null;
};

type JobRunRow = RowDataPacket & {
  id: number | string;
  job_name: string;
  status: string;
  started_at: Date | string;
  finished_at: Date | string | null;
  duration_ms: number | string | null;
  exit_code: number | null;
  summary: unknown;
  message: string | null;
};

const MAX_MESSAGE_LENGTH = 1000;
const HOUR_MS = 60 * 60 * 1000;

function toMysqlDate(date: Date): string {
  return date.toISOString().slice(0, 23).replace("T", " ");
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function normalizeStatus(value: string): JobRunStatus {
  if (value === "success" || value === "partial" || value === "failed") return value;
  return "running";
}

function parseSummary(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function mapRun(row: JobRunRow): JobRun {
  return {
    id: Number(row.id),
    jobName: row.job_name,
    status: normalizeStatus(row.status),
    startedAt: toIso(row.started_at) ?? new Date(0).toISOString(),
    finishedAt: toIso(row.finished_at),
    durationMs: row.duration_ms === null ? null : Number(row.duration_ms),
    exitCode: row.exit_code === null ? null : Number(row.exit_code),
    summary: parseSummary(row.summary),
    message: row.message,
  };
}

export function truncateMessage(message: string | null | undefined): string | null {
  if (!message) return null;
  return message.length <= MAX_MESSAGE_LENGTH ? message : `${message.slice(0, MAX_MESSAGE_LENGTH - 1)}…`;
}

/**
 * Pure state derivation so the dashboard rules can be tested without a database.
 */
export function deriveJobState(input: {
  lastRun: Pick<JobRun, "status" | "startedAt"> | null;
  lastSuccessAt: string | null;
  maxAgeHours: number;
  now?: Date;
}): JobHealthState {
  if (!input.lastRun) return "never";
  if (input.lastRun.status === "running") return "running";
  if (input.lastRun.status === "failed") return "failed";
  if (input.lastRun.status === "partial") return "partial";
  if (!input.lastSuccessAt) return "late";

  const success = new Date(input.lastSuccessAt).getTime();
  if (Number.isNaN(success)) return "late";
  const now = (input.now ?? new Date()).getTime();
  return now - success > input.maxAgeHours * HOUR_MS ? "late" : "ok";
}

export async function startJobRun(
  pool: Pool,
  jobName: JobName,
  options: { startedAt?: Date; summary?: unknown } = {},
): Promise<number> {
  const [result] = await pool.execute<ResultSetHeader>(
    `INSERT INTO job_runs (job_name, status, started_at, summary)
     VALUES (?, 'running', ?, ?)`,
    [
      jobName,
      toMysqlDate(options.startedAt ?? new Date()),
      options.summary === undefined ? null : JSON.stringify(options.summary),
    ],
  );
  return result.insertId;
}

export async function finishJobRun(
  pool: Pool,
  id: number,
  result: {
    status: Exclude<JobRunStatus, "running">;
    finishedAt?: Date;
    exitCode?: number | null;
    summary?: unknown;
    message?: string | null;
  },
): Promise<void> {
  const finishedAt = result.finishedAt ?? new Date();
  await pool.execute(
    `UPDATE job_runs
        SET status = ?,
            finished_at = ?,
            duration_ms = GREATEST(0, TIMESTAMPDIFF(MICROSECOND, started_at, ?) DIV 1000),
            exit_code = ?,
            summary = ?,
            message = ?
      WHERE id = ?`,
    [
      result.status,
      toMysqlDate(finishedAt),
      toMysqlDate(finishedAt),
      result.exitCode ?? null,
      result.summary === undefined ? null : JSON.stringify(result.summary),
      truncateMessage(result.message),
      id,
    ],
  );
}

/** One-shot insert used by PowerShell jobs that do not keep a database session open. */
export async function recordJobRun(pool: Pool, input: RecordJobRunInput): Promise<number> {
  const startedAt = input.startedAt;
  const finishedAt = input.finishedAt ?? new Date();
  const durationMs = Math.max(0, finishedAt.getTime() - startedAt.getTime());
  const [result] = await pool.execute<ResultSetHeader>(
    `INSERT INTO job_runs
       (job_name, status, started_at, finished_at, duration_ms, exit_code, summary, message)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.jobName,
      input.status,
      toMysqlDate(startedAt),
      toMysqlDate(finishedAt),
      durationMs,
      input.exitCode ?? null,
      input.summary === undefined ? null : JSON.stringify(input.summary),
      truncateMessage(input.message),
    ],
  );
  return result.insertId;
}

export async function getJobHealth(pool: Pool, now: Date = new Date()): Promise<JobHealth[]> {
  const [runRows] = await pool.query<JobRunRow[]>(
    `SELECT j.*
       FROM job_runs j
       JOIN (SELECT job_name, MAX(id) AS id FROM job_runs GROUP BY job_name) latest
         ON latest.id = j.id`,
  );
  const [successRows] = await pool.query<
    Array<RowDataPacket & { job_name: string; last_success: Date | string | null }>
  >(
    `SELECT job_name, MAX(finished_at) AS last_success
       FROM job_runs
      WHERE status = 'success'
      GROUP BY job_name`,
  );

  const latestByJob = new Map(runRows.map((row) => [row.job_name, mapRun(row)]));
  const successByJob = new Map(
    successRows.map((row) => [row.job_name, toIso(row.last_success)]),
  );

  return JOB_DEFINITIONS.map((definition) => {
    const lastRun = latestByJob.get(definition.name) ?? null;
    const lastSuccessAt = successByJob.get(definition.name) ?? null;
    const state = deriveJobState({
      lastRun,
      lastSuccessAt,
      maxAgeHours: definition.maxAgeHours,
      now,
    });

    let message = lastRun?.message ?? null;
    if (state === "never") {
      message = "Job belum pernah tercatat berjalan.";
    } else if (state === "late") {
      const last = lastSuccessAt
        ? new Date(lastSuccessAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })
        : "tidak diketahui";
      message = `Belum ada keberhasilan sejak ${last}. Batas ${definition.maxAgeHours} jam.`;
    } else if (state === "failed" && !message) {
      message = "Percobaan terakhir gagal.";
    } else if (state === "partial" && !message) {
      message = "Sebagian pekerjaan gagal; periksa log.";
    }

    return {
      name: definition.name,
      label: definition.label,
      description: definition.description,
      state,
      lastRun,
      lastSuccessAt,
      maxAgeHours: definition.maxAgeHours,
      message,
    };
  });
}
