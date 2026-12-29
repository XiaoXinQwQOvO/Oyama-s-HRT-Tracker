import { SignJWT } from 'jose';
import { SESSION_LIFETIME_SECONDS } from '../shared/sessionPolicy';
import { getClientIP } from './requestInput';
import { hmacSha256Hex } from './totp';
import type { RequestContext } from './worker';

// Only pre-renewal sessions and scoped CLI tokens lack an explicit expiry.
// Keep their original limits until they expire or upgrade to a rolling session.
export const LEGACY_IDLE_TIMEOUT_SECONDS = 3 * 24 * 60 * 60;
const LEGACY_USER_LIFETIME_SECONDS = 7 * 24 * 60 * 60;
const LEGACY_ADMIN_LIFETIME_SECONDS = 8 * 60 * 60;
export const LIVE_SESSION_SQL = `COALESCE(expires_at, created_at + CASE WHEN user_id = 'admin'
    THEN ${LEGACY_ADMIN_LIFETIME_SECONDS} ELSE ${LEGACY_USER_LIFETIME_SECONDS} END) > ?1
    AND (expires_at IS NOT NULL OR last_used_at > ?1 - ${LEGACY_IDLE_TIMEOUT_SECONDS})`;

type Account = {
    sub: string;
    username: string;
} & ({ role: 'user' } | { role: 'admin'; apw: string });

export type SessionClaims = Account & { sid: string };

// Only the renewal endpoint needs this second credential. It has no
// authority on its own, and deleting the session revokes both credentials.
export const sessionRefreshToken = (jwtSecret: string, sid: string) =>
    hmacSha256Hex(jwtSecret, `session-refresh:${sid}`);

export async function signSession(
    jwtSecret: string,
    claims: SessionClaims,
    issuedAt = Math.floor(Date.now() / 1000),
) {
    const expiresAt = issuedAt + SESSION_LIFETIME_SECONDS;
    const token = await new SignJWT(claims)
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt(issuedAt)
        .setExpirationTime(expiresAt)
        .sign(new TextEncoder().encode(jwtSecret));
    return { token, issuedAt, expiresAt };
}

export async function createSession({ request, env, jwtSecret, url }: RequestContext, account: Account) {
    const sid = crypto.randomUUID();
    const { token, issuedAt, expiresAt } = await signSession(jwtSecret, { ...account, sid });
    const device = (request.headers.get('User-Agent') || 'Unknown').slice(0, 500);
    await env.DB.prepare(
        `INSERT INTO sessions (id, user_id, device_info, ip, created_at, last_used_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
        .bind(sid, account.sub, device, getClientIP(request, env) ?? 'unknown', issuedAt, issuedAt, expiresAt)
        .run();
    if (url.pathname === '/api/tool/v1/login') return { token };
    return { token, refreshToken: await sessionRefreshToken(jwtSecret, sid) };
}
