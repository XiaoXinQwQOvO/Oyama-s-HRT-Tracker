/**
 * How a donation address is shown: the first and last four characters stay
 * separate and prominent so they can be checked against the wallet, while the
 * middle is cut into short groups that wrap instead of breaking mid-group.
 */
export interface GroupedDonationAddress {
    lead: string;
    middle: string[];
    tail: string;
}

export const groupDonationAddress = (address: string): GroupedDonationAddress => {
    const clean = address.trim();
    if (clean.length <= 8) return { lead: clean, middle: [], tail: '' };
    return {
        lead: clean.slice(0, 4),
        middle: clean.slice(4, -4).match(/.{1,4}/g) ?? [],
        tail: clean.slice(-4),
    };
};
