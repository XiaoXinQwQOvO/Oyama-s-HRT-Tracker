import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isSea } from 'node:sea';
import mysql from 'mysql2/promise';
import worker, { type Env } from '../worker';
import { apkFingerprint, mobileOrigin } from '../webauthn';
import { REMINDER_CRON } from '../reminders';
import { createDatabase } from './mysql';
import { localAvatars } from './avatars';
import { loadServiceKeys } from './serviceKeys';

// 内嵌的网页只读，配置和上传文件始终放在真实的程序目录。
if (isSea()) {
    process.chdir(dirname(process.execPath));
    if (existsSync('.env')) process.loadEnvFile('.env');
}
const config = process.env;
const dataDir = config.PERSIST_DIR ?? './data';
if (isSea()) await loadServiceKeys(config, dataDir);
const pool = mysql.createPool({
    host: config.MYSQL_HOST ?? '127.0.0.1',
    port: Number(config.MYSQL_PORT ?? 3306),
    user: config.MYSQL_USER,
    password: config.MYSQL_PASSWORD,
    database: config.MYSQL_DATABASE,
    charset: 'utf8mb4_bin',
    decimalNumbers: true,
});

const assets = new Hono();
const root = isSea() ? join(import.meta.dirname, 'dist') : './dist';
assets.get('/.well-known/assetlinks.json', c => {
    if (new URL(c.req.url).hostname !== new URL(mobileOrigin).hostname &&
        config.PUBLIC_APP_ORIGIN !== mobileOrigin) return c.notFound();
    return c.json([{
        relation: ['delegate_permission/common.get_login_creds'],
        target: {
            namespace: 'android_app',
            package_name: 'quest.mtf.hrt',
            sha256_cert_fingerprints: [apkFingerprint],
        },
    }]);
});
assets.use('*', serveStatic({ root }));
assets.get('*', serveStatic({ root, path: 'index.html' }));

const env: Env = {
    DB: createDatabase(pool),
    AVATAR_BUCKET: await localAvatars(dataDir),
    ASSETS: { fetch: async request => assets.fetch(request) },
    JWT_SECRET: config.JWT_SECRET!,
    ADMIN_USERNAME: config.ADMIN_USERNAME,
    ADMIN_PASSWORD: config.ADMIN_PASSWORD,
    PUBLIC_APP_ORIGIN: config.PUBLIC_APP_ORIGIN,
    TRUSTED_IP_SOURCE: config.TRUSTED_IP_SOURCE,
    MAX_STORED_CONTENT_BYTES: config.MAX_STORED_CONTENT_BYTES,
    ENFORCE_ENCRYPTED_BACKUPS: config.ENFORCE_ENCRYPTED_BACKUPS,
    HRT_RAW_ENABLED: config.HRT_RAW_ENABLED,
    HRT_SERVICE_TOKEN: config.HRT_SERVICE_TOKEN,
    HRT_IP_KEY: config.HRT_IP_KEY,
    HRT_F2F_ESCROW: config.HRT_F2F_ESCROW,
    HRT_ESCROW_KEY: config.HRT_ESCROW_KEY,
    VAPID_PUBLIC_KEY: config.VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY: config.VAPID_PRIVATE_KEY,
    VAPID_SUBJECT: config.VAPID_SUBJECT,
};

const context = {
    waitUntil(task: Promise<unknown>) {
        void task.catch(error => console.error('Background task failed', error));
    },
};

serve({
    fetch: request => worker.fetch(request, env, context),
    hostname: config.BIND_HOST ?? '127.0.0.1',
    port: Number(config.PORT ?? 8787),
    overrideGlobalObjects: false,
});

// 对齐原有的 UTC 计划，服务重启后仍在下一个整点周期执行。
function schedule(cron: string, period: number, offset = 0) {
    const delay = period - ((Date.now() - offset) % period);
    setTimeout(() => {
        context.waitUntil(worker.scheduled({ cron }, env, context));
        schedule(cron, period, offset);
    }, delay).unref();
}

schedule('17 */6 * * *', 6 * 60 * 60_000, 17 * 60_000);
schedule(REMINDER_CRON, 5 * 60_000);
