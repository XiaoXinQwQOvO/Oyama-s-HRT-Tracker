import { describe, expect, it } from 'vitest';
import { groupDonationAddress } from '../src/utils/donationAddress';

const ADDRESS = `T${'A'.repeat(33)}`;

describe('donation address display', () => {
    it('keeps the first and last four characters out of the middle groups', () => {
        const grouped = groupDonationAddress(ADDRESS);

        expect(grouped.lead).toBe('TAAA');
        expect(grouped.tail).toBe('AAAA');
        expect(grouped.middle.join('')).toBe(ADDRESS.slice(4, -4));
        expect(grouped.middle.every(group => group.length <= 4)).toBe(true);
    });

    it('shows a short address once instead of overlapping it with itself', () => {
        expect(groupDonationAddress('Tabc')).toEqual({ lead: 'Tabc', middle: [], tail: '' });
    });
});
