import { describe, expect, it } from 'vitest';
import type { Database } from '../src/server/database';
import { parseDonationDraft, readDonation, saveDonation } from '../src/server/donation';
import { d1, hasSqlite, migratedDatabase } from './sqliteD1';

// 仅用于格式测试的 TRON 零地址。
const ADDRESS = 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb';

describe('USDT TRC20 收款地址', () => {
    it('保存前去掉首尾空格，允许主动清空地址', () => {
        expect(parseDonationDraft({ usdt: ` ${ADDRESS} ` })).toBe(ADDRESS);
        expect(parseDonationDraft({ usdt: '  ' })).toBe('');
    });

    it('拒绝错误校验和、其他网络地址和旧版表单', () => {
        expect(parseDonationDraft({ usdt: `${ADDRESS.slice(0, -1)}c` })).toBeNull();
        expect(parseDonationDraft({ usdt: `0x${'a'.repeat(40)}` })).toBeNull();
        expect(parseDonationDraft({ usdt: 'T'.repeat(33) })).toBeNull();
        expect(parseDonationDraft({ monero: '' })).toBeNull();
        expect(parseDonationDraft({ usdt: null })).toBeNull();
    });

    it.skipIf(!hasSqlite)('无需投票即可公开地址，清空后返回空配置', async () => {
        const db = d1(migratedDatabase()) as unknown as Database;
        expect(await readDonation(db)).toBeNull();
        await saveDonation(db, ADDRESS);
        expect(await readDonation(db)).toEqual({ usdt: ADDRESS });
        await saveDonation(db, '');
        expect(await readDonation(db)).toBeNull();
    });
});
