import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeJwt, SignJWT } from 'jose';
import bcrypt from 'bcryptjs';
import worker, { type Env } from '../src/server/worker';
import { d1, hasSqlite, migratedDatabase, type SqliteDatabase } from './sqliteD1';
import { NOW_H } from './helpers';
import type { SessionCredentials } from '../src/services/sessionRenewal';

const HOUR = 3600;
const DAY = 24 * HOUR;
const start = NOW_H * HOUR;
const at = (seconds: number) => vi.setSystemTime((start + seconds) * 1000);
const sessions = '/api/user/sessions';
const key = crypto.randomUUID();
const password = crypto.randomUUID();
const adminPassword = crypto.randomUUID();
let db: SqliteDatabase;
let env: Env;
const refreshTokens = new Map<string, string>();

async function readSession(response: Response) {
    const { token, refreshToken } = (await response.json()) as SessionCredentials;
    expect(refreshToken).toEqual(expect.any(String));
    refreshTokens.set(token, refreshToken!);
    return token;
}

async function request(path: string, method: string, token?: string, body?: object) {
    const work: Promise<unknown>[] = [];
    const res = await worker.fetch(
        new Request(`https://example.com${path}`, {
            method,
            headers: {
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(body),
        }),
        env,
        { waitUntil: task => work.push(task) },
    );
    await Promise.all(work);
    return res;
}

async function login(admin = false) {
    const response = await request('/api/login', 'POST', undefined, {
        username: admin ? 'Admin' : 'Alice',
        password: admin ? adminPassword : password,
    });
    expect(response.status).toBe(200);
    return readSession(response);
}

const renew = (token: string) =>
    request(`${sessions}/refresh`, 'POST', token, { refreshToken: refreshTokens.get(token) });
async function renewed(token: string) {
    const res = await renew(token);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    return readSession(res);
}

async function sweep() {
    const work: Promise<unknown>[] = [];
    await worker.scheduled({ cron: '17 */6 * * *' }, env, { waitUntil: task => work.push(task) });
    await Promise.all(work);
}

describe.skipIf(!hasSqlite)('session renewal', () => {
    beforeEach(() => {
        at(0);
        refreshTokens.clear();
        db = migratedDatabase();
        db.prepare('INSERT INTO users (id, username, password_hash) VALUES (?, ?, ?)').run(
            'alice-id',
            'Alice',
            bcrypt.hashSync(password, 4),
        );
        env = {
            DB: d1(db),
            JWT_SECRET: key,
            ADMIN_USERNAME: 'admin',
            ADMIN_PASSWORD: adminPassword,
        } as unknown as Env;
    });

    it.each(['user', 'admin'])('renews a %s session only once the remaining lifetime reaches seven days', async role => {
        const initial = await login(role === 'admin');
        const firstExpiry = start + 14 * DAY;
        expect(decodeJwt(initial)).toMatchObject({ role, iat: start, exp: firstExpiry });
        at(7 * DAY - 1);
        await sweep();
        const early = await renewed(initial);
        expect(decodeJwt(early)).toEqual(decodeJwt(initial));
        expect(db.prepare('SELECT expires_at, last_used_at FROM sessions').get()).toEqual({
            expires_at: firstExpiry,
            last_used_at: start,
        });
        at(7 * DAY);
        const next = await renewed(initial);
        expect(decodeJwt(next)).toMatchObject({
            sid: decodeJwt(initial).sid,
            role,
            iat: start + 7 * DAY,
            exp: start + 21 * DAY,
        });
        at(8 * DAY);
        // A lost response or an older tab can recover the token without extending it twice.
        expect(await renewed(initial)).toBe(next);
        expect(db.prepare('SELECT expires_at FROM sessions').get()).toEqual({ expires_at: start + 21 * DAY });
    });

    it('renews from the return date and keeps one device with the original sign-in time across cleanups', async () => {
        const initial = await login();
        const { sid } = decodeJwt(initial);
        let token = initial;
        for (const day of [8, 16]) {
            at(day * DAY);
            await sweep();
            token = await renewed(token);
            expect(decodeJwt(token)).toMatchObject({
                sub: 'alice-id',
                sid,
                role: 'user',
                iat: start + day * DAY,
                exp: start + (day + 14) * DAY,
            });
        }
        await sweep();
        expect(await (await request(sessions, 'GET', token)).json()).toEqual([
            expect.objectContaining({ id: sid, created_at: start, last_used_at: start + 16 * DAY, is_current: true }),
        ]);
        expect((await renew(initial)).status).toBe(401);
        expect((await request(`${sessions}/${sid}`, 'DELETE', token)).status).toBe(200);
        expect((await renew(token)).status).toBe(401);
    });

    it.each([
        ['user', 7 * DAY],
        ['admin', 8 * HOUR],
    ] as const)('upgrades a live %s session issued with the previous lifetime', async (role, lifetime) => {
        const initial = await login(role === 'admin');
        const expiry = start + lifetime;
        const original = decodeJwt(initial);
        const old = await new SignJWT({ ...original, exp: expiry })
            .setProtectedHeader({ alg: 'HS256' })
            .sign(new TextEncoder().encode(key));
        db.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').run(expiry, original.sid);
        refreshTokens.set(old, refreshTokens.get(initial)!);
        at(HOUR);
        const next = await renewed(old);
        expect(decodeJwt(next)).toMatchObject({
            role,
            sid: original.sid,
            iat: start + HOUR,
            exp: start + HOUR + 14 * DAY,
        });
    });

    it('allows a pre-upgrade session to renew without changing devices', async () => {
        const original = decodeJwt(await login());
        const token = await new SignJWT({ ...original, exp: start + 7 * DAY })
            .setProtectedHeader({ alg: 'HS256' })
            .sign(new TextEncoder().encode(key));
        db.exec('UPDATE sessions SET expires_at = NULL');
        at(DAY);
        const next = await renewed(token);
        expect(decodeJwt(next).sid).toBe(original.sid);
        expect(db.prepare('SELECT expires_at FROM sessions').get()).toEqual({ expires_at: start + 15 * DAY });
        expect((await renew(token)).status).toBe(403);
        at(8 * DAY);
        expect(decodeJwt(await renewed(next)).exp).toBe(start + 22 * DAY);
    });

    it('requires the separate credential for this exact session, including for admins', async () => {
        const user = await login();
        const other = await login();
        const admin = await login(true);
        at(7 * DAY);
        for (const token of [user, admin]) {
            expect((await request(`${sessions}/refresh`, 'POST', token)).status).toBe(403);
            const wrong = await request(`${sessions}/refresh`, 'POST', token, {
                refreshToken: refreshTokens.get(other),
            });
            expect(wrong.status).toBe(403);
            expect(wrong.headers.has('X-Session-Invalid')).toBe(false);
            await renewed(token);
        }
    });

    it('issues renewal credentials at registration but keeps tool sign-ins on their fixed lifetime', async () => {
        const registered = await request('/api/register', 'POST', undefined, { username: 'Bob', password });
        expect(registered.status).toBe(201);
        const token = await readSession(registered);
        expect(decodeJwt(token).exp).toBe(start + 14 * DAY);
        at(7 * DAY);
        expect(decodeJwt(await renewed(token)).exp).toBe(start + 21 * DAY);
        const tool = await request('/api/tool/v1/login', 'POST', undefined, { username: 'Alice', password });
        const body = (await tool.json()) as SessionCredentials;
        expect(body.token).toEqual(expect.any(String));
        expect(body.refreshToken).toBeUndefined();
        expect((await renew(body.token)).status).toBe(403);
    });

    it('allows renewal one second before expiry but never revives a revoked device', async () => {
        const token = await login();
        const other = await login();
        await request(sessions, 'DELETE', token);
        at(14 * DAY - 1);
        await sweep();
        expect((await renew(other)).status).toBe(401);
        expect(decodeJwt(await renewed(token)).exp).toBe(start + 28 * DAY - 1);
    });

    it('keeps password rotation and step-up checks on renewed admin sessions', async () => {
        const first = await login(true);
        at(8 * DAY);
        const next = await renewed(first);
        expect(decodeJwt(next)).toMatchObject({
            sid: decodeJwt(first).sid,
            role: 'admin',
            apw: decodeJwt(first).apw,
            exp: start + 22 * DAY,
        });
        at(14 * DAY);
        expect((await renew(first)).status).toBe(401);
        await sweep();
        expect((await request(sessions, 'GET', next)).status).toBe(200);
        const write = await request('/api/admin/users/alice-id', 'DELETE', next);
        expect(await write.json()).toMatchObject({ code: 'ADMIN_REAUTH_REQUIRED' });
        env.ADMIN_PASSWORD = crypto.randomUUID();
        expect((await renew(next)).status).toBe(401);
    });

    it.each(['user', 'admin'])('expires an unrenewed %s session exactly at day fourteen', async role => {
        const token = await login(role === 'admin');
        at(14 * DAY - 1);
        expect((await request(sessions, 'GET', token)).status).toBe(200);
        at(14 * DAY);
        const expired = await renew(token);
        expect(expired.status).toBe(401);
        expect(expired.headers.get('X-Session-Invalid')).toBe('1');
        await sweep();
        expect(db.prepare('SELECT id FROM sessions').all()).toHaveLength(0);
    });

    it('does not turn temporary or scoped credentials into application sessions', async () => {
        const initial = decodeJwt(await login());
        for (const claim of [{ purpose: 'admin-reauth' }, { hrt: true }, { scope: 'f2f' }]) {
            const token = await new SignJWT({ ...initial, ...claim })
                .setProtectedHeader({ alg: 'HS256' })
                .sign(new TextEncoder().encode(key));
            expect([401, 403]).toContain((await renew(token)).status);
        }
    });
});
