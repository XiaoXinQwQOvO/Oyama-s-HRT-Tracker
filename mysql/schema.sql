-- 在选定的空数据库中导入一次。MySQL 8.0.16+，InnoDB。
SET NAMES utf8mb4;

CREATE TABLE users (
    id VARCHAR(64) PRIMARY KEY,
    username VARCHAR(30) NOT NULL,
    username_key VARCHAR(30) GENERATED ALWAYS AS (LOWER(username)) STORED UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    created_at BIGINT NOT NULL DEFAULT (UNIX_TIMESTAMP()),
    totp_secret TEXT,
    totp_last_step BIGINT,
    memorial_at BIGINT,
    INDEX (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE sessions (
    id VARCHAR(128) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    created_at BIGINT NOT NULL DEFAULT (UNIX_TIMESTAMP()),
    last_used_at BIGINT NOT NULL DEFAULT (UNIX_TIMESTAMP()),
    expires_at BIGINT,
    device_info TEXT,
    ip TEXT,
    INDEX (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE deletion_log (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    reason VARCHAR(16) NOT NULL,
    user_created_at BIGINT,
    deleted_at BIGINT NOT NULL DEFAULT (UNIX_TIMESTAMP()),
    INDEX (deleted_at),
    INDEX (reason)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE passkeys (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    credential_id VARCHAR(2048) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
    public_key_x TEXT NOT NULL,
    public_key_y TEXT NOT NULL,
    counter BIGINT NOT NULL DEFAULT 0,
    device_name TEXT,
    created_at BIGINT NOT NULL DEFAULT (UNIX_TIMESTAMP()),
    INDEX (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE webauthn_challenges (
    challenge_hash VARCHAR(128) PRIMARY KEY,
    purpose VARCHAR(128) NOT NULL,
    user_id VARCHAR(64),
    expires_at BIGINT NOT NULL,
    INDEX (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE backup_codes (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    code_hash VARCHAR(128) NOT NULL,
    used_at BIGINT,
    created_at BIGINT NOT NULL DEFAULT (UNIX_TIMESTAMP()),
    INDEX (user_id, code_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE login_backoff (
    account VARCHAR(255) PRIMARY KEY,
    failed_attempts INT NOT NULL DEFAULT 0,
    locked_until BIGINT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE content (
    rowid BIGINT AUTO_INCREMENT PRIMARY KEY,
    id VARCHAR(64) NOT NULL UNIQUE,
    user_id VARCHAR(64) NOT NULL,
    data MEDIUMTEXT NOT NULL,
    created_at BIGINT NOT NULL DEFAULT (UNIX_TIMESTAMP()),
    INDEX (user_id, created_at, rowid),
    FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE dosage_shares (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    token_hash VARCHAR(128) NOT NULL UNIQUE,
    snapshot_json MEDIUMTEXT NOT NULL,
    password_hash VARCHAR(255),
    expires_at BIGINT,
    created_at BIGINT NOT NULL DEFAULT (UNIX_TIMESTAMP()),
    is_live TINYINT NOT NULL DEFAULT 0,
    share_mode VARCHAR(64),
    updated_at BIGINT,
    encrypted TINYINT NOT NULL DEFAULT 0,
    key_wrapped TEXT,
    failed_attempts INT NOT NULL DEFAULT 0,
    locked_until BIGINT,
    INDEX (expires_at),
    INDEX (user_id, expires_at),
    FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- 与写入使用同一事务更新用量。超出配额时 CHECK 会回滚原语句。
CREATE TABLE storage_usage (
    id TINYINT PRIMARY KEY CHECK (id = 1),
    bytes BIGINT NOT NULL DEFAULT 0,
    limit_bytes BIGINT NOT NULL DEFAULT 9663676416,
    CONSTRAINT STORAGE_BUDGET_EXCEEDED CHECK (bytes <= limit_bytes)
) ENGINE=InnoDB;

INSERT INTO storage_usage (id) VALUES (1);

CREATE TRIGGER storage_content_used_insert AFTER INSERT ON content
FOR EACH ROW UPDATE storage_usage SET bytes = bytes + OCTET_LENGTH(NEW.data) WHERE id = 1;
CREATE TRIGGER storage_content_used_update AFTER UPDATE ON content
FOR EACH ROW UPDATE storage_usage SET bytes = bytes - OCTET_LENGTH(OLD.data) + OCTET_LENGTH(NEW.data) WHERE id = 1;
CREATE TRIGGER storage_content_used_delete AFTER DELETE ON content
FOR EACH ROW UPDATE storage_usage SET bytes = bytes - OCTET_LENGTH(OLD.data) WHERE id = 1;

CREATE TRIGGER storage_share_used_insert AFTER INSERT ON dosage_shares
FOR EACH ROW UPDATE storage_usage SET bytes = bytes + OCTET_LENGTH(NEW.snapshot_json) WHERE id = 1;
CREATE TRIGGER storage_share_used_update AFTER UPDATE ON dosage_shares
FOR EACH ROW UPDATE storage_usage SET bytes = bytes - OCTET_LENGTH(OLD.snapshot_json) + OCTET_LENGTH(NEW.snapshot_json) WHERE id = 1;
CREATE TRIGGER storage_share_used_delete AFTER DELETE ON dosage_shares
FOR EACH ROW UPDATE storage_usage SET bytes = bytes - OCTET_LENGTH(OLD.snapshot_json) WHERE id = 1;

CREATE TABLE site_notice (
    id TINYINT PRIMARY KEY CHECK (id = 1),
    body TEXT NOT NULL,
    body_i18n MEDIUMTEXT,
    level VARCHAR(32) NOT NULL DEFAULT 'info',
    starts_at BIGINT,
    expires_at BIGINT,
    revision BIGINT NOT NULL DEFAULT 1,
    updated_at BIGINT NOT NULL DEFAULT (UNIX_TIMESTAMP())
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE hrt_pair_requests (
    id VARCHAR(64) PRIMARY KEY,
    username_key VARCHAR(255) NOT NULL,
    user_id VARCHAR(64),
    device_fingerprint VARCHAR(255) NOT NULL,
    device_name TEXT NOT NULL,
    code_hash VARCHAR(128) NOT NULL,
    poll_secret_hash VARCHAR(128) NOT NULL,
    ip_encrypted TEXT,
    country TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'pending',
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    approved_at BIGINT,
    denied_at BIGINT,
    session_id VARCHAR(128),
    token_issued_at BIGINT,
    pq_public_key TEXT,
    pq_key_fingerprint VARCHAR(255),
    INDEX (username_key, created_at),
    INDEX (expires_at),
    INDEX (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE hrt_devices (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    fingerprint VARCHAR(255) NOT NULL UNIQUE,
    name TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    last_seen_at BIGINT,
    expires_at BIGINT NOT NULL,
    revoked_at BIGINT,
    auth_scheme VARCHAR(64) NOT NULL DEFAULT 'p256',
    pq_public_key TEXT,
    pq_key_fingerprint VARCHAR(255),
    INDEX (user_id, revoked_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE hrt_holds (
    username_key VARCHAR(255) PRIMARY KEY,
    hold_until BIGINT NOT NULL,
    blocked_count INT NOT NULL DEFAULT 0,
    first_blocked_at BIGINT,
    last_blocked_at BIGINT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE hrt_trusted_ips (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    ip_encrypted TEXT NOT NULL,
    family INT NOT NULL,
    prefix INT NOT NULL,
    label TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    last_used_at BIGINT,
    INDEX (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE f2f_cohorts (
    id VARCHAR(128) PRIMARY KEY,
    state ENUM('active', 'full', 'retired', 'revoked', 'archived', 'deleted') NOT NULL DEFAULT 'active',
    created_at BIGINT NOT NULL,
    last_used_at BIGINT NOT NULL,
    retired_at BIGINT,
    revoked_at BIGINT,
    escrow_public_key MEDIUMTEXT,
    escrow_private_key_encrypted MEDIUMTEXT,
    escrow_fingerprint VARCHAR(128),
    INDEX (state, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE f2f_seats (
    cohort_id VARCHAR(128) NOT NULL,
    seat INT NOT NULL CHECK (seat BETWEEN 1 AND 100),
    user_id VARCHAR(64) NOT NULL UNIQUE,
    status ENUM('active', 'deleted') NOT NULL DEFAULT 'active',
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    deleted_at BIGINT,
    PRIMARY KEY (cohort_id, seat),
    INDEX (cohort_id, status, seat)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE f2f_keys (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    cohort_id VARCHAR(128) NOT NULL,
    seat INT NOT NULL,
    fingerprint VARCHAR(128) NOT NULL UNIQUE,
    public_key MEDIUMTEXT NOT NULL,
    status ENUM('active', 'retired', 'revoked') NOT NULL DEFAULT 'active',
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    retired_at BIGINT,
    revoked_at BIGINT,
    INDEX (user_id, status),
    INDEX (cohort_id, status, seat)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE f2f_escrow_keys (
    id VARCHAR(64) PRIMARY KEY,
    public_key MEDIUMTEXT NOT NULL,
    private_key_encrypted MEDIUMTEXT NOT NULL,
    fingerprint VARCHAR(128) NOT NULL UNIQUE,
    state ENUM('available', 'assigned', 'retired', 'deleted') NOT NULL DEFAULT 'available',
    cohort_id VARCHAR(128),
    created_at BIGINT NOT NULL,
    assigned_at BIGINT,
    retired_at BIGINT,
    INDEX (state, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE f2f_cli_codes (
    code_hash VARCHAR(128) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    used_at BIGINT,
    INDEX (user_id),
    INDEX (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE donation_addresses (
    id TINYINT PRIMARY KEY CHECK (id = 1),
    usdt_trc20_address VARCHAR(34) NOT NULL DEFAULT '',
    updated_at BIGINT NOT NULL DEFAULT (UNIX_TIMESTAMP())
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

INSERT INTO donation_addresses (id) VALUES (1);

CREATE TABLE reminder_devices (
    id VARCHAR(128) PRIMARY KEY,
    endpoint VARCHAR(2048) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
    times MEDIUMTEXT NOT NULL,
    next_at BIGINT NOT NULL,
    push_keys TEXT NULL,
    INDEX (next_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
