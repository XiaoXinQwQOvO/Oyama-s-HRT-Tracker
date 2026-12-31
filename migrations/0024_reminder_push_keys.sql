-- Older subscriptions keep receiving empty pushes until the browser next syncs.
ALTER TABLE reminder_devices ADD COLUMN push_keys TEXT;
