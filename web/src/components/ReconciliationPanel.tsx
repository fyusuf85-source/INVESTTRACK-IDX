"use client";

import Decimal from "decimal.js";
import { FormEvent, useCallback, useEffect, useState } from "react";

type Account = { id: string; securityName: string; accountLabel: string };
type Stock = { id: string; ticker: string };
type Position = { stockId: string; ticker: string; quantityShares: string };
type StockCount = { stockId: string; ticker: string; systemShares: string; actualShares: string };
type Reconciliation = { id: string; securityName: string; accountLabel: string; asOf: string; systemCash: string; actualCash: string; cashVariance: string; status: string; stockDifferences: number };

function rupiah(value: string): string {
  const rounded = new Decimal(value).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0);
  return `Rp${new Intl.NumberFormat("id-ID").format(BigInt(rounded))}`;
}

export function ReconciliationPanel() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [history, setHistory] = useState<Reconciliation[]>([]);
  const [selectedAccount, setSelectedAccount] = useState("");
  const [stockCounts, setStockCounts] = useState<StockCount[]>([]);
  const [extraStock, setExtraStock] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const responses = await Promise.all([
        fetch("/api/accounts", { cache: "no-store" }),
        fetch("/api/stocks", { cache: "no-store" }),
        fetch("/api/reconciliations", { cache: "no-store" }),
      ]);
      if (responses.some((response) => !response.ok)) throw new Error("Data rekonsiliasi belum dapat dimuat.");
      const [a, s, r] = await Promise.all(responses.map((response) => response.json()));
      setAccounts(a.accounts);
      setStocks(s.stocks);
      setHistory(r.reconciliations);
      if (!selectedAccount && a.accounts[0]) setSelectedAccount(a.accounts[0].id);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Data rekonsiliasi belum dapat dimuat.");
    } finally { setLoading(false); }
  }, [selectedAccount]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!selectedAccount) { setStockCounts([]); return; }
    let active = true;
    fetch(`/api/positions?accountId=${encodeURIComponent(selectedAccount)}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Posisi akun belum dapat dimuat.");
        return response.json();
      })
      .then((result: { positions: Position[] }) => {
        if (active) setStockCounts(result.positions.map((position) => ({
          stockId: position.stockId, ticker: position.ticker,
          systemShares: position.quantityShares, actualShares: position.quantityShares,
        })));
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Posisi akun belum dapat dimuat."));
    return () => { active = false; };
  }, [selectedAccount]);

  function updateActual(stockId: string, actualShares: string) {
    setStockCounts((rows) => rows.map((row) => row.stockId === stockId ? { ...row, actualShares } : row));
  }

  function addStock() {
    const stock = stocks.find((item) => item.id === extraStock);
    if (!stock || stockCounts.some((row) => row.stockId === stock.id)) return;
    setStockCounts((rows) => [...rows, { stockId: stock.id, ticker: stock.ticker, systemShares: "0", actualShares: "0" }]);
    setExtraStock("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/reconciliations", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: selectedAccount, actualCash: data.get("actualCash"), note: data.get("note"), stocks: stockCounts.map(({ stockId, actualShares }) => ({ stockId, actualShares })) }),
      });
      const result = (await response.json()) as { error?: string; cashVariance?: string; status?: string };
      if (!response.ok) throw new Error(result.error ?? "Rekonsiliasi belum dapat disimpan.");
      setMessage(result.status === "resolved" ? "Rekonsiliasi cocok dengan posisi sistem." : `Rekonsiliasi tersimpan. Selisih kas ${rupiah(result.cashVariance ?? "0")}; periksa daftar selisih.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Rekonsiliasi belum dapat disimpan.");
    } finally { setBusy(false); }
  }

  return (
    <section className="reconciliation-section" aria-labelledby="reconciliation-heading">
      <div className="section-heading"><p className="eyebrow">REKONSILIASI</p><h2 id="reconciliation-heading">Cocokkan dengan aplikasi sekuritas</h2><p className="intro">Rekonsiliasi menyimpan snapshot saat ini; selisih tidak mengubah transaksi secara otomatis.</p></div>
      {(message || error) && <p className={error ? "notice error-notice" : "notice"} role={error ? "alert" : "status"}>{error || message}</p>}
      <div className="reconciliation-grid">
        <form className="master-card reconciliation-form" onSubmit={submit}>
          <label>Akun<select value={selectedAccount} onChange={(event) => setSelectedAccount(event.target.value)} required><option value="" disabled>Pilih akun</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.securityName} · {account.accountLabel}</option>)}</select></label>
          <label>Saldo kas aktual (Rp)<input name="actualCash" type="number" min="0" step="0.01" placeholder="Baca dari RDN" required /></label>
          {stockCounts.length > 0 && <div className="reconciliation-stock-list"><strong>Jumlah saham per akun</strong>{stockCounts.map((row) => <label key={row.stockId}><span>{row.ticker}<small>Sistem: {new Intl.NumberFormat("id-ID").format(BigInt(row.systemShares))} lembar</small></span><input aria-label={`Jumlah aktual ${row.ticker}`} type="number" min="0" step="1" value={row.actualShares} onChange={(event) => updateActual(row.stockId, event.target.value)} required /></label>)}</div>}
          <div className="add-stock-row"><select value={extraStock} onChange={(event) => setExtraStock(event.target.value)}><option value="">Tambah kode untuk cek kepemilikan</option>{stocks.filter((stock) => !stockCounts.some((row) => row.stockId === stock.id)).map((stock) => <option key={stock.id} value={stock.id}>{stock.ticker}</option>)}</select><button type="button" className="secondary-button" disabled={!extraStock} onClick={addStock}>Tambah</button></div>
          <label>Catatan<input name="note" maxLength={1000} placeholder="Opsional" /></label>
          <button className="primary-button" disabled={busy || !selectedAccount}>{busy ? "Menyimpan…" : "Simpan rekonsiliasi"}</button>
        </form>
        <div className="ledger-panel"><h3>Riwayat terbaru</h3>{loading ? <p className="muted">Memuat…</p> : history.length === 0 ? <p className="empty-state">Belum ada rekonsiliasi.</p> : <div className="transaction-list">{history.map((item) => <article className="transaction-row" key={item.id}><div className="transaction-main"><strong>{item.securityName} · {item.accountLabel}</strong><span>{new Date(item.asOf).toLocaleString("id-ID")}</span><span>Kas sistem {rupiah(item.systemCash)} · aktual {rupiah(item.actualCash)}</span><span>{item.stockDifferences} kode saham dengan selisih</span></div><div className="transaction-result"><strong className={item.status === "resolved" ? "gain" : "loss"}>{item.status === "resolved" ? "Cocok" : `Kas ${rupiah(item.cashVariance)}`}</strong></div></article>)}</div>}</div>
      </div>
    </section>
  );
}
