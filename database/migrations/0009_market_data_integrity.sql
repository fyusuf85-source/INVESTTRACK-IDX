-- MySQL 8.4 LTS, InnoDB. Apply after 0008_transfer_and_corporate_ledger.sql.
-- Data-integrity remediation: the legacy sync script wrote hardcoded prices labelled
-- as Yahoo Finance provider data. Those rows are not market observations and must not
-- be used for valuation. Snapshots taken while those rows were the newest price points
-- are equally unreliable, so they are removed as well. All other snapshots are kept.

DELETE ps
  FROM portfolio_snapshots ps
  JOIN (
        SELECT MIN(observed_at) AS first_at, MAX(observed_at) AS last_at
          FROM stock_price_points
         WHERE source_type = 'provider'
           AND source_label = 'Yahoo Finance sync script'
       ) fake_window
    ON ps.snapshot_at BETWEEN fake_window.first_at AND DATE_ADD(fake_window.last_at, INTERVAL 10 MINUTE)
 WHERE ps.source = 'system'
   AND ps.account_id IS NULL;

DELETE FROM stock_price_points
 WHERE source_type = 'provider'
   AND source_label = 'Yahoo Finance sync script';
