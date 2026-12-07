import type {RowDataPacket} from "mysql2/promise";
import Decimal from "decimal.js";
import {NextRequest,NextResponse} from "next/server";
import {getSessionUser} from "@/lib/auth";
import {getDatabasePool} from "@/lib/db";
import {logError} from "@/lib/log";
export const runtime="nodejs";
export async function GET(request:NextRequest){
 try{
  const user=await getSessionUser(request);if(!user)return NextResponse.json({error:"Sesi tidak ditemukan."},{status:401});
  const db=getDatabasePool();
  const [[cash]]=await db.execute<Array<RowDataPacket&Record<string,unknown>>>("SELECT CAST(COALESCE(SUM(c.cash),0) AS CHAR) AS cash,CAST(COALESCE(SUM(c.external_capital),0) AS CHAR) AS externalCapital FROM (SELECT a.id,COALESCE(cf.total,0)+COALESCE(tr.total,0) AS cash,COALESCE(cf.external_total,0) AS external_capital FROM security_accounts a LEFT JOIN (SELECT account_id,SUM(cash_delta) total,SUM(external_flow_delta) external_total FROM cash_flow_events WHERE user_id=? AND status='posted' GROUP BY account_id) cf ON cf.account_id=a.id LEFT JOIN (SELECT account_id,SUM(cash_delta) total FROM stock_trades WHERE user_id=? AND status='posted' GROUP BY account_id) tr ON tr.account_id=a.id WHERE a.user_id=?) c",[user.id,user.id,user.id]);
  const [[market]]=await db.execute<Array<RowDataPacket&Record<string,unknown>>>("SELECT CAST(COALESCE(SUM(CASE WHEN lp.price IS NOT NULL THEN p.quantity_shares*lp.price END),0) AS CHAR) AS marketValue,CAST(COALESCE(SUM(CASE WHEN lp.price IS NOT NULL THEN p.quantity_shares*lp.price-p.total_cost_basis END),0) AS CHAR) AS unrealizedPl,CAST(COALESCE(SUM(p.total_cost_basis),0) AS CHAR) AS costBasis,COUNT(*) AS openPositions,SUM(lp.price IS NULL) AS unpricedPositions FROM stock_positions p LEFT JOIN (SELECT x.stock_id,x.price,ROW_NUMBER() OVER(PARTITION BY x.stock_id ORDER BY x.observed_at DESC,x.id DESC) rn FROM stock_price_points x WHERE x.user_id=?) lp ON lp.stock_id=p.stock_id AND lp.rn=1 WHERE p.user_id=?",[user.id,user.id]);
  const [[trades]]=await db.execute<Array<RowDataPacket&Record<string,unknown>>>("SELECT COUNT(*) AS transactionCount,CAST(COALESCE(SUM(broker_fee_amount+tax_amount+other_fee_amount),0) AS CHAR) AS totalFees,CAST(COALESCE(SUM(CASE WHEN side='sell' THEN realized_pl ELSE 0 END),0) AS CHAR) AS realizedPl,SUM(CASE WHEN side='sell' AND realized_pl>0 THEN 1 ELSE 0 END) AS winningSales,SUM(CASE WHEN side='sell' AND realized_pl<0 THEN 1 ELSE 0 END) AS losingSales FROM stock_trades WHERE user_id=? AND status='posted'",[user.id]);
  const [[income]]=await db.execute<Array<RowDataPacket&Record<string,unknown>>>("SELECT CAST(COALESCE((SELECT SUM(net_amount) FROM dividend_events WHERE user_id=? AND payment_status='paid'),0) AS CHAR) AS dividends,CAST(COALESCE((SELECT SUM(c.cash_delta) FROM cash_flow_events c WHERE c.user_id=? AND c.status='posted' AND c.event_type IN ('interest','other_income','admin_fee') AND NOT EXISTS (SELECT 1 FROM dividend_events d WHERE d.user_id=c.user_id AND d.cash_flow_event_id=c.id AND d.payment_status='paid')),0) AS CHAR) AS otherIncome",[user.id,user.id]);
  const [[counts]]=await db.execute<Array<RowDataPacket&Record<string,unknown>>>("SELECT (SELECT COUNT(*) FROM watchlist_items WHERE user_id=? AND status<>'removed') AS watchlistCount,(SELECT COUNT(*) FROM rights_issues WHERE user_id=? AND status='active') AS activeRightsIssues,(SELECT COUNT(*) FROM stock_transfers WHERE user_id=? AND status='posted') AS transferCount",[user.id,user.id,user.id]);
  const [[rights]]=await db.execute<Array<RowDataPacket&Record<string,unknown>>>("SELECT CAST(COALESCE(SUM(right_quantity),0) AS CHAR) AS unresolvedRights FROM rights_events WHERE user_id=? AND status='posted'",[user.id]);
  const [monthly]=await db.execute<Array<RowDataPacket&Record<string,unknown>>>("SELECT DATE_FORMAT(month_key,'%Y-%m') AS month,CAST(SUM(realized) AS CHAR) AS realized,CAST(SUM(dividends) AS CHAR) AS dividends FROM (SELECT DATE_FORMAT(occurred_at,'%Y-%m-01') AS month_key,realized_pl AS realized,0 AS dividends FROM stock_trades WHERE user_id=? AND status='posted' AND side='sell' UNION ALL SELECT DATE_FORMAT(payment_date,'%Y-%m-01'),0,net_amount FROM dividend_events WHERE user_id=? AND payment_status='paid') totals GROUP BY month_key ORDER BY month_key DESC LIMIT 12",[user.id,user.id]);
  const [[sectors]]=await db.execute<Array<RowDataPacket&Record<string,unknown>>>("SELECT COUNT(DISTINCT st.sector_id) AS sectorCount FROM stock_positions p JOIN stocks st ON st.id=p.stock_id AND st.user_id=p.user_id WHERE p.user_id=?",[user.id]);

  // Get freshest price age per stock for staleness indicator
  const [priceAgeRows] = await db.execute<Array<RowDataPacket & { stock_id: string; age_days: number | null }>>(
    `SELECT p.stock_id, DATEDIFF(UTC_TIMESTAMP(), MAX(pp.observed_at)) AS age_days
       FROM stock_positions p
       LEFT JOIN stock_price_points pp ON pp.stock_id = p.stock_id AND pp.user_id = p.user_id
      WHERE p.user_id = ?
      GROUP BY p.stock_id`,
    [user.id],
  );
  const priceAges = priceAgeRows.map((r) => ({ stockId: r.stock_id, ageDays: r.age_days }));

  // Trade fees are already reflected in sale proceeds/cost basis and must not be subtracted twice.
  const result=new Decimal(trades.realizedPl).plus(market.unrealizedPl).plus(income.dividends).plus(income.otherIncome);
  const wins=Number(trades.winningSales),losses=Number(trades.losingSales);
  return NextResponse.json({summary:{cash:cash.cash,externalCapital:cash.externalCapital,marketValue:market.marketValue,totalAssets:new Decimal(cash.cash).plus(market.marketValue).toFixed(2),positionBasis:market.costBasis,unrealizedPl:market.unrealizedPl,realizedPl:trades.realizedPl,dividends:income.dividends,otherIncome:income.otherIncome,totalFees:trades.totalFees,totalInvestmentResult:result.toFixed(2),transactionCount:trades.transactionCount,winRate:wins+losses===0?null:(wins/(wins+losses)*100).toFixed(2),winningSales:wins,losingSales:losses,openPositions:market.openPositions,unpricedPositions:market.unpricedPositions,watchlistCount:counts.watchlistCount,activeRightsIssues:counts.activeRightsIssues,unresolvedRights:rights.unresolvedRights,sectorCount:sectors.sectorCount,priceAges},monthly});
 }catch(error){await logError("dashboard_api_failed",error);return NextResponse.json({error:"Ringkasan dashboard belum dapat dimuat."},{status:503});}
}
