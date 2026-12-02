import Decimal from "decimal.js";
import type { RowDataPacket } from "mysql2/promise";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isSameOriginRequest } from "@/lib/auth";
import { getDatabasePool } from "@/lib/db";
import { replayTrades, type FeeRoundingMode, type FeeSource, type TradeEvent, type TradeSide } from "@/domain/trades";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
type TradeRow = RowDataPacket & {
  id: string; account_id: string; side: TradeSide; entry_kind: TradeEvent["entryKind"]; status: TradeEvent["status"];
  occurred_at_iso: string; quantity_shares: string; unit_price: string; broker_fee_rate_snapshot: string;
  tax_rate_snapshot: string; other_fee_rate_snapshot: string; fee_rounding_snapshot: FeeRoundingMode;
  fee_source: FeeSource; broker_fee_amount: string; tax_amount: string; other_fee_amount: string;
  non_cash_basis_adjustment: string; cash_delta_override: string | null;
};

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const user = await getSessionUser(request);
    if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
    const { id } = await context.params;
    if (!uuidPattern.test(id)) return NextResponse.json({ error: "Aksi tidak ditemukan." }, { status: 404 });
    const [rows] = await getDatabasePool().execute<Array<RowDataPacket & Record<string, unknown>>>(
      "SELECT e.account_id AS accountId,a.account_label AS accountLabel,s.name AS securityName,e.eligible_shares AS eligibleShares,CAST(e.entitlement_exact AS CHAR) AS entitlementExact,e.entitlement_shares AS entitlementShares,CAST(e.fractional_entitlement AS CHAR) AS fractionalEntitlement,DATE_FORMAT(e.entitlement_as_of,'%Y-%m-%dT%H:%i:%s.%fZ') AS entitlementAsOf FROM rights_entitlements e JOIN security_accounts a ON a.id=e.account_id AND a.user_id=e.user_id JOIN securities s ON s.id=a.security_id AND s.user_id=a.user_id WHERE e.user_id=? AND e.rights_issue_id=? ORDER BY s.name,a.account_label",
      [user.id, id]);
    return NextResponse.json({ entitlements: rows });
  } catch { return NextResponse.json({ error: "Entitlement belum dapat dimuat." }, { status: 503 }); }
}

