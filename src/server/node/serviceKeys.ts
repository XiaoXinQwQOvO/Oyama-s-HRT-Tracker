import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseEnv } from 'node:util';

// 保持原部署的文件名和格式，升级程序时沿用原有的密钥。
function storedKey(file: string, create: () => string): string {
    if (!existsSync(file)) {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, create(), { mode: 0o600, flag: 'wx' });
    }
    return readFileSync(file, 'utf8').trim();
}

function pushKeys(): string {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const { x, y, d } = privateKey.export({ format: 'jwk' });
    const point = Buffer.concat([Buffer.from([4]), Buffer.from(x!, 'base64url'), Buffer.from(y!, 'base64url')]);
    return `VAPID_PUBLIC_KEY=${point.toString('base64url')}\nVAPID_PRIVATE_KEY=${d}\n`;
}

export function loadReminderKeys(config: NodeJS.ProcessEnv, dataDir: string) {
    if (config.REMINDERS_ENABLED === '0') {
        delete config.VAPID_PUBLIC_KEY;
        delete config.VAPID_PRIVATE_KEY;
    } else if (!config.VAPID_PUBLIC_KEY && !config.VAPID_PRIVATE_KEY) {
        const keys = parseEnv(storedKey(join(dataDir, 'reminders', 'vapid-keys'), pushKeys));
        config.VAPID_PUBLIC_KEY = keys.VAPID_PUBLIC_KEY;
        config.VAPID_PRIVATE_KEY = keys.VAPID_PRIVATE_KEY;
    }
}

export async function loadServiceKeys(config: NodeJS.ProcessEnv, dataDir: string) {
    if (config.HRT_RAW_ENABLED !== '1' && config.HRT_F2F_ESCROW !== '1') return;
    const { readServiceToken, startFromEnv } = await import('../../../hrt-server/server.mjs');
    config.HRT_SERVICE_TOKEN = readServiceToken(config.HRT_SERVICE_TOKEN_FILE!);
    const generate = () => randomBytes(32).toString('base64');
    if (config.HRT_F2F_ESCROW === '1') {
        config.HRT_ESCROW_KEY ||= storedKey(config.HRT_ESCROW_KEY_FILE || join(dataDir, 'hrt', 'escrow-key'), generate);
    }
    if (config.HRT_RAW_ENABLED === '1') {
        config.HRT_IP_KEY ||= storedKey(config.HRT_IP_KEY_FILE || join(dataDir, 'hrt', 'ip-key'), generate);
        config.HRT_WEB_ORIGIN ||= 'http://127.0.0.1:' + (config.PORT || 8787);
        await startFromEnv(config);
    }
}
