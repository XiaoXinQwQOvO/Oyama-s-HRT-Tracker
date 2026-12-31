import { readFileSync } from 'node:fs';
import { buildOnMac } from './mac-builder.mjs';

const [project, version, output] = process.argv.slice(2);
const cli = JSON.parse(readFileSync('node_modules/@tauri-apps/cli/package.json', 'utf8')).version;
buildOnMac(project, `bash build-macos.sh ${version} ${cli}`, 'Tracker.dmg', output);
