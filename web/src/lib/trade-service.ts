import { randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import {
  calculateTrade,
  InsufficientPositionError,
  replayTrades,
  type FeeAmounts,
  type FeeRoundingMode,
  type FeeSource,
  type TradeEvent,
  type TradeSide,
} from "@/domain/trades";
import { getDatabasePool } from "@/lib/db";
import { replayRightsLedger, type RightsLedgerEvent } from "@/domain/rights-ledger";

interface AccountTradeConfig extends RowDataPacket {
  id: string;
  lot_size: number;
  currency: string;
  buy_fee_rate: string;
  sell_fee_rate: string;
  sell_tax_rate: string;
  other_fee_rate: string;
  fee_rounding_mode: FeeRoundingMode;
}

interface StoredTrade extends RowDataPacket {
  id: string | number;
  public_id: string;
  side: TradeSide;
  entry_kind: "trade" | "opening_position" | "right_exercise" | "transfer_in" | "transfer_out" | "share_adjustment";
  status: "posted" | "voided";
  occurred_at_iso: string;
  quantity_shares: string | number;
  unit_price: string;
  broker_fee_rate_snapshot: string;
  tax_rate_snapshot: string;
  other_fee_rate_snapshot: string;
  fee_rounding_snapshot: FeeRoundingMode;
  fee_source: FeeSource;
  broker_fee_amount: string;
  tax_amount: string;
  other_fee_amount: string;
  gross_amount: string;
  cash_delta: string;
  non_cash_basis_adjustment: string;
  cash_delta_override: string | null;
  cost_basis_sold: string;
  realized_pl: string;
  note: string | null;
  reason_category: string | null;
}

export interface CreateTradeInput {
  idempotencyKey: string;
  accountId: string;
  stockId: string;
  side: TradeSide;
  occurredAt: string;
  quantityShares: string;
  unitPrice: string;
  feeSource: FeeSource;
  actualFees?: FeeAmounts;
  note: string | null;
  reasonCategory: string | null;
}

export interface EditTradeInput {
  occurredAt: string;
  quantityShares: string;
  unitPrice: string;
  note: string | null;
  reasonCategory: string | null;
  actualFees?: FeeAmounts;
}

export class TradeConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TradeConflictError";
  }
}

export class TradeValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TradeValidationError";
  }
}

function validDecimal(value: string, maxWholeDigits: number, maxFractionDigits: number): boolean {
  const fraction = maxFractionDigits > 0 ? `(?:\\.\\d{1,${maxFractionDigits}})?` : "";
  return new RegExp(`^(?:0|[1-9]\\d{0,${maxWholeDigits - 1}})${fraction}$`).test(value);
}

function normalizeOccurredAt(value: string): string {
  if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) throw new TradeValidationError("Tanggal harus menyertakan zona waktu.");
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.getTime() > Date.now()) throw new TradeValidationError("Tanggal transaksi tidak valid atau masih di masa depan.");
  return date.toISOString().replace("T", " ").replace("Z", "");
}

function validateTradeNumbers(input: Pick<CreateTradeInput, "quantityShares" | "unitPrice">): void {
  if (!/^\d{1,20}$/.test(input.quantityShares) || BigInt(input.quantityShares) < 1n || BigInt(input.quantityShares) > 18_446_744_073_709_551_615n) {
    throw new TradeValidationError("Jumlah lembar harus bilangan bulat positif.");
  }
  if (!validDecimal(input.unitPrice, 14, 6) || /^0(?:\.0+)?$/.test(input.unitPrice)) {
    throw new TradeValidationError("Harga per lembar harus lebih besar dari nol.");
  }
}

function validateActualFees(fees: FeeAmounts | undefined): void {
  if (!fees) throw new TradeValidationError("Isi seluruh komponen fee aktual atau gunakan estimasi tarif akun.");
  if (![fees.broker, fees.tax, fees.other].every((value) => validDecimal(value, 24, 6))) {
    throw new TradeValidationError("Komponen fee aktual harus berupa angka rupiah nol atau lebih.");
  }
}

