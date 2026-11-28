'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const version = require('../src/package.json').version;
const appDir = path.join(root, 'dist', 'Keyvotion Console');
const output = path.join(root, 'dist', `Keyvotion-Console-Setup-${version}-x64.exe`);
if (!fs.existsSync(path.join(appDir, 'Keyvotion Console.exe'))) throw new Error('Run tools/package.js first.');
const compiler = process.env.KEYVOTION_MAKENSIS ||
  (process.platform === 'win32' ? path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'NSIS', 'makensis.exe') : 'makensis');
const flag = process.platform === 'win32' ? '/' : '-';
const result = spawnSync(compiler, [
  flag + 'V2', flag + 'DVERSION=' + version,
  flag + 'DAPPDIR=' + appDir,
  flag + 'DOUTPUT=' + output,
  path.join(root, 'installer', 'keyvotion.nsi')
], { stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
const bytes = fs.readFileSync(output);
if (bytes[0] !== 0x4d || bytes[1] !== 0x5a) throw new Error('Invalid Windows executable.');
const checksum = createHash('sha256').update(bytes).digest('hex');
fs.appendFileSync(path.join(root, 'dist', 'SHA256SUMS.txt'), `${checksum}  ${path.basename(output)}\n`);
console.log('Setup created', path.basename(output), bytes.length);
