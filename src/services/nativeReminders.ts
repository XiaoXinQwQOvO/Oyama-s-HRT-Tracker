import { closingTime } from '../utils/reminderTimes';
import type { ReminderSchedule, ReminderWords } from './reminders';

type Request =
    | { action: 'request' | 'clear' }
    | { action: 'replace'; title: string; entries: { at: number; body: string }[] };
type Result = 'ok' | 'blocked' | 'failed';
type Send = (request: Request) => Promise<Result>;

type Host = Window & {
    HrtReminders?: {
        postMessage(json: string): void;
        onmessage: (event: MessageEvent<Result>) => void;
    };
    webkit?: { messageHandlers?: { reminders?: { postMessage: Send } } };
    __TAURI__?: { core: { invoke(command: string, args: { request: Request }): Promise<Result> } };
};

function bridge(): Send | undefined {
    if (typeof window === 'undefined') return;
    const { HrtReminders: android, webkit, __TAURI__: desktop } = window as Host;
    if (android) {
        return request =>
            new Promise(resolve => {
                android.onmessage = event => resolve(event.data);
                android.postMessage(JSON.stringify(request));
            });
    }
    const ios = webkit?.messageHandlers?.reminders;
    if (ios) return request => ios.postMessage(request);
    if (desktop) return request => desktop.core.invoke('desktop_reminders', { request });
}

const send = bridge();
export const hasNativeReminders = !!send;

// A cancellation must follow any pending replacement, including one sent
// while the window was going into the background.
let pending = Promise.resolve<Result>('ok');
export function nativeReminders(request: Request): Promise<Result> {
    pending = pending.then(() => send!(request)).catch(() => 'failed' as const);
    return pending;
}

export function scheduleNative({ times, details }: ReminderSchedule, words: ReminderWords) {
    if (times.length === 0) return nativeReminders({ action: 'clear' });
    // Android keeps the entire queue and registers just one alarm. The
    // other clients hand individual notifications to the system in advance.
    const batch = (window as Host).HrtReminders ? times : times.slice(0, 64);
    const lastAt = closingTime(batch, Date.now());
    const entries = batch.map(at => {
        const detail = details?.[at];
        const body = at >= lastAt ? [detail, words.end].filter(Boolean).join('\n') : detail ?? words.body;
        return { at, body };
    });
    return nativeReminders({ action: 'replace', title: words.title, entries });
}
