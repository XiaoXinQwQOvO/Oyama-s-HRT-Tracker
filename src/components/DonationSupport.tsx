import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { useTranslation } from '../contexts/LanguageContext';
import { donationService } from '../services/donation';
import { copyText } from '../utils/clipboard';
import { groupDonationAddress } from '../utils/donationAddress';
import { Check, Copy } from './icons';

export default function DonationSupport() {
    const { t } = useTranslation();
    const [address, setAddress] = useState('');
    const [unavailable, setUnavailable] = useState(false);
    const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

    useEffect(() => {
        void donationService.get().then(setAddress).catch(() => setUnavailable(true));
    }, []);

    useEffect(() => {
        if (copyState === 'idle') return;
        const timer = window.setTimeout(() => setCopyState('idle'), 2500);
        return () => window.clearTimeout(timer);
    }, [copyState]);

    if (!address && !unavailable) return null;

    const copy = async () => {
        try {
            await copyText(address);
            setCopyState('copied');
        } catch {
            setCopyState('failed');
        }
    };

    const grouped = groupDonationAddress(address);
    return (
        <section aria-labelledby="support-heading">
            <h2 id="support-heading" className="group-heading mb-1">{t('settings.section.support')}</h2>
            {unavailable ? (
                <p className="py-3 text-sm text-[var(--text-muted)]">{t('settings.support.unavailable')}</p>
            ) : (
                <div className="mt-3 flex flex-col items-center gap-4 rounded-[var(--radius-lg)] border-(length:--hairline) border-[var(--border)] p-4 sm:flex-row">
                    <div aria-hidden="true" className="shrink-0 rounded-[var(--radius-md)] bg-white p-3">
                        <QRCodeSVG value={address} size={116} level="M" />
                    </div>
                    <div className="w-full min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-medium text-[var(--text)]">{t('settings.support.title')}</h3>
                            <span className="text-xs font-semibold text-[var(--accent-ink)]" dir="ltr">
                                USDT · TRC20
                            </span>
                        </div>
                        <div className="my-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] bg-[var(--surface-muted)] px-3 py-2">
                            <code className="min-w-0 select-all break-all text-xs leading-5 text-[var(--text-muted)]" dir="ltr">
                                <strong className="text-[var(--text)]">{grouped.lead}</strong>
                                {grouped.middle.map((group, i) => <span key={i} className="ms-1">{group}</span>)}
                                <strong className="ms-1 text-[var(--text)]">{grouped.tail}</strong>
                            </code>
                            <button
                                type="button"
                                onClick={copy}
                                className="inline-flex min-h-8 shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--accent-ink)]"
                            >
                                {copyState === 'copied' ? <Check size={15} /> : <Copy size={15} />}
                                <span aria-live="polite">
                                    {copyState === 'copied' ? t('settings.support.copied') : t('btn.copy')}
                                </span>
                            </button>
                        </div>
                        {copyState === 'failed' && (
                            <p className="field-hint is-error" role="alert">{t('export.copy_failed')}</p>
                        )}
                        <p className="text-xs leading-5 text-[var(--text-muted)]">{t('settings.support.network')}</p>
                    </div>
                </div>
            )}
        </section>
    );
}
