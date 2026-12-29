import { SESSION_LIFETIME_SECONDS, SESSION_RENEWAL_WINDOW_SECONDS } from '../../shared/sessionPolicy';
import type { RequestContext } from '../worker';
import { LIVE_SESSION_SQL, sessionRefreshToken, signSession, type SessionClaims } from '../sessionToken';
import { readSmallJsonBody } from '../requestInput';
import { timingSafeEqual } from '../security';

export async function handleSessionsRoute(ctx: RequestContext, session: SessionClaims): Promise<Response | null> {
    const { request, env, url, corsHeaders, privateCacheHeaders, withSecurityHeaders } = ctx;
    if (!url.pathname.startsWith('/api/user/sessions')) return null;
    const { sub: userId, sid: sessionId } = session;

    if (url.pathname === '/api/user/sessions/refresh' && request.method === 'POST') {
        // Only a verified, active web session reaches here. Keep its id and
        // admin credential binding so revocation and step-up still apply.
        const body = await readSmallJsonBody(request);
        if (!body.ok) return ctx.jsonError('INVALID_REQUEST', 'Invalid renewal request', 400);
        const refreshToken = await sessionRefreshToken(ctx.jwtSecret, sessionId);
        const presented = body.value.refreshToken;
        const authenticated = typeof presented === 'string' && timingSafeEqual(presented, refreshToken);
        // A live pre-upgrade session can receive its first renewal credential
        // once. The conditional update below consumes this exception atomically.
        const user = await env.DB.prepare(
            `SELECT u.username, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id
             WHERE s.id = ? AND s.user_id = ?`,
        )
            .bind(sessionId, userId)
            .first<{ username: string; expires_at: number | null }>();
        if (!user) return ctx.sessionInvalid('Session revoked');
        if (!authenticated && user.expires_at !== null) {
            return ctx.jsonError('FORBIDDEN', 'Invalid renewal credential', 403);
        }
        const now = Math.floor(Date.now() / 1000);
        const currentExpiry = user.expires_at;
        const due = currentExpiry === null || currentExpiry <= now + SESSION_RENEWAL_WINDOW_SECONDS;
        // A retry after a lost response can recover the current token without
        // extending the session again. Only a due session gets a new deadline.
        const issuedAt = due ? now : currentExpiry - SESSION_LIFETIME_SECONDS;
        const { token, expiresAt } = await signSession(
            ctx.jwtSecret,
            {
                sub: userId,
                username: user.username,
                ...(session.role === 'admin' ? { role: 'admin', apw: session.apw } : { role: 'user' }),
                sid: sessionId,
            },
            issuedAt,
        );
        if (due) {
            const updated = await env.DB.prepare(
                `UPDATE sessions SET expires_at = ?2, last_used_at = ?1
                 WHERE id = ?3 AND user_id = ?4 AND ${LIVE_SESSION_SQL}
                   AND (expires_at IS NULL OR expires_at = ?5)`,
            )
                .bind(issuedAt, expiresAt, sessionId, userId, currentExpiry)
                .run();
            if (!updated.meta.changes) return ctx.jsonError('CONFLICT', 'Session changed during renewal', 409);
        }
        return withSecurityHeaders(
            Response.json({ token, refreshToken }, { headers: { ...corsHeaders, ...privateCacheHeaders } }),
        );
    }

    if (url.pathname === '/api/user/sessions' && request.method === 'GET') {
        const rows = await env.DB.prepare(
            `SELECT id, created_at, last_used_at, device_info, ip FROM sessions WHERE user_id = ?2 AND ${LIVE_SESSION_SQL} ORDER BY last_used_at DESC`,
        )
            .bind(Math.floor(Date.now() / 1000), userId)
            .all();
        const sessions = (rows.results || []).map((s: any) => ({
            id: s.id,
            created_at: s.created_at,
            last_used_at: s.last_used_at,
            device_info: s.device_info,
            ip: s.ip,
            is_current: s.id === sessionId,
        }));
        return withSecurityHeaders(
            new Response(JSON.stringify(sessions), {
                status: 200,
                headers: {
                    ...corsHeaders,
                    ...privateCacheHeaders,
                    'Content-Type': 'application/json',
                },
            }),
        );
    }

    if (url.pathname === '/api/user/sessions' && request.method === 'DELETE') {
        await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').bind(userId, sessionId).run();
        return withSecurityHeaders(
            new Response(JSON.stringify({ message: 'Other sessions terminated' }), {
                status: 200,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            }),
        );
    }

    if (url.pathname.match(/^\/api\/user\/sessions\/[^/]+$/) && request.method === 'DELETE') {
        const targetSid = url.pathname.split('/').pop()!;
        await env.DB.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?').bind(targetSid, userId).run();
        return withSecurityHeaders(
            new Response(JSON.stringify({ message: 'Session terminated' }), {
                status: 200,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            }),
        );
    }

    return null;
}
