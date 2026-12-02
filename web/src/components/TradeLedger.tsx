"use client";

import Decimal from "decimal.js";
import { FormEvent, useCallback, useEffect, useState } from "react";

type Account = { id: string; securityName: string; accountLabel: string; currency: string };
type Stock = { id: string; ticker: string; issuerName: string | null };
type Position = { accountId: string; accountLabel: string; securityName: string; stockId: string; ticker: string; quantityShares: string; averageCostPerShare: string; totalCostBasis: string; marketPrice: string | null; marketValue: string | null; unrealizedPl: string | null; priceStatus: "fresh" | "stale" | null; priceSource: string | null; priceSourceLabel: string | null; priceObservedAt: string | null };
type Transaction = {
  publicId: string; side: "buy" | "sell"; entryKind: "trade" | "opening_position" | "right_exercise"; status: "posted" | "voided"; occurredAt: string;
  quantityShares: string; unitPrice: string; grossAmount: string; brokerFee: string; tax: string; totalFees: string;
  otherFee: string; realizedPl: string; feeSource: "estimated" | "actual"; note: string | null; reasonCategory: string | null;
  accountLabel: string; securityName: string; ticker: string;
};

function rupiah(value: string): string {
  const rounded = new Decimal(value).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0);
  return `Rp${new Intl.NumberFormat("id-ID").format(BigInt(rounded))}`;
}

