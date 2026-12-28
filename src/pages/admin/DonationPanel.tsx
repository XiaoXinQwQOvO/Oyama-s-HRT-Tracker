import type { FC } from 'react';
import { useEffect, useState } from 'react';
import { BusyLabel } from '../../components/StableLabel';
import { useAuth } from '../../contexts/AuthContext';
import { useDialog } from '../../contexts/DialogContext';
import { donationService } from '../../services/donation';
import { BusyState, errorMessage, muted } from './shared';

export function useDonation({ active }: { active: boolean }) {
    const { token } = useAuth();
    const { showDialog } = useDialog();
    const [address, setAddress] = useState('');
    const [stored, setStored] = useState('');
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    const applyAddress = (value: string) => {
        setStored(value);
        setAddress(value);
    };

    useEffect(() => {
        if (!active || !token) return;
        setLoading(true);
        setError('');
        void donationService
            .getStored(token)
            .then(applyAddress)
            .catch(e => setError(errorMessage(e) || '无法加载收款地址。'))
            .finally(() => setLoading(false));
    }, [active, token]);

    const save = async () => {
        if (!token) return;
        setSaving(true);
        setError('');
        try {
            const saved = await donationService.save(token, address.trim());
            applyAddress(saved);
            showDialog('alert', saved ? '收款地址已保存，用户可在设置的“支持”中查看。' : '已隐藏捐赠信息。');
        } catch (e) {
            setError(errorMessage(e) || '保存收款地址失败。');
        } finally {
            setSaving(false);
        }
    };

    return { address, setAddress, stored, loading, saving, error, save };
}

export type DonationState = ReturnType<typeof useDonation>;

export const DonationPanel: FC<{ state: DonationState }> = ({ state }) => {
    const { address, setAddress, stored, loading, saving, error, save } = state;
    if (loading) return <BusyState />;

    return (
        <div>
            <label className="field-label mb-2" htmlFor="donation-usdt">
                USDT 收款地址（TRON / TRC20）
            </label>
            <input
                id="donation-usdt"
                value={address}
                onChange={e => setAddress(e.target.value)}
                className="input-base font-mono text-xs"
                placeholder="输入以 T 开头的 34 位地址"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                disabled={saving}
                aria-describedby="donation-hint"
            />
            <p id="donation-hint" className="field-hint">
                保存后，所有用户都能在“设置 → 常规设置 → 支持”看到收款地址和二维码。清空地址并保存即可隐藏。
            </p>
            {error && <p className="field-hint is-error" role="alert">{error}</p>}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                <span className={`text-xs ${muted}`}>{stored ? '已公开' : '未公开'}</span>
                <button
                    onClick={save}
                    disabled={saving || address.trim() === stored}
                    className="btn-primary disabled:opacity-45 disabled:pointer-events-none"
                >
                    <BusyLabel busy={saving} size={16}>保存</BusyLabel>
                </button>
            </div>
        </div>
    );
};
