"use client";

import { useMemo } from "react";
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type SnapshotData = {
  snapshotAt: string;
  totalValue: number;
  cashValue: number;
  stockMarketValue: number;
};

function formatRupiah(value: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("id-ID", { month: "short", day: "numeric" });
}

export function PortfolioEquityChart({ snapshots }: { snapshots: SnapshotData[] }) {
  const chartData = useMemo(
    () =>
      snapshots.map((s) => ({
        date: formatDate(s.snapshotAt),
        total: Number(s.totalValue),
        kas: Number(s.cashValue),
        saham: Number(s.stockMarketValue),
      })),
    [snapshots],
  );

  if (chartData.length === 0) {
    return <div className="chart-empty"><span>⌁</span><strong>Grafik akan muncul setelah snapshot pertama</strong><p>Simpan snapshot setelah memperbarui harga pasar untuk mulai merekam perkembangan nilai portofolio.</p></div>;
  }

  const values = chartData.map((r) => Number(r.total));
  const low = Math.min(...values);
  const high = Math.max(...values);
  const range = Math.max(high - low, Math.abs(high) * 0.08, 1);
  const min = low - range * 0.12;
  const max = high + range * 0.12;
  const width = 760;
  const height = 250;
  const pad = { top: 18, right: 18, bottom: 34, left: 62 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const x = (i: number) =>
    values.length === 1 ? pad.left + plotW / 2 : pad.left + (i * plotW) / (values.length - 1);
  const y = (v: number) => pad.top + ((max - v) / (max - min)) * plotH;
  const points = values.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const area = `${x(0)},${pad.top + plotH} ${points} ${x(values.length - 1)},${pad.top + plotH}`;
  const maxAbs = Math.max(1, ...values);
  const slot = plotW / values.length;
  const barW = Math.min(15, slot * 0.28);

  return (
    <div className="chart-panel chart-panel-wide">
      <div className="chart-heading">
        <div>
          <p className="chart-kicker">PERKEMBANGAN ASET</p>
          <h3>Nilai portofolio</h3>
          <p>Snapshot nilai aset yang disimpan dari waktu ke waktu.</p>
        </div>
        <span className="chart-range">{Math.min(snapshots.length, 20)} titik terakhir</span>
      </div>
      <div className="chart-canvas">
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Grafik nilai snapshot portofolio dari waktu ke waktu" preserveAspectRatio="none">
          {[0, 0.25, 0.5, 0.75, 1].map((step) => (
            <g key={step}>
              <line x1={pad.left} x2={width - pad.right} y1={pad.top + plotH * step} y2={pad.top + plotH * step} className="chart-gridline" />
              <text x={pad.left - 10} y={pad.top + plotH * step + 4} textAnchor="end" className="chart-axis-label">{chartRupiah(maxAbs - (maxAbs - min) * step)}</text>
            </g>
          ))}
          <polygon points={area} className="snapshot-area" />
          <polyline points={points} className="snapshot-line" />
          {values.map((v, i) => (
            <g key={i}>
              <circle cx={x(i)} cy={y(v)} r="4" className="snapshot-point">
                <title>{formatDate(snapshots[i].snapshotAt)} · {formatRupiah(v)}</title>
              </circle>
              {(values.length <= 6 || i === 0 || i === values.length - 1 || i === Math.floor(values.length / 2)) && (
                <text x={x(i)} y={height - 9} textAnchor="middle" className="chart-axis-label">{formatDate(snapshots[i].snapshotAt)}</text>
              )}
            </g>
          ))}
        </svg>
      </div>
      {snapshots.some((x) => x.cashValue === 0 && x.stockMarketValue === 0) && (
        <p className="chart-footnote">Sebagian snapshot memiliki posisi tanpa harga, sehingga nilai pada tanggal tersebut belum lengkap.</p>
      )}
    </div>
  );
}

const chartRupiah = (v: number) => new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 }).format(v);

export function SectorAllocationChart({ sectors }: { sectors: Array<{ sector: string; value: number }> }) {
  if (sectors.length === 0) {
    return <div className="chart-empty"><span>◉</span><strong>Belum ada posisi saham aktif untuk alokasi sektor</strong></div>;
  }
  return (
    <div className="chart-panel">
      <div className="chart-heading">
        <div>
          <p className="chart-kicker">KOMPOSISI ASET</p>
          <h3>Alokasi per sektor</h3>
          <p>Distribusi nilai portofolio berdasarkan sektor.</p>
        </div>
      </div>
      <div className="chart-legend">
        {sectors.map((s, i) => (
          <div key={s.sector} style={{ display: "flex", gap: "6px", fontSize: "11px", lineHeight: "1.8" }}>
            <span style={{ display: "inline-block", width: "10px", height: "10px", borderRadius: "50%", backgroundColor: `hsl(${150 + i * 47}, 36%, 38%)` }} />
            <span>{s.sector}: </span>
            <strong>{formatRupiah(s.value)}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}
