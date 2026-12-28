import { createHash } from 'node:crypto';
import { unzipSync } from 'fflate';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildMobileWeb, origin, release, version, buildNumber } from './web.mjs';

const unity = 'C:/Program Files/Unity/Hub/Editor/7000.0.0a23/Editor/Data/PlaybackEngines/AndroidPlayer';
const sdk = process.env.ANDROID_HOME || join(unity, 'SDK');
const java = join(process.env.JAVA_HOME || join(unity, 'OpenJDK'), 'bin');
const tools = join(sdk, 'build-tools', '36.0.0');
const platform = join(sdk, 'platforms', 'android-36', 'android.jar');
const keystore = resolve(process.env.HRT_KEYSTORE || '../SaltDX/ExportedProject/user.keystore');
const work = await buildMobileWeb('android');
const run = (command, args) => execFileSync(command, args, { cwd: work, stdio: 'inherit' });
const jvm = ['-XX:-UsePerfData', '-Djava.io.tmpdir=' + work, '-Duser.home=' + work];
const jar = (name, ...args) => run(join(java, 'java.exe'), [...jvm, '-jar', join(tools, 'lib', name + '.jar'), ...args]);

// AndroidX WebKit 提供 Android System WebView 的通行密钥接口。
function androidX(path, sha256) {
    const url = 'https://dl.google.com/dl/android/maven2/androidx/' + path;
    const file = execFileSync('curl.exe', ['-fsSL', url], { maxBuffer: 4 * 1024 * 1024 });
    if (createHash('sha256').update(file).digest('hex') !== sha256) throw new Error(path + ' 文件摘要不符');
    return file;
}
const aar = androidX('webkit/webkit/1.14.0/webkit-1.14.0.aar',
    '265604786ea1c9679e3f860f7f13072375c141f46db9092ed8ef5ecd599a516d');
writeFileSync(join(work, 'webkit.jar'), unzipSync(aar)['classes.jar']);
writeFileSync(join(work, 'annotation.jar'), androidX('annotation/annotation/1.3.0/annotation-1.3.0.jar',
    '97dc45afefe3a1e421da42b8b6e9f90491477c45fc6178203e3a5e8a05ee8553'));
mkdirSync(join(work, 'classes'));
mkdirSync(join(work, 'res/values'), { recursive: true });
const statement = JSON.stringify([{
    relation: ['delegate_permission/common.get_login_creds'], target: { namespace: 'web', site: origin },
}]).replaceAll('"', '\\"');
writeFileSync(join(work, 'res/values/assetlinks.xml'),
    `<resources><string name="asset_statements" translatable="false">${statement}</string></resources>`);
copyFileSync('mobile/android/SharedPicture.java', join(work, 'SharedPicture.java'));
mkdirSync(join(work, 'res/mipmap-xxxhdpi'), { recursive: true });
copyFileSync('public/pwa-192x192.png', join(work, 'res/mipmap-xxxhdpi/icon.png'));
copyFileSync('mobile/android/AndroidManifest.xml', join(work, 'AndroidManifest.xml'));
writeFileSync(join(work, 'MainActivity.java'), readFileSync('mobile/android/MainActivity.java', 'utf8').replace('__ORIGIN__', origin));
run(join(tools, 'aapt2.exe'), ['compile', '--dir', 'res', '-o', 'res.zip']);
run(join(tools, 'aapt2.exe'), ['link', '-o', 'resources.apk', '-I', platform, '--manifest', 'AndroidManifest.xml',
    '--min-sdk-version', '23', '--target-sdk-version', '36', '--version-code', String(buildNumber),
    '--version-name', version, '-A', 'assets', 'res.zip']);
run(join(java, 'javac.exe'), [...jvm.map(arg => '-J' + arg), '--release', '8', '-encoding', 'UTF-8',
    '-classpath', platform + ';webkit.jar;annotation.jar', '-d', 'classes', 'MainActivity.java', 'SharedPicture.java']);
const classes = readdirSync(join(work, 'classes'), { recursive: true }).filter(f => f.endsWith('.class'));
run(join(java, 'java.exe'), [...jvm, '-cp', join(tools, 'lib/d8.jar'), 'com.android.tools.r8.D8',
    '--release', '--min-api', '23', '--lib', platform, '--output', '.', 'webkit.jar', ...classes.map(f => join('classes', f))]);
run(join(tools, 'aapt.exe'), ['add', 'resources.apk', 'classes.dex']);
run(join(tools, 'zipalign.exe'), ['-f', '4', 'resources.apk', 'aligned.apk']);

const signing = ['sign', '--ks', keystore,
    '--v1-signing-enabled', 'true', '--v2-signing-enabled', 'true', '--v3-signing-enabled', 'true',
    '--v4-signing-enabled', 'false', '--out', 'signed.apk'];
if (process.env.HRT_SIGNING_CREDENTIAL) {
    // 仅在签名进程内读取游戏的本机凭据，构建工具和前端资源均不接触密码。
    const script = `
        $ErrorActionPreference = 'Stop'
        $credential = Import-Clixml -LiteralPath $env:HRT_SIGNING_CREDENTIAL
        $env:HRT_STORE_PASS = $credential.GetNetworkCredential().Password
        $signArgs = ConvertFrom-Json -InputObject $env:HRT_SIGN_ARGS
        & $env:HRT_JAVA @signArgs --ks-key-alias $credential.UserName --ks-pass env:HRT_STORE_PASS --key-pass env:HRT_STORE_PASS aligned.apk
        exit $LASTEXITCODE
    `;
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        cwd: work, stdio: 'inherit', env: {
            ...process.env,
            HRT_JAVA: join(java, 'java.exe'),
            HRT_SIGN_ARGS: JSON.stringify([...jvm, '-jar', join(tools, 'lib/apksigner.jar'), ...signing]),
        },
    });
} else {
    const passwords = process.env.HRT_STORE_PASS ? ['--ks-pass', 'env:HRT_STORE_PASS',
        '--key-pass', process.env.HRT_KEY_PASS ? 'env:HRT_KEY_PASS' : 'env:HRT_STORE_PASS'] : [];
    jar('apksigner', ...signing, '--ks-key-alias', 'xiaoxin', ...passwords, 'aligned.apk');
}
jar('apksigner', 'verify', '--verbose', 'signed.apk');
run(join(tools, 'zipalign.exe'), ['-c', '4', 'signed.apk']);
const output = join(release, 'HRT-Tracker-' + version + '.apk');
copyFileSync(join(work, 'signed.apk'), output);
console.log(output);
