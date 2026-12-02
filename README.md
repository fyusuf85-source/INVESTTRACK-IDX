# InvestTrack IDX

Personal investment and trading management for IDX portfolios.

## Current status

The local application is running with MySQL 8.4. It includes account/security setup, authenticated stock and cash ledgers, Average Cost positions, manual prices, reconciliations, HMETD calculations and event ledger, dividends, corporate actions, stock transfers, watchlist, trading plans, position sizing, trade reviews, dashboard snapshots, Modified Dietz between complete snapshots, and filtered CSV reports. The supplied workbook's actual trade, cash, dividend, HMETD, and ENRG reverse-split records have been imported; source assumptions and remaining limits are in [`docs/SRS-architecture.md`](docs/SRS-architecture.md).

Prices are entered manually; no market-data provider or IHSG benchmark feed is configured. Reports export CSV; XLSX/PDF, general-purpose workbook preview/import UI, backup automation, calendar/notifications, and tax estimates still need a trusted data source or further implementation. HMETD 1:1 ratio/450 entitlement and ENRG opening basis are marked as workbook-based inferences.

## Stack

- Next.js App Router and TypeScript for the web application.
- MySQL 8.4 LTS with InnoDB as the relational source of truth.
- Server-side validation and a centralized financial calculation layer.
- Decimal arithmetic for rupiah, fees, prices, quantities, and ratios.

Node.js/npm and web dependencies are installed. MySQL Server 8.4 is installed and running. TypeScript check and production build pass; `/api/health` reports MySQL connected.

## Jalankan di Windows

MySQL Server 8.4 dan Node.js harus sudah terpasang. Dari PowerShell di folder proyek, jalankan `.\scripts\start-local.ps1`. Masukkan kata sandi `root` MySQL ketika diminta; input tidak ditampilkan. Skrip membuat database dan pengguna aplikasi terbatas, menerapkan migrasi yang belum diterapkan, menghasilkan rahasia lokal, lalu menjalankan aplikasi di `http://localhost:3000`.

Token pendaftaran pemilik disimpan di `web/.env.local` sebagai `SETUP_TOKEN`. Masukkan token tersebut ketika membuat akun pertama. Setelah pemilik dibuat, hapus nilai `SETUP_TOKEN` dari `web/.env.local`.

Skrip ini menulis log server di `.local/web-dev.log` dan `.local/web-dev-error.log`. Endpoint `http://localhost:3000/api/health` menunjukkan status koneksi MySQL.

## Development checks

From `web/`, run `npm run typecheck` and `npm run build`.

## Workbook reference

The supplied workbook is `Jurnal_Saham_IDX (1).xlsx`. The original file is kept unchanged. Import must use preview and validation; rows marked `CONTOH` are examples and must not be imported as real records.


