import { REMINDER_KEY_BYTES } from '../shared/reminderPolicy';
import { LOCAL_OWNER } from '../utils/backupState';
import { closingTime, type ReminderClocks } from '../utils/reminderTimes';
import { apiEndpoint, apiErrorFrom } from './apiClient';
import { hasNativeReminders, nativeReminders, scheduleNative } from './nativeReminders';

// Dose reminders on this device: the switch, the time of day for each plan
// item and the device's notification schedule. Only browsers need a push
// subscription. Notification text, including optional details, stays local.

const STORAGE_KEY = 'app-reminders';
/** Both shared with public/reminders-sw.js. */
const TEXT_CACHE = 'reminder-text-v1';
const TEXT_URL = '/reminder-text';
/** An unchanged list is still sent again after this, in case the server lost it. */
const RESEND_MS = 24 * 60 * 60 * 1000;
/** The list once the server has been told to forget this device. */
const NOTHING = 'none';

interface ReminderSettings {
    on: boolean;
    /** null retains the whole-plan behaviour of existing subscriptions. */
    selected: string[] | null;
    showDetails: boolean;
    clearing: boolean;
    /** This device's name on the server; kept after switching off until the server has forgotten it. */
    key: string | null;
    clocks: ReminderClocks;
    /** Whose plan the reminders are for: an account's id, or LOCAL_OWNER. */
    owner: string | null;
    /** This browser's push address as it last was, for when there is no time to ask. */
    address: string | null;
    keys?: PushSubscriptionJSON['keys'];
    /** What the server holds, and since when. Null when that is not known, as while it is being told. */
    sent: { list: string; at: number } | null;
}

export interface ReminderState {
    on: boolean;
    clocks: ReminderClocks;
    selected: string[] | null;
    showDetails: boolean;
    /** Notifications are blocked by the browser or operating system. */
    blocked: boolean;
    /** The push service or local scheduler has not applied the latest change yet. */
    unsent: boolean;
}

export interface ReminderWords {
    title: string;
    body: string;
    /** For the last time on the list. */
    end: string;
    lang: string;
}

export interface ReminderSchedule {
    times: number[];
    details?: Record<number, string>;
}

/** The plan on screen, as the reminders are made from it. */
export interface ReminderSource {
    owner: string;
    words: ReminderWords;
    /** When to remind, as things stand now. */
    schedule: () => ReminderSchedule;
    /** False once another plan has taken its place on screen. */
    current: () => boolean;
}

const EMPTY: ReminderSettings = {
    on: false,
    key: null,
    clocks: {},
    owner: null,
    address: null,
    sent: null,
    selected: null,
    showDetails: false,
    clearing: false,
};

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const sameClocks = (a: ReminderClocks, b: ReminderClocks): boolean => {
    const ids = Object.keys(a);
    return ids.length === Object.keys(b).length && ids.every(id => a[id] === b[id]);
};

const load = (before: ReminderSettings): ReminderSettings => {
    try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<ReminderSettings> | null;
        if (!raw || typeof raw !== 'object') return EMPTY;
        const clocks: ReminderClocks = Object.fromEntries(
            Object.entries(raw.clocks ?? {}).filter(([, v]) => Number.isInteger(v) && v >= 0 && v < 24 * 60),
        );
        const selected = raw.selected ?? null;
        return {
            on: raw.on === true,
            selected: JSON.stringify(selected) === JSON.stringify(before.selected) ? before.selected : selected,
            showDetails: raw.showDetails === true,
            clearing: raw.clearing === true,
            key: text(raw.key),
            // The same object while the times are the same, or every look at
            // what is stored would pass for a change of them.
            clocks: sameClocks(clocks, before.clocks) ? before.clocks : clocks,
            owner: text(raw.owner),
            address: text(raw.address),
            keys: raw.keys,
            sent: raw.sent && text(raw.sent.list) !== null && Number.isFinite(raw.sent.at) ? raw.sent : null,
        };
    } catch {
        // Unreadable just now: go on with what is known.
        return before;
    }
};

const isDenied = () => !hasNativeReminders && typeof Notification !== 'undefined' && Notification.permission === 'denied';

