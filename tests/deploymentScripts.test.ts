import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import {
    chmodSync,
    copyFileSync,
    mkdirSync,
    mkdtempSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const tempDirs: string[] = [];

afterEach(() => {
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
}

function fakeBin(commands: Record<string, string>): string {
    const dir = tempDir('hrt-scripts-bin-');
    for (const [name, body] of Object.entries(commands)) {
        const path = join(dir, name);
        writeFileSync(path, `#!/bin/sh\n${body}\n`);
        chmodSync(path, 0o755);
    }
    return dir;
}

function pathWith(bin: string): string {
    return `${bin}:/usr/bin:/bin:/usr/local/bin`;
}

function fakeCommands(
    options: {
        nodeVersion?: string;
        portOccupied?: boolean;
    } = {},
): Record<string, string> {
    const nodeVersion = options.nodeVersion ?? 'v22.23.4';
    const portOccupied = options.portOccupied ?? false;

    return {
        node: `if [ "\${1:-}" = "--version" ]; then printf '%s\\n' '${nodeVersion}'; exit 0; fi\nexit 0`,
        npm: `printf '%s\\n' '10.9.0'`,
        git: `printf '%s\\n' 'git version 2.45.0'`,
        make: `printf '%s\\n' 'GNU Make 4.4'`,
        'g++': `printf '%s\\n' 'g++ (Debian 12.2.0) 12.2.0'`,
        python3: `printf '%s\\n' 'Python 3.11.2'`,
        openssl: `case "\${1:-}" in\n  version) printf '%s\\n' 'OpenSSL 3.0.11' ;;\n  rand) printf '%s\\n' 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U1v2W3x4Y5z6A7b8C9d0' ;;\n  *) exit 0 ;;\nesac`,
        curl: `exit 0`,
        ss: portOccupied ? `printf '%s\\n' 'LISTEN 0 128 127.0.0.1:8787 0.0.0.0:*'` : `exit 0`,
        uname: `case "$1" in -s) echo Linux ;; -m) echo x86_64 ;; esac`,
    };
}

function runScript(
    script: string,
    args: string[],
    env: NodeJS.ProcessEnv = {},
    cwd = repoRoot,
): ReturnType<typeof spawnSync> {
    return spawnSync(join(cwd, script), args, {
        cwd,
        env: { ...process.env, ...env },
        encoding: 'utf8',
    });
}

function copyDeployProject(): string {
    const dir = tempDir('hrt-deploy-');
    mkdirSync(join(dir, 'scripts'));
    for (const file of ['scripts/Dependency-Detection.sh', 'package.json']) {
        copyFileSync(join(repoRoot, file), join(dir, file));
    }
    chmodSync(join(dir, 'scripts/Dependency-Detection.sh'), 0o755);
    return dir;
}

describe('Dependency-Detection.sh', () => {
    it('prints usage for --help', () => {
        const result = runScript('scripts/Dependency-Detection.sh', ['--help']);
        expect(result.status).toBe(0);
        expect(String(result.stdout)).toContain('--vps');
        expect(String(result.stdout)).toContain('--binary');
        expect(String(result.stdout)).toContain('--json');
    });

    it('rejects Node older than the security baseline on the VPS path', () => {
        const bin = fakeBin(fakeCommands({ nodeVersion: 'v22.23.3' }));
        const result = runScript('scripts/Dependency-Detection.sh', ['--vps'], { PATH: pathWith(bin) });
        expect(result.status).toBe(1);
        expect(String(result.stdout)).toContain('22.23.3');
        expect(String(result.stdout)).toContain('22.23.4');
    });

    it('fails an app checkout older than 1.5.2', () => {
        const dir = copyDeployProject();
        writeFileSync(join(dir, 'package.json'), JSON.stringify({ version: '1.5.1' }, null, 2));
        const bin = fakeBin(fakeCommands());
        const result = runScript('scripts/Dependency-Detection.sh', ['--binary'], { PATH: pathWith(bin) }, dir);
        expect(result.status).toBe(1);
        expect(String(result.stdout)).toContain('1.5.1');
        expect(String(result.stdout)).toContain('1.5.2');
    });

    it('reports the app version and accepts 1.5.2', () => {
        const dir = copyDeployProject();
        const bin = fakeBin(fakeCommands());
        const result = runScript('scripts/Dependency-Detection.sh', ['--binary'], { PATH: pathWith(bin) }, dir);
        expect(result.status).toBe(0);
        expect(String(result.stdout)).toContain('app version');
        expect(String(result.stdout)).toContain('1.5.2');
    });

    it('reports an occupied port', () => {
        const bin = fakeBin(fakeCommands({ portOccupied: true }));
        const result = runScript('scripts/Dependency-Detection.sh', ['--binary'], { PATH: pathWith(bin) });
        expect(result.status).toBe(1);
        expect(String(result.stdout)).toContain('8787');
        expect(String(result.stdout)).toMatch(/port|listen/i);
    });

    it('emits machine-readable JSON for the Linux x64 binary', () => {
        const bin = fakeBin(fakeCommands());
        const result = runScript('scripts/Dependency-Detection.sh', ['--binary', '--json'], {
            PATH: pathWith(bin),
        });
        expect(result.status).toBe(0);
        const parsed = JSON.parse(String(result.stdout)) as {
            mode: string;
            ok: boolean;
            checks: Array<{ name: string; status: string }>;
        };
        expect(parsed.mode).toBe('binary');
        expect(parsed.ok).toBe(true);
        expect(parsed.checks.some(check => check.name === 'architecture')).toBe(true);
        expect(parsed.checks.some(check => check.name === 'node')).toBe(false);
        expect(parsed.checks.some(check => check.name === 'npm')).toBe(false);
    });
});
