import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { buildOnMac } from '../scripts/mac-builder.mjs';
import { buildMobileWeb, origin, version, buildNumber, release } from './web.mjs';

const work = await buildMobileWeb('ios');
const project = join(work, 'project');
cpSync('mobile/ios', project, { recursive: true });
copyFileSync('src-tauri/src/apple_reminders.m', join(project, 'apple_reminders.m'));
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
    buildOnMac(project, `bash archive.sh ${version} ${buildNumber}`, 'Tracker.ipa', output);
}
console.log(output);