let settings = load(EMPTY);
let unsent = false;
/** There is no push address, and the browser would have to ask before it makes one. */
let addressLost = false;
const stateNow = (): ReminderState => ({
    on: settings.on,
    clocks: settings.clocks,
    selected: settings.selected,
    showDetails: settings.showDetails,
    blocked: settings.on && (isDenied() || addressLost),
    unsent: (settings.on || settings.clearing) && unsent,
});
let state = stateNow();
const listeners = new Set<() => void>();

const publish = () => {
    const next = stateNow();
    if (
        next.on === state.on &&
        next.clocks === state.clocks &&
        next.selected === state.selected &&
        next.showDetails === state.showDetails &&
        next.blocked === state.blocked &&
        next.unsent === state.unsent
    )
        return;
    state = next;
    listeners.forEach(l => l());
};
/** Another tab may have changed them, and says so only a little later. */
const reload = () => {
    settings = load(settings);
    publish();
};
const save = (patch: Partial<ReminderSettings>) => {
    settings = { ...load(settings), ...patch };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    publish();
};

// Another tab changed them: without this, a tab left open would go on sending
// its list after reminders were switched off.
if (typeof window !== 'undefined') {
    window.addEventListener('storage', e => {
        if (e.key === STORAGE_KEY || e.key === null) reload();
    });
}

export const subscribeReminders = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};
export const reminderState = (): ReminderState => state;
/** Whether the server may still hold something of this device's. */
export const remindersToSettle = (): boolean => settings.on || settings.key !== null || settings.clearing;

/**
 * Whether the plan on screen is the one the reminders are for. A sign-in that
 * ran out puts the signed-out plan on screen, usually an empty one. The
 * reminders already arranged stay until the person signs in again. Reminders
 * switched on while signed out go over to the account the person signs in to.
 */
export const remindersFollow = (owner: string): boolean =>
    settings.owner === null || settings.owner === LOCAL_OWNER || settings.owner === owner;

export const setReminderClocks = (clocks: ReminderClocks) => {
    reload();
    save({ clocks: { ...settings.clocks, ...clocks } });
};

export const selectReminderItems = (selected: string[]) => save({ selected });

async function clearBrowserNotifications() {
    const registration = await navigator.serviceWorker.getRegistration();
    const visible = await registration?.getNotifications({ tag: 'reminder' });
    visible?.forEach(notification => notification.close());
}

export const setReminderDetails = (showDetails: boolean) => {
    save({ showDetails });
    if (showDetails) return;
    // Remove the old text from the notification centre as well as future alerts.
    // The change above queues the schedule again with generic wording.
    if (hasNativeReminders) void nativeReminders({ action: 'clear' });
    else {
        void caches.delete(TEXT_CACHE);
        void clearBrowserNotifications();
    }
};

export type ReminderSupport = 'yes' | 'native' | 'install' | 'no' | 'unconfigured';

/**
 * Whether this browser can be reminded. The service worker is missing on the
 * dev server, in the desktop app and over plain http. Safari on iPhone and
 * iPad offers push only to an app opened from the Home Screen.
 */
export async function reminderSupport(): Promise<ReminderSupport> {
    if (hasNativeReminders) return 'native';
    if (!('serviceWorker' in navigator)) return 'no';
    if (typeof PushManager === 'undefined' || typeof Notification === 'undefined') {
        // An iPad says it is a Mac, but no Mac has a touch screen.
        const apple =
            /iPhone|iPad/.test(navigator.userAgent) ||
            (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
        return apple && !window.matchMedia('(display-mode: standalone)').matches ? 'install' : 'no';
    }
    if (!(await navigator.serviceWorker.getRegistration())) return 'no';
    return (await reminderServerKey()) ? 'yes' : 'unconfigured';
}

/** The key to subscribe with, or null where the server has reminders switched off. */
export async function reminderServerKey(): Promise<string | null> {
    const res = await fetch(apiEndpoint('/api/reminders'));
    if (!res.ok) throw await apiErrorFrom(res);
    const { publicKey } = (await res.json()) as { publicKey: unknown };
    return typeof publicKey === 'string' ? publicKey : null;
}

const b64url = (bytes: Uint8Array): string =>
    btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
const fromB64url = (encoded: string): Uint8Array<ArrayBuffer> =>
    Uint8Array.from(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

/**
 * This browser's push address, made if there is none for the server's present
 * key. Null when the browser would have to ask the person first and they have
 * not just been asked: only a tap may lead to that.
 */
async function pushAddress(asked = false): Promise<PushSubscription | null> {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) throw new Error('No service worker');
    const existing = await registration.pushManager.getSubscription();
    const serverKey = await reminderServerKey();
    if (!serverKey) throw new Error('Reminders are not set up on this server');
    if (existing) {
        const made = existing.options.applicationServerKey;
        if (!made || b64url(new Uint8Array(made)) === serverKey) return existing;
    }
    // An iPhone that opened the app from a notification may say 'default' though it was allowed.
    if (!asked && Notification.permission !== 'granted') return null;
    await existing?.unsubscribe();
    return registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: fromB64url(serverKey),
    });
}

