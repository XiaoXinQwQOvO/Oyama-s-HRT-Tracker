import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { useTranslation } from '../contexts/LanguageContext';
import { donation } from '../shared/donation';
import { copyText } from '../utils/clipboard';
import { groupDonationAddress } from '../utils/donationAddress';
import { fill } from '../utils/regimenText';
import { Check, Copy } from './icons';

const grouped = groupDonationAddress(donation.usdt);

export default function DonationSupport() {
    const { t } = useTranslation();
    const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

    useEffect(() => {
        if (copyState === 'idle') return;
        const timer = window.setTimeout(() => setCopyState('idle'), 2500);
        return () => window.clearTimeout(timer);
    }, [copyState]);

    const copy = async () => {
        try {
            await copyText(donation.usdt);
            setCopyState('copied');
        } catch {
            setCopyState('failed');
        }
    };

    return (
        <section aria-labelledby="support-heading">
            <h2 id="support-heading" className="group-heading mb-1">
                {t('settings.section.support')}
            </h2>
            <div className="flex flex-col items-center gap-4 py-3 sm:flex-row">
                <QRCodeSVG
                    aria-hidden="true"
                    value={donation.usdt}
                    level="M"
                    marginSize={4}
                    className="size-[var(--space-32)] shrink-0 rounded-[var(--radius-md)]"
                />
                <div className="w-full min-w-0 flex-1 text-start">
                    <h3 className="text-sm font-medium text-[var(--text)]">{t('settings.support.title')}</h3>
                    <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">{t('settings.support.network')}</p>
                    <div className="my-2 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] bg-[var(--surface-muted)] px-3 py-2">
                        <code dir="ltr" className="min-w-0 select-all text-xs leading-5 tabular-nums text-[var(--text-muted)]">
                            <strong className="text-[var(--text)]">{grouped.lead}</strong>
                            {grouped.middle.map((group, i) => (
                                <span key={i} className="ms-1 inline-block">{group}</span>
                            ))}
                            <strong className="ms-1 inline-block text-[var(--text)]">{grouped.tail}</strong>
                        </code>
                        <button
                            type="button"
                            onClick={copy}
                            className="inline-flex min-h-8 shrink-0 items-center gap-2 text-xs font-medium text-[var(--accent-ink)]"
                        >
                            {copyState === 'copied' ? <Check size={16} /> : <Copy size={16} />}
                            <span aria-live="polite">
                                {copyState === 'copied' ? t('settings.support.copied') : t('btn.copy')}
                            </span>
                        </button>
                    </div>
                    {copyState === 'failed' && (
                        <p className="field-hint is-error" role="alert">{t('export.copy_failed')}</p>
                    )}
                    <p className="text-xs leading-5 tabular-nums text-[var(--text-muted)]">
                        {fill(t('settings.support.split'), donation)}
                    </p>
                </div>
            </div>
        </section>
    );
}
