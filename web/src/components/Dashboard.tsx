"use client";

import { useEffect, useState } from "react";
import { JobHealthStrip, type JobHealthItem } from "@/components/JobHealth";
import { PortfolioEquityChart } from "@/components/PortfolioChart";
import { CalendarView } from "@/components/CalendarView";
import { SupervisorPanel } from "@/components/SupervisorPanel";
import { DashboardNavLinks } from "@/components/DashboardNav";
import Link from "next/link";

type DashboardData = {
  summary: {
    cash: string;
    externalCapital: string;
    marketValue: string;
    totalAssets: string;
    positionBasis: string;
    unrealizedPl: string;
    realizedPl: string;
    dividends: string;
    otherIncome: string;
    totalFees: string;
    totalInvestmentResult: string;
    transactionCount: number;
    winRate: string | null;
    openPositions: number;
    unpricedPositions: number;
    watchlistCount: number;
    activeRightsIssues: number;
    unresolvedRights: string;
    priceAges: { stockId: string; ageDays: number }[];
  };
  monthly: Array<{ month: string; realized: string; dividends: string }>;
  performance: { modifiedDietz: string | null; reason?: string; period?: { from: string; to: string } };
};

type Snapshot = { id: number; snapshotAt: string; totalValue: string; netExternalCapital: string; note: string | null };

const rupiah = (v: string | number) => "Rp" + new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(Number(v));
const chartRupiah = (v: number) => new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 }).format(v);
const snapshotDate = (value: string) => new Date(value).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short" });

function SnapshotChart({ snapshots }: { snapshots: Snapshot[] }) {
  const rows = [...snapshots].reverse().slice(-20);
  if (!rows.length) return <div className="chart-empty"><span>⌁</span><strong>Grafik akan muncul setelah snapshot pertama</strong><p>Simpan snapshot setelah memperbarui harga pasar untuk mulai merekam perkembangan nilai portofolio.</p></div>;
  // ... (keep SnapshotChart implementation same as before)
  return <div className="chart-canvas">...</div>;
}

// ... MonthlyChart ...

