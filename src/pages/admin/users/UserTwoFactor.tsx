import type { FC } from 'react';
import type { AdminUser } from '../../../services/admin';
import { settingsSection } from '../../../components/SettingsListItem';
import { BusyState, dangerTextBtn, FactorRow, muted, countLabel } from '../shared';
import type { UsersState } from './useUsers';

export const UserTwoFactor: FC<{ user: AdminUser; state: UsersState }> = ({ user, state }) => {
    const { twoFA, twoFALoading, clearTwoFA } = state;

    if (twoFALoading) return <BusyState />;
    if (!twoFA) return <p className={`text-sm ${muted} py-4`}>无法加载双重认证设置</p>;

    return (
        <div>
            <div className={settingsSection}>
                <FactorRow label="验证器应用" state={twoFA.totp ? '已启用' : '未启用'}>
                    <button
                        onClick={() =>
                            clearTwoFA(
                                user,
                                'totp',
                                `确定要为 ${user.username} 停用验证器应用吗？该账户将在所有设备上退出登录。`,
                            )
                        }
                        disabled={!twoFA.totp}
                        className={dangerTextBtn}
                    >
                        停用
                    </button>
                </FactorRow>
                <FactorRow label="通行密钥" state={twoFA.passkeys === 0 ? '暂无' : countLabel(twoFA.passkeys, '个通行密钥')}>
                    <button
                        onClick={() =>
                            clearTwoFA(
                                user,
                                'passkeys',
                                `确定要移除 ${user.username} 的全部 ${twoFA.passkeys} 个通行密钥吗？该账户将在所有设备上退出登录。`,
                            )
                        }
                        disabled={twoFA.passkeys === 0}
                        className={dangerTextBtn}
                    >
                        移除
                    </button>
                </FactorRow>
                <FactorRow
                    label="备份码"
                    state={twoFA.backupCodes === 0 ? '无可用备份码' : `剩余 ${twoFA.backupCodes} 个`}
                >
                    <button
                        onClick={() =>
                            clearTwoFA(
                                user,
                                'backup_codes',
                                `确定要清除 ${user.username} 剩余的备份码吗？已登录的设备会保持登录。`,
                            )
                        }
                        disabled={twoFA.backupCodes === 0}
                        className={dangerTextBtn}
                    >
                        清除
                    </button>
                </FactorRow>
            </div>
            <p className={`text-xs ${muted} mt-4`}>
                移除全部双重认证后，仅凭密码即可登录。请先核实申请人的身份。
            </p>
            <div className="mt-3 flex justify-end">
                <button
                    onClick={() =>
                        clearTwoFA(
                            user,
                            'all',
                            `确定要移除 ${user.username} 的全部双重认证吗？这会停用验证器应用，删除所有通行密钥和备份码，并让该账户在所有设备上退出登录。`,
                        )
                    }
                    disabled={!twoFA.enabled && twoFA.backupCodes === 0}
                    className={dangerTextBtn}
                >
                    全部移除
                </button>
            </div>
        </div>
    );
};