async function lockAccount(connection: PoolConnection, userId: string, accountId: string): Promise<AccountTradeConfig> {
  const [rows] = await connection.execute<AccountTradeConfig[]>(
    `SELECT id, lot_size, currency, CAST(buy_fee_rate AS CHAR) AS buy_fee_rate,
            CAST(sell_fee_rate AS CHAR) AS sell_fee_rate, CAST(sell_tax_rate AS CHAR) AS sell_tax_rate,
            CAST(other_fee_rate AS CHAR) AS other_fee_rate, fee_rounding_mode
       FROM security_accounts
      WHERE id = ? AND user_id = ? AND is_active = TRUE
      FOR UPDATE`,
    [accountId, userId],
  );
  if (!rows[0]) throw new TradeValidationError("Akun sekuritas tidak ditemukan atau tidak aktif.");
  if (rows[0].currency !== "IDR") throw new TradeValidationError("Transaksi saham BEI saat ini hanya mendukung akun IDR.");
  return rows[0];
}

async function ensureStock(connection: PoolConnection, userId: string, stockId: string): Promise<void> {
  const [rows] = await connection.execute<RowDataPacket[]>(
    "SELECT id FROM stocks WHERE id = ? AND user_id = ? LIMIT 1",
    [stockId, userId],
  );
  if (!rows[0]) throw new TradeValidationError("Kode saham belum terdaftar pada master saham.");
}

async function replayAndPersist(connection: PoolConnection, userId: string, accountId: string, stockId: string): Promise<void> {
  const [rows] = await connection.execute<StoredTrade[]>(
    `SELECT CAST(id AS CHAR) AS id, public_id, side, entry_kind, status,
            DATE_FORMAT(occurred_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS occurred_at_iso,
            CAST(quantity_shares AS CHAR) AS quantity_shares,
            CAST(unit_price AS CHAR) AS unit_price,
            CAST(broker_fee_rate_snapshot AS CHAR) AS broker_fee_rate_snapshot,
            CAST(tax_rate_snapshot AS CHAR) AS tax_rate_snapshot,
            CAST(other_fee_rate_snapshot AS CHAR) AS other_fee_rate_snapshot,
            fee_rounding_snapshot, fee_source,
            CAST(broker_fee_amount AS CHAR) AS broker_fee_amount,
            CAST(tax_amount AS CHAR) AS tax_amount,
            CAST(other_fee_amount AS CHAR) AS other_fee_amount,
            CAST(gross_amount AS CHAR) AS gross_amount,
            CAST(cash_delta AS CHAR) AS cash_delta,
            CAST(non_cash_basis_adjustment AS CHAR) AS non_cash_basis_adjustment,
            CAST(cash_delta_override AS CHAR) AS cash_delta_override,
            CAST(cost_basis_sold AS CHAR) AS cost_basis_sold,
            CAST(realized_pl AS CHAR) AS realized_pl, note, reason_category
       FROM stock_trades
      WHERE user_id = ? AND account_id = ? AND stock_id = ?
      ORDER BY occurred_at, id
      FOR UPDATE`,
    [userId, accountId, stockId],
  );

  const events: TradeEvent[] = rows.map((row) => ({
    id: String(row.id),
    side: row.side,
    entryKind: row.entry_kind,
    status: row.status,
    occurredAt: row.occurred_at_iso,
    quantityShares: String(row.quantity_shares),
    unitPrice: row.unit_price,
    rates: {
      brokerRate: row.broker_fee_rate_snapshot,
      taxRate: row.tax_rate_snapshot,
      otherRate: row.other_fee_rate_snapshot,
      roundingMode: row.fee_rounding_snapshot,
    },
    actualFees: row.fee_source === "actual"
      ? { broker: row.broker_fee_amount, tax: row.tax_amount, other: row.other_fee_amount }
      : undefined,
    nonCashBasisAdjustment: row.non_cash_basis_adjustment,
    cashDeltaOverride: row.cash_delta_override,
  }));

  const replayed = replayTrades(events);
  for (const trade of replayed.trades) {
    await connection.execute(
      `UPDATE stock_trades
          SET gross_amount = ?, broker_fee_amount = ?, tax_amount = ?, other_fee_amount = ?,
              cash_delta = ?, cost_basis_sold = ?, realized_pl = ?
        WHERE user_id = ? AND account_id = ? AND stock_id = ? AND id = ?`,
      [
        trade.grossAmount,
        trade.brokerFeeAmount,
        trade.taxAmount,
        trade.otherFeeAmount,
        trade.status === "posted" ? trade.cashDelta : "0.000000",
        trade.costBasisSold,
        trade.realizedPl,
        userId,
        accountId,
        stockId,
        trade.id,
      ],
    );
  }

  if (replayed.position.quantityShares === "0") {
    await connection.execute("DELETE FROM stock_positions WHERE user_id = ? AND account_id = ? AND stock_id = ?", [userId, accountId, stockId]);
    return;
  }
  await connection.execute(
    `INSERT INTO stock_positions
       (user_id, account_id, stock_id, quantity_shares, total_cost_basis, average_cost_per_share, last_rebuilt_at)
     VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(6))
     ON DUPLICATE KEY UPDATE quantity_shares = VALUES(quantity_shares),
       total_cost_basis = VALUES(total_cost_basis), average_cost_per_share = VALUES(average_cost_per_share),
       last_rebuilt_at = UTC_TIMESTAMP(6)`,
    [userId, accountId, stockId, replayed.position.quantityShares, replayed.position.totalCostBasis, replayed.position.averageCostPerShare],
  );
}

