import { sha256 } from '@noble/hashes/sha2.js';
import type { Database, SqlClient } from './database';

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

// TRON 的 Base58Check 地址由 0x41 前缀、20 字节账户和 4 字节校验和组成。
function isTronAddress(address: string): boolean {
    if (address.length !== 34 || !address.startsWith('T')) return false;
    let value = 0n;
    for (const char of address) {
        const digit = BASE58.indexOf(char);
        if (digit < 0) return false;
        value = value * 58n + BigInt(digit);
    }

    const bytes = new Uint8Array(25);
    for (let i = bytes.length - 1; i >= 0; i--) {
        bytes[i] = Number(value & 0xffn);
        value >>= 8n;
    }
    if (bytes[0] !== 0x41) return false;
    const checksum = sha256(sha256(bytes.subarray(0, 21)));
    return bytes.subarray(21).every((byte, i) => byte === checksum[i]);
}

export function parseDonationDraft(body: unknown): string | null {
    if (!body || typeof body !== 'object' || !('usdt' in body) || typeof body.usdt !== 'string') return null;
    const address = body.usdt.trim();
    return address === '' || isTronAddress(address) ? address : null;
}

export async function readDonation(db: SqlClient) {
    const row = await db.prepare('SELECT usdt_trc20_address FROM donation_addresses WHERE id = 1')
        .first<{ usdt_trc20_address: string }>();
    return row?.usdt_trc20_address ? { usdt: row.usdt_trc20_address } : null;
}

export async function saveDonation(db: Database, address: string) {
    const mysql = db.dialect === 'mysql';
    const now = mysql ? 'UNIX_TIMESTAMP()' : 'unixepoch()';
    await db.prepare(
        `INSERT INTO donation_addresses (id, usdt_trc20_address, updated_at)
         VALUES (1, ?1, ${now})
         ${mysql ? 'ON DUPLICATE KEY UPDATE' : 'ON CONFLICT(id) DO UPDATE SET'}
         usdt_trc20_address = ?1, updated_at = ${now}`,
    ).bind(address).run();
    return address ? { usdt: address } : null;
}
