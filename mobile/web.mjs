import { build } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/postcss';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';

export const origin = 'https://hrt.mtf.quest';
export const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
export const buildNumber = version.split('.').reduce((v, n) => v * 100 + Number(n), 0) + 1;
export const release = resolve(process.env.HRT_RELEASE_DIR || 'release');
const scratch = process.platform === 'win32' ? 'E:/agent临时文件/Oyama-s-HRT-Tracker-main/mobile' : tmpdir();
mkdirSync(scratch, { recursive: true });
mkdirSync(release, { recursive: true });

// 两端都从包内载入网站，以正式 HTTPS 地址作为文档来源。接口请求仍由系统网络栈处理。
export async function buildMobileWeb(platform) {
    const work = mkdtempSync(join(scratch, platform + '-'));
    process.env.VITE_API_ORIGIN = origin;
    const result = await build({
        configFile: false,
        envFile: false,
        mode: 'mobile',
        publicDir: false,
        cacheDir: join(work, 'vite-cache'),
        plugins: [react()],
        css: { postcss: { plugins: [tailwindcss()] } },
        build: {
            write: false,
            modulePreload: false,
            target: ['chrome111', 'safari16.4'],
            cssCodeSplit: false,
            assetsInlineLimit: Infinity,
            rollupOptions: { output: { inlineDynamicImports: true } },
        },
    });
    const files = result.output;
    const js = files.find(f => f.type === 'chunk' && f.isEntry).code;
    const css = files.find(f => f.fileName.endsWith('.css')).source;
    const downloads = readFileSync('mobile/download.js', 'utf8');
    const html = files.find(f => f.fileName === 'index.html').source
        .replace(/<link[^>]+rel="(?:icon|apple-touch-icon)"[^>]*>/g, '')
        .replace(/<link[^>]+rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`)
        .replace(/<script type="module"[^>]*src=[^>]+><\/script>/,
            () => `<script>${downloads}</script><script type="module">${js.replace(/<\/script/gi, '<\\/script')}</script>`);
    mkdirSync(join(work, 'assets'));
    writeFileSync(join(work, 'assets', 'index.html'), html);
    return work;
}