export async function POST(request: NextRequest, context: RouteContext) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  let user;
  try { user = await getSessionUser(request); } catch { return NextResponse.json({ error: "Database belum tersedia." }, { status: 503 }); }
  if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
  const { id } = await context.params;
  if (!uuidPattern.test(id)) return NextResponse.json({ error: "Aksi tidak ditemukan." }, { status: 404 });
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    const [issueRows] = await connection.execute<Array<RowDataPacket & { id: string; stock_id: string; old_ratio: string; new_ratio: string; rounding: string; recording_date: string | null }>>(
      "SELECT id,stock_id,CAST(old_shares_ratio AS CHAR) AS old_ratio,CAST(new_shares_ratio AS CHAR) AS new_ratio,entitlement_rounding AS rounding,DATE_FORMAT(recording_date,'%Y-%m-%d') AS recording_date FROM rights_issues WHERE user_id=? AND id=? FOR UPDATE",
      [user.id, id]);
    const issue = issueRows[0];
    if (!issue) { await connection.rollback(); return NextResponse.json({ error: "Aksi right issue tidak ditemukan." }, { status: 404 }); }
    if (!issue.recording_date) { await connection.rollback(); return NextResponse.json({ error: "Isi tanggal pencatatan terlebih dahulu." }, { status: 400 }); }
    const [[counts]] = await connection.execute<Array<RowDataPacket & { event_count: number; entitlement_count: number }>>(
      "SELECT (SELECT COUNT(*) FROM rights_events WHERE user_id=? AND rights_issue_id=? AND status='posted') AS event_count,(SELECT COUNT(*) FROM rights_entitlements WHERE user_id=? AND rights_issue_id=?) AS entitlement_count",
      [user.id,id,user.id,id]);
    if (Number(counts.event_count)>0) { await connection.rollback(); return NextResponse.json({ error: "Entitlement tidak dapat dihitung ulang setelah event HMETD dicatat." }, { status: 409 }); }
    if (Number(counts.entitlement_count)>0) { await connection.rollback(); return NextResponse.json({ error: "Entitlement aksi ini sudah pernah dihitung." }, { status: 409 }); }
    const asOf = new Date(issue.recording_date + "T23:59:59+07:00").toISOString().replace("T"," ").replace("Z","");
    const [trades] = await connection.execute<TradeRow[]>(
      "SELECT CAST(id AS CHAR) AS id,account_id,side,entry_kind,status,DATE_FORMAT(occurred_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS occurred_at_iso,CAST(quantity_shares AS CHAR) AS quantity_shares,CAST(unit_price AS CHAR) AS unit_price,CAST(broker_fee_rate_snapshot AS CHAR) AS broker_fee_rate_snapshot,CAST(tax_rate_snapshot AS CHAR) AS tax_rate_snapshot,CAST(other_fee_rate_snapshot AS CHAR) AS other_fee_rate_snapshot,fee_rounding_snapshot,fee_source,CAST(broker_fee_amount AS CHAR) AS broker_fee_amount,CAST(tax_amount AS CHAR) AS tax_amount,CAST(other_fee_amount AS CHAR) AS other_fee_amount,CAST(non_cash_basis_adjustment AS CHAR) AS non_cash_basis_adjustment,CAST(cash_delta_override AS CHAR) AS cash_delta_override FROM stock_trades WHERE user_id=? AND stock_id=? AND occurred_at<=? ORDER BY account_id,occurred_at,id FOR UPDATE",
      [user.id,issue.stock_id,asOf]);
    const groups = new Map<string, TradeRow[]>();
    for (const row of trades) { if (!groups.has(row.account_id)) groups.set(row.account_id,[]); groups.get(row.account_id)!.push(row); }
    const ratio = new Decimal(issue.new_ratio).div(issue.old_ratio);
    const output: Array<{accountId:string;eligibleShares:string;entitlementExact:string;entitlementShares:string;fractionalEntitlement:string}> = [];
    for (const [accountId, rows] of groups) {
      const events: TradeEvent[] = rows.map((row) => ({
        id:row.id,side:row.side,entryKind:row.entry_kind,status:row.status,occurredAt:row.occurred_at_iso,
        quantityShares:row.quantity_shares,unitPrice:row.unit_price,
        rates:{brokerRate:row.broker_fee_rate_snapshot,taxRate:row.tax_rate_snapshot,otherRate:row.other_fee_rate_snapshot,roundingMode:row.fee_rounding_snapshot},
        actualFees:row.fee_source==="actual"?{broker:row.broker_fee_amount,tax:row.tax_amount,other:row.other_fee_amount}:undefined,
        nonCashBasisAdjustment:row.non_cash_basis_adjustment,cashDeltaOverride:row.cash_delta_override,
      }));
      const position = replayTrades(events).position;
      if (position.quantityShares==="0") continue;
      const exact = new Decimal(position.quantityShares).mul(ratio);
      let rights: Decimal;
      if (issue.rounding==="official") {
        if (!exact.isInteger()) { await connection.rollback(); return NextResponse.json({ error:"Rasio menghasilkan pecahan entitlement ("+exact.toFixed(8)+"). Pilih aturan pembulatan sesuai prospektus sebelum menghitung." }, { status:409 }); }
        rights=exact;
      } else if (issue.rounding==="down") rights=exact.floor();
      else if (issue.rounding==="up") rights=exact.ceil();
      else rights=exact.toDecimalPlaces(0,Decimal.ROUND_HALF_UP);
      const fraction=exact.minus(exact.floor());
      output.push({accountId,eligibleShares:position.quantityShares,entitlementExact:exact.toDecimalPlaces(12,Decimal.ROUND_HALF_UP).toFixed(12),entitlementShares:rights.toFixed(0),fractionalEntitlement:fraction.toDecimalPlaces(12,Decimal.ROUND_HALF_UP).toFixed(12)});
    }
    for (const row of output) await connection.execute(
      "INSERT INTO rights_entitlements (user_id,rights_issue_id,account_id,eligible_shares,entitlement_exact,entitlement_shares,fractional_entitlement,entitlement_as_of) VALUES (?,?,?,?,?,?,?,?)",
      [user.id,id,row.accountId,row.eligibleShares,row.entitlementExact,row.entitlementShares,row.fractionalEntitlement,asOf]);
    await connection.execute("INSERT INTO audit_events (user_id,actor_user_id,entity_type,entity_id,action,after_state) VALUES (?,?, 'rights_entitlement', ?, 'calculated', ?)",
      [user.id,user.id,id,JSON.stringify({recordingDate:issue.recording_date,asOf,ratio:issue.new_ratio+"/"+issue.old_ratio,rounding:issue.rounding,accounts:output.length})]);
    await connection.commit();
    return NextResponse.json({entitlements:output,asOf},{status:201});
  } catch (error) {
    await connection.rollback();
    return NextResponse.json({error:error instanceof Error?error.message:"Entitlement belum dapat dihitung."},{status:503});
  } finally { connection.release(); }
}
