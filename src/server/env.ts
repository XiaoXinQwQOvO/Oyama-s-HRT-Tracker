import type { Database } from './database';

export interface Env {
    DB: Database;
    ASSETS: { fetch(request: Request): Promise<Response> };
    JWT_SECRET: string;
    ADMIN_USERNAME?: string;
    ADMIN_PASSWORD?: string;
    PUBLIC_APP_ORIGIN?: string;
    AVATAR_BUCKET: {
        get(key: string): Promise<{ body: BodyInit; writeHttpMetadata(headers: Headers): void } | null>;
        put(key: string, data: Uint8Array, options: { httpMetadata: { contentType: string } }): Promise<unknown>;
        delete(key: string): Promise<void>;
    };
    ENVIRONMENT?: string;
    HRT_RAW_ENABLED?: string;
    HRT_SERVICE_TOKEN?: string;
    HRT_IP_KEY?: string;
    HRT_F2F_ESCROW?: string;
    HRT_ESCROW_KEY?: string;
    MAX_STORED_CONTENT_BYTES?: string;
    ENFORCE_ENCRYPTED_BACKUPS?: string;
    TRUSTED_IP_SOURCE?: string;
    VAPID_PUBLIC_KEY?: string;
    VAPID_PRIVATE_KEY?: string;
    VAPID_SUBJECT?: string;
    RL_PER_MINUTE_10?: RateLimit;
    RL_PER_MINUTE_20?: RateLimit;
    RL_PER_MINUTE_30?: RateLimit;
    RL_PER_MINUTE_60?: RateLimit;
    RL_PER_MINUTE_300?: RateLimit;
}
