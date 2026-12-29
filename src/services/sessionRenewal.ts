import { decodeJwt } from 'jose';
import { SESSION_RENEWAL_WINDOW_SECONDS } from '../shared/sessionPolicy';

// These claims only schedule work and identify the local session. All
// authentication, including expiry and revocation, is done on the server.
function sessionClaims(token: string) {
    try {
        return decodeJwt<{ sid?: string }>(token);
    } catch {
        return null;
    }
}

export function sessionIdFromToken(token: string | null): string | null {
    const sid = token && sessionClaims(token)?.sid;
    return typeof sid === 'string' && sid ? sid : null;
}

export function sameSession(token: string, other: string | null): boolean {
    if (token === other) return true;
    const sid = sessionIdFromToken(token);
    return sid !== null && sid === sessionIdFromToken(other);
}

// A request may still hold the token from before renewal. Never substitute a
// different login (including another session for the very same account).
export function currentSessionToken(token: string): string {
    if (typeof window === 'undefined') return token;
    const stored = localStorage.getItem('auth_token');
    return stored && sameSession(token, stored) ? stored : token;
}

const MINUTE = 60_000;

function renewalTime(token: string): number {
    const claims = sessionClaims(token);
    return claims?.sid && claims.exp ? (claims.exp - SESSION_RENEWAL_WINDOW_SECONDS) * 1000 : Infinity;
}

export interface SessionCredentials {
    token: string;
    refreshToken?: string;
}

export function storeSessionCredentials({ token, refreshToken }: SessionCredentials) {
    if (refreshToken) localStorage.setItem('auth_refresh', refreshToken);
    else localStorage.removeItem('auth_refresh');
    localStorage.setItem('auth_token', token);
}

export function watchSessionRenewal(
    token: string,
    renew: (token: string) => Promise<SessionCredentials>,
    onRenewed: (token: string) => void,
    onSessionEnded: () => void,
): () => void {
    let dueAt = renewalTime(token);
    if (dueAt === Infinity) return () => {};
    let pending = false;
    let disposed = false;
    let retryAt = 0;

    const adopt = (next: string) => {
        // The server can return the same token while its clock is still
        // outside the renewal window. Avoid retrying on every interaction.
        retryAt = next === token ? Date.now() + MINUTE : 0;
        token = next;
        dueAt = renewalTime(next);
        onRenewed(next);
    };

    const syncTab = (event?: StorageEvent) => {
        if (event?.key && event.key !== 'auth_token') return;
        const current = localStorage.getItem('auth_token');
        if (current === token) return;
        if (current && sameSession(token, current)) adopt(current);
        else onSessionEnded();
    };

    const renewIfDue = async () => {
        const now = Date.now();
        if (document.hidden || pending || now < dueAt || now < retryAt) return;
        if (localStorage.getItem('auth_token') !== token) {
            syncTab();
            return;
        }
        pending = true;
        const requested = token;
        try {
            const next = await renew(requested);
            if (disposed || localStorage.getItem('auth_token') !== requested || !sameSession(requested, next.token))
                return;
            storeSessionCredentials(next);
            adopt(next.token);
        } catch {
            // A tagged 401 is handled by apiFetch. An offline client keeps its
            // session and can try again on the next interaction or reconnect.
            retryAt = Date.now() + MINUTE;
        } finally {
            pending = false;
        }
    };
    const onOnline = () => {
        retryAt = 0;
        void renewIfDue();
    };

    // Local-only use counts. Background timers and cloud polling do not
    // silently keep an unattended client signed in.
    const activity = ['pageshow', 'focus', 'pointerdown', 'keydown', 'wheel'];
    for (const event of activity) window.addEventListener(event, renewIfDue, { passive: true });
    document.addEventListener('visibilitychange', renewIfDue);
    window.addEventListener('online', onOnline);
    window.addEventListener('storage', syncTab);
    // An effect may unmount and remount synchronously in React Strict Mode.
    if (Date.now() >= dueAt) {
        queueMicrotask(() => {
            if (!disposed) void renewIfDue();
        });
    }
    return () => {
        disposed = true;
        for (const event of activity) window.removeEventListener(event, renewIfDue);
        document.removeEventListener('visibilitychange', renewIfDue);
        window.removeEventListener('online', onOnline);
        window.removeEventListener('storage', syncTab);
    };
}
