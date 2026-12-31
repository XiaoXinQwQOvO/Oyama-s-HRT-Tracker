import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { buildMobileWeb, origin, release, version, buildNumber } from './web.mjs';

const unity = 'C:/Program Files/Unity/Hub/Editor/7000.0.0a23/Editor/Data/PlaybackEngines/AndroidPlayer';
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(unity, 'SDK');
const javaHome = process.env.JAVA_HOME || join(unity, 'OpenJDK');
const java = join(javaHome, 'bin');
const gradle = process.env.GRADLE_HOME || join(unity, 'Tools/gradle');
const tools = join(sdk, 'build-tools', '36.0.0');
const keystore = resolve(process.env.HRT_KEYSTORE || '../SaltDX/ExportedProject/user.keystore');
const work = await buildMobileWeb('android');
const run = (command, args) => execFileSync(command, args, { cwd: work, stdio: 'inherit' });
const jvm = ['-XX:-UsePerfData', '-Djava.io.tmpdir=' + work, '-Duser.home=' + work];
const jar = (name, ...args) => run(join(java, 'java.exe'), [...jvm, '-jar', join(tools, 'lib', name + '.jar'), ...args]);

// 在临时目录组装 Android 工程，交给 Gradle 合并凭据提供方的清单、资源和传递依赖。
const main = join(work, 'src/main');
const sources = join(main, 'java/quest/mtf/hrt');
mkdirSync(sources, { recursive: true });
mkdirSync(join(main, 'res/values'), { recursive: true });
mkdirSync(join(main, 'res/mipmap-xxxhdpi'), { recursive: true });
renameSync(join(work, 'assets'), join(main, 'assets'));
copyFileSync('mobile/android/settings.gradle', join(work, 'settings.gradle'));
copyFileSync('mobile/android/build.gradle', join(work, 'build.gradle'));
copyFileSync('mobile/android/AndroidManifest.xml', join(main, 'AndroidManifest.xml'));
copyFileSync('public/pwa-192x192.png', join(main, 'res/mipmap-xxxhdpi/icon.png'));
copyFileSync('mobile/android/SharedPicture.java', join(sources, 'SharedPicture.java'));
copyFileSync('mobile/android/ReminderReceiver.java', join(sources, 'ReminderReceiver.java'));
writeFileSync(join(sources, 'MainActivity.java'), readFileSync('mobile/android/MainActivity.java', 'utf8').replace('__ORIGIN__', origin));
const statement = JSON.stringify([{
    relation: ['delegate_permission/common.get_login_creds'], target: { namespace: 'web', site: origin },
}]).replaceAll('"', '\\"');
writeFileSync(join(main, 'res/values/assetlinks.xml'),
    `<resources><string name="asset_statements" translatable="false">${statement}</string></resources>`);

// Unity 自带 Gradle 9.3.1。发布包由原来的 apksigner 单独签名。
const gradleJvm = [...jvm, '-Xmx3g', '-Dfile.encoding=UTF-8', '-Djava.net.useSystemProxies=true'];
const gradleEnv = { ...process.env };
for (const key of ['HRT_STORE_PASS', 'HRT_KEY_PASS', 'HRT_KEYSTORE', 'HRT_SIGNING_CREDENTIAL']) delete gradleEnv[key];
execFileSync(join(java, 'java.exe'), [
    ...gradleJvm, '-jar', join(gradle, 'lib/gradle-gradle-cli-main-9.3.1.jar'),
    '--no-daemon', '--console=plain', '-Dorg.gradle.jvmargs=' + gradleJvm.join(' '),
    '-Pandroid.useAndroidX=true', '-Pandroid.overridePathCheck=true',
    '-PhrtVersionCode=' + buildNumber, '-PhrtVersionName=' + version, 'assembleRelease',
], {
    cwd: work,
    stdio: 'inherit',
    env: {
        ...gradleEnv,
        TEMP: work,
        TMP: work,
        JAVA_HOME: javaHome,
        ANDROID_HOME: sdk,
        ANDROID_USER_HOME: join(dirname(work), 'android-home'),
        GRADLE_USER_HOME: join(dirname(work), 'gradle-home'),
    },
});
const apkDir = join(work, 'build/outputs/apk/release');
const metadata = JSON.parse(readFileSync(join(apkDir, 'output-metadata.json'), 'utf8'));
const unsignedApk = join(apkDir, metadata.elements[0].outputFile);

