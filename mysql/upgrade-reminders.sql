CREATE TABLE IF NOT EXISTS reminder_devices (
    id VARCHAR(128) PRIMARY KEY,
    endpoint VARCHAR(2048) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
    times MEDIUMTEXT NOT NULL,
    next_at BIGINT NOT NULL,
    INDEX (next_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

ALTER TABLE reminder_devices ADD COLUMN push_keys TEXT NULL;
