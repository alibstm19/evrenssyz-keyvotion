'use strict';
const path = require('node:path');
const assert = require('node:assert/strict');
const { createMcpClient } = require('../../src/main/services/mcp-client');
(async () => {
 const client = createMcpClient({ command: 'npm', args: ['exec', '--offline', '--call', 'node tests/tur11/fixtures/fake-mcp-stdio.js'], cwd: path.resolve(__dirname, '../..'), env: { ...process.env }, timeoutMs: 15000 });
 try {
   await client.start();
   const tools = await client.listTools(); assert.ok(tools.some(tool => tool.name === 'echo'));
   const answer = await client.callTool('echo', { text: 'MCP is working' }); assert.ok(JSON.stringify(answer).includes('MCP is working'));
   console.log('PASS real npm-launched MCP: startup, initialize, tools, call and shutdown');
 } finally { await client.stop(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
