import { apiEndpoint, apiErrorFrom, apiFetch } from './apiClient';
import { adminWrite } from './adminReauth';

async function readAddress(response: Response): Promise<string> {
    if (!response.ok) throw await apiErrorFrom(response);
    const body = (await response.json()) as { donation: { usdt: string } | null };
    return body.donation?.usdt ?? '';
}

export const donationService = {
    async get(): Promise<string> {
        return readAddress(await fetch(apiEndpoint('/api/donation'), { cache: 'no-store' }));
    },

    async getStored(token: string): Promise<string> {
        const response = await apiFetch('/api/admin/donation', {
            headers: { Authorization: `Bearer ${token}` },
        });
        return readAddress(response);
    },

    async save(token: string, usdt: string): Promise<string> {
        const response = await adminWrite(token, '/api/admin/donation', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ usdt }),
        });
        return readAddress(response);
    },
};