/** Called from the tap itself, since browsers only ask for permission then. */
export async function turnRemindersOn(
    owner: string,
    selected: string[] | null = [],
): Promise<'on' | 'blocked' | 'failed'> {
    try {
        if (hasNativeReminders) {
            const result = await nativeReminders({ action: 'request' });
            if (result !== 'ok') return result;
            addressLost = false;
            unsent = false;
            save({ ...EMPTY, on: true, owner, selected, clocks: settings.clocks });
            return 'on';
        }
        if ((await Notification.requestPermission()) !== 'granted') return 'blocked';
        const subscription = await pushAddress(true);
        addressLost = false;
        unsent = false;
        reload();
        save({
            on: true,
            key: settings.key ?? b64url(crypto.getRandomValues(new Uint8Array(REMINDER_KEY_BYTES))),
            owner,
            selected,
            address: subscription!.endpoint,
            keys: subscription!.toJSON().keys,
            sent: !settings.key && selected?.length === 0 ? { list: NOTHING, at: Date.now() } : null,
        });
        return 'on';
    } catch {
        return 'failed';
    }
}

export async function turnRemindersOff(): Promise<void> {
    reload();
    if (!settings.on) return;
    if (hasNativeReminders) {
        save({ ...EMPTY, clocks: settings.clocks, clearing: true });
        await clearNative();
        return;
    }
    save({
        ...EMPTY,
        clocks: settings.clocks,
        keys: undefined,
        key: settings.key,
        sent: settings.sent?.list === NOTHING ? settings.sent : null,
    });
    // With the address gone nothing can arrive, whether or not the server hears of it yet.
    try {
        await Promise.all([
            caches.delete(TEXT_CACHE),
            clearBrowserNotifications(),
            navigator.serviceWorker.getRegistration().then(async registration => {
                const subscription = await registration?.pushManager.getSubscription();
                await subscription?.unsubscribe();
            }),
        ]);
    } catch {
        /* nothing to undo */
    }
}

async function clearNative() {
    unsent = (await nativeReminders({ action: 'clear' })) !== 'ok';
    save({ clearing: unsent });
}

/**
 * Someone signed in here. Reminders that another account left on, its own
 * sign-in having run out, are not theirs: they would be reminded of a
 * stranger's plan, or their own times would go out without their asking.
 */
export async function endOthersReminders(owner: string): Promise<void> {
    reload();
    if (settings.on && !remindersFollow(owner)) await turnRemindersOff();
}

/** The words for the service worker, and the time from which it also asks for the app to be opened. */
async function keepText(words: ReminderWords, { times, details }: ReminderSchedule): Promise<void> {
    const cache = await caches.open(TEXT_CACHE);
    // Not Response.json(), which Safari only has from version 17.
    const kept = new Response(JSON.stringify({ ...words, details, lastAt: closingTime(times, Date.now()) }), {
        headers: { 'Content-Type': 'application/json' },
    });
    await cache.put(TEXT_URL, kept);
}

const listOf = (address: string, times: number[]): string =>
    `${address} ${settings.keys?.p256dh ?? ''} ${times.join()}`;

const send = async (method: 'PUT' | 'DELETE', body: object): Promise<void> => {
    const res = await fetch(apiEndpoint('/api/reminders'), {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        // Gets there even when the page is closed meanwhile.
        keepalive: true,
    });
    if (!res.ok) throw await apiErrorFrom(res);
};

