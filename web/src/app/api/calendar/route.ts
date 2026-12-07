import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getSessionUser } from "@/lib/auth";
import { getDatabasePool } from "@/lib/db";
import { JOB_DEFINITIONS } from "@/lib/jobs";

export const runtime = "nodejs";

function formatIndoDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("id-ID", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  });
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
    }
    const pool = getDatabasePool();

    const [jobRows] = await pool.execute<Array<RowDataPacket & { job_name: string; status: string; started_at: string; finished_at: string | null; duration_ms: number | null }>>(
      `SELECT job_name, status, started_at, finished_at, duration_ms FROM job_runs ORDER BY started_at DESC LIMIT 20`
    );

    const [txRows] = await pool.execute<Array<RowDataPacket & { occurred_at: string; ticker: string; side: string; gross_amount: string }>>(
      `SELECT occurred_at, st.ticker, side, gross_amount FROM stock_trades t JOIN stocks st ON st.id=t.stock_id AND st.user_id=t.user_id WHERE t.user_id=? ORDER BY occurred_at DESC LIMIT 30`,
      [user.id]
    );

    const [divRows] = await pool.execute<Array<RowDataPacket & { payment_date: string; ticker: string; gross_amount: string }>>(
      `SELECT payment_date, st.ticker, gross_amount FROM dividend_events d JOIN stocks st ON st.id=d.stock_id AND st.user_id=d.user_id WHERE d.user_id=? ORDER BY payment_date DESC LIMIT 30`,
      [user.id]
    );

    const events: Array<{ id: string; title: string; date: string; description: string; type: "transaction" | "dividend" | "job" | "deadline" }> = [];

    for (const row of txRows) {
      const date = new Date(row.occurred_at);
      if (!Number.isNaN(date.getTime())) {
        events.push({
          id: `tx-${row.ticker}-${row.occurred_at}`,
          title: `Saham ${row.ticker} ${row.side === "buy" ? "Dibeli" : "Terjual"}`,
          date: formatIndoDate(row.occurred_at),
          description: `Harga: ${row.gross_amount}, ${row.side}`,
          type: "transaction",
        });
      }
    }

    for (const row of divRows) {
      const date = new Date(row.payment_date);
      if (!Number.isNaN(date.getTime())) {
        events.push({
          id: `div-${row.ticker}-${row.payment_date}`,
          title: `Dividen ${row.ticker}`,
          date: formatIndoDate(row.payment_date),
          description: `Jumlah: ${row.gross_amount}`,
          type: "dividend",
        });
      }
    }

    for (const row of jobRows) {
      const def = JOB_DEFINITIONS.find((j) => j.name === row.job_name);
      if (def) {
        const started = new Date(row.started_at);
        if (!Number.isNaN(started.getTime())) {
          events.push({
            id: `job-${row.job_name}-${row.started_at}`,
            title: `${def.label} ${row.status}`,
            date: formatIndoDate(row.started_at),
            description: `Status: ${row.status}, ${row.duration_ms ? `${row.duration_ms} ms` : "sedang berjalan"}`,
            type: "job",
          });
        }
      }
    }

    events.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    return NextResponse.json({ events, generatedAt: new Date().toISOString() });
  } catch {
    return NextResponse.json({ error: "Kalender tidak dapat dimuat." }, { status: 503 });
  }
}
