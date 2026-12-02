-- MySQL 8.4 LTS, InnoDB. Transfer pairs and noncash share adjustments.
ALTER TABLE stock_trades
    DROP CHECK stock_trades_entry_kind,
    DROP CHECK stock_trades_prices_nonnegative,
    DROP CHECK stock_trades_special_entry_shape,
    ADD CONSTRAINT stock_trades_entry_kind CHECK (entry_kind IN ('trade','opening_position','right_exercise','transfer_in','transfer_out','share_adjustment')),
    ADD CONSTRAINT stock_trades_prices_nonnegative CHECK (
      (entry_kind IN ('opening_position','transfer_in','transfer_out','share_adjustment') AND unit_price=0 AND gross_amount=0) OR
      (entry_kind='right_exercise' AND unit_price>0 AND gross_amount>0) OR
      (entry_kind='trade' AND unit_price>0 AND gross_amount>0)
    ),
    ADD CONSTRAINT stock_trades_special_entry_shape CHECK (
      (entry_kind='trade' AND non_cash_basis_adjustment=0 AND cash_delta_override IS NULL) OR
      (entry_kind='opening_position' AND side='buy' AND non_cash_basis_adjustment>=0 AND cash_delta_override=0) OR
      (entry_kind='right_exercise' AND side='buy' AND non_cash_basis_adjustment>=0 AND cash_delta_override IS NULL) OR
      (entry_kind='transfer_in' AND side='buy' AND non_cash_basis_adjustment>=0 AND cash_delta_override=0) OR
      (entry_kind='transfer_out' AND side='sell' AND non_cash_basis_adjustment=0 AND cash_delta_override=0) OR
      (entry_kind='share_adjustment' AND non_cash_basis_adjustment=0 AND cash_delta_override=0)
    );

ALTER TABLE stock_transfers
    ADD COLUMN idempotency_key CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL AFTER id,
    ADD COLUMN source_trade_public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER cost_basis,
    ADD COLUMN target_trade_public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER source_trade_public_id,
    ADD CONSTRAINT transfer_idempotency_unique UNIQUE (user_id,idempotency_key),
    ADD CONSTRAINT transfer_source_trade_fk FOREIGN KEY (user_id,source_trade_public_id) REFERENCES stock_trades(user_id,public_id) ON DELETE RESTRICT,
    ADD CONSTRAINT transfer_target_trade_fk FOREIGN KEY (user_id,target_trade_public_id) REFERENCES stock_trades(user_id,public_id) ON DELETE RESTRICT,
    ADD CONSTRAINT transfer_trade_pair_unique UNIQUE (source_trade_public_id,target_trade_public_id);

ALTER TABLE portfolio_snapshots
    DROP CHECK snapshot_values,
    ADD CONSTRAINT snapshot_values CHECK (stock_market_value>=0 AND total_value=cash_value+stock_market_value);