const signing = ['sign', '--ks', keystore,
    '--v1-signing-enabled', 'true', '--v2-signing-enabled', 'true', '--v3-signing-enabled', 'true',
    '--v4-signing-enabled', 'false', '--out', 'signed.apk'];
if (process.env.HRT_SIGNING_CREDENTIAL) {
    // 仅在签名进程内读取本机凭据。
    const script = `
        $ErrorActionPreference = 'Stop'
        $credential = Import-Clixml -LiteralPath $env:HRT_SIGNING_CREDENTIAL
        $env:HRT_STORE_PASS = $credential.GetNetworkCredential().Password
        $signArgs = ConvertFrom-Json -InputObject $env:HRT_SIGN_ARGS
        & $env:HRT_JAVA @signArgs --ks-key-alias $credential.UserName --ks-pass env:HRT_STORE_PASS --key-pass env:HRT_STORE_PASS $env:HRT_UNSIGNED_APK
        exit $LASTEXITCODE
    `;
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        cwd: work, stdio: 'inherit', env: {
            ...process.env,
            HRT_JAVA: join(java, 'java.exe'),
            HRT_UNSIGNED_APK: unsignedApk,
            HRT_SIGN_ARGS: JSON.stringify([...jvm, '-jar', join(tools, 'lib/apksigner.jar'), ...signing]),
        },
    });
} else {
    const passwords = process.env.HRT_STORE_PASS ? ['--ks-pass', 'env:HRT_STORE_PASS',
        '--key-pass', process.env.HRT_KEY_PASS ? 'env:HRT_KEY_PASS' : 'env:HRT_STORE_PASS'] : [];
    jar('apksigner', ...signing, '--ks-key-alias', 'xiaoxin', ...passwords, unsignedApk);
}
const verification = execFileSync(join(java, 'java.exe'), [
    ...jvm, '-jar', join(tools, 'lib/apksigner.jar'), 'verify', '--verbose', '--print-certs', 'signed.apk',
], { cwd: work, encoding: 'utf8' });
for (const scheme of ['v1', 'v2', 'v3']) {
    if (!verification.split(/\r?\n/).some(line => line.startsWith('Verified using ' + scheme + ' scheme ') && line.endsWith(': true'))) {
        throw new Error('APK 缺少签名 ' + scheme);
    }
}
const [association] = JSON.parse(readFileSync('mobile/android/assetlinks.json', 'utf8'));
const digest = verification.match(/Signer #1 certificate SHA-256 digest: ([a-f0-9]+)/i)[1].toUpperCase();
if (!association.target.sha256_cert_fingerprints.some(value => value.replaceAll(':', '') === digest)) {
    throw new Error('APK 签名证书与通行密钥域名关联配置不一致');
}
const manifest = execFileSync(join(tools, 'aapt2.exe'), ['dump', 'badging', 'signed.apk'], { cwd: work, encoding: 'utf8' });
if (!manifest.startsWith(`package: name='${association.target.package_name}' versionCode='${buildNumber}' versionName='${version}'`)) {
    throw new Error('APK 包名或版本与待发布版本不一致');
}
console.log(`APK ${version} (${buildNumber})，v1、v2、v3 签名和域名关联证书验证通过`);
run(join(tools, 'zipalign.exe'), ['-c', '4', 'signed.apk']);
const output = join(release, 'HRT-Tracker-' + version + '.apk');
copyFileSync(join(work, 'signed.apk'), output);
console.log(output);
