-- MySQL 8.4 LTS, InnoDB. Apply after 0004_rights_issues.sql.
-- Imported opening positions and right exercise carry basis without inventing cash purchases.

ALTER TABLE stock_trades
    ADD COLUMN entry_kind VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'trade' AFTER side,
    ADD COLUMN non_cash_basis_adjustment DECIMAL(30, 6) NOT NULL DEFAULT 0 AFTER cash_delta,
    ADD COLUMN cash_delta_override DECIMAL(30, 6) NULL AFTER non_cash_basis_adjustment;

ALTER TABLE stock_trades
    DROP CHECK stock_trades_prices_nonnegative,
    ADD CONSTRAINT stock_trades_entry_kind CHECK (entry_kind IN ('trade', 'opening_position', 'right_exercise')),
    ADD CONSTRAINT stock_trades_prices_nonnegative CHECK (
        (entry_kind = 'opening_position' AND side = 'buy' AND unit_price = 0 AND gross_amount = 0) OR
        (entry_kind <> 'opening_position' AND unit_price > 0 AND gross_amount > 0)
    ),
    ADD CONSTRAINT stock_trades_non_cash_basis_nonnegative CHECK (non_cash_basis_adjustment >= 0),
    ADD CONSTRAINT stock_trades_special_entry_shape CHECK (
        (entry_kind = 'trade' AND non_cash_basis_adjustment = 0 AND cash_delta_override IS NULL) OR
        (entry_kind = 'opening_position' AND non_cash_basis_adjustment >= 0 AND cash_delta_override = 0) OR
        (entry_kind = 'right_exercise' AND side = 'buy' AND non_cash_basis_adjustment >= 0 AND cash_delta_override IS NULL)
    );

CREATE TABLE workbook_import_batches (
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    source_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    source_filename VARCHAR(255) NOT NULL,
    summary JSON NOT NULL,
    imported_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    CONSTRAINT workbook_import_user_fk FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE RESTRICT,
    CONSTRAINT workbook_import_hash_unique UNIQUE (user_id, source_sha256),
    INDEX workbook_import_date_idx (user_id, imported_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
