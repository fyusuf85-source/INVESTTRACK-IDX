import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDatabasePool } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
    const accountId = request.nextUrl.searchParams.get("accountId");
    const where = accountId ? "AND p.account_id = ?" : "";
    const parameters = accountId ? [user.id, user.id, accountId] : [user.id, user.id];
    const [rows] = await getDatabasePool().execute(
      `SELECT p.account_id AS accountId, a.account_label AS accountLabel, s.name AS securityName,
              p.stock_id AS stockId, st.ticker, st.issuer_name AS issuerName,
              CAST(p.quantity_shares AS CHAR) AS quantityShares,
              CAST(p.total_cost_basis AS CHAR) AS totalCostBasis,
              CAST(p.average_cost_per_share AS CHAR) AS averageCostPerShare,
              p.last_rebuilt_at AS lastRebuiltAt, CAST(price.price AS CHAR) AS marketPrice,
              CASE WHEN price.id IS NULL THEN NULL ELSE CAST(p.quantity_shares * price.price AS CHAR) END AS marketValue,
              CASE WHEN price.id IS NULL THEN NULL ELSE CAST((p.quantity_shares * price.price) - p.total_cost_basis AS CHAR) END AS unrealizedPl,
              price.price_status AS priceStatus, price.source_type AS priceSource, price.source_label AS priceSourceLabel,
              DATE_FORMAT(price.observed_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS priceObservedAt
         FROM stock_positions p
         JOIN security_accounts a ON a.id = p.account_id AND a.user_id = p.user_id
         JOIN securities s ON s.id = a.security_id AND s.user_id = a.user_id
         JOIN stocks st ON st.id = p.stock_id AND st.user_id = p.user_id
         LEFT JOIN (
           SELECT point.*, ROW_NUMBER() OVER (PARTITION BY point.stock_id ORDER BY point.observed_at DESC, point.id DESC) AS row_num
             FROM stock_price_points point WHERE point.user_id = ?
         ) price ON price.stock_id = st.id AND price.row_num = 1
        WHERE p.user_id = ? ${where}
        ORDER BY st.ticker, s.name, a.account_label`,
      parameters,
    );
    return NextResponse.json({ positions: rows });
  } catch {
    return NextResponse.json({ error: "Posisi belum dapat dimuat." }, { status: 503 });
  }
}
