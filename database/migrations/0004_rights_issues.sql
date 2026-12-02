-- MySQL 8.4 LTS, InnoDB. Apply after 0003_cash_prices_reconciliation.sql.

CREATE TABLE rights_issues (
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    stock_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    issue_name VARCHAR(160) NOT NULL,
    old_shares_ratio DECIMAL(20, 8) NOT NULL,
    new_shares_ratio DECIMAL(20, 8) NOT NULL,
    subscription_price DECIMAL(20, 6) NOT NULL,
    cum_price DECIMAL(20, 6) NULL,
    market_right_price DECIMAL(20, 6) NULL,
    ex_share_price DECIMAL(20, 6) NULL,
    entitlement_rounding VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'official',
    cum_date DATE NULL,
    ex_date DATE NULL,
    recording_date DATE NULL,
    distribution_date DATE NULL,
    trading_start_date DATE NULL,
    trading_end_date DATE NULL,
    subscription_deadline DATE NULL,
    prospectus_url VARCHAR(2048) NULL,
    source_label VARCHAR(255) NULL,
    note VARCHAR(1000) NULL,
    status VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'draft',
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    CONSTRAINT rights_issue_stock_fk FOREIGN KEY (user_id, stock_id)
        REFERENCES stocks(user_id, id) ON DELETE RESTRICT,
    CONSTRAINT rights_issue_ratio_positive CHECK (old_shares_ratio > 0 AND new_shares_ratio > 0),
    CONSTRAINT rights_issue_prices_positive CHECK (subscription_price > 0 AND (cum_price IS NULL OR cum_price > 0) AND (market_right_price IS NULL OR market_right_price > 0) AND (ex_share_price IS NULL OR ex_share_price > 0)),
    CONSTRAINT rights_issue_rounding CHECK (entitlement_rounding IN ('official', 'down', 'nearest', 'up')),
    CONSTRAINT rights_issue_status CHECK (status IN ('draft', 'active', 'completed', 'cancelled')),
    CONSTRAINT rights_issue_user_id_unique UNIQUE (user_id, id),
    INDEX rights_issue_calendar_idx (user_id, status, cum_date, ex_date, subscription_deadline)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE rights_entitlements (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    rights_issue_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    account_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    eligible_shares BIGINT UNSIGNED NOT NULL,
    entitlement_exact DECIMAL(30, 12) NOT NULL,
    entitlement_shares BIGINT UNSIGNED NOT NULL,
    fractional_entitlement DECIMAL(30, 12) NOT NULL DEFAULT 0,
    entitlement_as_of DATETIME(6) NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    CONSTRAINT rights_entitlement_issue_fk FOREIGN KEY (user_id, rights_issue_id)
        REFERENCES rights_issues(user_id, id) ON DELETE RESTRICT,
    CONSTRAINT rights_entitlement_account_fk FOREIGN KEY (user_id, account_id)
        REFERENCES security_accounts(user_id, id) ON DELETE RESTRICT,
    CONSTRAINT rights_entitlement_unique UNIQUE (rights_issue_id, account_id),
    CONSTRAINT rights_entitlement_values CHECK (entitlement_exact >= 0 AND fractional_entitlement >= 0 AND fractional_entitlement < 1),
    INDEX rights_entitlement_user_account_idx (user_id, account_id, rights_issue_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE rights_events (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    rights_issue_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    account_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    idempotency_key CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    event_type VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    occurred_at DATETIME(6) NOT NULL,
    right_quantity DECIMAL(30, 12) NOT NULL,
    cash_delta DECIMAL(30, 6) NOT NULL DEFAULT 0,
    linked_stock_trade_id BIGINT UNSIGNED NULL,
    note VARCHAR(1000) NULL,
    status VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'posted',
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    CONSTRAINT rights_event_user_issue_fk FOREIGN KEY (user_id, rights_issue_id)
        REFERENCES rights_issues(user_id, id) ON DELETE RESTRICT,
    CONSTRAINT rights_event_account_fk FOREIGN KEY (user_id, account_id)
        REFERENCES security_accounts(user_id, id) ON DELETE RESTRICT,
    CONSTRAINT rights_event_trade_fk FOREIGN KEY (user_id, linked_stock_trade_id)
        REFERENCES stock_trades(user_id, id) ON DELETE RESTRICT,
    CONSTRAINT rights_event_type CHECK (event_type IN ('received', 'purchased', 'sold', 'exercised', 'expired', 'correction', 'corporate_adjustment')),
    CONSTRAINT rights_event_status CHECK (status IN ('posted', 'voided')),
    CONSTRAINT rights_event_quantity CHECK (right_quantity <> 0),
    CONSTRAINT rights_event_cash CHECK (
      (event_type IN ('received', 'expired') AND cash_delta = 0) OR
      (event_type = 'purchased' AND right_quantity > 0 AND cash_delta < 0) OR
      (event_type = 'sold' AND right_quantity < 0 AND cash_delta > 0) OR
      (event_type = 'exercised' AND right_quantity < 0 AND cash_delta < 0) OR
      (event_type IN ('correction', 'corporate_adjustment'))
    ),
    CONSTRAINT rights_event_idempotency_unique UNIQUE (user_id, idempotency_key),
    CONSTRAINT rights_event_public_id_unique UNIQUE (user_id, public_id),
    INDEX rights_event_order_idx (user_id, rights_issue_id, account_id, status, occurred_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
