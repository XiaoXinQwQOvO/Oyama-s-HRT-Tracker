import { execFileSync } from 'node:child_process';
import {
    copyFileSync,
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { buildOnMac } from './mac-builder.mjs';
import { buildVersion } from './build-version.mjs';

const { version, next, advance } = buildVersion();
const work = mkdtempSync(join(tmpdir(), 'clients-'));
const desktop = join(work, 'desktop');
const output = join(work, 'release');
const prefix = 'HRT-Tracker-' + version;
const files = {
    apk: prefix + '.apk',
    ipa: prefix + '-unsigned.ipa',
    exe: prefix + '-windows-x64.exe',
    msi: prefix + '-windows-x64.msi',
    dmg: prefix + '-macos-universal.dmg',
};
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const config = json('src-tauri/tauri.conf.json');
const cli = json('node_modules/@tauri-apps/cli/package.json').version;
const run = (command, args, options) => execFileSync(command, args, { stdio: 'inherit', ...options });

async function prepareDesktop() {
    // 两个桌面端使用同一份前端。构建机只收到静态资源和编译所需的 Rust 文件。
    process.env.VITE_API_ORIGIN = 'https://hrt.mtf.quest';
    await build({ build: { outDir: join(desktop, 'dist'), emptyOutDir: false }, logLevel: 'warn', envFile: false });
    for (const entry of ['src', 'icons', 'Cargo.toml', 'Cargo.lock', 'build.rs']) {
        cpSync(join('src-tauri', entry), join(desktop, 'src-tauri', entry), { recursive: true });
    }
    delete config.build.beforeBuildCommand;
    config.bundle.useLocalToolsDir = true;
    writeFileSync(join(desktop, 'src-tauri/tauri.conf.json'), JSON.stringify(config));
    writeFileSync(
        join(desktop, 'build-macos.sh'),
        readFileSync('scripts/build-macos.sh', 'utf8').replaceAll('\r\n', '\n'),
    );
}

function buildWindows() {
    const target = join(tmpdir(), 'windows-target');
    const cache = join(process.env.LOCALAPPDATA, 'tauri/WixTools314');
    const wix = join(target, '.tauri/WixTools314');
    if (!existsSync(wix) && existsSync(cache)) cpSync(cache, wix, { recursive: true });
    run(process.execPath, [resolve('node_modules/@tauri-apps/cli/tauri.js'), 'build', '--ci', '--bundles', 'msi'], {
        cwd: desktop,
        env: {
            ...process.env,
            CARGO_HOME: 'E:/agent临时文件/Oyama-s-HRT-Tracker-main/windows/cargo',
            CARGO_TARGET_DIR: target,
            LOCALAPPDATA: join(tmpdir(), 'local'),
        },
    });
    const release = join(target, 'release');
    copyFileSync(join(release, 'hrt-tracker.exe'), join(output, files.exe));
    copyFileSync(
        join(release, 'bundle/msi', `${config.productName}_${version}_x64_en-US.msi`),
        join(output, files.msi),
    );
    run(
        'powershell.exe',
        [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            `
        $ErrorActionPreference = 'Stop'
        $exeVersion = (Get-Item -LiteralPath $env:HRT_EXE).VersionInfo.FileVersion
        $installer = New-Object -ComObject WindowsInstaller.Installer
        $db = $installer.OpenDatabase($env:HRT_MSI, 0)
        $view = $db.OpenView("SELECT Value FROM Property WHERE Property = 'ProductVersion'")
        $view.Execute()
        $msiVersion = $view.Fetch().StringData(1)
        $view.Close()
        Write-Output "EXE $exeVersion, MSI $msiVersion"
        if ($exeVersion -ne $env:HRT_VERSION -or $msiVersion -ne $env:HRT_VERSION) { exit 1 }
    `,
        ],
        {
            env: {
                ...process.env,
                HRT_EXE: join(output, files.exe),
                HRT_MSI: join(output, files.msi),
                HRT_VERSION: version,
            },
        },
    );
}

function buildMobile() {
    const env = { ...process.env, HRT_RELEASE_DIR: output };
    if (!env.HRT_KEYSTORE && !env.HRT_STORE_PASS && !env.HRT_SIGNING_CREDENTIAL) {
        env.HRT_SIGNING_CREDENTIAL = resolve('../SaltDX/.signing/SaltDXMobile/android.credential.xml');
    }
    console.log('[3/4] Android APK');
    run(process.execPath, ['mobile/android.mjs'], { env });
    console.log('[4/4] iOS 未签名 IPA');
    run(process.execPath, ['mobile/ios.mjs'], { env: { ...process.env, HRT_RELEASE_DIR: output } });
}

try {
    console.log('正在构建客户端 ' + version);
    mkdirSync(output);
    await prepareDesktop();
    console.log('[1/4] macOS 通用 DMG');
    buildOnMac(desktop, `bash build-macos.sh ${version} ${cli}`, 'Tracker.dmg', join(output, files.dmg));
    console.log('[2/4] Windows x64 EXE 和 MSI');
    buildWindows();
    buildMobile();

    // 始终只发布本轮生成的文件，保留 release 内原有的 .env 和历史版本。
    for (const name of Object.values(files)) {
        if (!statSync(join(output, name)).size) throw new Error('产物为空 ' + name);
    }
    mkdirSync('release', { recursive: true });
    for (const name of Object.values(files)) {
        copyFileSync(join(output, name), join('release', name));
        console.log(join('release', name));
    }
    advance();
    console.log(`已完成 ${version}，下次构建版本为 ${next}`);
} finally {
    rmSync(work, { recursive: true, force: true });
}
