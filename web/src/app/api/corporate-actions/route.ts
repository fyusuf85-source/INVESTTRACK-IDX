import {randomUUID} from "node:crypto";
import Decimal from "decimal.js";
import type {ResultSetHeader,RowDataPacket} from "mysql2/promise";
import {NextRequest,NextResponse} from "next/server";
import {getSessionUser,isSameOriginRequest} from "@/lib/auth";
import {getDatabasePool} from "@/lib/db";
import {replayAndPersistForAction} from "@/lib/trade-service";
export const runtime="nodejs";
const uuid=/^[0-9a-f]{8}-[0-9a-f-]{27}$/i,positive=/^\d{1,14}(?:\.\d{1,8})?$/;
function validDate(v:unknown):string|null{if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return null;const d=new Date(v+"T00:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v?v:null;}
export async function GET(request:NextRequest){try{const user=await getSessionUser(request);if(!user)return NextResponse.json({error:"Sesi tidak ditemukan."},{status:401});const [actions]=await getDatabasePool().execute<Array<RowDataPacket&Record<string,unknown>>>("SELECT c.id,c.stock_id AS stockId,s.ticker,c.action_type AS actionType,DATE_FORMAT(c.effective_date,'%Y-%m-%d') AS effectiveDate,CAST(c.old_ratio AS CHAR) AS oldRatio,CAST(c.new_ratio AS CHAR) AS newRatio,CAST(c.cash_price AS CHAR) AS cashPrice,c.source_label AS sourceLabel,c.source_url AS sourceUrl,c.note,c.status FROM corporate_action_events c JOIN stocks s ON s.id=c.stock_id AND s.user_id=c.user_id WHERE c.user_id=? ORDER BY c.effective_date DESC,c.created_at DESC",[user.id]);const [stocks]=await getDatabasePool().execute<Array<RowDataPacket&Record<string,unknown>>>("SELECT id,ticker FROM stocks WHERE user_id=? ORDER BY ticker",[user.id]);return NextResponse.json({actions,stocks});}catch{return NextResponse.json({error:"Aksi korporasi belum dapat dimuat."},{status:503});}}
export async function POST(request:NextRequest){if(!isSameOriginRequest(request))return NextResponse.json({error:"Permintaan tidak valid."},{status:403});let user;try{user=await getSessionUser(request);}catch{return NextResponse.json({error:"Database belum tersedia."},{status:503});}if(!user)return NextResponse.json({error:"Sesi tidak ditemukan."},{status:401});let body:unknown;try{body=await request.json();}catch{return NextResponse.json({error:"Format data tidak valid."},{status:400});}if(!body||typeof body!=="object")return NextResponse.json({error:"Isi aksi korporasi."},{status:400});const x=body as Record<string,unknown>,stockId=typeof x.stockId==="string"?x.stockId:"",actionType=typeof x.actionType==="string"?x.actionType:"",effectiveDate=validDate(x.effectiveDate),oldRatio=typeof x.oldRatio==="string"?x.oldRatio:"",newRatio=typeof x.newRatio==="string"?x.newRatio:"",source=typeof x.sourceLabel==="string"?x.sourceLabel.trim():"",url=typeof x.sourceUrl==="string"?x.sourceUrl.trim():"",note=typeof x.note==="string"?x.note.trim():"",apply=x.applyToPositions===true,rounding=typeof x.rounding==="string"?x.rounding:"official";
const types=["split","reverse_split","bonus","stock_dividend","cash_dividend","code_change","merger","delisting","other"],affects=["split","reverse_split","bonus","stock_dividend"];
if(!uuid.test(stockId)||!types.includes(actionType)||!effectiveDate||source.length>255||url.length>2048||note.length>1000||!["official","down","nearest","up"].includes(rounding))return NextResponse.json({error:"Periksa saham, jenis aksi, tanggal, dan sumber."},{status:400});
if(affects.includes(actionType)&&(!positive.test(oldRatio)||!positive.test(newRatio)||Number(oldRatio)<=0||Number(newRatio)<=0))return NextResponse.json({error:"Rasio saham lama dan baru harus diisi dengan angka positif."},{status:400});
if(apply&&!affects.includes(actionType))return NextResponse.json({error:"Jenis aksi ini belum mendukung penerapan otomatis ke posisi."},{status:400});
if(apply&&effectiveDate>new Date().toISOString().slice(0,10))return NextResponse.json({error:"Aksi masa depan dapat didaftarkan sebagai draft, tetapi baru diterapkan pada atau setelah tanggal efektif."},{status:400});
const conn=await getDatabasePool().getConnection();
try{
 await conn.beginTransaction();
 const [stocks]=await conn.execute<RowDataPacket[]>("SELECT id FROM stocks WHERE id=? AND user_id=? FOR UPDATE",[stockId,user.id]);if(!stocks.length){await conn.rollback();return NextResponse.json({error:"Saham tidak ditemukan."},{status:404});}
 const id=randomUUID(),factor=actionType==="bonus"||actionType==="stock_dividend"?new Decimal(1).plus(new Decimal(newRatio||"1").div(oldRatio||"1")):new Decimal(newRatio||"1").div(oldRatio||"1");
 const status=apply?"applied":"recorded";
 await conn.execute("INSERT INTO corporate_action_events (id,user_id,stock_id,action_type,effective_date,old_ratio,new_ratio,cash_price,source_label,source_url,note,status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",[id,user.id,stockId,actionType,effectiveDate,oldRatio||null,newRatio||null,typeof x.cashPrice==="string"&&positive.test(x.cashPrice)?x.cashPrice:null,source||null,url||null,note||null,status]);
 let generated=0;
 if(apply){
  const effectiveUtc=new Date(effectiveDate+"T23:59:59+07:00").toISOString().replace("T"," ").replace("Z","");
  const [[latest]]=await conn.execute<Array<RowDataPacket&{latest:string|null}>>("SELECT DATE_FORMAT(MAX(occurred_at),'%Y-%m-%dT%H:%i:%s.%fZ') AS latest FROM stock_trades WHERE user_id=? AND stock_id=? AND status='posted'",[user.id,stockId]);
  if(latest?.latest&&new Date(latest.latest)>new Date(effectiveUtc+"Z")){await conn.rollback();return NextResponse.json({error:"Ada transaksi setelah tanggal efektif. Agar urutan HPP tetap benar, aksi ini belum diterapkan otomatis."},{status:409});}
  const [positions]=await conn.execute<Array<RowDataPacket&{account_id:string;shares:string}>>("SELECT account_id,CAST(quantity_shares AS CHAR) AS shares FROM stock_positions WHERE user_id=? AND stock_id=? ORDER BY account_id FOR UPDATE",[user.id,stockId]);
  const accountIds=positions.map(p=>p.account_id);if(accountIds.length)await conn.query("SELECT id FROM security_accounts WHERE user_id=? AND id IN (?) ORDER BY id FOR UPDATE",[user.id,accountIds]);
  for(const position of positions){
   const exact=new Decimal(position.shares).mul(factor);let adjusted:Decimal;
   if(rounding==="official"){if(!exact.isInteger()){await conn.rollback();return NextResponse.json({error:"Aksi menghasilkan lembar pecahan untuk salah satu akun. Gunakan ketentuan pembulatan resmi atau input aksi tanpa penerapan otomatis."},{status:409});}adjusted=exact;}
   else if(rounding==="down")adjusted=exact.floor();else if(rounding==="up")adjusted=exact.ceil();else adjusted=exact.toDecimalPlaces(0,Decimal.ROUND_HALF_UP);
   const delta=adjusted.minus(position.shares);if(delta.isZero())continue;
   const side=delta.isPositive()?"buy":"sell",quantity=delta.abs().toFixed(0),publicId=randomUUID();
   await conn.execute("INSERT INTO stock_trades (public_id,user_id,account_id,stock_id,idempotency_key,side,entry_kind,status,occurred_at,quantity_shares,lot_size_snapshot,unit_price,gross_amount,broker_fee_rate_snapshot,tax_rate_snapshot,other_fee_rate_snapshot,fee_rounding_snapshot,fee_source,broker_fee_amount,tax_amount,other_fee_amount,cash_delta,non_cash_basis_adjustment,cash_delta_override,cost_basis_sold,realized_pl,note,reason_category) VALUES (?,?,?,?,?,?,?,?,?,?,100,0,0,0,0,0,'half_up','actual',0,0,0,0,0,0,0,0,?,?)",
    [publicId,user.id,position.account_id,stockId,randomUUID(),side,"share_adjustment","posted",effectiveUtc,quantity,"corporate_action:"+id+" "+actionType+" "+oldRatio+":"+newRatio,"Aksi korporasi"]);
   generated++;
  }
  for(const accountId of accountIds)await replayAndPersistForAction(conn,user.id,accountId,stockId);
 }
 await conn.execute("INSERT INTO audit_events (user_id,actor_user_id,entity_type,entity_id,action,after_state) VALUES (?,?, 'corporate_action', ?, ?, ?)",[user.id,user.id,id,apply?"applied":"recorded",JSON.stringify({...x,status,factor:factor.toString(),generatedAdjustments:generated})]);
 await conn.commit();return NextResponse.json({actionId:id,status,generatedAdjustments:generated},{status:201});
}catch(e){await conn.rollback();return NextResponse.json({error:"Aksi korporasi belum dapat disimpan."},{status:503});}finally{conn.release();}}
