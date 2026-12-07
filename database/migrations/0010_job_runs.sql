-- MySQL 8.4 LTS, InnoDB. Apply after 0009_market_data_integrity.sql.
-- Operational history for scheduled work: price synchronization, database backup,
-- and restore drills. The application reads the newest run per job to warn when a
-- scheduled task silently stops running.

CREATE TABLE job_runs (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    job_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    status ENUM('running','success','partial','failed') NOT NULL DEFAULT 'running',
    started_at DATETIME(6) NOT NULL,
    finished_at DATETIME(6) NULL,
    duration_ms INT UNSIGNED NULL,
    exit_code INT NULL,
    summary JSON NULL,
    message VARCHAR(1000) NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    KEY job_runs_name_started (job_name, started_at DESC),
    KEY job_runs_started (started_at),
    CONSTRAINT job_runs_finished_after_start CHECK (finished_at IS NULL OR finished_at >= started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
