import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { donation } from '../src/shared/donation';
import { groupDonationAddress } from '../src/utils/donationAddress';

describe('USDT TRC20 捐赠', () => {
    it('分组显示的地址与复制和扫码使用的地址相同', () => {
        const { lead, middle, tail } = groupDonationAddress(donation.usdt);
        expect([lead, ...middle, tail].join('')).toBe('TQ6jGML67zoGzhGLPQH8QawvNSDiWtTKaS');
    });

    it('按项目和维护者分配全部捐赠', () => {
        expect(donation.maintainer).toBe('@XiaoXinQwQOvO');
        expect(donation.projectPercent).toBe(80);
        expect(donation.maintainerPercent).toBe(20);
        expect(donation.projectPercent + donation.maintainerPercent).toBe(100);
    });

    it.each(['README.md', 'docs/README.en.md', 'docs/DONATE.md', 'docs/DONATE.zh-CN.md', 'wiki/_Footer.md'])(
        '%s 与应用公布同一个地址和分配比例',
        path => {
            const text = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
            expect(text).toContain(donation.usdt);
            expect(text).toContain('TRC20');
            expect(text).toContain(donation.maintainer);
            expect(text).toContain(donation.projectPercent + '%');
            expect(text).toContain(donation.maintainerPercent + '%');
            expect(text).not.toMatch(/monero|bitcoin|trocador/i);
        },
    );
});
