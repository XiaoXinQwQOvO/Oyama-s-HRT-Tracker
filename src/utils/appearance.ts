import type { AppTheme } from '../constants';

type AppearanceHost = Window & {
    HrtAppearance?: {
        systemDark(): boolean;
        apply(dark: boolean, background: number): void;
    };
    webkit?: { messageHandlers?: { appearance?: { postMessage(style: { dark: boolean; rgb: number }): void } } };
};

const query = '(prefers-color-scheme: dark)';
const host = () => window as AppearanceHost;

export function savedTheme(): AppTheme {
    return (localStorage.getItem('app-theme') as AppTheme | null) ?? 'system';
}

export function systemDark(): boolean {
    return host().HrtAppearance?.systemDark() ?? window.matchMedia(query).matches;
}

// 网页和 WebView 监听媒体查询，原生窗口还可以直接通知正在显示的页面。
export function followSystemTheme(update: (dark: boolean) => void) {
    const media = window.matchMedia(query);
    const sync = () => update(systemDark());
    const nativeChange = (event: Event) => update((event as CustomEvent<boolean>).detail);
    media.addEventListener('change', sync);
    window.addEventListener('hrt:system-theme', nativeChange);
    window.addEventListener('pageshow', sync);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
        media.removeEventListener('change', sync);
        window.removeEventListener('hrt:system-theme', nativeChange);
        window.removeEventListener('pageshow', sync);
        document.removeEventListener('visibilitychange', sync);
    };
}

export function applyTheme(theme: AppTheme, dark: boolean) {
    const root = document.documentElement;
    root.classList.toggle('dark', dark);
    root.classList.toggle('light', !dark);
    root.classList.toggle('mono', theme === 'mono');
    const background = getComputedStyle(root).getPropertyValue('--system-bar').trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background);
    const hex = background.slice(1);
    const rgb = Number.parseInt(hex.length === 3 ? hex.replace(/./g, '$&$&') : hex, 16);
    host().HrtAppearance?.apply(dark, rgb);
    host().webkit?.messageHandlers?.appearance?.postMessage({ dark, rgb });
}
