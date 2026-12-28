import React, { useState, useSyncExternalStore } from 'react';
import { Busy, ChevronRight } from '../../components/icons';
import { ApiError, apiEndpoint } from '../../services/apiClient';
import type { AdminUser } from '../../services/admin';
import { Lang } from '../../i18n/translations';

export const muted = 'text-[var(--text-muted)]';
export const on = 'text-[var(--text)]';
export const rowBase = 'w-full min-h-14 flex items-center justify-between gap-4 py-3.5 text-start';
export const textBtn =
    'shrink-0 inline-flex h-8 items-center gap-1 px-2.5 text-sm font-medium text-[var(--accent-ink)] rounded-full hover:bg-[var(--accent-subtle)] disabled:opacity-45 disabled:pointer-events-none';
export const dangerTextBtn =
    'shrink-0 inline-flex h-8 items-center gap-1 px-2.5 text-sm font-medium text-[var(--danger)] rounded-full hover:bg-[var(--surface-hover)] disabled:opacity-45 disabled:pointer-events-none';

const adminErrors: Record<string, string> = {
    ADMIN_REAUTH_REQUIRED: '请重新验证管理员密码。',
    INVALID_CREDENTIALS: '管理员密码不正确。',
    INVALID_RESPONSE: '管理员身份验证失败，请重试。',
    NOT_CONFIGURED: '尚未配置管理员密码。',
    FORBIDDEN: '没有权限执行此操作。',
    UNAUTHORIZED: '登录已失效，请重新登录。',
    RATE_LIMITED: '请求过于频繁，请稍后再试。',
    TOO_LARGE: '提交的内容过长。',
    ACCOUNT_MEMORIAL: '请先将纪念账户恢复为普通账户。',
    NOT_FOUND: '找不到该用户。',
    CONFLICT: '该用户名已被占用。',
    MIGRATION_REQUIRED: '请先更新数据库中的纪念账户字段。',
    INVALID_DONATION_ADDRESS: '请输入有效的 TRON（TRC20）收款地址。',
};

export function errorMessage(error: unknown): string {
    if (!(error instanceof ApiError)) return '';
    if (error.code === 'INVALID_REQUEST') {
        if (error.message === 'Invalid username format') return '用户名格式不正确或属于保留名称。';
        if (error.message.startsWith('Password is too easy')) return '密码太容易猜到，请使用更长或更复杂的密码。';
        if (error.message.startsWith('Password must be')) return '请检查密码长度，最多支持 72 个 UTF-8 字节。';
        if (error.message.startsWith('Notice body')) return '每种语言的公告内容不能超过 2000 个字符。';
    }
    return adminErrors[error.code] ?? '';
}

export function timeAgo(ts: number | null | undefined): string {
    if (!ts) return '从未';
    const diff = Math.floor(Date.now() / 1000) - ts;
    if (diff < 60) return '刚刚';
    if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
    if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前';
    return Math.floor(diff / 86400) + ' 天前';
}

export const countLabel = (n: number, unit: string) => `${n.toLocaleString('zh-CN')} ${unit}`;

// datetime-local <-> unix seconds. The strings speak the operator's local
// time; everything stored and compared server-side is UTC seconds.
export const toLocalInput = (ts: number | null): string => {
    if (!ts) return '';
    const d = new Date(ts * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const fromLocalInput = (value: string): number | null => {
    if (!value) return null;
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
};
export const dateToLocalInput = (date: Date) =>
    new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
export const formatWhen = (value: string) =>
    new Date(value).toLocaleString('zh-CN', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });

export const NOTICE_LANGS: { id: 'default' | Lang; label: string }[] = [
    { id: 'default', label: '默认语言' },
    { id: 'zh', label: '简体中文' },
    { id: 'zh-TW', label: '繁体中文' },
    { id: 'yue', label: '粤语' },
    { id: 'en', label: '英语' },
    { id: 'ja', label: '日语' },
    { id: 'ko', label: '韩语' },
    { id: 'tr', label: '土耳其语' },
    { id: 'ru', label: '俄语' },
    { id: 'uk', label: '乌克兰语' },
];

/** A user's picture, or their first two letters when they have none. */
export const Avatar: React.FC<{ username: string }> = ({ username }) => {
    const [failed, setFailed] = useState(false);
    return (
        <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-[var(--surface-muted)]">
            {failed ? (
                <span className={`text-xs font-medium ${muted}`}>{username.substring(0, 2).toUpperCase()}</span>
            ) : (
                <img
                    src={apiEndpoint(`/api/user/avatar/${username}`)}
                    alt=""
                    className="h-full w-full object-cover"
                    onError={() => setFailed(true)}
                />
            )}
        </span>
    );
};

/** One line in a user's actions: icon, name, an optional note, and a chevron. */
export const ActionRow: React.FC<{
    icon: React.ElementType;
    label: string;
    note?: string;
    danger?: boolean;
    /** Acts in place (a dialog) instead of opening a page, so no chevron. */
    inPlace?: boolean;
    onClick: () => void;
}> = ({ icon: Icon, label, note, danger, inPlace, onClick }) => (
    <button
        type="button"
        onClick={onClick}
        style={{ '--divider-inset': '2rem' } as React.CSSProperties}
        className={`${rowBase} min-h-12 py-3 row-bleed rounded-[var(--radius-md)] hover:bg-[var(--surface-hover)]`}
    >
        <span className="flex min-w-0 items-center gap-3">
            <Icon size={20} strokeWidth={1.75} className={`shrink-0 ${danger ? 'text-[var(--danger)]' : muted}`} />
            <span className={`text-sm ${danger ? 'text-[var(--danger)]' : on}`}>{label}</span>
        </span>
        <span className={`flex min-w-0 items-center gap-1 text-sm ${muted}`}>
            {note && <span className="truncate tabular-nums">{note}</span>}
            {!danger && !inPlace && <ChevronRight size={18} className="shrink-0 opacity-70 rtl:-scale-x-100" />}
        </span>
    </button>
);

/** A line with a name and a short state on the left and one action on the right. */
export const FactorRow: React.FC<{ label: string; state: string; children: React.ReactNode }> = ({
    label,
    state,
    children,
}) => (
    <div className={`${rowBase} min-h-12 py-3`}>
        <div className="min-w-0">
            <p className={`text-sm ${on}`}>{label}</p>
            <p className={`text-xs ${muted} mt-0.5 tabular-nums`}>{state}</p>
        </div>
        {children}
    </div>
);

export const BusyState: React.FC = () => (
    <div className="flex justify-center py-8">
        <Busy className={`animate-spin ${muted}`} size={20} />
    </div>
);

export const has2FA = (u: AdminUser) => (u.has_totp ?? 0) > 0 || (u.passkey_count ?? 0) > 0;

export const userMeta = (u: AdminUser) =>
    [
        u.memorial && '纪念账户',
        (u.backup_count ?? 0) > 0 && `${countLabel(u.backup_count ?? 0, '份备份')}（${timeAgo(u.last_backup_at)}）`,
        has2FA(u) && '已开启双重认证',
    ]
        .filter(Boolean)
        .join(' · ');

// One layout on the page at a time: both at once (one hidden) gave every
// field and fold two copies with the same id.
const WIDE = '(min-width: 768px)';
const subscribeWide = (cb: () => void) => {
    const mq = window.matchMedia(WIDE);
    mq.addEventListener('change', cb);
    return () => mq.removeEventListener('change', cb);
};
export const useWide = () => useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches);
