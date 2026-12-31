import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { build as bundle } from 'esbuild';
import { build as buildWeb } from 'vite';

const release = resolve(process.env.HRT_RELEASE_DIR || 'release');
const output = join(release, 'hrt-tracker-linux-x64');
const scratch = process.platform === 'win32' ? 'E:/agent临时文件/Oyama-s-HRT-Tracker-main' : tmpdir();
mkdirSync(scratch, { recursive: true });
const work = mkdtempSync(join(scratch, 'hrt-linux-x64-'));
if (process.platform === 'win32') {
    process.env.TEMP = process.env.TMP = work;
    process.env.npm_config_cache = join(scratch, 'npm-cache');
}
const web = join(work, 'dist');
// SEA 会把 main 写入虚拟文件系统，Linux 入口名不能包含 Windows 盘符和反斜杠。
const main = 'server.mjs';
const config = join(work, 'sea.json');

// SEA 的打包器与目标运行时使用相同版本。跨平台构建只提取目标文件，不在构建机上执行它。
function linuxRuntime() {
    if (process.platform === 'linux' && process.arch === 'x64') return process.execPath;
    const archive = execFileSync(
        process.execPath,
        [process.env.npm_execpath, 'pack', '--silent', '--ignore-scripts', 'node-linux-x64@' + process.versions.node],
        { cwd: work, encoding: 'utf8' },
    ).trim();
    execFileSync('tar', ['-xf', archive, 'package/bin/node'], { cwd: work });
    return join(work, 'package', 'bin', 'node');
}

try {
    const executable = linuxRuntime();
    await buildWeb({ build: { outDir: web }, logLevel: 'warn' });
    await bundle({
        entryPoints: ['src/server/node/index.ts'],
        outfile: join(work, main),
        platform: 'node',
        format: 'esm',
        target: 'node26',
        bundle: true,
        banner: {
            js: "import { createRequire as createSeaRequire } from 'node:module';\nconst require = createSeaRequire(import.meta.url);",
        },
    });

    // 仅将本次构建生成的网页放入只读虚拟文件系统。
    const assets = {};
    for (const entry of readdirSync(web, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const file = join(entry.parentPath, entry.name);
        assets['dist/' + relative(web, file).split(sep).join('/')] = file;
    }
    mkdirSync(release, { recursive: true });
    writeFileSync(
        config,
        JSON.stringify({
            main,
            mainFormat: 'module',
            executable,
            output,
            assets,
            useVfs: true,
            useSnapshot: false,
            useCodeCache: false,
            disableExperimentalSEAWarning: true,
        }),
    );
    execFileSync(process.execPath, ['--build-sea', config], { cwd: work, stdio: 'inherit' });
    chmodSync(output, 0o755);
    console.log('已生成 ' + output);
} finally {
    rmSync(work, { recursive: true, force: true });
}
