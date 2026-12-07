import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getSessionUser } from "@/lib/auth";
import { getDatabasePool } from "@/lib/db";
import { JOB_DEFINITIONS } from "@/lib/jobs";

export const runtime = "nodejs";

function formatDurasi(ms: number | null): string {
  if (ms === null || ms === undefined) return "—";
  if (ms < 1000) return `${ms} ms`;
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  if (m > 0) {
    const remS = s % 60;
    return `${m} menit ${remS} detik`;
  }
  return `${s} detik`;
}

function formatIndoDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("id-ID", { year: "numeric", month: "long", day: "numeric", weekday: "short" });
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
    }
    const pool = getDatabasePool();

    const [jobRows] = await pool.execute<Array<RowDataPacket & { job_name: string; status: string; started_at: string | null; finished_at: string | null; duration_ms: number | null }>>(
      `SELECT job_name, status, started_at, finished_at, duration_ms FROM job_runs WHERE started_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) ORDER BY started_at DESC`
    );

    const [txCount] = await pool.execute<Array<RowDataPacket & { count: string }>>(
      `SELECT COUNT(*) as count FROM stock_trades WHERE user_id=? AND status='posted'`,
      [user.id]
    );

    const [divCount] = await pool.execute<Array<RowDataPacket & { count: string }>>(
      `SELECT COUNT(*) as count FROM dividend_events WHERE user_id=? AND status='posted'`,
      [user.id]
    );

    const [portRow] = await pool.execute<Array<RowDataPacket & { total_cost_basis: string; total_market_value: string }>>(
      `SELECT COALESCE(SUM(total_cost_basis),0) total_cost_basis, COALESCE(SUM(p.quantity_shares * COALESCE(latest_price.price, 0)),0) total_market_value
       FROM stock_positions p
       LEFT JOIN (
         SELECT pp.stock_id, pp.price
         FROM stock_price_points pp
         JOIN (SELECT stock_id, MAX(observed_at) as max_obs FROM stock_price_points WHERE user_id=? GROUP BY stock_id) latest
           ON pp.stock_id = latest.stock_id AND pp.observed_at = latest.max_obs
         WHERE pp.user_id=?
       ) latest_price ON latest_price.stock_id = p.stock_id
       WHERE p.user_id=?`,
      [user.id, user.id, user.id]
    );

    const [auditRow] = await pool.execute<Array<RowDataPacket & { count: string }>>(
      `SELECT COUNT(*) as count FROM audit_events WHERE user_id=?`,
      [user.id]
    );

    const jobHealth = JOB_DEFINITIONS.map((def) => {
      const latest = jobRows.find((j) => j.job_name === def.name);
      return {
        name: def.name,
        label: def.label,
        state: latest ? (latest.status === "success" ? "ok" : latest.status) : "never",
        lastRun: latest ? {
          startedAt: formatIndoDate(latest.started_at),
          finishedAt: latest.finished_at ? formatIndoDate(latest.finished_at) : "—",
          duration: formatDurasi(latest.duration_ms),
        } : null,
        maxAgeHours: def.maxAgeHours,
      };
    });

    const totalTransactions = Number(txCount[0]?.count || 0);
    const totalDividends = Number(divCount[0]?.count || 0);
    const totalCostBasis = Number(portRow[0]?.total_cost_basis || 0);
    const totalMarketValue = Number(portRow[0]?.total_market_value || 0);
    const portfolioValue = totalMarketValue - totalCostBasis;

    return NextResponse.json({
      jobHealth,
      stats: {
        totalTransactions,
        totalDividends,
        totalCostBasis: totalCostBasis.toLocaleString("id-ID"),
        totalMarketValue: totalMarketValue.toLocaleString("id-ID"),
        portfolioValue: portfolioValue.toLocaleString("id-ID"),
        auditEvents: Number(auditRow[0]?.count || 0),
      },
      generatedAt: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json({ error: "Supervisor tidak dapat dimuat." }, { status: 503 });
  }
}
