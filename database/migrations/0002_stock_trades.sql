-- MySQL 8.4 LTS, InnoDB. Apply after 0001_foundation.sql.

CREATE TABLE stock_trades (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    account_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    stock_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    idempotency_key CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    side VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    status VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'posted',
    occurred_at DATETIME(6) NOT NULL,
    quantity_shares BIGINT UNSIGNED NOT NULL,
    lot_size_snapshot INT UNSIGNED NOT NULL,
    unit_price DECIMAL(20, 6) NOT NULL,
    gross_amount DECIMAL(30, 6) NOT NULL,
    broker_fee_rate_snapshot DECIMAL(12, 8) NOT NULL,
    tax_rate_snapshot DECIMAL(12, 8) NOT NULL,
    other_fee_rate_snapshot DECIMAL(12, 8) NOT NULL,
    fee_rounding_snapshot VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    fee_source VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    broker_fee_amount DECIMAL(30, 6) NOT NULL DEFAULT 0,
    tax_amount DECIMAL(30, 6) NOT NULL DEFAULT 0,
    other_fee_amount DECIMAL(30, 6) NOT NULL DEFAULT 0,
    cash_delta DECIMAL(30, 6) NOT NULL,
    cost_basis_sold DECIMAL(38, 18) NOT NULL DEFAULT 0,
    realized_pl DECIMAL(38, 18) NOT NULL DEFAULT 0,
    note VARCHAR(1000) NULL,
    reason_category VARCHAR(80) NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    CONSTRAINT stock_trades_user_account_fk FOREIGN KEY (user_id, account_id)
        REFERENCES security_accounts(user_id, id) ON DELETE RESTRICT,
    CONSTRAINT stock_trades_user_stock_fk FOREIGN KEY (user_id, stock_id)
        REFERENCES stocks(user_id, id) ON DELETE RESTRICT,
    CONSTRAINT stock_trades_side CHECK (side IN ('buy', 'sell')),
    CONSTRAINT stock_trades_status CHECK (status IN ('posted', 'voided')),
    CONSTRAINT stock_trades_fee_source CHECK (fee_source IN ('estimated', 'actual')),
    CONSTRAINT stock_trades_fee_rounding CHECK (fee_rounding_snapshot IN ('half_up', 'up', 'down')),
    CONSTRAINT stock_trades_quantity_positive CHECK (quantity_shares > 0 AND lot_size_snapshot > 0),
    CONSTRAINT stock_trades_prices_nonnegative CHECK (unit_price > 0 AND gross_amount > 0),
    CONSTRAINT stock_trades_fee_components_nonnegative CHECK (
        broker_fee_amount >= 0 AND tax_amount >= 0 AND other_fee_amount >= 0
    ),
    CONSTRAINT stock_trades_fee_rates_nonnegative CHECK (
        broker_fee_rate_snapshot >= 0 AND broker_fee_rate_snapshot <= 1 AND
        tax_rate_snapshot >= 0 AND tax_rate_snapshot <= 1 AND
        other_fee_rate_snapshot >= 0 AND other_fee_rate_snapshot <= 1
    ),
    CONSTRAINT stock_trades_idempotency_unique UNIQUE (user_id, idempotency_key),
    CONSTRAINT stock_trades_user_public_id_unique UNIQUE (user_id, public_id),
    CONSTRAINT stock_trades_user_id_unique UNIQUE (user_id, id),
    INDEX stock_trades_position_order_idx (user_id, account_id, stock_id, status, occurred_at, id),
    INDEX stock_trades_user_date_idx (user_id, occurred_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE stock_positions (
    user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    account_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    stock_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    quantity_shares BIGINT UNSIGNED NOT NULL,
    total_cost_basis DECIMAL(38, 18) NOT NULL,
    average_cost_per_share DECIMAL(38, 18) NOT NULL,
    last_rebuilt_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (user_id, account_id, stock_id),
    CONSTRAINT stock_positions_account_fk FOREIGN KEY (user_id, account_id)
        REFERENCES security_accounts(user_id, id) ON DELETE RESTRICT,
    CONSTRAINT stock_positions_stock_fk FOREIGN KEY (user_id, stock_id)
        REFERENCES stocks(user_id, id) ON DELETE RESTRICT,
    CONSTRAINT stock_positions_values_positive CHECK (
        quantity_shares > 0 AND total_cost_basis >= 0 AND average_cost_per_share >= 0
    ),
    INDEX stock_positions_user_stock_idx (user_id, stock_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