/** The latest list on its way to the server, while it has not answered. */
let underway: { list: string; answer: Promise<void> } | null = null;

/** Tell the server what to hold from now on, and note it once it has said yes. */
function tell(list: string, method: 'PUT' | 'DELETE', body: object): Promise<void> {
    if (underway?.list === list) return underway.answer;
    // Two at once may arrive in either order, and then neither is noted.
    const alone = underway === null;
    // Until it answers it may hold the old list or the new one. Were the old
    // one still noted, going back to it would look like nothing to send.
    save({ sent: null });
    const mine = {
        list,
        answer: send(method, body)
            .then(() => {
                if (alone && underway === mine) save({ sent: { list, at: Date.now() } });
            })
            .finally(() => {
                if (underway === mine) underway = null;
            }),
    };
    underway = mine;
    return mine.answer;
}

const forgetOnServer = async (): Promise<void> => {
    if (!settings.key) return;
    if (settings.sent?.list !== NOTHING) await tell(NOTHING, 'DELETE', { key: settings.key });
    if (!settings.on) save({ key: null, sent: null });
};

async function bringUpToDate(source: ReminderSource): Promise<void> {
    if (!settings.on) {
        if (hasNativeReminders) {
            if (settings.clearing) await clearNative();
            return;
        }
        return forgetOnServer();
    }
    const schedule = source.schedule();
    const { times } = schedule;
    if (settings.owner !== source.owner) {
        // Theirs by now, in another tab; or just signed in, with the account's
        // plan still on its way. The reminders already arranged stay.
        if (!remindersFollow(source.owner) || times.length === 0) return;
        save({ owner: source.owner });
    }
    if (hasNativeReminders) {
        const result = await scheduleNative(schedule, source.words);
        addressLost = result === 'blocked';
        if (result === 'failed') throw new Error('reminder.local_failed');
        return;
    }
    if (!settings.key || isDenied() || times.length === 0) {
        await caches.delete(TEXT_CACHE);
        return forgetOnServer();
    }
    await keepText(source.words, schedule);
    const subscription = await pushAddress();
    addressLost = subscription === null;
    // That took a while. Reminders may be off by now, or for another plan.
    reload();
    if (!subscription || !settings.on || !settings.key || !source.current()) return;
    const address = subscription.endpoint;
    const keys = subscription.toJSON().keys;
    if (settings.address !== address || settings.keys?.p256dh !== keys?.p256dh) save({ address, keys });
    const list = listOf(address, times);
    if (settings.sent?.list === list && Date.now() - settings.sent.at < RESEND_MS) return;
    await tell(list, 'PUT', { key: settings.key, endpoint: address, keys, times });
}

let queue: Promise<void> = Promise.resolve();

/** Update the schedule one change at a time so the last change is the one that stays. */
export function syncReminders(source: ReminderSource): Promise<void> {
    queue = queue.then(async () => {
        // Its plan may have left the screen while this waited its turn.
        if (!source.current()) return;
        reload();
        try {
            await bringUpToDate(source);
            unsent = settings.clearing;
        } catch {
            // Offline, or the server is: useReminderSync comes back to it.
            unsent = true;
        }
        publish();
    });
    return queue;
}

/**
 * The page is being hidden and may never run again. What the server does not
 * have yet goes at once, to the address known from before, or a dose logged
 * just before closing the app would still be announced.
 */
export function flushReminders(source: ReminderSource): void {
    reload();
    if (hasNativeReminders) {
        void syncReminders(source);
        return;
    }
    // Signed in a moment ago: see bringUpToDate.
    if (settings.on && settings.owner !== source.owner) return;
    const schedule = settings.on && !isDenied() ? source.schedule() : { times: [] };
    const { times } = schedule;
    let told: Promise<void>;
    if (times.length === 0) {
        void caches.delete(TEXT_CACHE);
        told = forgetOnServer();
    } else {
        const { key, address, keys, sent } = settings;
        void keepText(source.words, schedule).catch(() => {});
        if (!key || !address || sent?.list === listOf(address, times)) return;
        told = tell(listOf(address, times), 'PUT', { key, endpoint: address, keys, times });
    }
    told.then(
        () => {
            unsent = false;
        },
        () => {
            unsent = true;
        },
    ).then(publish);
}
