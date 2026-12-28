import type { FC, ReactNode } from 'react';
import { ChevronLeft, Cloud, Flower, Password, Pencil, ShieldOff, Trash } from '../../../components/icons';
import { settingsSection } from '../../../components/SettingsListItem';
import type { AdminUser } from '../../../services/admin';
import { formatBytes } from '../../../utils/helpers';
import { ActionRow, muted, on, countLabel } from '../shared';
import type { UserTool } from '../types';
import type { UsersState } from './useUsers';
import { UserBackups } from './UserBackups';
import { UserPassword } from './UserPassword';
import { UserProfile } from './UserProfile';
import { UserTwoFactor } from './UserTwoFactor';

const toolTitle: Record<Exclude<UserTool, 'menu'>, string> = {
    backups: '云备份',
    '2fa': '双重认证',
    password: '修改密码',
    edit: '用户名和头像',
};

export const UserDetail: FC<{ user: AdminUser; state: UsersState }> = ({ user, state }) => {
    const { tool, setTool, openTool, setMemorial, handleDeleteUser } = state;

    if (tool === 'menu') {
        const twoFactorNote = [
            (user.has_totp ?? 0) > 0 && '验证器',
            (user.passkey_count ?? 0) > 0 && countLabel(user.passkey_count ?? 0, '个通行密钥'),
        ]
            .filter(Boolean)
            .join('、');
        // A memorial account is kept as it is: its backups can be looked
        // at, and the only thing left to do is to make it ordinary again.
        if (user.memorial) {
            return (
                <div className={settingsSection}>
                    <ActionRow
                        icon={Cloud}
                        label="云备份"
                        note={(user.backup_count ?? 0) > 0 ? formatBytes(user.total_backup_size || 0) : '暂无'}
                        onClick={() => openTool(user, 'backups')}
                    />
                    <ActionRow
                        icon={Flower}
                        label="纪念账户"
                        note="恢复为普通账户"
                        inPlace
                        onClick={() => setMemorial(user, false)}
                    />
                </div>
            );
        }
        return (
            <div className={settingsSection}>
                <ActionRow
                    icon={Cloud}
                    label="云备份"
                    note={(user.backup_count ?? 0) > 0 ? formatBytes(user.total_backup_size || 0) : '暂无'}
                    onClick={() => openTool(user, 'backups')}
                />
                <ActionRow
                    icon={ShieldOff}
                    label="双重认证"
                    note={twoFactorNote || '未启用'}
                    onClick={() => openTool(user, '2fa')}
                />
                <ActionRow icon={Password} label="修改密码" onClick={() => openTool(user, 'password')} />
                <ActionRow icon={Pencil} label="用户名和头像" onClick={() => openTool(user, 'edit')} />
                <ActionRow icon={Flower} label="设为纪念账户" inPlace onClick={() => setMemorial(user, true)} />
                <ActionRow icon={Trash} label="删除用户" danger onClick={() => handleDeleteUser(user)} />
            </div>
        );
    }

    let body: ReactNode;
    if (tool === 'password') body = <UserPassword user={user} state={state} />;
    else if (tool === 'edit') body = <UserProfile user={user} state={state} />;
    else if (tool === '2fa') body = <UserTwoFactor user={user} state={state} />;
    else body = <UserBackups user={user} state={state} />;

    return (
        <div>
            <button
                type="button"
                onClick={() => setTool('menu')}
                className={`-ml-2 mb-1 inline-flex h-8 items-center gap-1 rounded-full px-2 text-sm font-medium ${on} hover:bg-[var(--surface-hover)]`}
            >
                <ChevronLeft size={18} className={`${muted} rtl:-scale-x-100`} />
                {toolTitle[tool]}
            </button>
            {body}
        </div>
    );
};
