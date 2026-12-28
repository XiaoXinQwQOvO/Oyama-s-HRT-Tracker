import './index.css';
import './styles/passkey-session.css';
import { mobileTranslation } from './i18n/mobile';
import { applyTheme, followSystemTheme } from './utils/appearance';
import { browserPasskey, type SessionRequest } from './services/passkeys';

// 系统认证窗口由应用发起。片段不随 HTTP 请求发送，读取后立即从历史记录移除。
const fragment = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
const desktop = /^(\d+):/.exec(fragment);
const encoded = fragment.slice(desktop?.[0].length ?? 0);
const payload = encoded && window.top === window && location.origin === 'https://hrt.mtf.quest'
    ? JSON.parse(decodeURIComponent(encoded)) as { state: string; request: SessionRequest }
    : null;
const locale = payload?.request.locale ?? navigator.language;
document.documentElement.lang = locale;
const theme = payload?.request.theme ?? 'system';
if (theme === 'system') followSystemTheme(dark => applyTheme(theme, dark));
else applyTheme(theme, theme === 'dark');
const t = mobileTranslation(locale);

function reply(state: string, credential: object | null) {
    const result = { state, credential };
    if (desktop) {
        // 固定回到本机，仅传递签名结果。服务端挑战令牌和会话均留在发起客户端。
        const data = encodeURIComponent(JSON.stringify({ result, done: t('done'), retry: t('retry') }));
        location.replace(`http://127.0.0.1:${Number(desktop[1])}/passkey/${encodeURIComponent(state)}#${data}`);
    } else {
        location.replace('quest-mtf-hrt://passkey#' + encodeURIComponent(JSON.stringify(result)));
    }
}

const title = document.querySelector('h1')!;
const status = document.getElementById('status')!;
document.title = title.textContent = t('title');
status.textContent = t('start');
if (payload) {
    const { state, request } = payload;
    const button = document.querySelector('button')!;
    if (request.action === 'create') {
        const account = document.getElementById('account')!;
        account.textContent = request.user.name;
        account.hidden = false;
    }
    button.textContent = t(request.action === 'create' ? 'create' : 'verify');
    status.textContent = t('hint');
    button.hidden = false;
    button.onclick = async () => {
        button.disabled = true;
        try {
            reply(state, await browserPasskey(request));
        } catch (error) {
            if (desktop && error instanceof DOMException && error.name === 'NotAllowedError') {
                reply(state, null);
                return;
            }
            status.dataset.error = 'true';
            status.textContent = t('retry');
            button.disabled = false;
        }
    };
}
