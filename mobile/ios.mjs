import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { buildMobileWeb, origin, version, buildNumber, release } from './web.mjs';

const work = await buildMobileWeb('ios');
const project = join(work, 'project');
cpSync('mobile/ios', project, { recursive: true });
const source = join(project, 'main.m');
writeFileSync(source, readFileSync(source, 'utf8').replace('__ORIGIN__', origin));
const archive = join(project, 'archive.sh');
writeFileSync(archive, readFileSync(archive, 'utf8').replaceAll('\r\n', '\n'));
copyFileSync(join(work, 'assets/index.html'), join(project, 'index.html'));
const catalog = join(project, 'Assets.xcassets');
const icons = join(catalog, 'AppIcon.appiconset');
mkdirSync(icons, { recursive: true });
const info = { author: 'xcode', version: 1 };
writeFileSync(join(catalog, 'Contents.json'), JSON.stringify({ info }));
writeFileSync(join(icons, 'Contents.json'), JSON.stringify({
    info, images: [{ filename: 'AppIcon.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }],
}));
await sharp('public/pwa-512x512.png').resize(1024, 1024).flatten({ background: '#ffffff' }).png()
    .toFile(join(icons, 'AppIcon.png'));

const output = join(release, 'HRT-Tracker-' + version + '-unsigned.ipa');
if (process.platform === 'darwin') {
    execFileSync('bash', ['archive.sh', version, String(buildNumber)], { cwd: project, stdio: 'inherit' });
    copyFileSync(join(project, 'Tracker.ipa'), output);
} else {
    // 复用同级 SaltDX 工程中的局域网构建机配置，只传递上面的 iOS 工程。
    const saltMac = () => {
        const ps = readFileSync('../SaltDX/ExportedProject/Tools/CI/build-ios-lan.ps1', 'utf8');
        const host = ps.match(/\$MacHost\s*=\s*'([^']+)'/)[1];
        const user = ps.match(/\$MacUser\s*=\s*'([^']+)'/)[1];
        return user + '@' + host;
    };
    const target = process.env.HRT_IOS_MAC || saltMac();
    const identity = process.env.HRT_IOS_KEY || join(homedir(), '.ssh/id_ed25519_saltdx_lan');
    const options = ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'UpdateHostKeys=no',
        '-o', 'ConnectTimeout=15', '-i', identity];
    const remote = '/tmp/hrt-ios-' + randomUUID();
    const run = (command, input) => execFileSync('ssh', [...options, target, command],
        { input, stdio: ['pipe', 'inherit', 'inherit'] });
    const data = execFileSync('tar', ['-czf', '-', '-C', project, '.'], { maxBuffer: 64 * 1024 * 1024 });
    run(`mkdir -m 700 ${remote}`);
    try {
        run(`cd ${remote} && tar -xzf - && bash archive.sh ${version} ${buildNumber}`, data);
        execFileSync('scp', [...options, target + ':' + remote + '/Tracker.ipa', 'Tracker.ipa'],
            { cwd: work, stdio: 'inherit' });
        copyFileSync(join(work, 'Tracker.ipa'), output);
    } finally {
        run(`rm -rf -- ${remote}`);
    }
}
console.log(output);
