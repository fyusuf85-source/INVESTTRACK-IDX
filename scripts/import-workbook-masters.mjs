import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const require = createRequire(join(root, 'web', 'package.json'));
const mysql = require('mysql2/promise');
const envText = await readFile(join(root, 'web', '.env.local'), 'utf8');
const databaseUrl = envText.split(/\r?\n/).find((line) => line.startsWith('DATABASE_URL='))?.slice('DATABASE_URL='.length).trim();
if (!databaseUrl) throw new Error('DATABASE_URL tidak ditemukan di web/.env.local');
const dataset = JSON.parse(await readFile(join(root, '.local', 'workbook-masters.json'), 'utf8'));
const pool = mysql.createPool({ uri: databaseUrl, connectionLimit: 2, timezone: 'Z' });
const connection = await pool.getConnection();
try {
  await connection.beginTransaction();
  const [[instance]] = await connection.query("SELECT owner_user_id FROM app_instance WHERE id=1 FOR UPDATE");
  const userId = instance?.owner_user_id;
  if (!userId) throw new Error('Akun pemilik belum dibuat.');
  const securityIds = new Map();
  let addedSecurities = 0, addedAccounts = 0, addedSectors = 0, addedStocks = 0;
  for (const [name, brokerName] of [['Stockbit', 'Stockbit Sekuritas Digital'], ['KB Valbury', 'KB Valbury Sekuritas']]) {
    const [found] = await connection.execute('SELECT id FROM securities WHERE user_id=? AND name=? LIMIT 1', [userId, name]);
    let id = found[0]?.id;
    if (!id) {
      id = randomUUID();
      await connection.execute('INSERT INTO securities (id,user_id,name,broker_name) VALUES (?,?,?,?)', [id,userId,name,brokerName]);
      await connection.execute("INSERT INTO audit_events (user_id,actor_user_id,entity_type,entity_id,action,after_state) VALUES (?,?,'security',?,'created',?)", [userId,userId,id,JSON.stringify({name,brokerName,source:'Workbook Jurnal_Saham_IDX'})]);
      addedSecurities++;
    } else {
      const [current] = await connection.execute('SELECT broker_name FROM securities WHERE user_id=? AND id=? LIMIT 1', [userId,id]);
      if (!current[0]?.broker_name) {
        await connection.execute('UPDATE securities SET broker_name=? WHERE user_id=? AND id=?', [brokerName,userId,id]);
        await connection.execute("INSERT INTO audit_events (user_id,actor_user_id,entity_type,entity_id,action,after_state) VALUES (?,?,'security',?,'updated',?)", [userId,userId,id,JSON.stringify({name,brokerName,source:'Official broker name'})]);
      }
    }
    securityIds.set(name, id);
    const [accounts] = await connection.execute('SELECT id FROM security_accounts WHERE user_id=? AND security_id=? AND account_label=? LIMIT 1', [userId,id,'Akun online (Workbook)']);
    if (!accounts[0]) {
      const accountId = randomUUID();
      await connection.execute(`INSERT INTO security_accounts (id,user_id,security_id,account_label,currency,lot_size,buy_fee_rate,sell_fee_rate,sell_tax_rate,other_fee_rate,fee_rounding_mode)
        VALUES (?,?,?,'Akun online (Workbook)','IDR',100,0.0015,0.0015,0.001,0,'half_up')`, [accountId,userId,id]);
      await connection.execute("INSERT INTO audit_events (user_id,actor_user_id,entity_type,entity_id,action,after_state) VALUES (?,?,'security_account',?,'created',?)", [userId,userId,accountId,JSON.stringify({securityId:id,accountLabel:'Akun online (Workbook)',currency:'IDR',lotSize:100,buyFeeRate:'0.0015',sellFeeRate:'0.0015',sellTaxRate:'0.001',otherFeeRate:'0',feeRoundingMode:'half_up',source:'Workbook + broker official published rate'})]);
      addedAccounts++;
    }
  }
  const sectorIds = new Map();
  for (const name of dataset.sectors) {
    const [found] = await connection.execute('SELECT id FROM sectors WHERE user_id=? AND name=? LIMIT 1', [userId,name]);
    let id = found[0]?.id;
    if (!id) {
      id = randomUUID();
      await connection.execute('INSERT INTO sectors (id,user_id,name) VALUES (?,?,?)', [id,userId,name]);
      await connection.execute("INSERT INTO audit_events (user_id,actor_user_id,entity_type,entity_id,action,after_state) VALUES (?,?,'sector',?,'created',?)", [userId,userId,id,JSON.stringify({name,source:'Workbook Portofolio'})]);
      addedSectors++;
    }
    sectorIds.set(name,id);
  }
  for (const stock of dataset.stocks) {
    const [found] = await connection.execute('SELECT id FROM stocks WHERE user_id=? AND ticker=? LIMIT 1', [userId,stock.ticker]);
    if (found[0]) continue;
    const id = randomUUID();
    await connection.execute('INSERT INTO stocks (id,user_id,sector_id,ticker,currency,listing_status) VALUES (?,?,?,? ,\'IDR\',\'unknown\')', [id,userId,stock.sector ? sectorIds.get(stock.sector) : null,stock.ticker]);
    await connection.execute("INSERT INTO audit_events (user_id,actor_user_id,entity_type,entity_id,action,after_state) VALUES (?,?,'stock',?,'created',?)", [userId,userId,id,JSON.stringify({ticker:stock.ticker,sector:stock.sector,source:'Workbook Transaksi/Portofolio'})]);
    addedStocks++;
  }
  await connection.commit();
  console.log(JSON.stringify({status:'ok',addedSecurities,addedAccounts,addedSectors,addedStocks,tickerCount:dataset.stocks.length,accounts:['Stockbit','KB Valbury'].map(name=>`${name}: online 0.15% buy + 0.15% broker sell + 0.10% sell tax`)}));
} catch (error) {
  await connection.rollback();
  throw error;
} finally {
  connection.release();
  await pool.end();
}
