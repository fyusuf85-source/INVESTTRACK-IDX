-- MySQL 8.4 LTS, InnoDB. Track HMETD cost basis and realized results.
ALTER TABLE rights_events
    ADD COLUMN basis_delta DECIMAL(30, 6) NOT NULL DEFAULT 0 AFTER cash_delta,
    ADD COLUMN basis_cost_used DECIMAL(30, 6) NOT NULL DEFAULT 0 AFTER basis_delta,
    ADD COLUMN realized_pl DECIMAL(30, 6) NOT NULL DEFAULT 0 AFTER basis_cost_used,
    ADD CONSTRAINT rights_event_basis_values CHECK (basis_cost_used >= 0);

-- Reconstruct basis for imported workbook rights events. Existing cash entries already include these cash effects.
UPDATE rights_events e
JOIN rights_issues i ON i.id = e.rights_issue_id AND i.user_id = e.user_id
SET e.realized_pl = e.cash_delta
WHERE e.event_type = 'sold' AND e.note LIKE '%Transaksi RI baris 3%';

UPDATE rights_events e
JOIN rights_issues i ON i.id = e.rights_issue_id AND i.user_id = e.user_id
SET e.basis_delta = ABS(e.cash_delta)
WHERE e.event_type = 'purchased' AND e.note LIKE '%Transaksi RI baris 4%';

UPDATE rights_events e
JOIN rights_issues i ON i.id = e.rights_issue_id AND i.user_id = e.user_id
SET e.basis_delta = -1177273.469000, e.basis_cost_used = 1177273.469000
WHERE e.event_type = 'exercised' AND e.note LIKE '%Transaksi RI baris 5%';
