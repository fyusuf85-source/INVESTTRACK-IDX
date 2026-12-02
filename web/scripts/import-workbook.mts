import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Decimal from "decimal.js";
import type { RowDataPacket } from "mysql2/promise";
import { calculateTrade, replayTrades, type FeeAmounts, type FeeRates, type TradeEvent } from "@/domain/trades";
import { getDatabasePool } from "@/lib/db";

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const root = dirname(webRoot);
for (const line of (await readFile(join(webRoot, ".env.local"), "utf8")).split(/\r?\n/)) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
}
const sourcePath = join(root, "Jurnal_Saham_IDX (1).xlsx");
const dataPath = join(root, ".local", "workbook-import-data.json");
const workbook = JSON.parse(await readFile(dataPath, "utf8")) as WorkbookData;
const sourceHash = createHash("sha256").update(await readFile(sourcePath)).digest("hex");
const applying = process.argv.includes("--apply");
const D = (value: string | number) => new Decimal(String(value));
const fixed = (value: Decimal) => value.toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed(6);
const localToUtc = (value: string) => new Date(`${value.replace(" ", "T")}+07:00`).toISOString().replace("T", " ").replace(/(\.\d{3})Z$/, (_match, milliseconds: string) => `${milliseconds}000`);
const safeKey = (key: string) => {
  const bytes = createHash("sha256").update(`${sourceHash}:${key}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
};

interface WorkbookData {
  source: string;
  trades: Array<{ sourceRow:number; occurredAtJakarta:string; security:string; ticker:string; side:"buy"|"sell"; lots:number; quantityShares:number; unitPrice:string; grossAmount:string; totalFee:string; netAmount:string; note:string|null; reasonCategory:string|null; sourceHppOnSale:string|number|null }>;
  cashFlows: Array<{ sourceRow:number; dateJakarta:string; security:string; type:string; amount:string; note:string|null }>;
  dividends: Array<{ sourceRow:number; dateJakarta:string; security:string; ticker:string; netAmount:string; note:string|null }>;
  rightsEvents: Array<{ sourceRow:number; dateJakarta:string; security:string; ticker:string; type:string; quantity:string; price:string|null; cashOut:string; cashInNet:string; sharesIssued:string; newShareBasis:string; realizedPl:string }>;
  corporateActions: Array<{ sourceRow:number; effectiveDate:string; ticker:string; type:string; oldRatio:string; newRatio:string; shareFactor:string; note:string|null }>;
}

type Prepared = {
  key:string; accountName:string; ticker:string; occurredAt:string; order:number; sourceRow:number|null;
  kind:"trade"|"opening_position"|"right_exercise"; side:"buy"|"sell"; quantity:string; unitPrice:string;
  feeSource:"actual"; rates:FeeRates; fees:FeeAmounts; basisAdjustment:string; cashOverride:string|null;
  note:string; reason:string|null; gross:string; cashDelta:string; id?:string;
};

const ratesFor = (side:"buy"|"sell"):FeeRates => ({brokerRate:"0.0015",taxRate:side === "sell" ? "0.001" : "0",otherRate:"0",roundingMode:"half_up"});
const prepared:Prepared[]=[];
const action = workbook.corporateActions.find((item) => item.ticker === "ENRG");
if (!action || action.shareFactor !== "0.5") throw new Error("Aksi korporasi ENRG yang dipakai untuk normalisasi tidak sesuai workbook.");

for (const row of workbook.trades) {
  const occurredAt = localToUtc(row.occurredAtJakarta);
  const normalize = row.ticker === action.ticker && row.occurredAtJakarta < action.effectiveDate;
  const factor = normalize ? D(action.shareFactor) : new Decimal(1);
  const quantity = D(row.quantityShares).mul(factor);
  if (!quantity.isInteger()) throw new Error(`Jumlah lembar tidak bulat setelah split: baris Transaksi ${row.sourceRow}.`);
  const unitPrice = D(row.unitPrice).div(factor);
  const gross = D(row.grossAmount);
  if (!quantity.mul(unitPrice).eq(gross)) throw new Error(`Bruto tidak cocok setelah normalisasi: baris Transaksi ${row.sourceRow}.`);
  const totalFee = D(row.totalFee);
  const tax = row.side === "sell" ? gross.mul("0.001") : new Decimal(0);
  const broker = totalFee.minus(tax);
  if (broker.isNegative() || !broker.plus(tax).eq(totalFee)) throw new Error(`Komponen fee tidak cocok: baris Transaksi ${row.sourceRow}.`);
  const calc = calculateTrade({side:row.side,quantityShares:quantity.toFixed(0),unitPrice:fixed(unitPrice),rates:ratesFor(row.side),actualFees:{broker:fixed(broker),tax:fixed(tax),other:"0.000000"}});
  if (!D(calc.grossAmount).eq(gross) || !D(calc.totalFeeAmount).eq(totalFee)) throw new Error(`Perhitungan bruto/fee tidak cocok: baris Transaksi ${row.sourceRow}.`);
  const note = [row.note?.trim(),`Impor ${workbook.source}, sheet Transaksi baris ${row.sourceRow}.`,normalize?`ENRG disetarakan dengan split 2:1; sumber ${row.lots} lot / ${row.quantityShares} lembar @ Rp${row.unitPrice}.`:null].filter(Boolean).join(" ");
  prepared.push({key:`trade:${row.sourceRow}`,accountName:row.security,ticker:row.ticker,occurredAt,order:row.sourceRow*10,sourceRow:row.sourceRow,kind:"trade",side:row.side,quantity:quantity.toFixed(0),unitPrice:fixed(unitPrice),feeSource:"actual",rates:ratesFor(row.side),fees:{broker:fixed(broker),tax:fixed(tax),other:"0.000000"},basisAdjustment:"0.000000",cashOverride:null,note,reason:row.reasonCategory?.trim()||null,gross:calc.grossAmount,cashDelta:calc.cashDelta});
}

const addOpening = (key:string,ticker:string,quantity:number,basis:string,referenceRow:number) => {
  const source = workbook.trades.find((row)=>row.sourceRow===referenceRow);
  if (!source) throw new Error(`Baris acuan ${referenceRow} tidak ditemukan.`);
  prepared.push({key,accountName:"KB Valbury",ticker,occurredAt:localToUtc(source.occurredAtJakarta),order:referenceRow*10-1,sourceRow:null,kind:"opening_position",side:"buy",quantity:String(quantity),unitPrice:"0.000000",feeSource:"actual",rates:ratesFor("buy"),fees:{broker:"0.000000",tax:"0.000000",other:"0.000000"},basisAdjustment:basis,cashOverride:"0.000000",note:`Posisi pembuka impor dari workbook; HPP ${basis} berasal dari rekonsiliasi sumber. Bukan pembelian tunai.`,reason:"Posisi awal impor",gross:"0.000000",cashDelta:"0.000000"});
};
addOpening("opening:JPFA:2026-07-20", "JPFA", 200, "0.000000", 210);
addOpening("opening:ENRG:2026-10-29", "ENRG", 450, "493578.688000", 261);

const exercise = workbook.rightsEvents.find((row)=>row.type === "Tebus" && row.ticker === "ENRG");
if (!exercise) throw new Error("Baris tebus HMETD ENRG tidak ditemukan.");
const exerciseQty = D(exercise.sharesIssued).toFixed(0);
const exerciseGross = D(exercise.quantity).mul(D(exercise.price ?? "0"));
const exerciseBasis = D(exercise.newShareBasis);
const basisAdjustment = exerciseBasis.minus(exerciseGross);
if (basisAdjustment.isNegative()) throw new Error("Modal hak tertebus lebih kecil dari pembayaran pelaksanaan; periksa workbook.");
const exerciseFees={broker:"0.000000",tax:"0.000000",other:"0.000000"};
const exerciseRate=ratesFor("buy");
const exerciseCalc=calculateTrade({side:"buy",quantityShares:exerciseQty,unitPrice:fixed(D(exercise.price ?? "0")),rates:exerciseRate,actualFees:exerciseFees});
prepared.push({key:`rights-exercise:${exercise.sourceRow}`,accountName:exercise.security,ticker:exercise.ticker,occurredAt:localToUtc(exercise.dateJakarta),order:exercise.sourceRow*10+4,sourceRow:exercise.sourceRow,kind:"right_exercise",side:"buy",quantity:exerciseQty,unitPrice:fixed(D(exercise.price ?? "0")),feeSource:"actual",rates:exerciseRate,fees:exerciseFees,basisAdjustment:fixed(basisAdjustment),cashOverride:null,note:`Tebus ${exercise.quantity} HMETD dari workbook Transaksi RI baris ${exercise.sourceRow}; biaya tebus Rp${fixed(exerciseGross)} dan modal hak dialihkan Rp${fixed(basisAdjustment)}.`,reason:"Tebus HMETD ENRG",gross:exerciseCalc.grossAmount,cashDelta:exerciseCalc.cashDelta});

prepared.sort((a,b)=>a.occurredAt.localeCompare(b.occurredAt)||a.order-b.order);
prepared.forEach((row,index)=>row.id=String(index+1));
const groups = new Map<string, Prepared[]>();
for (const row of prepared) {
  const key=`${row.accountName}\u0000${row.ticker}`;
  if (!groups.has(key)) groups.set(key,[]);
  groups.get(key)!.push(row);
}
let positionCount=0, workbookEnrgSaleHpp="";
for (const events of groups.values()) {
  const replay = replayTrades(events.map((event):TradeEvent=>({id:event.id!,side:event.side,status:"posted",occurredAt:event.occurredAt,quantityShares:event.quantity,unitPrice:event.unitPrice,rates:event.rates,actualFees:event.fees,entryKind:event.kind,nonCashBasisAdjustment:event.basisAdjustment,cashDeltaOverride:event.cashOverride})));
  positionCount += replay.position.quantityShares === "0" ? 0 : 1;
  for (let i=0;i<events.length;i++) if(events[i].sourceRow===261){
    workbookEnrgSaleHpp=replay.trades[i].costBasisSold;
    if(!D(workbookEnrgSaleHpp).eq("4058313.657")) throw new Error(`HPP ENRG row 261 hasil impor ${workbookEnrgSaleHpp} tidak sama dengan workbook Rp4.058.313,657.`);
  }
}
if(!workbookEnrgSaleHpp) throw new Error("Validasi HPP penjualan ENRG baris 261 gagal.");

const mapCashType=(type:string):{eventType:string;sign:1|-1;external:boolean}=>{
  if(type==="Modal awal")return{eventType:"starting_cash",sign:1,external:true};
  if(type==="Setoran / Top up")return{eventType:"deposit",sign:1,external:true};
  if(type==="Penarikan")return{eventType:"withdrawal",sign:-1,external:true};
  if(type==="Biaya lain")return{eventType:"admin_fee",sign:-1,external:false};
  throw new Error(`Jenis arus dana tidak dikenali: ${type}`);
};
const cashRows:Array<{key:string;accountName:string;occurredAt:string;eventType:string;amount:string;cashDelta:string;externalDelta:string;note:string}> = [];
for(const row of workbook.cashFlows){
  const map=mapCashType(row.type),amount=D(row.amount);
  cashRows.push({key:`cash:${row.sourceRow}`,accountName:row.security,occurredAt:localToUtc(row.dateJakarta),eventType:map.eventType,amount:fixed(amount),cashDelta:fixed(amount.mul(map.sign)),externalDelta:fixed(map.external?amount.mul(map.sign):new Decimal(0)),note:[row.note?.trim(),`Impor ${workbook.source}, sheet Arus Dana baris ${row.sourceRow}.`].filter(Boolean).join(" ")});
}
for(const row of workbook.dividends){
  const amount=D(row.netAmount);
  cashRows.push({key:`dividend:${row.sourceRow}`,accountName:row.security,occurredAt:localToUtc(row.dateJakarta),eventType:"other_income",amount:fixed(amount),cashDelta:fixed(amount),externalDelta:"0.000000",note:[`Dividen ${row.ticker}`,row.note?.trim(),`Impor ${workbook.source}, sheet Dividen baris ${row.sourceRow}.`].filter(Boolean).join(" · ")});
}
for(const row of workbook.rightsEvents){
  if(row.type!=="Beli HMETD"&&row.type!=="Jual HMETD")continue;
  const delta=row.type==="Beli HMETD"?D(row.cashOut).negated():D(row.cashInNet);
  if(delta.isZero())continue;
  cashRows.push({key:`rights-cash:${row.sourceRow}`,accountName:row.security,occurredAt:localToUtc(row.dateJakarta),eventType:"correction",amount:fixed(delta.abs()),cashDelta:fixed(delta),externalDelta:"0.000000",note:`${row.type} ENRG ${row.quantity} hak @ Rp${row.price}; impor ${workbook.source}, sheet Transaksi RI baris ${row.sourceRow}.`});
}

const db = getDatabasePool();
const connection = await db.getConnection();
try {
  const [[owner]] = await connection.query<Array<RowDataPacket & {owner_user_id:string|null}>>("SELECT owner_user_id FROM app_instance WHERE id=1");
  if(!owner?.owner_user_id)throw new Error("Owner aplikasi belum ditemukan.");
  const userId=owner.owner_user_id;
  const migrationName="0005_import_opening_positions";
  const [[migration]]=await connection.execute<Array<RowDataPacket & {n:number}>>("SELECT COUNT(*) AS n FROM schema_migrations WHERE version=?",[migrationName]);
  if(migration?.n){
    const [[existingBatch]]=await connection.execute<Array<RowDataPacket & {id:string}>>("SELECT id FROM workbook_import_batches WHERE user_id=? AND source_sha256=?",[userId,sourceHash]);
    if(existingBatch)throw new Error("Workbook ini sudah pernah diimpor; tidak ada duplikasi yang dibuat.");
  }
  const [[counts]]=await connection.query<Array<RowDataPacket & {trades:number;cashFlows:number}>>("SELECT (SELECT COUNT(*) FROM stock_trades WHERE user_id=?) AS trades, (SELECT COUNT(*) FROM cash_flow_events WHERE user_id=?) AS cashFlows",[userId,userId]);
  if(Number(counts.trades)>0||Number(counts.cashFlows)>0)throw new Error("Database sudah berisi transaksi/arus kas; impor penuh dihentikan agar data tidak bercampur atau terduplikasi.");
  const [accounts]=await connection.execute<Array<RowDataPacket & {id:string;security_name:string;account_label:string;buy_fee_rate:string;sell_fee_rate:string;sell_tax_rate:string;other_fee_rate:string;fee_rounding_mode:string}>>(
    `SELECT a.id,s.name AS security_name,a.account_label,CAST(a.buy_fee_rate AS CHAR) AS buy_fee_rate,CAST(a.sell_fee_rate AS CHAR) AS sell_fee_rate,CAST(a.sell_tax_rate AS CHAR) AS sell_tax_rate,CAST(a.other_fee_rate AS CHAR) AS other_fee_rate,a.fee_rounding_mode
     FROM security_accounts a JOIN securities s ON s.user_id=a.user_id AND s.id=a.security_id WHERE a.user_id=? AND a.account_label='Akun online (Workbook)'`,[userId]);
  const accountMap=new Map(accounts.map(a=>[a.security_name,a]));
  const [stocks]=await connection.execute<Array<RowDataPacket & {id:string;ticker:string}>>("SELECT id,ticker FROM stocks WHERE user_id=?",[userId]);
  const stockMap=new Map(stocks.map(s=>[s.ticker,s.id]));
  for(const row of [...prepared.map(x=>x.accountName),...cashRows.map(x=>x.accountName)])if(!accountMap.has(row))throw new Error(`Akun workbook belum ada: ${row}`);
  for(const row of prepared)if(!stockMap.has(row.ticker))throw new Error(`Saham workbook belum ada: ${row.ticker}`);
  if(!migration?.n&&!applying){
    console.log(JSON.stringify({status:"preview_ready",requiresMigration:migrationName,trades:workbook.trades.length,openingPositions:2,rightExercise:1,cashFlows:workbook.cashFlows.length,dividends:workbook.dividends.length,rightsCashAdjustments:2,positions:positionCount,ENRGHppForWorkbookSale:workbookEnrgSaleHpp,assumptions:{JPFA:"200 lembar, HPP Rp0 dari workbook",ENRG:"450 lembar, HPP Rp493.578,688 hasil rekonstruksi workbook"},message:"Jalankan dengan --apply untuk menerapkan migrasi dan mengimpor data."}));
    process.exitCode=0;
  } else {
    if(!migration?.n){
      const migrationSql=await readFile(join(root,"database","migrations",`${migrationName}.sql`),"utf8");
      const statements=migrationSql.replace(/^\s*--.*(?:\r?\n|$)/gm,"").split(";").map(s=>s.trim()).filter(Boolean);
      for(const statement of statements)await connection.query(statement);
      await connection.execute("INSERT INTO schema_migrations (version) VALUES (?)",[migrationName]);
    }
    const [[batchExists]]=await connection.execute<Array<RowDataPacket & {id:string}>>("SELECT id FROM workbook_import_batches WHERE user_id=? AND source_sha256=?",[userId,sourceHash]);
    if(batchExists)throw new Error("Workbook ini sudah pernah diimpor.");
    await connection.beginTransaction();
    try{
      await connection.execute("SELECT id FROM app_users WHERE id=? FOR UPDATE",[userId]);
      const batchId=randomUUID();
      for(const event of prepared){
        const account=accountMap.get(event.accountName)!;
        const stockId=stockMap.get(event.ticker)!;
        const publicId=randomUUID();
        await connection.execute(`INSERT INTO stock_trades (
          public_id,user_id,account_id,stock_id,idempotency_key,side,entry_kind,status,occurred_at,quantity_shares,lot_size_snapshot,unit_price,gross_amount,
          broker_fee_rate_snapshot,tax_rate_snapshot,other_fee_rate_snapshot,fee_rounding_snapshot,fee_source,broker_fee_amount,tax_amount,other_fee_amount,
          cash_delta,non_cash_basis_adjustment,cash_delta_override,cost_basis_sold,realized_pl,note,reason_category
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[
          publicId,userId,account.id,stockId,safeKey(event.key),event.side,event.kind,"posted",event.occurredAt,event.quantity,100,event.unitPrice,event.gross,
          event.rates.brokerRate,event.rates.taxRate,event.rates.otherRate,event.rates.roundingMode,event.feeSource,event.fees.broker,event.fees.tax,event.fees.other,
          event.cashDelta,event.basisAdjustment,event.cashOverride,"0.000000","0.000000",event.note,event.reason
        ]);
        await connection.execute(`INSERT INTO audit_events (user_id,actor_user_id,entity_type,entity_id,action,after_state,reason)
          VALUES (?,?, 'stock_trade', ?, 'imported', ?, 'Workbook import; source row and any inferred opening basis are recorded')`,[userId,userId,publicId,JSON.stringify({source:workbook.source,sheet:event.kind==="right_exercise"?"Transaksi RI":"Transaksi",sourceRow:event.sourceRow,entryKind:event.kind,quantity:event.quantity,unitPrice:event.unitPrice,nonCashBasisAdjustment:event.basisAdjustment,note:event.note})]);
      }
      for(const row of cashRows){
        const account=accountMap.get(row.accountName)!;
        const publicId=randomUUID();
        await connection.execute(`INSERT INTO cash_flow_events (public_id,user_id,account_id,idempotency_key,event_type,occurred_at,amount,cash_delta,external_flow_delta,note)
          VALUES (?,?,?,?,?,?,?,?,?,?)`,[publicId,userId,account.id,safeKey(row.key),row.eventType,row.occurredAt,row.amount,row.cashDelta,row.externalDelta,row.note]);
        await connection.execute(`INSERT INTO audit_events (user_id,actor_user_id,entity_type,entity_id,action,after_state,reason)
          VALUES (?,?, 'cash_flow', ?, 'imported', ?, 'Workbook import; source sheet and row are recorded')`,[userId,userId,publicId,JSON.stringify({source:workbook.source,sourceKey:row.key,eventType:row.eventType,amount:row.amount,cashDelta:row.cashDelta,note:row.note})]);
      }
      for(const row of workbook.rightsEvents){
        const referenceId=`${sourceHash.slice(0,32)}-RI-${row.sourceRow}`;
        await connection.execute(`INSERT INTO audit_events (user_id,actor_user_id,entity_type,entity_id,action,after_state,reason)
          VALUES (?,?, 'workbook_import_reference', ?, 'recorded', ?, 'Raw HMETD event retained; cash effects imported as cash corrections and exercise as basis-linked stock entry')`,[userId,userId,referenceId,JSON.stringify(row)]);
      }
      for(const row of workbook.corporateActions){
        const referenceId=`${sourceHash.slice(0,32)}-CA-${row.sourceRow}`;
        await connection.execute(`INSERT INTO audit_events (user_id,actor_user_id,entity_type,entity_id,action,after_state,reason)
          VALUES (?,?, 'workbook_import_reference', ?, 'recorded', ?, 'Corporate action applied by normalizing the historical share quantities/prices in imported trade snapshots')`,[userId,userId,referenceId,JSON.stringify(row)]);
      }
      const summary={source:workbook.source,sourceHash,trades:workbook.trades.length,openingPositions:2,rightExercise:1,cashFlows:workbook.cashFlows.length,dividends:workbook.dividends.length,rightsCashAdjustments:2,positions:positionCount,ENRGHppForWorkbookSale:workbookEnrgSaleHpp,assumptions:{JPFA:{shares:200,totalHpp:"0.000000",source:"Workbook sale HPP row 210"},ENRG:{shares:450,totalHpp:"493578.688000",source:"Inferred from workbook row 261 HPP and reconstructed pre-sale basis"}}};
      await connection.execute("INSERT INTO workbook_import_batches (id,user_id,source_sha256,source_filename,summary) VALUES (?,?,?,?,?)",[batchId,userId,sourceHash,workbook.source,JSON.stringify(summary)]);
      for(const group of groups.values()){
        const first=group[0],account=accountMap.get(first.accountName)!,stockId=stockMap.get(first.ticker)!;
        const [rows]=await connection.execute<Array<RowDataPacket & {id:string;public_id:string;side:"buy"|"sell";entry_kind:"trade"|"opening_position"|"right_exercise";status:"posted"|"voided";occurred_at_iso:string;quantity_shares:string;unit_price:string;broker_fee_rate_snapshot:string;tax_rate_snapshot:string;other_fee_rate_snapshot:string;fee_rounding_snapshot:"half_up"|"up"|"down";fee_source:"actual"|"estimated";broker_fee_amount:string;tax_amount:string;other_fee_amount:string;non_cash_basis_adjustment:string;cash_delta_override:string|null}>>(`
          SELECT CAST(id AS CHAR) AS id,public_id,side,entry_kind,status,DATE_FORMAT(occurred_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS occurred_at_iso,CAST(quantity_shares AS CHAR) AS quantity_shares,CAST(unit_price AS CHAR) AS unit_price,
            CAST(broker_fee_rate_snapshot AS CHAR) AS broker_fee_rate_snapshot,CAST(tax_rate_snapshot AS CHAR) AS tax_rate_snapshot,CAST(other_fee_rate_snapshot AS CHAR) AS other_fee_rate_snapshot,fee_rounding_snapshot,fee_source,
            CAST(broker_fee_amount AS CHAR) AS broker_fee_amount,CAST(tax_amount AS CHAR) AS tax_amount,CAST(other_fee_amount AS CHAR) AS other_fee_amount,CAST(non_cash_basis_adjustment AS CHAR) AS non_cash_basis_adjustment,CAST(cash_delta_override AS CHAR) AS cash_delta_override
          FROM stock_trades WHERE user_id=? AND account_id=? AND stock_id=? ORDER BY occurred_at,id FOR UPDATE`,[userId,account.id,stockId]);
        const replay=replayTrades(rows.map(row=>({id:row.id,side:row.side,status:row.status,occurredAt:row.occurred_at_iso,quantityShares:row.quantity_shares,unitPrice:row.unit_price,rates:{brokerRate:row.broker_fee_rate_snapshot,taxRate:row.tax_rate_snapshot,otherRate:row.other_fee_rate_snapshot,roundingMode:row.fee_rounding_snapshot},actualFees:row.fee_source==="actual"?{broker:row.broker_fee_amount,tax:row.tax_amount,other:row.other_fee_amount}:undefined,entryKind:row.entry_kind,nonCashBasisAdjustment:row.non_cash_basis_adjustment,cashDeltaOverride:row.cash_delta_override})));
        for(const result of replay.trades){
          await connection.execute(`UPDATE stock_trades SET gross_amount=?,broker_fee_amount=?,tax_amount=?,other_fee_amount=?,cash_delta=?,cost_basis_sold=?,realized_pl=? WHERE user_id=? AND public_id=?`,[result.grossAmount,result.brokerFeeAmount,result.taxAmount,result.otherFeeAmount,result.status==="posted"?result.cashDelta:"0.000000",result.costBasisSold,result.realizedPl,userId,result.id]);
        }
        if(replay.position.quantityShares==="0")continue;
        await connection.execute(`INSERT INTO stock_positions (user_id,account_id,stock_id,quantity_shares,total_cost_basis,average_cost_per_share,last_rebuilt_at) VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(6))
          ON DUPLICATE KEY UPDATE quantity_shares=VALUES(quantity_shares),total_cost_basis=VALUES(total_cost_basis),average_cost_per_share=VALUES(average_cost_per_share),last_rebuilt_at=UTC_TIMESTAMP(6)`,[userId,account.id,stockId,replay.position.quantityShares,replay.position.totalCostBasis,replay.position.averageCostPerShare]);
      }
      await connection.commit();
      console.log(JSON.stringify({status:"imported",...summary}));
    }catch(error){await connection.rollback();throw error;}
  }
}finally{connection.release();await db.end();}