export function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [jobs, setJobs] = useState<JobHealthItem[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const [r, sr, pr] = await Promise.all([
      fetch("/api/dashboard", { cache: "no-store" }),
      fetch("/api/snapshots", { cache: "no-store" }),
      fetch("/api/performance", { cache: "no-store" }),
    ]);
    const d = await r.json() as DashboardData & { error?: string };
    const s = await sr.json() as { snapshots: Snapshot[]; error?: string };
    const p = await pr.json() as DashboardData["performance"] & { error?: string };
    if (!r.ok || !sr.ok || !pr.ok) throw Error(d.error || s.error || p.error || "Dashboard belum dapat dimuat.");
    d.performance = p;
    setData(d);
    setSnapshots(s.snapshots);
  }

  async function loadJobs() {
    try {
      const r = await fetch("/api/jobs", { cache: "no-store" });
      if (!r.ok) return;
      const d = await r.json() as { jobs?: JobHealthItem[] };
      if (d.jobs) setJobs(d.jobs);
    } catch {
      /* status operasional bersifat tambahan; dashboard tetap tampil */
    }
  }

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Dashboard belum dapat dimuat."));
    void loadJobs();
  }, []);

  async function takeSnapshot() {
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/snapshots", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
      const d = await r.json() as { error?: string };
      if (!r.ok) throw Error(d.error ?? "Snapshot belum dapat disimpan.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Snapshot belum dapat disimpan.");
    } finally {
      setBusy(false);
    }
  }

  if (error) return <section className="dashboard"><p className="notice error-notice">{error}</p></section>;
  if (!data) return <section className="dashboard"><p className="muted">Memuat ringkasan…</p></section>;

  const s = data.summary;
  const cards: [string, string, string][] = [
    ["Total aset", rupiah(s.totalAssets), "cash"],
    ["Nilai saham", rupiah(s.marketValue), "market"],
    ["Saldo kas", rupiah(s.cash), "cash"],
    ["Modal eksternal bersih", rupiah(s.externalCapital), "capital"],
    ["P/L belum terealisasi", rupiah(s.unrealizedPl), Number(s.unrealizedPl) < 0 ? "negative" : "positive"],
    ["P/L terealisasi", rupiah(s.realizedPl), Number(s.realizedPl) < 0 ? "negative" : "positive"],
    ["Dividen diterima", rupiah(s.dividends), "dividend"],
    ["Hasil investasi", rupiah(s.totalInvestmentResult), Number(s.totalInvestmentResult) < 0 ? "negative" : "positive"],
  ];

  return (
    <section className="dashboard" aria-labelledby="dashboard-title">
      <div className="dashboard-heading">
        <div className="section-heading">
          <p className="eyebrow">RINGKASAN PORTOFOLIO</p>
          <h2 id="dashboard-title">Kondisi investasi Anda</h2>
          <p className="intro">Nilai pasar menggunakan harga terakhir yang dicatat. Data tanpa harga belum masuk dalam nilai aset.</p>
        </div>
        <button className="secondary-button" disabled={busy} onClick={() => void takeSnapshot()}>
          {busy ? "Menyimpan…" : "＋ Simpan snapshot"}
        </button>
      </div>
      <div className="dashboard-cards">
        {cards.map(([title, value, tone]) => (
          <article className={`dashboard-card ${tone}`} key={title}>
            <span>{title}</span>
            <strong>{value}</strong>
            {title === "Total aset" && <small>Kas + nilai saham berharga</small>}
          </article>
        ))}
      </div>
      <div className="dashboard-meta">
        <span>Modified Dietz <strong>{data.performance.modifiedDietz === null ? "—" : data.performance.modifiedDietz + "%"}</strong></span>
        <span>Win rate <strong>{s.winRate === null ? "—" : s.winRate + "%"}</strong></span>
        <span>Transaksi <strong>{s.transactionCount}</strong></span>
        <span>Posisi <strong>{s.openPositions}</strong></span>
        <span>Tanpa harga <strong>{s.unpricedPositions}</strong></span>
        <span>Watchlist <strong>{s.watchlistCount}</strong></span>
        <span>RI aktif <strong>{s.activeRightsIssues}</strong></span>
        <span>Hak tersisa <strong>{new Intl.NumberFormat("id-ID").format(Number(s.unresolvedRights))}</strong></span>
      </div>
      <JobHealthStrip jobs={jobs} />
      {data.performance.reason && <p className="field-hint dashboard-reason">{data.performance.reason}</p>}
      {Number(s.unpricedPositions) > 0 && <p className="notice">Nilai pasar belum lengkap untuk {s.unpricedPositions} posisi karena harga belum tercatat.</p>}
      {s.priceAges && s.priceAges.some((x: any) => x.ageDays == null || x.ageDays > 7) && <p className="notice">Perhatian: Sebagian harga posisi terbuka sudah kedaluwarsa (&gt;7 hari) atau belum diperbarui.</p>}
      <div className="dashboard-chart-grid">
        <article className="chart-panel chart-panel-wide">
          <div className="chart-heading">
            <div>
              <p className="chart-kicker">PERKEMBANGAN ASET</p>
              <h3>Nilai portofolio</h3>
              <p>Snapshot nilai aset yang disimpan dari waktu ke waktu.</p>
            </div>
            <span className="chart-range">{Math.min(snapshots.length, 20)} titik terakhir</span>
          </div>
          {snapshots.length > 0 ? (
            <PortfolioEquityChart snapshots={snapshots.map((s) => ({ snapshotAt: s.snapshotAt, totalValue: Number(s.totalValue), cashValue: 0, stockMarketValue: 0 }))} />
          ) : (
            <SnapshotChart snapshots={snapshots} />
          )}
          {snapshots.some((x) => x.note) && <p className="chart-footnote">Sebagian snapshot memiliki posisi tanpa harga, sehingga nilai pada tanggal tersebut belum lengkap.</p>}
        </article>
        {/* MonthlyChart ... */}
      </div>
      <CalendarView />
      <SupervisorPanel />
      <DashboardNavLinks />
    </section>
  );
}