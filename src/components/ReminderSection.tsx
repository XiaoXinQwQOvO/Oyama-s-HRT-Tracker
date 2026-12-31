import React, { useEffect, useState } from 'react';
import { Clock, Eye } from './icons';
import { SettingsListItem, settingsSection, settingsMuted } from './SettingsListItem';
import Switch from './Switch';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from '../contexts/LanguageContext';
import { useReminderState } from '../hooks/useReminders';
import {
    reminderSupport,
    selectReminderItems,
    setReminderClocks,
    setReminderDetails,
    turnRemindersOff,
    turnRemindersOn,
    type ReminderSupport,
} from '../services/reminders';
import { hasNativeReminders } from '../services/nativeReminders';
import { REMINDER_STEP_S } from '../shared/reminderPolicy';
import { LOCAL_OWNER } from '../utils/backupState';
import type { PlanItem } from '../utils/plan';
import { fill, frequencyLabel, regimenLabel } from '../utils/regimenText';
import { clocksOfDay, clockText, parseClock, reminderClock } from '../utils/reminderTimes';

const ReminderSection: React.FC<{ plan: PlanItem[] }> = ({ plan }) => {
    const { t } = useTranslation();
    const { user } = useAuth();
    const { on, clocks, selected, showDetails, blocked, unsent } = useReminderState();
    const [support, setSupport] = useState<ReminderSupport | 'loading' | 'offline'>('loading');
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<'blocked' | 'failed' | null>(null);

    useEffect(() => {
        if (hasNativeReminders) return;
        let gone = false;
        const refresh = async () => {
            const can = await reminderSupport().catch(() => 'offline' as const);
            if (!gone) setSupport(can);
        };
        void refresh();
        window.addEventListener('online', refresh);
        navigator.serviceWorker?.addEventListener('controllerchange', refresh);
        return () => {
            gone = true;
            window.removeEventListener('online', refresh);
            navigator.serviceWorker?.removeEventListener('controllerchange', refresh);
        };
    }, []);

    const change = async (next: boolean) => {
        if (busy) return;
        setBusy(true);
        setProblem(null);
        if (next) {
            const result = await turnRemindersOn(user?.id ?? LOCAL_OWNER);
            if (result !== 'on') setProblem(result);
        } else {
            await turnRemindersOff();
        }
        setBusy(false);
    };

    const chosen = selected ?? plan.map(item => item.id);
    const canChange = on || hasNativeReminders || support === 'yes';
    const description = on
        ? t(plan.length ? 'reminder.choose' : 'reminder.empty')
        : canChange
          ? t('reminder.desc')
          : support === 'loading'
            ? t('common.loading')
            : t(`reminder.${support}`);
    const warning = problem === 'failed'
        ? t('reminder.failed')
        : problem === 'blocked' || blocked
          ? t(hasNativeReminders ? 'reminder.local_blocked' : 'reminder.blocked')
          : unsent
            ? t(hasNativeReminders ? 'reminder.local_failed' : 'reminder.unsent')
            : null;

    return (
        <section aria-label={t('reminder.title')} aria-busy={busy}>
            <div className={settingsSection}>
                <SettingsListItem
                    icon={Clock}
                    title={t('reminder.title')}
                    description={description}
                    showChevron={false}
                    trailing={canChange && (
                        <Switch checked={on} onChange={next => void change(next)} label={t('reminder.title')} />
                    )}
                />
                {on && plan.length > 0 && (
                    <SettingsListItem
                        icon={Eye}
                        title={t('reminder.details')}
                        description={t('reminder.privacy')}
                        showChevron={false}
                        trailing={
                            <Switch checked={showDetails} onChange={setReminderDetails} label={t('reminder.details')} />
                        }
                    />
                )}
                {on && plan.map(item => {
                    const checked = chosen.includes(item.id);
                    const clock = clocks[item.id];
                    const label = regimenLabel(item, t, String);
                    const others = clock === undefined ? [] : clocksOfDay(item, clock).filter(c => c !== clock);
                    return (
                        <div key={item.id} className="py-3">
                            <div className="flex items-center justify-between gap-4">
                                <div className="min-w-0">
                                    <p className="break-words text-sm font-medium tabular-nums text-[var(--text)]">{label}</p>
                                    <p className={`mt-0.5 text-xs tabular-nums ${settingsMuted}`}>{frequencyLabel(item, t)}</p>
                                </div>
                                <Switch
                                    label={label}
                                    checked={checked}
                                    onChange={next => selectReminderItems(
                                        next ? [...chosen, item.id] : chosen.filter(id => id !== item.id),
                                    )}
                                />
                            </div>
                            {checked && clock !== undefined && (
                                <label className="mt-2 flex items-center justify-between gap-4">
                                    <span className={`text-xs ${settingsMuted}`}>
                                        {t('reminder.time')}
                                        {others.length > 0 && (
                                            <span className="mt-0.5 block tabular-nums">
                                                {fill(t('reminder.also'), {
                                                    times: others.map(c => clockText(reminderClock(c))).join(t('list.sep')),
                                                })}
                                            </span>
                                        )}
                                    </span>
                                    <input
                                        type="time"
                                        step={REMINDER_STEP_S}
                                        required
                                        defaultValue={clockText(clock)}
                                        onChange={e => {
                                            const minute = parseClock(e.target.value);
                                            if (minute !== null) setReminderClocks({ [item.id]: reminderClock(minute) });
                                        }}
                                        onBlur={e => {
                                            e.currentTarget.value = clockText(clock);
                                        }}
                                        aria-label={`${label} ${t('reminder.time')}`}
                                        className="input-base w-auto shrink-0 text-base tabular-nums"
                                    />
                                </label>
                            )}
                        </div>
                    );
                })}
            </div>
            <p role="status" className="text-xs leading-relaxed text-[var(--warning)]">{warning}</p>
            {on && plan.some(item => chosen.includes(item.id)) && (
                <p className={`mt-2 text-xs leading-relaxed ${settingsMuted}`}>
                    {t(hasNativeReminders ? 'reminder.local_note' : 'reminder.note')}
                </p>
            )}
        </section>
    );
};

export default ReminderSection;
