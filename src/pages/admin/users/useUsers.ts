import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../../contexts/AuthContext';
import { useDialog } from '../../../contexts/DialogContext';
import { useEscape } from '../../../hooks/useEscape';
import { useSwitchAnimation } from '../../../components/Tabs';
import { adminService, AdminUser, AdminUser2FA, TwoFactorScope } from '../../../services/admin';
import type { BackupMeta } from '../../../services/cloud';
import { TOOL_ORDER, UserTool } from '../types';
import { errorMessage, countLabel } from '../shared';

const PAGE_SIZE = 20;

export function useUsers() {
    const { token } = useAuth();
    const { showDialog } = useDialog();

    const [users, setUsers] = useState<AdminUser[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [searchDebounce, setSearchDebounce] = useState('');
    const [page, setPage] = useState(1);
    const [totalUsers, setTotalUsers] = useState(0);
    const totalPages = Math.max(1, Math.ceil(totalUsers / PAGE_SIZE));

    // One user is open at a time. `shownId` stays on the last one opened, so
    // its actions are still there while the fold closes over them.
    const [openId, setOpenId] = useState<string | null>(null);
    const [shownId, setShownId] = useState<string | null>(null);
    const [tool, setTool] = useState<UserTool>('menu');
    const toolAnim = useSwitchAnimation(tool, TOOL_ORDER);
    useEscape(() => {
        if (tool !== 'menu') setTool('menu');
        else setOpenId(null);
    }, !!openId);

    const [newPassword, setNewPassword] = useState('');
    const [newUsername, setNewUsername] = useState('');
    const [backups, setBackups] = useState<BackupMeta[]>([]);
    const [backupsLoading, setBackupsLoading] = useState(false);
    const [twoFA, setTwoFA] = useState<AdminUser2FA | null>(null);
    const [twoFALoading, setTwoFALoading] = useState(false);

    useEffect(() => {
        const timer = setTimeout(() => setSearchDebounce(searchQuery), 300);
        return () => clearTimeout(timer);
    }, [searchQuery]);

    const fetchUsers = useCallback(async () => {
        if (!token) return;
        setLoading(true);
        setError(null);
        try {
            const data = await adminService.getUsers(token, searchDebounce || undefined, page, PAGE_SIZE);
            setUsers(data.users);
            setTotalUsers(data.total);
        } catch {
            setError('无法加载用户列表。');
        } finally {
            setLoading(false);
        }
    }, [token, searchDebounce, page]);

    useEffect(() => {
        fetchUsers();
    }, [fetchUsers]);

    useEffect(() => {
        setPage(1);
    }, [searchDebounce]);

    // Another page or search takes the open user off the list.
    useEffect(() => {
        setOpenId(null);
    }, [page, searchDebounce]);

    const toggleUser = (u: AdminUser) => {
        if (openId === u.id) {
            setOpenId(null);
            return;
        }
        setTool('menu');
        setOpenId(u.id);
        setShownId(u.id);
    };

    const openTool = async (u: AdminUser, next: UserTool) => {
        setTool(next);
        if (next === 'password') setNewPassword('');
        if (next === 'edit') setNewUsername(u.username);
        if (!token) return;
        if (next === 'backups') {
            setBackupsLoading(true);
            try {
                setBackups(await adminService.getUserBackups(token, u.id));
            } catch {
                setBackups([]);
            } finally {
                setBackupsLoading(false);
            }
        }
        if (next === '2fa') {
            setTwoFA(null);
            setTwoFALoading(true);
            try {
                setTwoFA(await adminService.getUser2FA(token, u.id));
            } catch {
                setTwoFA(null);
            } finally {
                setTwoFALoading(false);
            }
        }
    };

    const handleDeleteUser = (user: AdminUser) => {
        if (!token) return;
        showDialog(
            'confirm',
            `确定要删除 ${user.username} 及其全部数据吗？此操作无法撤销。`,
            async () => {
                try {
                    await adminService.deleteUser(token, user.id);
                    setUsers(prev => prev.filter(u => u.id !== user.id));
                    setTotalUsers(n => Math.max(0, n - 1));
                    setOpenId(null);
                } catch {
                    showDialog('alert', '删除用户失败。');
                }
            },
            { danger: true },
        );
    };

    const setMemorial = (user: AdminUser, memorial: boolean) => {
        if (!token) return;
        showDialog(
            'confirm',
            memorial
                ? `确定将 ${user.username} 设为纪念账户吗？所有设备都将退出登录，账户将无法再次登录。备份和分享链接会保留，你可以随时恢复普通账户。`
                : `确定将 ${user.username} 恢复为普通账户吗？恢复后可使用原密码登录。`,
            async () => {
                try {
                    await adminService.setMemorial(token, user.id, memorial);
                    setUsers(prev => prev.map(u => (u.id === user.id ? { ...u, memorial } : u)));
                } catch (e: unknown) {
                    showDialog('alert', errorMessage(e) || '更改纪念账户设置失败。');
                }
            },
            { confirmLabel: memorial ? '设为纪念账户' : '恢复为普通账户' },
        );
    };

    const submitPassword = async (user: AdminUser) => {
        if (!token) return;
        try {
            const { sessionsRevoked } = await adminService.changeUserPassword(token, user.id, newPassword);
            showDialog(
                'alert',
                sessionsRevoked > 0
                    ? `密码已修改，已结束 ${countLabel(sessionsRevoked, '个登录会话')}。`
                    : '密码已修改。',
            );
            setTool('menu');
        } catch (e: unknown) {
            showDialog('alert', errorMessage(e) || '修改密码失败。');
        }
    };

    const submitUsername = async (user: AdminUser) => {
        if (!token) return;
        try {
            await adminService.changeUsername(token, user.id, newUsername);
            setUsers(prev => prev.map(u => (u.id === user.id ? { ...u, username: newUsername.trim() } : u)));
            showDialog('alert', '用户名已修改。');
            setTool('menu');
        } catch (e: unknown) {
            showDialog('alert', errorMessage(e) || '修改用户名失败。');
        }
    };

    const handleResetAvatar = (user: AdminUser) => {
        if (!token) return;
        showDialog(
            'confirm',
            `确定要移除 ${user.username} 上传的头像吗？`,
            async () => {
                try {
                    await adminService.resetAvatar(token, user.id);
                    showDialog('alert', '头像已移除。');
                } catch {
                    showDialog('alert', '移除头像失败。');
                }
            },
            { danger: true },
        );
    };

    const clearTwoFA = (user: AdminUser, scope: TwoFactorScope, confirmText: string) => {
        if (!token) return;
        showDialog(
            'confirm',
            confirmText,
            async () => {
                try {
                    const cleared = await adminService.clearUser2FA(token, user.id, scope);
                    setTwoFA(await adminService.getUser2FA(token, user.id));
                    setUsers(prev =>
                        prev.map(u =>
                            u.id === user.id
                                ? {
                                      ...u,
                                      has_totp: cleared.totp ? 0 : u.has_totp,
                                      passkey_count: cleared.passkeys > 0 ? 0 : u.passkey_count,
                                  }
                                : u,
                        ),
                    );
                    const parts = [
                        cleared.totp && '验证器应用',
                        cleared.passkeys > 0 && countLabel(cleared.passkeys, '个通行密钥'),
                        cleared.backupCodes > 0 && countLabel(cleared.backupCodes, '个备份码'),
                    ].filter(Boolean) as string[];
                    const sessions = cleared.sessions > 0 ? `已结束 ${countLabel(cleared.sessions, '个登录会话')}。` : '';
                    showDialog(
                        'alert',
                        parts.length
                            ? `已移除${parts.join('、')}。${sessions}`
                            : `${user.username} 没有可移除的双重认证方式。`,
                    );
                } catch (e: unknown) {
                    showDialog('alert', errorMessage(e) || '重置双重认证失败。');
                }
            },
            { danger: true },
        );
    };

    const handleDeleteBackup = async (user: AdminUser, backupId: string) => {
        if (!token) return;
        try {
            await adminService.deleteBackup(token, user.id, backupId);
            setBackups(prev => prev.filter(b => b.id !== backupId));
            setUsers(prev =>
                prev.map(u => (u.id === user.id ? { ...u, backup_count: Math.max(0, (u.backup_count || 1) - 1) } : u)),
            );
        } catch {
            showDialog('alert', '删除备份失败。');
        }
    };

    const handlePurgeBackups = (user: AdminUser) => {
        if (!token) return;
        showDialog(
            'confirm',
            `确定要删除 ${user.username} 的全部云备份吗？`,
            async () => {
                try {
                    await adminService.purgeBackups(token, user.id);
                    setBackups([]);
                    setUsers(prev =>
                        prev.map(u =>
                            u.id === user.id
                                ? { ...u, backup_count: 0, last_backup_at: null, total_backup_size: 0 }
                                : u,
                        ),
                    );
                } catch {
                    showDialog('alert', '删除云备份失败。');
                }
            },
            { danger: true },
        );
    };

    return {
        users,
        loading,
        error,
        searchQuery,
        setSearchQuery,
        searchDebounce,
        page,
        setPage,
        totalUsers,
        totalPages,
        openId,
        shownId,
        tool,
        setTool,
        toolAnim,
        newPassword,
        setNewPassword,
        newUsername,
        setNewUsername,
        backups,
        backupsLoading,
        twoFA,
        twoFALoading,
        toggleUser,
        openTool,
        handleDeleteUser,
        setMemorial,
        submitPassword,
        submitUsername,
        handleResetAvatar,
        clearTwoFA,
        handleDeleteBackup,
        handlePurgeBackups,
    };
}

export type UsersState = ReturnType<typeof useUsers>;
