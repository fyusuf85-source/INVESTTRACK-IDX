# InvestTrack IDX — Price Staleness Configuration

## Age Thresholds
- **Fresh**: ≤ 7 days old — no warning
- **Warning**: > 7 days old — UI shows yellow notice: *"Perhatian: Sebagian harga posisi terbuka sudah kedaluwarsa (>7 hari) atau belum diperbarui."*
- **Stale**: > 30 days old — UI will eventually show red notice (future enhancement)

## Configuration
The threshold of 7 days is defined in `web/src/components/Dashboard.tsx`:
```tsx
{s.priceAges && s.priceAges.some((x:any) => x.ageDays == null || x.ageDays > 7) && ...}
```

The sync interval for automated price updates is configured in:
- `scripts/auto-sync-prices.ps1` — `$DaysStale = 2` (auto-sync if older than 2 days)
- Windows Scheduled Task: runs daily at 07:00 UTC+7

## Manual Sync
Run manually via:
```powershell
# From project root
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\auto-sync-prices.ps1
# Or directly:
npx tsx web/scripts/sync-market-prices.mts
```

## Automated Sync
A Windows Scheduled Task named `InvestTrackIDXAutoSync` is registered to run daily at 07:00, calling `scripts\auto-sync-prices.ps1` which invokes the MTS script against the local MySQL database.
