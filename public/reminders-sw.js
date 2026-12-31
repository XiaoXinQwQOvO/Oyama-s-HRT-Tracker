// The service worker's part of dose reminders, loaded by the generated sw.js
// (importScripts in vite.config.ts). Only the time arrives over Web Push.
// Optional dose details come from this device, matched by that exact time.

const REMINDER_FALLBACK = { title: 'Dose reminder', body: 'Check your plan and dose log', lang: 'en' };

const reminderText = async () => {
    try {
        const cache = await caches.open('reminder-text-v1');
        const kept = await cache.match('/reminder-text');
        return kept ? await kept.json() : REMINDER_FALLBACK;
    } catch {
        return REMINDER_FALLBACK;
    }
};

self.addEventListener('push', event => {
    event.waitUntil(
        reminderText().then(text => {
            const at = event.data ? Number(event.data.text()) : undefined;
            const detail = text.details?.[at];
            const isLast = text.end && text.lastAt && (at ?? Date.now() / 1000) >= text.lastAt;
            return self.registration.showNotification(text.title, {
                body: isLast ? [detail, text.end].filter(Boolean).join('\n') : detail ?? text.body,
                lang: text.lang,
                icon: '/pwa-192x192.png',
                // One reminder on screen at a time; a new one still makes itself known.
                tag: 'reminder',
                renotify: true,
            });
        }),
    );
});

self.addEventListener('notificationclick', event => {
    event.notification.close();
    event.waitUntil(
        self.clients.matchAll({ type: 'window' }).then(open => {
            // A page showing someone else's shared link is not the app.
            const app = open.find(client => !new URL(client.url).pathname.startsWith('/share'));
            return app ? app.focus() : self.clients.openWindow('/');
        }),
    );
});
