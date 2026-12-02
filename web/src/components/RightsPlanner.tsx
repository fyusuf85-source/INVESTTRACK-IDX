"use client";

import { useMemo, useState } from "react";
import { calculateRightsScenarios } from "@/domain/rights";

const initial = {
  oldShares: "10000", oldCostBasis: "5000000", entitlementShares: "5000", rightCostBasis: "0",
  subscriptionPrice: "500", cumPrice: "700", rightMarketPrice: "150", exSharePrice: "650",
  sellFeeRate: "0.25", sellFeeFixed: "0", exerciseFraction: "50", sellFraction: "50", oldSharesToSell: "0",
};
const labels: Record<string, string> = {
  oldShares: "Saham lama (lembar)", oldCostBasis: "Total HPP saham lama (Rp)", entitlementShares: "Hak HMETD (lembar)",
  rightCostBasis: "Total modal hak (Rp)", subscriptionPrice: "Harga tebus per saham (Rp)", cumPrice: "Harga cum (Rp)",
  rightMarketPrice: "Harga HMETD (Rp)", exSharePrice: "Harga saham ex (Rp)", sellFeeRate: "Fee jual HMETD (%)",
  sellFeeFixed: "Biaya tetap penjualan (Rp)", exerciseFraction: "Porsi hak ditebus (%)", sellFraction: "Porsi hak dijual (%)",
  oldSharesToSell: "Saham lama yang dijual (lembar)",
};
const percentFields = new Set(["sellFeeRate", "exerciseFraction", "sellFraction"]);
const percentToDecimal = (value: string) => (Number(value) / 100).toString();
const money = (value: string) => `Rp${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(Number(value))}`;

export function RightsPlanner() {
  const [values, setValues] = useState(initial);
  const result = useMemo(() => {
    try {
      const input = { ...values, sellFeeRate: percentToDecimal(values.sellFeeRate), exerciseFraction: percentToDecimal(values.exerciseFraction), sellFraction: percentToDecimal(values.sellFraction) };
      return calculateRightsScenarios(input);
    } catch {
      return null;
    }
  }, [values]);

  return <section className="rights-section" aria-labelledby="rights-title">
    <div className="section-heading"><p className="eyebrow">MODUL HMETD</p><h2 id="rights-title">Bandingkan strategi right issue</h2><p className="intro">Simulasi ini tidak mengubah transaksi atau saldo. Isi angka dari prospektus dan posisi akun untuk membandingkan enam pilihan.</p></div>
    <form className="rights-form" onSubmit={(event) => event.preventDefault()}>
      {Object.entries(values).map(([key, value]) => <label key={key}>{labels[key]}{percentFields.has(key) && <span className="field-hint">Persentase</span>}<input type="number" min="0" step="any" value={value} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} /></label>)}
    </form>
    {result ? <div className="table-scroll rights-results"><table><thead><tr><th>Strategi</th><th>Hak dijual</th><th>Hak ditebus</th><th>Hak hangus</th><th>Saham akhir</th><th>Tambahan dana</th><th>Hasil HMETD neto</th><th>Laba/rugi jual hak</th><th>Rugi hak hangus</th><th>HPP akhir</th><th>HPP/lembar</th><th>Potensi P/L saham</th></tr></thead><tbody>{result.map((row) => <tr key={row.name}><td>{row.name}</td><td>{Number(row.rightsSold).toLocaleString("id-ID")}</td><td>{Number(row.rightsExercised).toLocaleString("id-ID")}</td><td>{Number(row.rightsExpired).toLocaleString("id-ID")}</td><td>{Number(row.finalShares).toLocaleString("id-ID")}</td><td>{money(row.netAdditionalFunding)}</td><td>{money(row.saleProceedsNet)}</td><td className={Number(row.rightsRealizedPL) >= 0 ? "gain" : "loss"}>{money(row.rightsRealizedPL)}</td><td className="loss">{money(row.expiredRightCost)}</td><td>{money(row.finalCostBasis)}</td><td>{money(row.averageCost)}</td><td className={Number(row.estimatedUnrealizedPL) >= 0 ? "gain" : "loss"}>{money(row.estimatedUnrealizedPL)}</td></tr>)}</tbody></table></div> : <p className="notice error-notice">Periksa angka simulasi. Porsi tebus dan jual tidak boleh melebihi 100%, dan jumlah saham jual tidak boleh melebihi posisi.</p>}
    <p className="workspace-footnote">Harga pasar yang dimasukkan adalah asumsi manual. Hasil simulasi bukan perintah transaksi; strategi “jual seluruh HMETD” mengasumsikan hak dapat dijual pada harga yang diisi.</p>
  </section>;
}
