import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeJwt, SignJWT } from 'jose';
import worker, { type Env } from '../src/server/worker';
import { apiFetch, UNAUTHORIZED_EVENT } from '../src/services/apiClient';
import { authService } from '../src/services/auth';
import { sameSession, storeSessionCredentials, watchSessionRenewal } from '../src/services/sessionRenewal';
import { NOW_H } from './helpers';
import { d1, hasSqlite, migratedDatabase } from './sqliteD1';

const minute = 60_000;
const day = 24 * 60 * minute;
const start = NOW_H * 60 * minute;
const key = crypto.getRandomValues(new Uint8Array(32));
const session = (role = 'user', sid = 'session-1', lifetime = '14d') =>
    new SignJWT({ role, sid, sub: 'account-1' })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime(lifetime)
        .sign(key);
const unauthorized = () => new Response(null, { status: 401, headers: { 'X-Session-Invalid': '1' } });

describe('renewal in the shared web and app client', () => {
    let stop: () => void;
    let page: EventTarget & { hidden: boolean };
    const onRenewed = vi.fn();
    const onSessionEnded = vi.fn();
    const onInvalid = vi.fn();
    const send = vi.fn<typeof fetch>();

    beforeEach(() => {
        vi.setSystemTime(start);
        vi.resetAllMocks();
        page = Object.assign(new EventTarget(), { hidden: false });
        const storage = new Map<string, string>();
        vi.stubGlobal('document', page);
        vi.stubGlobal('window', new EventTarget());
        vi.stubGlobal('localStorage', {
            getItem: (k: string) => storage.get(k) ?? null,
            setItem: (k: string, v: string) => storage.set(k, v),
            removeItem: (k: string) => storage.delete(k),
        });
        vi.stubGlobal('fetch', send);
        window.addEventListener(UNAUTHORIZED_EVENT, onInvalid);
    });

    afterEach(() => {
        stop?.();
        vi.unstubAllGlobals();
    });

    function watch(token: string) {
        storeSessionCredentials({ token, refreshToken: 'renew-test' });
        stop = watchSessionRenewal(token, authService.renewSession, onRenewed, onSessionEnded);
    }

    it.skipIf(!hasSqlite)('renews twice through the real API and signs out the same device', async () => {
        const env = {
            JWT_SECRET: crypto.randomUUID(),
            ADMIN_USERNAME: 'admin',
            ADMIN_PASSWORD: crypto.randomUUID(),
            DB: d1(migratedDatabase()),
        } as unknown as Env;
        send.mockImplementation(async (path, init) =>
            worker.fetch(new Request(new URL(String(path), 'https://example.org'), init), env, { waitUntil: () => {} }),
        );
        const signedIn = await authService.login('admin', env.ADMIN_PASSWORD!);
        storeSessionCredentials(signedIn);
        stop = watchSessionRenewal(signedIn.token, authService.renewSession, onRenewed, onSessionEnded);
        for (const days of [8, 16]) {
            vi.setSystemTime(start + days * day);
            window.dispatchEvent(new Event('pointerdown'));
            await vi.waitFor(() => {
                const latest = localStorage.getItem('auth_token')!;
                expect(decodeJwt(latest)).toMatchObject({
                    iat: (start + days * day) / 1000,
                    exp: (start + (days + 14) * day) / 1000,
                });
                expect(sameSession(signedIn.token, latest)).toBe(true);
            });
        }
        const devices = await authService.listSessions(signedIn.token);
        expect(devices).toHaveLength(1);
        expect(devices[0].is_current).toBe(true);
        await authService.terminateSession(signedIn.token, devices[0].id);
        vi.setSystemTime(start + 23 * day);
        window.dispatchEvent(new Event('focus'));
        await vi.waitFor(() => expect(onInvalid).toHaveBeenCalledOnce());
        expect(onRenewed).toHaveBeenCalledTimes(2);
    });

    it.each(['user', 'admin'])('renews %s in the foreground starting exactly seven days before expiry', async role => {
        const token = await session(role);
        watch(token);
        vi.setSystemTime(start + 7 * day - 1);
        window.dispatchEvent(new Event('pointerdown'));
        expect(send).not.toHaveBeenCalled();
        vi.setSystemTime(start + 7 * day);
        const next = await session(role);
        send.mockResolvedValueOnce(Response.json({ token: next, refreshToken: 'renew-test' }));
        page.hidden = true;
        page.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('online'));
        expect(send).not.toHaveBeenCalled();
        page.hidden = false;
        page.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('focus'));
        window.dispatchEvent(new Event('keydown'));
        await vi.waitFor(() => expect(onRenewed).toHaveBeenCalledWith(next));
        expect(send).toHaveBeenCalledTimes(1);
        const [path, init] = send.mock.calls[0];
        expect(path).toBe('/api/user/sessions/refresh');
        expect(init?.method).toBe('POST');
        expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${token}`);
        expect(JSON.parse(String(init?.body))).toEqual({ refreshToken: 'renew-test' });
        expect(localStorage.getItem('auth_token')).toBe(next);
        vi.setSystemTime(start + 14 * day - 1);
        window.dispatchEvent(new Event('focus'));
        expect(send).toHaveBeenCalledTimes(1);
        expect(sameSession(token, next)).toBe(true);
        expect(sameSession(token, await session(role, 'another-session'))).toBe(false);
        expect(sameSession(token, null)).toBe(false);
        expect(sameSession('one', 'two')).toBe(false);
    });

    it.each([
        ['user', '7d'],
        ['admin', '8h'],
    ])('upgrades a saved %s session using its original expiry on launch', async (role, lifetime) => {
        const token = await session(role, 'session-1', lifetime);
        const next = await session(role);
        send.mockResolvedValueOnce(Response.json({ token: next, refreshToken: 'renew-test' }));
        watch(token);
        await vi.waitFor(() => expect(onRenewed).toHaveBeenCalledWith(next));
        expect(send).toHaveBeenCalledOnce();
    });

    it('renews purely local activity and retries a failed request on reconnect without signing out', async () => {
        const token = await session();
        watch(token);
        vi.setSystemTime(start + 8 * day);
        const next = await session();
        send.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(Response.json({ token: next }));
        window.dispatchEvent(new Event('pointerdown'));
        await new Promise(resolve => setTimeout(resolve, 0));
        window.dispatchEvent(new Event('keydown'));
        expect(send).toHaveBeenCalledTimes(1);
        expect(localStorage.getItem('auth_token')).toBe(token);
        expect(onInvalid).not.toHaveBeenCalled();
        window.dispatchEvent(new Event('online'));
        await vi.waitFor(() => expect(onRenewed).toHaveBeenCalledWith(next));
    });

    it('honors a server revocation when restoring a saved session', async () => {
        const token = await session();
        vi.setSystemTime(start + 8 * day);
        send.mockResolvedValueOnce(unauthorized());
        watch(token);
        await vi.waitFor(() => expect(onInvalid).toHaveBeenCalledTimes(1));
        expect(onRenewed).not.toHaveBeenCalled();
    });

    it('discards a delayed renewal after sign-out', async () => {
        const token = await session();
        vi.setSystemTime(start + 8 * day);
        const response = Response.json({ token: await session() });
        send.mockResolvedValueOnce(response);
        watch(token);
        await Promise.resolve();
        expect(send).toHaveBeenCalledTimes(1);
        localStorage.removeItem('auth_token');
        stop();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(localStorage.getItem('auth_token')).toBeNull();
        expect(onRenewed).not.toHaveBeenCalled();
    });

    it('follows the same session in another tab and ignores obsolete 401s', async () => {
        const token = await session();
        watch(token);
        vi.setSystemTime(start + 8 * day);
        const next = await session();
        send.mockResolvedValueOnce(unauthorized()).mockResolvedValueOnce(new Response());
        const request = () => apiFetch('/api/content', { headers: { Authorization: `Bearer ${token}` } });
        const oldRequest = request();
        localStorage.setItem('auth_token', next);
        window.dispatchEvent(new Event('storage'));
        expect(onRenewed).toHaveBeenCalledWith(next);
        await oldRequest;
        expect(onInvalid).not.toHaveBeenCalled();
        await request();
        expect(new Headers(send.mock.calls[1][1]?.headers).get('Authorization')).toBe(`Bearer ${next}`);
        expect(send.mock.calls[1][1]?.body).toBeUndefined();
        vi.setSystemTime(start + 15 * day - 1);
        window.dispatchEvent(new Event('focus'));
        expect(send).toHaveBeenCalledTimes(2);
        vi.setSystemTime(start + 15 * day);
        const renewed = await session();
        send.mockResolvedValueOnce(Response.json({ token: renewed, refreshToken: 'renew-test' }));
        window.dispatchEvent(new Event('focus'));
        await vi.waitFor(() => expect(onRenewed).toHaveBeenLastCalledWith(renewed));
        expect(send).toHaveBeenCalledTimes(3);
    });

    it('does not adopt or overwrite another sign-in during a pending renewal', async () => {
        const token = await session();
        vi.setSystemTime(start + 8 * day);
        const other = await session('user', 'session-2');
        send.mockResolvedValueOnce(Response.json({ token: await session() }));
        watch(token);
        await Promise.resolve();
        expect(send).toHaveBeenCalledTimes(1);
        localStorage.setItem('auth_token', other);
        window.dispatchEvent(new Event('storage'));
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(localStorage.getItem('auth_token')).toBe(other);
        expect(onRenewed).not.toHaveBeenCalled();
        expect(onSessionEnded).toHaveBeenCalledOnce();
    });
});
