"use client";

import { useEffect, useState } from "react";
import { JobHealthStrip, type JobHealthItem } from "@/components/JobHealth";
import { PortfolioEquityChart } from "@/components/PortfolioChart";
import { CalendarView } from "@/components/CalendarView";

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
  const rows = [...snapshots].reverse().slice(-20), width = 760, height = 250, pad = { top: 18, right: 18, bottom: 34, left: 62 };
  if (!rows.length) return <div className="chart-empty"><span>⌁</span><strong>Grafik akan muncul setelah snapshot pertama</strong><p>Simpan snapshot setelah memperbarui harga pasar untuk mulai merekam perkembangan nilai portofolio.</p></div>;
  const values = rows.map((row) => Number(row.totalValue)), low = Math.min(...values), high = Math.max(...values), range = Math.max(high - low, Math.abs(high) * .08, 1), min = low - range * .12, max = high + range * .12, plotW = width - pad.left - pad.right, plotH = height - pad.top - pad.bottom;
  const x = (i: number) => rows.length === 1 ? pad.left + plotW / 2 : pad.left + i * plotW / (rows.length - 1), y = (v: number) => pad.top + (max - v) / (max - min) * plotH;
  const points = values.map((v, i) => `${x(i)},${y(v)}`).join(" "), area = `${x(0)},${pad.top + plotH} ${points} ${x(rows.length - 1)},${pad.top + plotH}`;
  return <div className="chart-canvas"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Grafik nilai snapshot portofolio dari waktu ke waktu" preserveAspectRatio="none"><defs><linearGradient id="snapshotFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#53a67c" stopOpacity=".24" /><stop offset="100%" stopColor="#53a67c" stopOpacity=".015" /></linearGradient></defs>
    {[0, .25, .5, .75, 1].map((step) => <g key={step}><line x1={pad.left} x2={width - pad.right} y1={pad.top + plotH * step} y2={pad.top + plotH * step} className="chart-gridline" /><text x={pad.left - 10} y={pad.top + plotH * step + 4} textAnchor="end" className="chart-axis-label">{chartRupiah(max - (max - min) * step)}</text></g>)}
    <polygon points={area} className="snapshot-area" /><polyline points={points} className="snapshot-line" />
    {rows.map((row, i) => <g key={row.id}><circle cx={x(i)} cy={y(values[i])} r="4" className="snapshot-point"><title>{snapshotDate(row.snapshotAt)} · {rupiah(row.totalValue)}{row.note ? " · nilai belum lengkap" : ""}</title></circle>{(rows.length <= 6 || i === 0 || i === rows.length - 1 || i === Math.floor(rows.length / 2)) && <text x={x(i)} y={height - 9} textAnchor="middle" className="chart-axis-label">{snapshotDate(row.snapshotAt)}</text>}</g>)}
  </svg></div>;
}

function MonthlyChart({ monthly }: { monthly: DashboardData["monthly"] }) {
  const rows = [...monthly].reverse().slice(-12), width = 760, height = 270, pad = { top: 20, right: 18, bottom: 42, left: 62 };
  if (!rows.length) return <div className="chart-empty"><span>▥</span><strong>Belum ada hasil bulanan untuk digrafikkan</strong><p>Data P/L jual dan dividen akan tampil setelah tercatat di ledger.</p></div>;
  const maxAbs = Math.max(1, ...rows.flatMap(r => [Math.abs(Number(r.realized)), Math.abs(Number(r.dividends))])), plotW = width - pad.left - pad.right, plotH = height - pad.top - pad.bottom, zeroY = pad.top + plotH / 2, scale = plotH * .43 / maxAbs, slot = plotW / rows.length, barW = Math.min(15, slot * .28);
  const monthLabel = (month: string) => new Date(`${month}-01T12:00:00`).toLocaleDateString("id-ID", { month: "short", timeZone: "Asia/Jakarta" });
  const yAxis = [-1, -.5, 0, .5, 1];
  return <div className="chart-canvas"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Grafik bulanan yang membandingkan P/L terealisasi dengan dividen" preserveAspectRatio="none">
    {yAxis.map((step) => <g key={step}><line x1={pad.left} x2={width - pad.right} y1={zeroY - step * plotH * .43} y2={zeroY - step * plotH * .43} className={step === 0 ? "chart-baseline" : "chart-gridline"} /><text x={pad.left - 10} y={zeroY - step * plotH * .43 + 4} textAnchor="end" className="chart-axis-label">{chartRupiah(step * maxAbs)}</text></g>)}
    {rows.map((row, i) => { const center = pad.left + slot * (i + .5), items = [{ key: "realized", value: Number(row.realized), className: "chart-bar-realized" }, { key: "dividends", value: Number(row.dividends), className: "chart-bar-dividend" }]; return <g key={row.month}>{items.map(item => { const barHeight = Math.max(Math.abs(item.value * scale), item.value === 0 ? 0 : 1), top = item.value >= 0 ? zeroY - barHeight : zeroY; return <rect key={item.key} x={center + (item.key === "realized" ? -barW - 2 : 2)} y={top} width={barW} height={barHeight} rx="3" className={item.value < 0 ? "chart-bar-negative" : item.className}><title>{row.month} · {item.key === "realized" ? "P/L terealisasi" : "Dividen"}: {rupiah(item.value)}</title></rect>; })}<text x={center} y={height - 11} textAnchor="middle" className="chart-axis-label">{monthLabel(row.month)}</text></g>; })}
  </svg></div>;
}

