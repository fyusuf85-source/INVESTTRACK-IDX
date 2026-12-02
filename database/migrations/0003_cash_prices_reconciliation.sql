-- MySQL 8.4 LTS, InnoDB. Apply after 0002_stock_trades.sql.

CREATE TABLE cash_flow_events (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    account_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    idempotency_key CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    event_type VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    occurred_at DATETIME(6) NOT NULL,
    amount DECIMAL(30, 6) NOT NULL,
    cash_delta DECIMAL(30, 6) NOT NULL,
    external_flow_delta DECIMAL(30, 6) NOT NULL DEFAULT 0,
    note VARCHAR(1000) NULL,
    status VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'posted',
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    CONSTRAINT cash_flow_account_fk FOREIGN KEY (user_id, account_id)
        REFERENCES security_accounts(user_id, id) ON DELETE RESTRICT,
    CONSTRAINT cash_flow_event_type CHECK (event_type IN ('starting_cash', 'deposit', 'withdrawal', 'admin_fee', 'interest', 'other_income', 'correction')),
    CONSTRAINT cash_flow_status CHECK (status IN ('posted', 'voided')),
    CONSTRAINT cash_flow_amount_positive CHECK (amount > 0),
    CONSTRAINT cash_flow_external_classification CHECK (
        (event_type IN ('starting_cash', 'deposit') AND cash_delta = amount AND external_flow_delta = amount) OR
        (event_type = 'withdrawal' AND cash_delta = -amount AND external_flow_delta = -amount) OR
        (event_type = 'admin_fee' AND cash_delta = -amount AND external_flow_delta = 0) OR
        (event_type IN ('interest', 'other_income') AND cash_delta = amount AND external_flow_delta = 0) OR
        (event_type = 'correction' AND ABS(cash_delta) = amount AND external_flow_delta = 0)
    ),
    CONSTRAINT cash_flow_idempotency_unique UNIQUE (user_id, idempotency_key),
    CONSTRAINT cash_flow_user_public_id_unique UNIQUE (user_id, public_id),
    INDEX cash_flow_account_date_idx (user_id, account_id, status, occurred_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE stock_price_points (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    stock_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    price DECIMAL(20, 6) NOT NULL,
    source_type VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    source_label VARCHAR(120) NULL,
    price_status VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    observed_at DATETIME(6) NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    CONSTRAINT stock_prices_owner_fk FOREIGN KEY (user_id, stock_id)
        REFERENCES stocks(user_id, id) ON DELETE RESTRICT,
    CONSTRAINT stock_prices_positive CHECK (price > 0),
    CONSTRAINT stock_prices_source CHECK (source_type IN ('manual', 'provider')),
    CONSTRAINT stock_prices_status CHECK (price_status IN ('fresh', 'stale')),
    INDEX stock_prices_latest_idx (user_id, stock_id, observed_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE reconciliation_runs (
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    account_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    as_of DATETIME(6) NOT NULL,
    system_cash DECIMAL(30, 6) NOT NULL,
    actual_cash DECIMAL(30, 6) NOT NULL,
    cash_variance DECIMAL(30, 6) NOT NULL,
    status VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'open',
    note VARCHAR(1000) NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    CONSTRAINT reconciliation_account_fk FOREIGN KEY (user_id, account_id)
        REFERENCES security_accounts(user_id, id) ON DELETE RESTRICT,
    CONSTRAINT reconciliation_status CHECK (status IN ('open', 'reviewed', 'resolved')),
    CONSTRAINT reconciliation_cash_variance CHECK (cash_variance = actual_cash - system_cash),
    CONSTRAINT reconciliation_user_id_account_unique UNIQUE (user_id, id, account_id),
    INDEX reconciliation_user_date_idx (user_id, as_of)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE reconciliation_stock_items (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    reconciliation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    account_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    stock_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    system_shares BIGINT UNSIGNED NOT NULL,
    actual_shares BIGINT UNSIGNED NOT NULL,
    share_variance DECIMAL(22, 0) NOT NULL,
    note VARCHAR(500) NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    CONSTRAINT reconciliation_items_run_fk FOREIGN KEY (user_id, reconciliation_id, account_id)
        REFERENCES reconciliation_runs(user_id, id, account_id) ON DELETE RESTRICT,
    CONSTRAINT reconciliation_items_stock_fk FOREIGN KEY (user_id, stock_id)
        REFERENCES stocks(user_id, id) ON DELETE RESTRICT,
    CONSTRAINT reconciliation_items_run_stock_unique UNIQUE (reconciliation_id, stock_id),
    CONSTRAINT reconciliation_items_variance CHECK (
        share_variance = CAST(actual_shares AS DECIMAL(22, 0)) - CAST(system_shares AS DECIMAL(22, 0))
    )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
