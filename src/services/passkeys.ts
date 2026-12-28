import type { AppTheme } from '../constants';
import { mobileTranslation } from '../i18n/mobile';
import { savedTheme } from '../utils/appearance';

// Serialise an ArrayBuffer (or BufferSource) to base64url without padding
function ab2b64url(buf: ArrayBuffer): string {
    return btoa(String.fromCharCode(...new Uint8Array(buf)))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=/g, '');
}

// Decode a base64url string to an ArrayBuffer
function b64url2ab(s: string): ArrayBuffer {
    const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
    const pad = (4 - (b64.length % 4)) % 4;
    const binary = atob(b64 + '='.repeat(pad));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
}

function serializeAttestationCredential(credential: PublicKeyCredential): object {
    const r = credential.response as AuthenticatorAttestationResponse;
    return {
        id: credential.id,
        rawId: ab2b64url(credential.rawId),
        response: {
            clientDataJSON: ab2b64url(r.clientDataJSON),
            attestationObject: ab2b64url(r.attestationObject),
        },
        type: credential.type,
    };
}

function serializeAssertionCredential(credential: PublicKeyCredential): object {
    const r = credential.response as AuthenticatorAssertionResponse;
    return {
        id: credential.id,
        rawId: ab2b64url(credential.rawId),
        response: {
            clientDataJSON: ab2b64url(r.clientDataJSON),
            authenticatorData: ab2b64url(r.authenticatorData),
            signature: ab2b64url(r.signature),
            userHandle: r.userHandle ? ab2b64url(r.userHandle) : null,
        },
        type: credential.type,
    };
}

export type Assertion = { challenge: string; rpId: string; credentialIds: string[] };
export type Enrollment = {
    challenge: string;
    rp: PublicKeyCredentialRpEntity;
    user: { id: string; name: string; displayName: string };
    pubKeyCredParams: PublicKeyCredentialParameters[];
    authenticatorSelection: AuthenticatorSelectionCriteria;
    timeout?: number;
    excludeCredentialIds?: string[];
};
export type PasskeyRequest = ({ action: 'get' } & Assertion) | ({ action: 'create' } & Enrollment);

export type SessionRequest = PasskeyRequest & { locale: string; theme: AppTheme };
type PasskeyBridge = { postMessage(data: SessionRequest): Promise<object | null> };
type Desktop = { core: { invoke<T>(command: string, args: Record<string, unknown>): Promise<T> } };

function desktop() {
    return (window as Window & { __TAURI__?: Desktop }).__TAURI__;
}

// 只有公开的 WebAuthn 参数会进入系统浏览器。一次性回调仅返回认证器响应。
async function desktopPasskey(data: SessionRequest): Promise<object | null> {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const state = ab2b64url(bytes.buffer);
    const payload = encodeURIComponent(JSON.stringify({ state, request: data }));
    const raw = await desktop()!.core.invoke<string>('desktop_passkey', { state, payload });
    const result = JSON.parse(raw) as { state: string; credential: object | null };
    if (result.state !== state) throw new Error('passkey.invalid_session');
    return result.credential;
}

function systemSession() {
    const host = window as Window & { webkit?: { messageHandlers?: { passkey?: PasskeyBridge } } };
    return host.webkit?.messageHandlers?.passkey;
}

export function canUsePasskeys(): boolean {
    return typeof window !== 'undefined' && !!(desktop() || systemSession() || (window.PublicKeyCredential && navigator.credentials));
}

function descriptor(id: string): PublicKeyCredentialDescriptor {
    return { type: 'public-key', id: b64url2ab(id) };
}

// 普通浏览器、Android WebView 和 iOS 系统认证窗口使用相同的凭据格式。
export async function browserPasskey(opts: PasskeyRequest): Promise<object | null> {
    const challenge = b64url2ab(opts.challenge);
    if (opts.action === 'get') {
        const credential = await navigator.credentials.get({
            publicKey: {
                rpId: opts.rpId,
                challenge,
                allowCredentials: opts.credentialIds.map(descriptor),
                timeout: 60000,
                userVerification: 'required',
            },
        });
        return credential && serializeAssertionCredential(credential as PublicKeyCredential);
    }
    const credential = await navigator.credentials.create({
        publicKey: {
            rp: opts.rp,
            user: { ...opts.user, id: b64url2ab(opts.user.id) },
            challenge,
            pubKeyCredParams: opts.pubKeyCredParams,
            authenticatorSelection: opts.authenticatorSelection,
            timeout: opts.timeout ?? 60000,
            excludeCredentials: (opts.excludeCredentialIds ?? []).map(descriptor),
        },
    });
    return credential && serializeAttestationCredential(credential as PublicKeyCredential);
}

function requestPasskey(data: PasskeyRequest) {
    const bridge = systemSession();
    if (!bridge && !desktop()) return browserPasskey(data);
    const locale = document.documentElement.lang;
    const theme = savedTheme();
    const request = { ...data, locale, theme };
    const t = mobileTranslation(locale);
    return (bridge ? bridge.postMessage(request) : desktopPasskey(request)).catch(() => {
        throw new Error(t('retry'));
    });
}

// 仅传递 WebAuthn 公开参数。挑战令牌和用户会话保留在应用内。
export function getPasskey({ challenge, rpId, credentialIds }: Assertion) {
    return requestPasskey({ action: 'get', challenge, rpId, credentialIds });
}

export function createPasskey(opts: Enrollment) {
    const { challenge, rp, user, pubKeyCredParams, authenticatorSelection, timeout, excludeCredentialIds } = opts;
    return requestPasskey({
        action: 'create', challenge, rp, user, pubKeyCredParams, authenticatorSelection, timeout, excludeCredentialIds,
    });
}
