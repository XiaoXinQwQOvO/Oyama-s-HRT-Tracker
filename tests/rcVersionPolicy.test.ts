import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('RC version policy', () => {
    it('documents the manual six-field bump as the supported RC path', () => {
        expect(read('docs/AI-GUIDE.md')).toMatch(/six version fields/i);
        expect(read('docs/AI-GUIDE.md')).toContain('python3 scripts/set_version.py --check');
        expect(read('wiki/AI-Contributors.md')).toMatch(/six version fields/i);
        expect(read('wiki/AI-Contributors.md')).toMatch(/manual/i);
    });

    it('keeps rc tags outside the stable release workflow pattern', () => {
        const guide = read('docs/AI-GUIDE.md');
        expect(guide).toMatch(/v1\.6-rc1/);
        expect(guide).toMatch(/only matches .vX\.Y\.Z. tags/i);
        expect(guide).toMatch(/Do not "fix" this/i);
    });

    it('keeps the desktop and mobile versions in sync with the next build', () => {
        const { version } = JSON.parse(read('package.json'));
        const lock = JSON.parse(read('package-lock.json'));
        expect(version).toMatch(/^\d+\.\d+\.\d+$/);
        expect(lock.version).toBe(version);
        expect(lock.packages[''].version).toBe(version);
        expect(JSON.parse(read('src-tauri/tauri.conf.json')).version).toBe(version);
        for (const path of ['src-tauri/Cargo.toml', 'src-tauri/Cargo.lock']) {
            expect(read(path).replaceAll('\r\n', '\n')).toContain(`name = "hrt-tracker"\nversion = "${version}"`);
        }
    });

    it('preserves the upstream 1.6.0 release history', () => {
        expect(read('docs/CHANGELOG.md')).toMatch(/^## 1\.6\.0\b/m);
        for (const path of ['docs/AI-GUIDE.md', 'wiki/AI-Contributors.md']) {
            const doc = read(path);
            expect(doc).toMatch(/latest published stable (?:release|tag)/i);
            expect(doc).toContain('v1.6.0');
        }
        expect(read('docs/superpowers/2026-11-27-1.6-rc1-audit.md')).toMatch(/released as `1\.6\.0`/);
    });
});
