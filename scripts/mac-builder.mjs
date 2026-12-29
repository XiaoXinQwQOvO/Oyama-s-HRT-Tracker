import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';

// iOS 和 macOS 使用同一台局域网构建机，沿用 SaltDX 的本机配置。
function saltMac() {
    const ps = readFileSync('../SaltDX/ExportedProject/Tools/CI/build-ios-lan.ps1', 'utf8');
    const host = ps.match(/\$MacHost\s*=\s*'([^']+)'/)[1];
    const user = ps.match(/\$MacUser\s*=\s*'([^']+)'/)[1];
    return user + '@' + host;
}

export function buildOnMac(project, command, artifact, output) {
    const target = process.env.HRT_IOS_MAC || saltMac();
    const identity = process.env.HRT_IOS_KEY || join(homedir(), '.ssh/id_ed25519_saltdx_lan');
    const options = [
        '-o',
        'BatchMode=yes',
        '-o',
        'StrictHostKeyChecking=yes',
        '-o',
        'UpdateHostKeys=no',
        '-o',
        'ConnectTimeout=15',
        '-i',
        identity,
    ];
    const remote = '/tmp/hrt-build-' + randomUUID();
    const run = (cmd, input) =>
        execFileSync('ssh', [...options, target, cmd], { input, stdio: ['pipe', 'inherit', 'inherit'] });
    const data = execFileSync('tar', ['-czf', '-', '-C', project, '.'], { maxBuffer: 128 * 1024 * 1024 });
    run(`mkdir -m 700 ${remote}`);
    try {
        run(`cd ${remote} && tar -xzf - && ${command}`, data);
        execFileSync('scp', [...options, target + ':' + remote + '/' + artifact, basename(output)], {
            cwd: dirname(output),
            stdio: 'inherit',
        });
    } finally {
        run(`rm -rf -- ${remote}`);
    }
}