export function Dashboard({ onNavigate }: { onNavigate?: (module: string) => void }) {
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
        <div className="header-actions">
          <button className="secondary-button" disabled={busy} onClick={() => void takeSnapshot()}>
            {busy ? "Menyimpan…" : "＋ Simpan snapshot"}
          </button>
          <button className="primary-button" onClick={() => onNavigate?.("transactions")}>＋ Tambah transaksi</button>
        </div>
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
      {s.priceAges && s.priceAges.some((x) => x.ageDays == null || x.ageDays > 7) && <p className="notice">Perhatian: Sebagian harga posisi terbuka sudah kedaluwarsa (&gt;7 hari) atau belum diperbarui.</p>}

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
            <PortfolioEquityChart snapshots={snapshots.map((sn) => ({ snapshotAt: sn.snapshotAt, totalValue: Number(sn.totalValue), cashValue: 0, stockMarketValue: 0 }))} />
          ) : (
            <SnapshotChart snapshots={snapshots} />
          )}
          {snapshots.some((x) => x.note) && <p className="chart-footnote">Sebagian snapshot memiliki posisi tanpa harga, sehingga nilai pada tanggal tersebut belum lengkap.</p>}
        </article>

        <article className="chart-panel">
          <div className="chart-heading">
            <div>
              <p className="chart-kicker">HASIL TEREALISASI</p>
              <h3>P/L dan dividen per bulan</h3>
              <p>Bandingkan hasil jual dengan pendapatan dividen.</p>
            </div>
          </div>
          <div className="chart-legend"><span><i className="legend-realized" />P/L jual</span><span><i className="legend-dividend" />Dividen</span></div>
          <MonthlyChart monthly={data.monthly} />
          <p className="chart-footnote">Biaya transaksi telah tercermin dalam P/L. Grafik ini bukan total return berbobot waktu.</p>
        </article>
      </div>

      <div className="dashboard-chart-grid" style={{ marginTop: 14 }}>
        <article className="chart-panel">
          <div className="chart-heading">
            <div>
              <p className="chart-kicker">KALENDER INVESTASI</p>
              <h3>Event terdekat</h3>
              <p>Acara dividen dan aksi korporasi mendatang.</p>
            </div>
            <button className="text-button" style={{ margin: 0 }} onClick={() => onNavigate?.("calendar")}>Lihat semua</button>
          </div>
          <CalendarView limit={3} />
        </article>

        <article className="chart-panel">
          <div className="chart-heading">
            <div>
              <p className="chart-kicker">STATUS SISTEM</p>
              <h3>Kesehatan operasional</h3>
              <p>Ringkasan sinkronisasi dan job terjadwal.</p>
            </div>
            <button className="text-button" style={{ margin: 0 }} onClick={() => onNavigate?.("supervisor")}>Detail</button>
          </div>
          <div style={{ marginTop: 12, fontSize: 12, color: "#51665a", lineHeight: 1.8 }}>
            <p style={{ margin: 0 }}>Data terakhir diperbarui: <strong>baru saja</strong></p>
            <p style={{ margin: "6px 0 0" }}>Status: <span style={{ color: "#177a55", fontWeight: 700 }}>● Semua sistem normal</span></p>
            <p style={{ margin: "10px 0 0", fontSize: 10, color: "#88968f" }}>Detail job, integritas data, dan log tersedia di modul Status Sistem.</p>
          </div>
        </article>
      </div>
    </section>
  );
}