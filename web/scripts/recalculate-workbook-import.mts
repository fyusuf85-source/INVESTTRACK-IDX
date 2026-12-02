import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RowDataPacket } from 'mysql2/promise';
import { replayTrades, type TradeEvent } from '@/domain/trades';
import { getDatabasePool } from '@/lib/db';
const webRoot=dirname(dirname(fileURLToPath(import.meta.url)));
for(const line of (await readFile(join(webRoot,'.env.local'),'utf8')).split(/\r?\n/)){const m=line.match(/^([A-Z0-9_]+)=(.*)$/);if(m&&!process.env[m[1]])process.env[m[1]]=m[2];}
const db=getDatabasePool(); const conn=await db.getConnection();
try{
 const [[owner]]=await conn.query<Array<RowDataPacket&{owner_user_id:string}>>('SELECT owner_user_id FROM app_instance WHERE id=1');
 const userId=owner.owner_user_id;
 const [groups]=await conn.execute<Array<RowDataPacket&{account_id:string;stock_id:string}>>('SELECT DISTINCT account_id,stock_id FROM stock_trades WHERE user_id=?',[userId]);
 await conn.beginTransaction();
 for(const group of groups){
  const [rows]=await conn.execute<Array<RowDataPacket&{id:string;side:'buy'|'sell';entry_kind:'trade'|'opening_position'|'right_exercise';status:'posted'|'voided';occurred_at_iso:string;quantity_shares:string;unit_price:string;broker_fee_rate_snapshot:string;tax_rate_snapshot:string;other_fee_rate_snapshot:string;fee_rounding_snapshot:'half_up'|'up'|'down';fee_source:'actual'|'estimated';broker_fee_amount:string;tax_amount:string;other_fee_amount:string;non_cash_basis_adjustment:string;cash_delta_override:string|null}>>(`SELECT CAST(id AS CHAR) AS id,side,entry_kind,status,DATE_FORMAT(occurred_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS occurred_at_iso,
    CAST(quantity_shares AS CHAR) AS quantity_shares,CAST(unit_price AS CHAR) AS unit_price,CAST(broker_fee_rate_snapshot AS CHAR) AS broker_fee_rate_snapshot,
    CAST(tax_rate_snapshot AS CHAR) AS tax_rate_snapshot,CAST(other_fee_rate_snapshot AS CHAR) AS other_fee_rate_snapshot,fee_rounding_snapshot,fee_source,
    CAST(broker_fee_amount AS CHAR) AS broker_fee_amount,CAST(tax_amount AS CHAR) AS tax_amount,CAST(other_fee_amount AS CHAR) AS other_fee_amount,
    CAST(non_cash_basis_adjustment AS CHAR) AS non_cash_basis_adjustment,CAST(cash_delta_override AS CHAR) AS cash_delta_override
    FROM stock_trades WHERE user_id=? AND account_id=? AND stock_id=? ORDER BY occurred_at,id FOR UPDATE`,[userId,group.account_id,group.stock_id]);
  const events:TradeEvent[]=rows.map(row=>({id:row.id,side:row.side,status:row.status,occurredAt:row.occurred_at_iso,quantityShares:row.quantity_shares,unitPrice:row.unit_price,
    rates:{brokerRate:row.broker_fee_rate_snapshot,taxRate:row.tax_rate_snapshot,otherRate:row.other_fee_rate_snapshot,roundingMode:row.fee_rounding_snapshot},
    actualFees:row.fee_source==='actual'?{broker:row.broker_fee_amount,tax:row.tax_amount,other:row.other_fee_amount}:undefined,
    entryKind:row.entry_kind,nonCashBasisAdjustment:row.non_cash_basis_adjustment,cashDeltaOverride:row.cash_delta_override}));
  const replay=replayTrades(events);
  for(const result of replay.trades) await conn.execute('UPDATE stock_trades SET gross_amount=?,broker_fee_amount=?,tax_amount=?,other_fee_amount=?,cash_delta=?,cost_basis_sold=?,realized_pl=? WHERE user_id=? AND id=?',
   [result.grossAmount,result.brokerFeeAmount,result.taxAmount,result.otherFeeAmount,result.status==='posted'?result.cashDelta:'0.000000',result.costBasisSold,result.realizedPl,userId,result.id]);
  if(replay.position.quantityShares==='0') await conn.execute('DELETE FROM stock_positions WHERE user_id=? AND account_id=? AND stock_id=?',[userId,group.account_id,group.stock_id]);
  else await conn.execute(`INSERT INTO stock_positions (user_id,account_id,stock_id,quantity_shares,total_cost_basis,average_cost_per_share,last_rebuilt_at) VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(6))
    ON DUPLICATE KEY UPDATE quantity_shares=VALUES(quantity_shares),total_cost_basis=VALUES(total_cost_basis),average_cost_per_share=VALUES(average_cost_per_share),last_rebuilt_at=UTC_TIMESTAMP(6)`,
    [userId,group.account_id,group.stock_id,replay.position.quantityShares,replay.position.totalCostBasis,replay.position.averageCostPerShare]);
 }
 await conn.commit();
 console.log(JSON.stringify({status:'recalculated',positionGroups:groups.length}));
}catch(error){await conn.rollback();throw error;}finally{conn.release();await db.end();}
