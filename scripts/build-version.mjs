import { readFileSync, writeFileSync } from 'node:fs';

// 与 set_version.py 使用相同的六处版本，双击构建无需额外安装 Python。
const cargoVersion = /(name = "hrt-tracker"\r?\nversion = ")([^"]+)(")/;

export function buildVersion() {
    const files = [
        'package.json',
        'package-lock.json',
        'src-tauri/tauri.conf.json',
        'src-tauri/Cargo.toml',
        'src-tauri/Cargo.lock',
    ];
    const contents = files.map(file => readFileSync(file, 'utf8'));
    const [pkg, lock, desktop] = contents.slice(0, 3).map(text => JSON.parse(text));
    const { version } = pkg;
    const versions = [
        lock.version,
        lock.packages[''].version,
        desktop.version,
        ...contents.slice(3).map(text => text.match(cargoVersion)[2]),
    ];
    if (versions.some(value => value !== version)) throw new Error('项目版本不一致，请先统一 npm 和 Tauri 版本');
    const [major, minor, patch] = version.split('.');
    const next = `${major}.${minor}.${Number(patch) + 1}`;

    function advance() {
        // 只更新应用自身的版本。写入中断时还原已改的文件，允许原版本重试。
        pkg.version = lock.version = lock.packages[''].version = desktop.version = next;
        const updated = [pkg, lock, desktop].map((data, i) =>
            (JSON.stringify(data, null, 2) + '\n').replaceAll('\n', contents[i].includes('\r\n') ? '\r\n' : '\n'),
        );
        for (const text of contents.slice(3)) {
            updated.push(text.replace(cargoVersion, (_, prefix, old, suffix) => prefix + next + suffix));
        }
        let index = 0;
        try {
            for (; index < files.length; index++) writeFileSync(files[index], updated[index]);
        } catch (error) {
            for (let i = 0; i < index; i++) writeFileSync(files[i], contents[i]);
            throw error;
        }
    }
    return { version, next, advance };
}
