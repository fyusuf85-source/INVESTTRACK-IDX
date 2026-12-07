"use client";

export type JobHealthItem = {
  name: string;
  label: string;
  description: string;
  state: "ok" | "late" | "failed" | "partial" | "running" | "never";
  lastRun: {
    status: string;
    startedAt: string;
    finishedAt: string | null;
    summary: Record<string, unknown> | null;
    message: string | null;
  } | null;
  lastSuccessAt: string | null;
  maxAgeHours: number;
  message: string | null;
};

const relative = new Intl.RelativeTimeFormat("id-ID", { numeric: "auto" });

function timeAgo(value: string | null): string {
  if (!value) return "belum pernah";
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return "tidak diketahui";
  const minutes = Math.round((timestamp - Date.now()) / 60_000);
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 48) return relative.format(hours, "hour");
  return relative.format(Math.round(hours / 24), "day");
}

function detail(job: JobHealthItem): string {
  const lastRunAt = job.lastRun?.finishedAt ?? job.lastRun?.startedAt ?? null;
  switch (job.state) {
    case "never":
      return "Belum pernah tercatat berjalan";
    case "running":
      return `Sedang berjalan sejak ${timeAgo(job.lastRun?.startedAt ?? null)}`;
    case "failed":
      return `Percobaan terakhir gagal ${timeAgo(lastRunAt)}`;
    case "partial":
      return `Sebagian gagal ${timeAgo(lastRunAt)}`;
    case "late":
      return `Terakhir sukses ${timeAgo(job.lastSuccessAt)} · batas ${job.maxAgeHours} jam`;
    default: {
      const updated = Number(job.lastRun?.summary?.updated ?? Number.NaN);
      const suffix =
        job.name === "sync_prices" && Number.isFinite(updated)
          ? ` · ${updated} harga diperbarui`
          : "";
      return `Terakhir sukses ${timeAgo(job.lastSuccessAt)}${suffix}`;
    }
  }
}

export function JobHealthStrip({ jobs }: { jobs: JobHealthItem[] }) {
  if (jobs.length === 0) return null;
  const issue = jobs.find((job) => job.state !== "ok");

  return (
    <section className="job-health" aria-label="Status pekerjaan terjadwal">
      <div className="job-health-heading">
        <p className="eyebrow">STATUS OPERASIONAL</p>
        <span className={issue ? "job-health-badge warning" : "job-health-badge"}>
          {issue ? "Perlu perhatian" : "Semua normal"}
        </span>
      </div>
      <ul className="job-health-list">
        {jobs.map((job) => (
          <li className={`job-health-item ${job.state}`} key={job.name}>
            <span className="job-health-dot" aria-hidden="true" />
            <div>
              <strong>{job.label}</strong>
              <small title={job.description}>{detail(job)}</small>
            </div>
          </li>
        ))}
      </ul>
      {issue?.message && <p className="notice">{issue.message}</p>}
    </section>
  );
}