function localDateTimeValue(value?: string): string {
  const date = value ? new Date(value) : new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

export function TradeLedger() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feeSource, setFeeSource] = useState<"estimated" | "actual">("estimated");
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const responses = await Promise.all([
        fetch("/api/accounts", { cache: "no-store" }),
        fetch("/api/stocks", { cache: "no-store" }),
        fetch("/api/positions", { cache: "no-store" }),
        fetch("/api/transactions?limit=30", { cache: "no-store" }),
      ]);
      if (responses.some((response) => !response.ok)) throw new Error("Data transaksi belum dapat dimuat.");
      const [a, s, p, t] = await Promise.all(responses.map((response) => response.json()));
      setAccounts(a.accounts);
      setStocks(s.stocks);
      setPositions(p.positions);
      setTransactions(t.transactions);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Data transaksi belum dapat dimuat.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError("");
    setMessage("");
    const payload: Record<string, unknown> = {
      accountId: data.get("accountId"), stockId: data.get("stockId"), side: data.get("side"),
      occurredAt: new Date(String(data.get("occurredAt"))).toISOString(),
      quantityShares: data.get("quantityShares"), unitPrice: data.get("unitPrice"), feeSource,
      note: data.get("note"), reasonCategory: data.get("reasonCategory"),
    };
    if (feeSource === "actual") {
      payload.actualFees = { broker: data.get("actualBrokerFee"), tax: data.get("actualTax"), other: data.get("actualOtherFee") };
    }

    try {
      const response = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify(payload),
      });
      const result = (await response.json()) as { error?: string; duplicate?: boolean };
      if (!response.ok) throw new Error(result.error ?? "Transaksi belum dapat disimpan.");
      form.reset();
      setFeeSource("estimated");
      setMessage(result.duplicate ? "Transaksi ini sudah tercatat." : "Transaksi tersimpan dan posisi dihitung ulang.");
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Transaksi belum dapat disimpan.");
    } finally {
      setBusy(false);
    }
  }

  async function voidTransaction(transaction: Transaction) {
    const reason = window.prompt(`Alasan membatalkan ${transaction.ticker} ${transaction.side.toUpperCase()}?`);
    if (!reason?.trim()) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/transactions/${transaction.publicId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "voided", reason }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Transaksi belum dapat dibatalkan.");
      setMessage("Transaksi dibatalkan dan posisi dihitung ulang.");
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Transaksi belum dapat dibatalkan.");
    } finally {
      setBusy(false);
    }
  }

  async function editTransaction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/transactions/${editing.publicId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          occurredAt: new Date(String(data.get("occurredAt"))).toISOString(),
          quantityShares: data.get("quantityShares"),
          unitPrice: data.get("unitPrice"),
          note: data.get("note"),
          reasonCategory: data.get("reasonCategory"),
          ...(editing.feeSource === "actual" ? { actualFees: { broker: data.get("brokerFee"), tax: data.get("tax"), other: data.get("otherFee") } } : {}),
        }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Perubahan belum dapat disimpan.");
      setEditing(null);
      setMessage("Transaksi diperbarui; transaksi setelahnya dihitung ulang.");
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Perubahan belum dapat disimpan.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="trade-section" aria-labelledby="trade-heading">
      <div className="section-heading"><div><p className="eyebrow">TRANSAKSI</p><h2 id="trade-heading">Beli dan jual saham</h2><p className="intro">HPP dan laba/rugi dihitung terpisah untuk setiap akun sekuritas.</p></div></div>
      {(message || error) && <p className={error ? "notice error-notice" : "notice"} role={error ? "alert" : "status"}>{error || message}</p>}

      {accounts.filter((account) => account.currency === "IDR").length === 0 || stocks.length === 0 ? (
        <p className="empty-state">Tambahkan sekuritas, akun IDR, dan kode saham terlebih dahulu untuk mulai mencatat transaksi.</p>
      ) : (
        <form className="trade-form" onSubmit={create}>
          <label>Akun sekuritas<select name="accountId" required defaultValue=""><option value="" disabled>Pilih akun</option>{accounts.filter((account) => account.currency === "IDR").map((account) => <option key={account.id} value={account.id}>{account.securityName} · {account.accountLabel}</option>)}</select></label>
          <label>Saham<select name="stockId" required defaultValue=""><option value="" disabled>Pilih saham</option>{stocks.map((stock) => <option key={stock.id} value={stock.id}>{stock.ticker}{stock.issuerName ? ` · ${stock.issuerName}` : ""}</option>)}</select></label>
          <label>Aksi<select name="side" defaultValue="buy"><option value="buy">Beli</option><option value="sell">Jual</option></select></label>
          <label>Tanggal dan waktu<input name="occurredAt" type="datetime-local" defaultValue={localDateTimeValue()} required /></label>
          <label>Jumlah lembar<input name="quantityShares" type="number" min="1" step="1" placeholder="Contoh: 100" required /></label>
          <label>Harga per lembar (Rp)<input name="unitPrice" type="number" min="0.000001" step="0.000001" placeholder="Contoh: 1250" required /></label>
          <label>Fee transaksi<select value={feeSource} onChange={(event) => setFeeSource(event.target.value as "estimated" | "actual")}><option value="estimated">Estimasi dari tarif akun</option><option value="actual">Masukkan fee aktual</option></select></label>
          {feeSource === "actual" && <div className="fee-entry"><label>Fee broker aktual (Rp)<input name="actualBrokerFee" type="number" min="0" step="0.01" placeholder="Masukkan nilai" required /></label><label>Pajak aktual (Rp)<input name="actualTax" type="number" min="0" step="0.01" placeholder="Masukkan nilai" required /></label><label>Biaya lain aktual (Rp)<input name="actualOtherFee" type="number" min="0" step="0.01" placeholder="Masukkan nilai" required /></label></div>}
          <label>Kategori alasan<select name="reasonCategory" defaultValue=""><option value="">Belum dipilih</option><option>Fundamental</option><option>Teknikal</option><option>Momentum</option><option>Volume</option><option>Breakout</option><option>Rebound</option><option>Dividen</option><option>Right issue</option><option>Spekulasi</option><option>FOMO</option><option>Ambil untung</option><option>Cut loss</option><option>Lainnya</option></select></label>
          <label className="wide-field">Catatan<input name="note" maxLength={1000} placeholder="Alasan atau keterangan transaksi" /></label>
          <button className="primary-button wide-field" disabled={busy}>{busy ? "Menyimpan…" : "Simpan transaksi"}</button>
          {feeSource === "estimated" && <p className="field-hint wide-field">Fee memakai tarif dan pembulatan akun; transaksi menyimpan snapshot tarif yang digunakan.</p>}
        </form>
      )}

      {editing && <form className="edit-trade-form" onSubmit={editTransaction}>
        <div className="edit-heading"><h3>Ubah {editing.ticker} {editing.side === "buy" ? "BELI" : "JUAL"}</h3><button type="button" className="text-button" onClick={() => setEditing(null)}>Tutup</button></div>
        <label>Tanggal dan waktu<input name="occurredAt" type="datetime-local" defaultValue={localDateTimeValue(editing.occurredAt)} required /></label>
        <label>Jumlah lembar<input name="quantityShares" type="number" min="1" step="1" defaultValue={editing.quantityShares} required /></label>
        <label>Harga per lembar (Rp)<input name="unitPrice" type="number" min="0.000001" step="0.000001" defaultValue={editing.unitPrice} required /></label>
        {editing.feeSource === "actual" && <div className="fee-entry"><label>Fee broker aktual<input name="brokerFee" type="number" min="0" step="0.01" defaultValue={editing.brokerFee} required /></label><label>Pajak aktual<input name="tax" type="number" min="0" step="0.01" defaultValue={editing.tax} required /></label><label>Biaya lain aktual<input name="otherFee" type="number" min="0" step="0.01" defaultValue={editing.otherFee} required /></label></div>}
        <label>Kategori alasan<input name="reasonCategory" maxLength={80} defaultValue={editing.reasonCategory ?? ""} /></label>
        <label className="wide-field">Catatan<input name="note" maxLength={1000} defaultValue={editing.note ?? ""} /></label>
        <button className="primary-button wide-field" disabled={busy}>{busy ? "Menghitung ulang…" : "Simpan perubahan"}</button>
      </form>}

      <div className="ledger-columns">
        <div className="ledger-panel"><h3>Posisi per akun</h3>{loading ? <p className="muted">Memuat…</p> : positions.length === 0 ? <p className="empty-state">Belum ada posisi saham.</p> : <div className="table-scroll"><table><thead><tr><th>Saham</th><th>Akun</th><th>Lembar</th><th>Harga rata-rata</th><th>Modal</th><th>Harga / waktu</th><th>Nilai pasar</th><th>U/L</th></tr></thead><tbody>{positions.map((position) => <tr key={`${position.accountId}-${position.stockId}`}><td><strong>{position.ticker}</strong></td><td>{position.securityName} · {position.accountLabel}</td><td>{new Intl.NumberFormat("id-ID").format(BigInt(position.quantityShares))}</td><td>{rupiah(position.averageCostPerShare)}</td><td>{rupiah(position.totalCostBasis)}</td><td>{position.marketPrice ? <><strong>{rupiah(position.marketPrice)}</strong><small className="price-stamp">{position.priceStatus === "stale" ? "Tertunda" : "Manual / tercatat"} · {position.priceSourceLabel || "sumber tak disebutkan"} · {position.priceObservedAt ? new Date(position.priceObservedAt).toLocaleString("id-ID") : ""}</small></> : "Belum ada harga"}</td><td>{position.marketValue ? rupiah(position.marketValue) : "—"}</td><td className={position.unrealizedPl?.startsWith("-") ? "loss" : "gain"}>{position.unrealizedPl ? rupiah(position.unrealizedPl) : "—"}</td></tr>)}</tbody></table></div>}</div>
        <div className="ledger-panel"><h3>Transaksi terbaru</h3>{loading ? <p className="muted">Memuat…</p> : transactions.length === 0 ? <p className="empty-state">Belum ada transaksi.</p> : <div className="transaction-list">{transactions.map((transaction) => { const specialLabel = transaction.entryKind === "opening_position" ? "POSISI AWAL" : transaction.entryKind === "right_exercise" ? "TEBUS HMETD" : transaction.side === "buy" ? "BELI" : "JUAL"; return <article className="transaction-row" key={transaction.publicId}><div className="transaction-main"><div><strong>{transaction.ticker}</strong><span className={`side-tag ${transaction.side}`}>{specialLabel}</span>{transaction.status === "voided" && <span className="void-tag">DIBATALKAN</span>}</div><span>{transaction.securityName} · {transaction.accountLabel} · {new Date(transaction.occurredAt).toLocaleString("id-ID")}</span><span>{new Intl.NumberFormat("id-ID").format(BigInt(transaction.quantityShares))} lembar{transaction.entryKind === "opening_position" ? " · tanpa arus kas" : ` × ${rupiah(transaction.unitPrice)}`}</span><span>Fee {rupiah(transaction.totalFees)} · {transaction.entryKind === "trade" ? transaction.feeSource === "estimated" ? "estimasi" : "aktual" : "nonkas / sesuai sumber"}</span></div><div className="transaction-result"><strong className={transaction.realizedPl.startsWith("-") ? "loss" : "gain"}>{transaction.side === "sell" && transaction.status === "posted" ? rupiah(transaction.realizedPl) : transaction.status === "voided" ? "—" : "Terbuka"}</strong>{transaction.entryKind === "trade" && transaction.status === "posted" && <><button className="text-button" disabled={busy} onClick={() => setEditing(transaction)}>Ubah</button><button className="text-button" disabled={busy} onClick={() => void voidTransaction(transaction)}>Batalkan</button></>}</div></article>; })}</div>}</div>
      </div>
    </section>
  );
}
