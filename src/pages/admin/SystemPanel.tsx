import type { FC } from 'react';
import { useState } from 'react';
import { BusyLabel } from '../../components/StableLabel';
import { settingsSection } from '../../components/SettingsListItem';
import { useAuth } from '../../contexts/AuthContext';
import { adminService, StorageReport } from '../../services/admin';
import { formatBytes } from '../../utils/helpers';
import { errorMessage, muted, on, countLabel, rowBase, textBtn, timeAgo } from './shared';

const tableLabels: Record<string, string> = {
    content: '云备份',
    dosage_shares: '分享快照',
    users: '用户',
    sessions: '登录会话',
    passkeys: '通行密钥',
    backup_codes: '备份码',
    deletion_log: '删除记录',
};

export function useStorage() {
    const { token } = useAuth();

    const [storage, setStorage] = useState<StorageReport | null>(null);
    const [storageLoading, setStorageLoading] = useState(false);
    const [storageError, setStorageError] = useState<string | null>(null);

    const loadStorage = async () => {
        if (!token) return;
        setStorageLoading(true);
        setStorageError(null);
        try {
            setStorage(await adminService.getStorage(token));
        } catch (e: unknown) {
            setStorageError(errorMessage(e) || '无法统计存储用量。');
        } finally {
            setStorageLoading(false);
        }
    };

    return { storage, storageLoading, storageError, loadStorage };
}

export type StorageState = ReturnType<typeof useStorage>;

export const SystemPanel: FC<{ state: StorageState }> = ({ state }) => {
    const { storage, storageLoading, storageError, loadStorage } = state;

    return (
        <div>
            <div className={settingsSection}>
                <div className={rowBase}>
                    <div className="min-w-0">
                        <p className={`text-sm ${on}`}>存储用量</p>
                        <p className={`text-xs ${muted} mt-0.5 tabular-nums`}>
                            {storage
                                ? `备份和分享快照共 ${formatBytes(storage.payload_bytes)}，${timeAgo(storage.measured_at)}统计`
                                : '统计数据库记录数及备份和分享快照的大小'}
                        </p>
                    </div>
                    <button onClick={loadStorage} disabled={storageLoading} className={textBtn}>
                        <BusyLabel busy={storageLoading} size={16}>
                            {storage ? '刷新' : '统计'}
                        </BusyLabel>
                    </button>
                </div>
                {storage?.tables.map(t => (
                    <div key={t.table} className={`${rowBase} min-h-11 py-2.5`}>
                        <span className={`min-w-0 truncate text-sm ${on}`}>{tableLabels[t.table] ?? t.table}</span>
                        <span className={`shrink-0 text-sm ${muted} tabular-nums`}>
                            {countLabel(t.rows, '条')}
                            {t.payload_bytes > 0 ? `，${formatBytes(t.payload_bytes)}` : ''}
                        </span>
                    </div>
                ))}
                <div className={rowBase}>
                    <span className={`text-sm ${on}`}>运行状态</span>
                    <span className={`text-sm ${muted}`}>正常</span>
                </div>
                <div className={rowBase}>
                    <span className={`text-sm ${on}`}>后端服务</span>
                    <span className={`text-sm ${muted}`}>
                        {window.location.hostname === 'localhost' ? '本地' : '远程'}
                    </span>
                </div>
            </div>
            {storageError && <p className="field-hint is-error">{storageError}</p>}
        </div>
    );
};