export async function replayAndPersistForAction(connection:PoolConnection,userId:string,accountId:string,stockId:string):Promise<void>{
  await replayAndPersist(connection,userId,accountId,stockId);
}

export async function createTrade(userId: string, input: CreateTradeInput): Promise<{ publicId: string; duplicate: boolean }> {
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(input.idempotencyKey)) throw new TradeValidationError("Kunci idempotensi tidak valid.");
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(input.accountId) || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(input.stockId)) {
    throw new TradeValidationError("Akun atau saham tidak valid.");
  }
  validateTradeNumbers(input);
  const occurredAt = normalizeOccurredAt(input.occurredAt);
  if (input.note && input.note.length > 1000) throw new TradeValidationError("Catatan maksimal 1000 karakter.");
  if (input.reasonCategory && input.reasonCategory.length > 80) throw new TradeValidationError("Kategori alasan maksimal 80 karakter.");
  if (input.feeSource === "actual") validateActualFees(input.actualFees);

  const pool = getDatabasePool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [duplicateRows] = await connection.execute<Array<RowDataPacket & { public_id: string }>>(
      "SELECT public_id FROM stock_trades WHERE user_id = ? AND idempotency_key = ? LIMIT 1",
      [userId, input.idempotencyKey],
    );
    if (duplicateRows[0]) {
      await connection.rollback();
      return { publicId: duplicateRows[0].public_id, duplicate: true };
    }

    const account = await lockAccount(connection, userId, input.accountId);
    await ensureStock(connection, userId, input.stockId);
    const rates = {
      brokerRate: input.side === "buy" ? account.buy_fee_rate : account.sell_fee_rate,
      taxRate: input.side === "sell" ? account.sell_tax_rate : "0",
      otherRate: account.other_fee_rate,
      roundingMode: account.fee_rounding_mode,
    };
    const calculation = calculateTrade({
      side: input.side,
      quantityShares: input.quantityShares,
      unitPrice: input.unitPrice,
      rates,
      actualFees: input.feeSource === "actual" ? input.actualFees : undefined,
    });
    const publicId = randomUUID();
    await connection.execute(
      `INSERT INTO stock_trades (
        public_id, user_id, account_id, stock_id, idempotency_key, side, occurred_at,
        quantity_shares, lot_size_snapshot, unit_price, gross_amount,
        broker_fee_rate_snapshot, tax_rate_snapshot, other_fee_rate_snapshot, fee_rounding_snapshot,
        fee_source, broker_fee_amount, tax_amount, other_fee_amount, cash_delta, note, reason_category
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        publicId, userId, input.accountId, input.stockId, input.idempotencyKey, input.side, occurredAt,
        input.quantityShares, account.lot_size, input.unitPrice, calculation.grossAmount,
        rates.brokerRate, rates.taxRate, rates.otherRate, rates.roundingMode, input.feeSource,
        calculation.brokerFeeAmount, calculation.taxAmount, calculation.otherFeeAmount, calculation.cashDelta,
        input.note, input.reasonCategory,
      ],
    );
    await replayAndPersist(connection, userId, input.accountId, input.stockId);
    await connection.execute(
      `INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action, after_state)
       VALUES (?, ?, 'stock_trade', ?, 'created', ?)`,
      [userId, userId, publicId, JSON.stringify({ ...input, occurredAt, feeRateSnapshot: rates })],
    );
    await connection.commit();
    return { publicId, duplicate: false };
  } catch (error) {
    await connection.rollback();
    if ((error as { code?: string }).code === "ER_DUP_ENTRY") {
      const [rows] = await pool.execute<Array<RowDataPacket & { public_id: string }>>(
        "SELECT public_id FROM stock_trades WHERE user_id = ? AND idempotency_key = ? LIMIT 1",
        [userId, input.idempotencyKey],
      );
      if (rows[0]) return { publicId: rows[0].public_id, duplicate: true };
    }
    throw error;
  } finally {
    connection.release();
  }
}

export async function createStockTransfer(userId:string,input:{idempotencyKey:string;sourceAccountId:string;targetAccountId:string;stockId:string;quantityShares:string;occurredAt:string;transferFee:string;referenceNumber:string|null;note:string|null}):Promise<{transferId:string;duplicate:boolean;costBasis:string}>{
  for(const id of [input.idempotencyKey,input.sourceAccountId,input.targetAccountId,input.stockId])if(!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id))throw new TradeValidationError("Identitas transfer tidak valid.");
  if(input.sourceAccountId===input.targetAccountId)throw new TradeValidationError("Akun asal dan tujuan harus berbeda.");
  if(!/^\d{1,20}$/.test(input.quantityShares)||BigInt(input.quantityShares)<1n)throw new TradeValidationError("Jumlah lembar transfer harus bilangan bulat positif.");
  if(!validDecimal(input.transferFee,24,6))throw new TradeValidationError("Biaya transfer tidak valid.");
  const occurredAt=normalizeOccurredAt(input.occurredAt);
  if(input.referenceNumber&&input.referenceNumber.length>160)throw new TradeValidationError("Nomor referensi terlalu panjang.");
  if(input.note&&input.note.length>1000)throw new TradeValidationError("Catatan maksimal 1000 karakter.");
  const conn=await getDatabasePool().getConnection();
  try{
    await conn.beginTransaction();
    const [dupes]=await conn.execute<Array<RowDataPacket&{id:string;cost_basis:string}>>("SELECT id,CAST(cost_basis AS CHAR) AS cost_basis FROM stock_transfers WHERE user_id=? AND idempotency_key=? LIMIT 1",[userId,input.idempotencyKey]);
    if(dupes[0]){await conn.rollback();return{transferId:dupes[0].id,duplicate:true,costBasis:dupes[0].cost_basis};}
    const ordered=[input.sourceAccountId,input.targetAccountId].sort();
    const configs=new Map<string,AccountTradeConfig>();
    for(const accountId of ordered)configs.set(accountId,await lockAccount(conn,userId,accountId));
    await ensureStock(conn,userId,input.stockId);
    const transferId=randomUUID(),sourceTradeId=randomUUID(),targetTradeId=randomUUID();
    const source= configs.get(input.sourceAccountId)!;
    const target= configs.get(input.targetAccountId)!;
    const zero={broker:"0.000000",tax:"0.000000",other:"0.000000"};
    const insertTransferTrade=async(publicId:string,accountId:string,account:AccountTradeConfig,kind:"transfer_out"|"transfer_in",basis:string)=>{
      await conn.execute(
       "INSERT INTO stock_trades (public_id,user_id,account_id,stock_id,idempotency_key,side,entry_kind,status,occurred_at,quantity_shares,lot_size_snapshot,unit_price,gross_amount,broker_fee_rate_snapshot,tax_rate_snapshot,other_fee_rate_snapshot,fee_rounding_snapshot,fee_source,broker_fee_amount,tax_amount,other_fee_amount,cash_delta,non_cash_basis_adjustment,cash_delta_override,cost_basis_sold,realized_pl,note,reason_category) VALUES (?,?,?,?,?,?,?,'posted',?,?,?,?,0,?,0,0,?,'actual',0,0,0,0,?,0,0,0,?, 'Transfer saham')",
       [publicId,userId,accountId,input.stockId,randomUUID(),kind==="transfer_out"?"sell":"buy",kind,occurredAt,input.quantityShares,account.lot_size,"0.000000",account.buy_fee_rate,account.fee_rounding_mode,basis,"Transfer "+transferId+": "+(input.note||"antar sekuritas")]);
    };
    await insertTransferTrade(sourceTradeId,input.sourceAccountId,source,"transfer_out","0.000000");
    await replayAndPersist(conn,userId,input.sourceAccountId,input.stockId);
    const [[basisRow]]=await conn.execute<Array<RowDataPacket&{cost_basis_sold:string}>>("SELECT CAST(cost_basis_sold AS CHAR) AS cost_basis_sold FROM stock_trades WHERE user_id=? AND public_id=?",[userId,sourceTradeId]);
    const costBasis=basisRow?.cost_basis_sold;
    if(!costBasis)throw new TradeValidationError("Biaya perolehan transfer tidak dapat dihitung.");
    await insertTransferTrade(targetTradeId,input.targetAccountId,target,"transfer_in",costBasis);
    await replayAndPersist(conn,userId,input.targetAccountId,input.stockId);
    await conn.execute("INSERT INTO stock_transfers (id,user_id,idempotency_key,stock_id,source_account_id,target_account_id,occurred_at,quantity_shares,cost_basis,source_trade_public_id,target_trade_public_id,transfer_fee,reference_number,note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      [transferId,userId,input.idempotencyKey,input.stockId,input.sourceAccountId,input.targetAccountId,occurredAt,input.quantityShares,costBasis,sourceTradeId,targetTradeId,input.transferFee,input.referenceNumber,input.note]);
    if(new Decimal(input.transferFee).greaterThan(0)){
      const fee=new Decimal(input.transferFee);
      await conn.execute("INSERT INTO cash_flow_events (public_id,user_id,account_id,idempotency_key,event_type,occurred_at,amount,cash_delta,external_flow_delta,note) VALUES (?,?,?,?,'correction',?,?,?,0,?)",
        [randomUUID(),userId,input.sourceAccountId,randomUUID(),occurredAt,fee.toFixed(6),fee.negated().toFixed(6),"Biaya transfer saham "+transferId]);
    }
    await conn.execute("INSERT INTO audit_events (user_id,actor_user_id,entity_type,entity_id,action,after_state) VALUES (?,?, 'stock_transfer', ?, 'created', ?)",
      [userId,userId,transferId,JSON.stringify({...input,occurredAt,costBasis,sourceTradeId,targetTradeId})]);
    await conn.commit();return{transferId,duplicate:false,costBasis};
  }catch(error){await conn.rollback();if((error as {code?:string}).code==="ER_DUP_ENTRY")throw new TradeConflictError("Transfer duplikat terdeteksi.");throw error;}finally{conn.release();}
}

export async function exerciseRights(userId: string, input: {
  idempotencyKey: string; issueId: string; accountId: string; quantity: string; occurredAt: string; note: string | null;
}): Promise<{ publicId: string; duplicate: boolean; sharesIssued: string; rightsBasisTransferred: string }> {
  for (const id of [input.idempotencyKey, input.issueId, input.accountId]) {
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id)) throw new TradeValidationError("Identitas aksi, akun, atau kunci transaksi tidak valid.");
  }
  if (!/^\d{1,20}$/.test(input.quantity) || BigInt(input.quantity) < 1n) throw new TradeValidationError("Jumlah HMETD harus bilangan bulat positif.");
  const occurredAt = normalizeOccurredAt(input.occurredAt);
  if (input.note && input.note.length > 1000) throw new TradeValidationError("Catatan maksimal 1000 karakter.");
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    const [duplicates] = await connection.execute<Array<RowDataPacket & { public_id: string }>>(
      "SELECT public_id FROM rights_events WHERE user_id=? AND idempotency_key=? LIMIT 1", [userId, input.idempotencyKey]);
    if (duplicates[0]) { await connection.rollback(); return { publicId: duplicates[0].public_id, duplicate: true, sharesIssued: input.quantity, rightsBasisTransferred: "0.000000" }; }
    const [issues] = await connection.execute<Array<RowDataPacket & { stock_id: string; subscription_price: string; subscription_deadline: string | null; status: string }>>(
      "SELECT stock_id, CAST(subscription_price AS CHAR) AS subscription_price, DATE_FORMAT(subscription_deadline,'%Y-%m-%d') AS subscription_deadline, status FROM rights_issues WHERE id=? AND user_id=? FOR UPDATE", [input.issueId, userId]);
    const issue = issues[0];
    if (!issue) throw new TradeValidationError("Aksi right issue tidak ditemukan.");
    if (["completed", "cancelled"].includes(issue.status)) throw new TradeConflictError("Aksi HMETD sudah selesai atau dibatalkan.");
    if (issue.subscription_deadline && new Date(`${issue.subscription_deadline}T23:59:59Z`) < new Date(occurredAt.replace(" ", "T") + "Z")) throw new TradeConflictError("Tanggal tebus melewati batas akhir pelaksanaan HMETD.");
    const account = await lockAccount(connection, userId, input.accountId);
    await ensureStock(connection, userId, issue.stock_id);
    const [previous] = await connection.execute<Array<RowDataPacket & { id: string; event_type: RightsLedgerEvent["eventType"]; occurred_at_iso: string; right_quantity: string; cash_delta: string; basis_delta: string; basis_cost_used: string }>>(
      `SELECT CAST(id AS CHAR) AS id, event_type, DATE_FORMAT(occurred_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS occurred_at_iso,
              CAST(right_quantity AS CHAR) AS right_quantity, CAST(cash_delta AS CHAR) AS cash_delta,
              CAST(basis_delta AS CHAR) AS basis_delta, CAST(basis_cost_used AS CHAR) AS basis_cost_used
         FROM rights_events WHERE user_id=? AND rights_issue_id=? AND account_id=? AND status='posted' ORDER BY occurred_at,id FOR UPDATE`,
      [userId, input.issueId, input.accountId]);
    const latestAt = previous.at(-1)?.occurred_at_iso;
    if (latestAt && new Date(occurredAt.replace(" ", "T") + "Z") < new Date(latestAt)) throw new TradeConflictError("Tanggal tebus harus sama atau sesudah event HMETD terakhir pada akun ini.");
    const rights = replayRightsLedger(previous.map((event) => ({ id: event.id, occurredAt: event.occurred_at_iso, eventType: event.event_type, rightQuantity: event.right_quantity, cashDelta: event.cash_delta, basisDelta: event.basis_delta, basisCostUsed: event.basis_cost_used })));
    const exercised = new Decimal(input.quantity);
    if (exercised.greaterThan(rights.quantity)) throw new TradeConflictError(`Saldo HMETD tersedia ${rights.quantity} hak; jumlah tebus melebihi saldo.`);
    const basisTransferred = rights.averageCost === "0.000000" ? new Decimal(0) : new Decimal(rights.averageCost).mul(exercised).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
    const rates = { brokerRate: account.buy_fee_rate, taxRate: "0", otherRate: account.other_fee_rate, roundingMode: account.fee_rounding_mode };
    const zeroFees = { broker: "0.000000", tax: "0.000000", other: "0.000000" };
    const calc = calculateTrade({ side: "buy", quantityShares: input.quantity, unitPrice: issue.subscription_price, rates, actualFees: zeroFees });
    const tradePublicId = randomUUID();
    const [insert] = await connection.execute<ResultSetHeader>(
      `INSERT INTO stock_trades (public_id,user_id,account_id,stock_id,idempotency_key,side,entry_kind,status,occurred_at,quantity_shares,lot_size_snapshot,
        unit_price,gross_amount,broker_fee_rate_snapshot,tax_rate_snapshot,other_fee_rate_snapshot,fee_rounding_snapshot,fee_source,
        broker_fee_amount,tax_amount,other_fee_amount,cash_delta,non_cash_basis_adjustment,cash_delta_override,cost_basis_sold,realized_pl,note,reason_category)
       VALUES (?,?,?,?,?,'buy','right_exercise','posted',?,?,?,?,?,?,?,?,?,'actual',?,?,?,?,?,NULL,0,0,?, 'Tebus HMETD')`,
      [tradePublicId,userId,input.accountId,issue.stock_id,input.idempotencyKey,occurredAt,input.quantity,account.lot_size,issue.subscription_price,
       calc.grossAmount,rates.brokerRate,rates.taxRate,rates.otherRate,rates.roundingMode,zeroFees.broker,zeroFees.tax,zeroFees.other,calc.cashDelta,basisTransferred.toFixed(6),input.note]);
    const eventPublicId = randomUUID();
    await connection.execute(
      `INSERT INTO rights_events (public_id,user_id,rights_issue_id,account_id,idempotency_key,event_type,occurred_at,right_quantity,cash_delta,basis_delta,basis_cost_used,realized_pl,linked_stock_trade_id,note)
       VALUES (?,?,?,?,?,'exercised',?,?,?,?,?,0,?,?)`,
      [eventPublicId,userId,input.issueId,input.accountId,input.idempotencyKey,occurredAt,exercised.negated().toFixed(8),calc.cashDelta,basisTransferred.negated().toFixed(6),basisTransferred.toFixed(6),insert.insertId,input.note || `Tebus ${input.quantity} HMETD; modal hak dialihkan ke saham baru.`]);
    await replayAndPersist(connection,userId,input.accountId,issue.stock_id);
    await connection.execute("INSERT INTO audit_events (user_id,actor_user_id,entity_type,entity_id,action,after_state) VALUES (?,?, 'rights_exercise', ?, 'created', ?)",
      [userId,userId,eventPublicId,JSON.stringify({ issueId:input.issueId,accountId:input.accountId,rights:input.quantity,sharesIssued:input.quantity,subscriptionPrice:issue.subscription_price,cashDelta:calc.cashDelta,rightsBasisTransferred:basisTransferred.toFixed(6),stockTradeId:tradePublicId })]);
    await connection.commit();
    return { publicId: eventPublicId, duplicate: false, sharesIssued: input.quantity, rightsBasisTransferred: basisTransferred.toFixed(6) };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}

export async function editTrade(userId: string, publicId: string, input: EditTradeInput): Promise<void> {
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(publicId)) throw new TradeValidationError("Nomor transaksi tidak valid.");
  validateTradeNumbers(input);
  const occurredAt = normalizeOccurredAt(input.occurredAt);
  if (input.note && input.note.length > 1000) throw new TradeValidationError("Catatan maksimal 1000 karakter.");
  if (input.reasonCategory && input.reasonCategory.length > 80) throw new TradeValidationError("Kategori alasan maksimal 80 karakter.");

  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    const [metadataRows] = await connection.execute<Array<RowDataPacket & { account_id: string; stock_id: string; entry_kind: string }>>(
      "SELECT account_id, stock_id, entry_kind FROM stock_trades WHERE user_id = ? AND public_id = ? LIMIT 1",
      [userId, publicId],
    );
    const metadata = metadataRows[0];
    if (!metadata) throw new TradeValidationError("Transaksi tidak ditemukan.");
    if (metadata.entry_kind !== "trade") throw new TradeConflictError("Posisi pembuka dan penebusan HMETD dari impor tidak dapat diedit sebagai transaksi biasa.");
    await lockAccount(connection, userId, metadata.account_id);
    const [rows] = await connection.execute<StoredTrade[]>(
      `SELECT CAST(id AS CHAR) AS id, public_id, side, entry_kind, status,
              DATE_FORMAT(occurred_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS occurred_at_iso,
              CAST(quantity_shares AS CHAR) AS quantity_shares, CAST(unit_price AS CHAR) AS unit_price,
              CAST(broker_fee_rate_snapshot AS CHAR) AS broker_fee_rate_snapshot,
              CAST(tax_rate_snapshot AS CHAR) AS tax_rate_snapshot,
              CAST(other_fee_rate_snapshot AS CHAR) AS other_fee_rate_snapshot,
              fee_rounding_snapshot, fee_source,
              CAST(broker_fee_amount AS CHAR) AS broker_fee_amount, CAST(tax_amount AS CHAR) AS tax_amount,
              CAST(other_fee_amount AS CHAR) AS other_fee_amount, CAST(gross_amount AS CHAR) AS gross_amount,
              CAST(cash_delta AS CHAR) AS cash_delta, CAST(non_cash_basis_adjustment AS CHAR) AS non_cash_basis_adjustment,
              CAST(cash_delta_override AS CHAR) AS cash_delta_override, CAST(cost_basis_sold AS CHAR) AS cost_basis_sold,
              CAST(realized_pl AS CHAR) AS realized_pl, note, reason_category, account_id, stock_id
         FROM stock_trades WHERE user_id = ? AND public_id = ? FOR UPDATE`,
      [userId, publicId],
    );
    const current = rows[0] as (StoredTrade & { account_id: string; stock_id: string }) | undefined;
    if (!current) throw new TradeValidationError("Transaksi tidak ditemukan.");
    if (current.status !== "posted") throw new TradeConflictError("Transaksi yang sudah dibatalkan tidak dapat diedit.");

    const oldState = {
      occurredAt: current.occurred_at_iso,
      quantityShares: String(current.quantity_shares),
      unitPrice: current.unit_price,
      note: current.note,
      reasonCategory: current.reason_category,
      brokerFeeAmount: current.broker_fee_amount,
      taxAmount: current.tax_amount,
      otherFeeAmount: current.other_fee_amount,
    };
    const rates = {
      brokerRate: current.broker_fee_rate_snapshot,
      taxRate: current.tax_rate_snapshot,
      otherRate: current.other_fee_rate_snapshot,
      roundingMode: current.fee_rounding_snapshot,
    };
    const actualFees = current.fee_source === "actual" ? input.actualFees ?? {
      broker: current.broker_fee_amount,
      tax: current.tax_amount,
      other: current.other_fee_amount,
    } : undefined;
    if (current.fee_source === "actual") validateActualFees(actualFees);
    const calculation = calculateTrade({ side: current.side, quantityShares: input.quantityShares, unitPrice: input.unitPrice, rates, actualFees });
    await connection.execute(
      `UPDATE stock_trades SET occurred_at = ?, quantity_shares = ?, unit_price = ?, gross_amount = ?,
          broker_fee_amount = ?, tax_amount = ?, other_fee_amount = ?, cash_delta = ?, note = ?, reason_category = ?
        WHERE user_id = ? AND public_id = ?`,
      [occurredAt, input.quantityShares, input.unitPrice, calculation.grossAmount, calculation.brokerFeeAmount,
        calculation.taxAmount, calculation.otherFeeAmount, calculation.cashDelta, input.note, input.reasonCategory, userId, publicId],
    );
    await replayAndPersist(connection, userId, current.account_id, current.stock_id);
    await connection.execute(
      `INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action, before_state, after_state, reason)
       VALUES (?, ?, 'stock_trade', ?, 'edited', ?, ?, 'User edited trade; downstream position recalculated')`,
      [userId, userId, publicId, JSON.stringify(oldState), JSON.stringify({ ...input, occurredAt })],
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function voidTrade(userId: string, publicId: string, reason: string): Promise<void> {
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(publicId)) throw new TradeValidationError("Nomor transaksi tidak valid.");
  if (!reason.trim() || reason.trim().length > 500) throw new TradeValidationError("Alasan pembatalan wajib diisi (maksimal 500 karakter).");
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    const [metadataRows] = await connection.execute<Array<RowDataPacket & { account_id: string; stock_id: string; entry_kind: string }>>(
      "SELECT account_id, stock_id, entry_kind FROM stock_trades WHERE user_id = ? AND public_id = ? LIMIT 1",
      [userId, publicId],
    );
    const metadata = metadataRows[0];
    if (!metadata) throw new TradeValidationError("Transaksi tidak ditemukan.");
    if (metadata.entry_kind !== "trade") throw new TradeConflictError("Posisi pembuka dan penebusan HMETD dari impor tidak dapat dibatalkan sebagai transaksi biasa.");
    await lockAccount(connection, userId, metadata.account_id);
    const [rows] = await connection.execute<Array<RowDataPacket & { account_id: string; stock_id: string; status: string; snapshot: string }>>(
      `SELECT account_id, stock_id, status,
              JSON_OBJECT('side', side, 'occurredAt', occurred_at, 'quantityShares', quantity_shares,
                          'unitPrice', unit_price, 'grossAmount', gross_amount, 'cashDelta', cash_delta,
                          'costBasisSold', cost_basis_sold, 'realizedPl', realized_pl) AS snapshot
         FROM stock_trades WHERE user_id = ? AND public_id = ? FOR UPDATE`,
      [userId, publicId],
    );
    const current = rows[0];
    if (!current) throw new TradeValidationError("Transaksi tidak ditemukan.");
    if (current.status !== "posted") throw new TradeConflictError("Transaksi sudah dibatalkan.");
    await connection.execute("UPDATE stock_trades SET status = 'voided' WHERE user_id = ? AND public_id = ?", [userId, publicId]);
    await replayAndPersist(connection, userId, current.account_id, current.stock_id);
    await connection.execute(
      `INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action, before_state, reason)
       VALUES (?, ?, 'stock_trade', ?, 'voided', ?, ?)`,
      [userId, userId, publicId, current.snapshot, reason.trim()],
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export { InsufficientPositionError };
