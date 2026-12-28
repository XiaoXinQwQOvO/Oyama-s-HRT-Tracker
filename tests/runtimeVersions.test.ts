import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Node 22.23.4 is the 2026-10-21 security release for CVE-2026-111497
// (Brotli RCE), CVE-2026-105482 (DNS NUL truncation) and CVE-2026-106069
// (TLS hostname bypass). Build and runtime images must not float on 22.
const MIN_NODE = [22, 23, 4] as const;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function atLeastMinimum(version: string): boolean {
    const parts = version.split('.').map(part => Number.parseInt(part, 10));
    for (let index = 0; index < MIN_NODE.length; index++) {
        const actual = parts[index] ?? 0;
        if (actual !== MIN_NODE[index]) return actual > MIN_NODE[index];
    }
    return true;
}

function versionsIn(file: string, pattern: RegExp): string[] {
    const source = readFileSync(resolve(root, file), 'utf8');
    return [...source.matchAll(pattern)].map(match => match[1]);
}

describe('Node security baseline', () => {
    it('Linux 单文件构建固定使用支持 SEA 虚拟文件系统的 Node 版本', () => {
        const versions = versionsIn('.github/workflows/release.yml', /node-version:\s*['"]?(\d+\.\d+\.\d+)/g);
        expect(versions.some(version => atLeastMinimum(version) && Number(version.split('.')[0]) >= 26)).toBe(true);
    });

    it('never drops the workflows below Node 22', () => {
        // `node-version: 22` resolves to the latest 22.x, which includes the
        // October 2026 security release.
        for (const file of ['.github/workflows/ci.yml', '.github/workflows/release.yml']) {
            const versions = versionsIn(file, /node-version:\s*['"]?([0-9.]+)['"]?/g);
            expect(versions.length, `${file} has no node-version`).toBeGreaterThan(0);
            for (const version of versions) {
                expect(Number.parseInt(version, 10), `${file} uses Node ${version}`).toBeGreaterThanOrEqual(22);
            }
        }
    });
});
