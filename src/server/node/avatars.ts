import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Env } from '../env';

export async function localAvatars(dataDir: string): Promise<Env['AVATAR_BUCKET']> {
    const directory = join(dataDir, 'avatars');
    await mkdir(directory, { recursive: true });

    // 文件名只取账号 ID，切换 JPEG 和 PNG 格式时仍然覆盖同一份头像。
    const filename = (key: string) => join(directory, encodeURIComponent(key.split('/').pop()!) + '.avatar');

    return {
        async get(key) {
            const body = await readFile(filename(key)).catch((error: NodeJS.ErrnoException) => {
                if (error.code === 'ENOENT') return null;
                throw error;
            });
            if (!body) return null;
            return {
                body,
                writeHttpMetadata(headers) {
                    headers.set('Content-Type', body[0] === 0xff ? 'image/jpeg' : 'image/png');
                },
            };
        },
        async put(key, bytes) {
            const target = filename(key);
            const temporary = join(directory, randomUUID() + '.upload');
            try {
                await writeFile(temporary, bytes, { mode: 0o600 });
                await rename(temporary, target);
            } finally {
                await rm(temporary, { force: true });
            }
        },
        async delete(key) {
            await rm(filename(key), { force: true });
        },
    };
}
