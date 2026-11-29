'use strict';
const fs = require('node:fs');
const path = require('node:path');
/** Windows cannot spawn npm.cmd/npx.cmd with shell:false. Run the real Node CLI. */
function resolveMcpLaunch(command, args, options = {}) {
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const name = path.basename(command).toLowerCase();
  if (platform !== 'win32' || !/^(npm|npx)(\.cmd)?$/.test(name)) return { command, args, env };
  const dirs = String(env.PATH || env.Path || process.env.PATH || '').split(';').filter(Boolean);
  let wrapper = null;
  if (path.isAbsolute(command) && fs.existsSync(command)) wrapper = command;
  else for (const dir of dirs) {
    const file = path.join(dir, name.endsWith('.cmd') ? name : name + '.cmd');
    if (fs.existsSync(file)) { wrapper = file; break; }
  }
  if (!wrapper) throw Object.assign(new Error('Bu MCP bağlantısı için Node.js/npm bulunamadı. Node.js kurulumunu tamamlayıp uygulamayı yeniden aç.'), { code: 'E_NOT_FOUND' });
  const base = path.dirname(wrapper);
  const cli = path.join(base, 'node_modules', 'npm', 'bin', name.startsWith('npx') ? 'npx-cli.js' : 'npm-cli.js');
  let node = path.join(base, 'node.exe');
  if (!fs.existsSync(node)) node = dirs.map(dir => path.join(dir, 'node.exe')).find(file => fs.existsSync(file));
  if (!node || !fs.existsSync(cli)) throw Object.assign(new Error('Node.js/npm kurulumu eksik. Node.js kurulumunu onarıp yeniden dene.'), { code: 'E_NOT_FOUND' });
  return { command: node, args: [cli, ...args], env };
}
module.exports = { resolveMcpLaunch };
