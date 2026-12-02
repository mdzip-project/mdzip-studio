const {
  AI_TOOLS,
  aiToolStatus,
  claudeCodeCommand,
  claudeCodeConfigFile,
  claudeDesktopConfig,
  cursorConfig,
  findMdzipServer,
  nodeStatus,
  parseConfig,
  serverEntry,
  setToolConnected,
  codexConfig,
  copilotConfig,
  jsonIndent,
  parseTomlServers,
  tomlWithServer,
  tomlWithoutServer,
  withServer,
  withoutServer,
} = require('./ai-tools');

// An in-memory file system with the shape setToolConnected takes.
function memoryFs(files = {}) {
  const store = new Map(Object.entries(files));
  return {
    store,
    readFile: async (file) => (store.has(file) ? store.get(file) : null),
    writeFile: async (file, text) => { store.set(file, text); },
    copyFile: async (from, to) => { store.set(to, store.get(from)); },
    mkdir: async () => {},
  };
}

const VSCODE_ENTRY = { type: 'stdio', command: 'node', args: ['C:\\Users\\me\\AppData\\Roaming\\Code\\User\\globalStorage\\mdzip-project.mdzip-vscode\\mdzip-mcp-launcher.cjs'] };

describe('AI tools: the MDZip MCP server entry', () => {
  it('runs npx, through cmd on Windows', () => {
    expect(serverEntry('win32')).toEqual({ command: 'cmd', args: ['/c', 'npx', '-y', '@mdzip/mcp-server'] });
    expect(serverEntry('darwin')).toEqual({ command: 'npx', args: ['-y', '@mdzip/mcp-server'] });
  });

  it('lists Claude Desktop, Claude Code, Codex, Copilot and Grok Build', () => {
    expect(AI_TOOLS.find((tool) => tool.id === 'cursor').name).toBe('Grok Build');
    expect(AI_TOOLS.map((tool) => [tool.id, tool.kind])).toEqual([
      ['claude-desktop', 'json'], ['claude-code', 'cli'], ['codex', 'toml'], ['copilot', 'json'], ['cursor', 'json'],
    ]);
  });

  it('finds an MDZip server under any name, telling Studio’s apart from others', () => {
    expect(findMdzipServer({})).toBeNull();
    expect(findMdzipServer({ mcpServers: { github: { command: 'npx', args: ['-y', 'gh-mcp'] } } })).toBeNull();
    expect(findMdzipServer({ mcpServers: { docs: { command: 'npx', args: ['-y', '@mdzip/mcp-server', '--read-only'] } } }))
      .toEqual({ name: 'docs', standalone: true });
    expect(findMdzipServer({ mcpServers: { mdzip: VSCODE_ENTRY } })).toEqual({ name: 'mdzip', standalone: false });
    // The standalone one wins over another MDZip server listed first.
    expect(findMdzipServer({ mcpServers: { mdzip: VSCODE_ENTRY, MDZip: serverEntry('win32') } })).toEqual({ name: 'MDZip', standalone: true });
  });

  it('adds and removes its entry, keeping everything else', () => {
    const config = { globalShortcut: 'Ctrl+Space', mcpServers: { github: { command: 'gh' } } };
    const added = withServer(config, 'darwin');
    expect(added).toEqual({ globalShortcut: 'Ctrl+Space', mcpServers: { github: { command: 'gh' }, MDZip: serverEntry('darwin') } });
    expect(withoutServer(added, 'MDZip')).toEqual(config);
    // A name someone else uses gets a number.
    expect(Object.keys(withServer({ mcpServers: { MDZip: { command: 'other' } } }, 'darwin').mcpServers)).toEqual(['MDZip', 'MDZip 2']);
  });

  it('reads a config, refusing anything it could damage', () => {
    expect(parseConfig(null)).toEqual({ config: {} });
    expect(parseConfig('  ')).toEqual({ config: {} });
    expect(parseConfig('\uFEFF{"mcpServers":{}}')).toEqual({ config: { mcpServers: {} } });
    expect(parseConfig('{ "mcpServers": { /* comment */ } }')).toEqual({ error: 'not-json' });
    expect(parseConfig('[]')).toEqual({ error: 'not-an-object' });
    expect(parseConfig('{"mcpServers": []}')).toEqual({ error: 'not-an-object' });
  });

  it('checks for Node.js 20 or later', async () => {
    expect(await nodeStatus(async () => ({ code: 0, stdout: 'v26.3.0\n' }))).toEqual({ ok: true, version: '26.3.0' });
    expect(await nodeStatus(async () => ({ code: 0, stdout: 'v18.19.1' }))).toEqual({ ok: false, version: '18.19.1' });
    expect(await nodeStatus(async () => { throw new Error('not found'); })).toEqual({ ok: false, version: null });
  });
});

describe('AI tools: where each app keeps its settings', () => {
  const env = { APPDATA: 'C:\\Users\\me\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' };

  it('finds Claude Desktop’s config, in its app package (MSIX) when it has one', () => {
    const packaged = claudeDesktopConfig({
      platform: 'win32', env, home: 'C:\\Users\\me', exists: () => false,
      listDir: () => ['Microsoft.WindowsTerminal_8wekyb3d8bbwe', 'Claude_pzs8sxrjxfjjc'],
    });
    expect(packaged).toEqual({
      installed: true,
      file: 'C:\\Users\\me\\AppData\\Local\\Packages\\Claude_pzs8sxrjxfjjc\\LocalCache\\Roaming\\Claude\\claude_desktop_config.json',
    });
    const classic = claudeDesktopConfig({
      platform: 'win32', env, home: 'C:\\Users\\me', exists: (file) => file === 'C:\\Users\\me\\AppData\\Roaming\\Claude', listDir: () => [],
    });
    expect(classic).toEqual({ installed: true, file: 'C:\\Users\\me\\AppData\\Roaming\\Claude\\claude_desktop_config.json' });
    expect(claudeDesktopConfig({ platform: 'win32', env, home: 'C:\\Users\\me', exists: () => false, listDir: () => { throw new Error('ENOENT'); } }).installed).toBe(false);
    expect(claudeDesktopConfig({ platform: 'darwin', env: {}, home: '/Users/me', exists: (file) => file === '/Applications/Claude.app', listDir: () => [] }))
      .toEqual({ installed: true, file: '/Users/me/Library/Application Support/Claude/claude_desktop_config.json' });
    expect(claudeDesktopConfig({ platform: 'linux', env: {}, home: '/home/me', exists: () => true, listDir: () => [] }).file).toBeNull();
  });

  it('finds Cursor’s and Claude Code’s', () => {
    expect(cursorConfig({ platform: 'darwin', home: '/Users/me', exists: () => true })).toEqual({ installed: true, file: '/Users/me/.cursor/mcp.json' });
    expect(claudeCodeConfigFile({ platform: 'win32', env: {}, home: 'C:\\Users\\me' })).toBe('C:\\Users\\me\\.claude.json');
    expect(claudeCodeConfigFile({ platform: 'linux', env: { CLAUDE_CONFIG_DIR: '/cfg' }, home: '/home/me' })).toBe('/cfg/.claude.json');
  });

  it('builds Claude Code’s own commands, user scope', () => {
    expect(claudeCodeCommand(true, 'win32')).toBe('claude mcp add --scope user MDZip -- cmd /c npx -y @mdzip/mcp-server');
    expect(claudeCodeCommand(true, 'darwin')).toBe('claude mcp add --scope user MDZip -- npx -y @mdzip/mcp-server');
    expect(claudeCodeCommand(false, 'darwin', 'MDZip 2')).toBe("claude mcp remove --scope user 'MDZip 2'");
  });
});

describe('AI tools: card state and connecting', () => {
  const context = (files, { claude = true, cursor = true } = {}) => ({
    platform: 'darwin',
    env: {},
    home: '/Users/me',
    exists: (file) => (file === '/Users/me/.cursor' ? cursor : false),
    listDir: () => [],
    readFile: async (file) => files[file] ?? null,
    run: async () => ({ code: claude ? 0 : 1, stdout: '2.1.0' }),
  });

  it('says whether each app is there, connected, or has settings Studio won’t touch', async () => {
    const cursorFile = '/Users/me/.cursor/mcp.json';
    expect(await aiToolStatus('claude-desktop', context({}))).toMatchObject({ state: 'not-found' });
    expect(await aiToolStatus('cursor', context({}, { cursor: false }))).toMatchObject({ state: 'not-found' });
    expect(await aiToolStatus('cursor', context({}))).toEqual({ state: 'not-connected', file: cursorFile });
    expect(await aiToolStatus('cursor', context({ [cursorFile]: '{oops' }))).toEqual({ state: 'unreadable', file: cursorFile });
    expect(await aiToolStatus('claude-code', context({ '/Users/me/.claude.json': JSON.stringify({ mcpServers: { mdzip: VSCODE_ENTRY } }) })))
      .toEqual({ state: 'connected', server: { name: 'mdzip', standalone: false }, file: '/Users/me/.claude.json' });
    expect(await aiToolStatus('claude-code', context({}, { claude: false }))).toMatchObject({ state: 'not-found' });
  });

  it('connects and disconnects, keeping a copy of the old file', async () => {
    const file = '/x/mcp.json';
    const original = JSON.stringify({ theme: 'dark', mcpServers: { github: { command: 'gh' } } });
    const fs = memoryFs({ [file]: original });
    expect(await setToolConnected(file, true, { platform: 'darwin', fs, toolId: 'cursor' })).toEqual({ changed: true });
    expect(fs.store.get(`${file}.bak`)).toBe(original);
    expect(JSON.parse(fs.store.get(file))).toEqual({ theme: 'dark', mcpServers: { github: { command: 'gh' }, MDZip: serverEntry('darwin') } });
    // Again: nothing to do.
    expect(await setToolConnected(file, true, { platform: 'darwin', fs, toolId: 'cursor' })).toEqual({ changed: false });
    expect(await setToolConnected(file, false, { platform: 'darwin', fs, toolId: 'cursor' })).toEqual({ changed: true });
    expect(JSON.parse(fs.store.get(file))).toEqual({ theme: 'dark', mcpServers: { github: { command: 'gh' } } });
  });

  it('creates a missing config, and leaves a broken one and other servers alone', async () => {
    const fs = memoryFs();
    await setToolConnected('/new/mcp.json', true, { platform: 'win32', fs, toolId: 'cursor' });
    expect(JSON.parse(fs.store.get('/new/mcp.json'))).toEqual({ mcpServers: { MDZip: serverEntry('win32') } });
    expect(fs.store.has('/new/mcp.json.bak')).toBe(false);

    const broken = memoryFs({ '/b.json': '{ "mcpServers": ' });
    await expect(setToolConnected('/b.json', true, { platform: 'darwin', fs: broken, toolId: 'cursor' })).rejects.toThrow(/left it as it was/);
    expect(broken.store.get('/b.json')).toBe('{ "mcpServers": ');

    const vscode = memoryFs({ '/v.json': JSON.stringify({ mcpServers: { mdzip: VSCODE_ENTRY } }) });
    await expect(setToolConnected('/v.json', false, { platform: 'darwin', fs: vscode, toolId: 'cursor' })).rejects.toThrow(/wasn't added by MDZip Studio/);
  });
});

describe('AI tools: Codex (config.toml) and GitHub Copilot', () => {
  // Like this computer's: settings, a project table, the VS Code extension's
  // MDZip server and the app's own server with a subtable, then a plugin.
  const CODEX = [
    'model = "gpt-6.1-sol"',
    'notify = [ "C:\\\\x\\\\codex-computer-use.exe", "turn-ended" ]',
    '[windows]',
    'sandbox = "elevated"',
    '',
    "[projects.'F:\\Code\\mdzip-cli']",
    'trust_level = "trusted"',
    '',
    '[mcp_servers.node_repl]',
    'args = []',
    "command = 'C:\\app\\node_repl.exe'",
    '',
    '[mcp_servers.node_repl.env]',
    'CODEX_HOME = \'C:\\Users\\me\\.codex\'',
    '',
    '[plugins."github@openai-curated"]',
    'enabled = true',
    '',
  ].join('\n');

  it('finds the settings files, following CODEX_HOME and COPILOT_HOME', () => {
    const exists = () => true;
    expect(codexConfig({ platform: 'win32', env: {}, home: 'C:\\Users\\me', exists }))
      .toEqual({ installed: true, file: 'C:\\Users\\me\\.codex\\config.toml' });
    expect(codexConfig({ platform: 'darwin', env: { CODEX_HOME: '/opt/codex' }, home: '/Users/me', exists }).file).toBe('/opt/codex/config.toml');
    expect(copilotConfig({ platform: 'darwin', env: {}, home: '/Users/me', exists }).file).toBe('/Users/me/.copilot/mcp-config.json');
    expect(copilotConfig({ platform: 'win32', env: { COPILOT_HOME: 'D:\\cp' }, home: 'C:\\Users\\me', exists }).file).toBe('D:\\cp\\mcp-config.json');
  });

  it('reads the servers in config.toml, with their subtables', () => {
    const { servers } = parseTomlServers(CODEX);
    expect(servers.map((server) => server.name)).toEqual(['node_repl']);
    expect(servers[0].text).toContain('CODEX_HOME');
    expect(servers[0].text).not.toContain('plugins');
    // Quoted names, and a value spanning lines that holds what looks like a header.
    const tricky = '[mcp_servers."MDZip 2"]\ncommand = "npx"\nargs = [\n  "-y",\n  ["@mdzip/mcp-server"]\n]\n[other]\nx = 1\n';
    expect(parseTomlServers(tricky).servers.map((server) => [server.name, server.start, server.end])).toEqual([['MDZip 2', 0, 6]]);
    // Written some other way: left alone.
    expect(parseTomlServers('mcp_servers.x.command = "npx"\n')).toEqual({ error: 'unsupported-layout' });
    expect(parseTomlServers('[mcp_servers]\nx = { command = "npx" }\n')).toEqual({ error: 'unsupported-layout' });
  });

  it('adds its server table at the end and removes it, leaving the rest exactly as it was', () => {
    const added = tomlWithServer(CODEX, 'win32');
    expect(added).toBe(`${CODEX}\n[mcp_servers.MDZip]\ncommand = "cmd"\nargs = ["/c", "npx", "-y", "@mdzip/mcp-server"]\nstartup_timeout_sec = 60\n`);
    expect(tomlWithoutServer(added, 'MDZip')).toBe(CODEX);
    // CRLF files stay CRLF; a name in use gets a number, quoted.
    const crlf = '[mcp_servers.MDZip]\r\ncommand = "node"\r\n';
    expect(tomlWithServer(crlf, 'darwin')).toBe(`${crlf}\r\n[mcp_servers."MDZip 2"]\r\ncommand = "npx"\r\nargs = ["-y", "@mdzip/mcp-server"]\r\nstartup_timeout_sec = 60\r\n`);
    expect(tomlWithServer('', 'darwin')).toBe('[mcp_servers.MDZip]\ncommand = "npx"\nargs = ["-y", "@mdzip/mcp-server"]\nstartup_timeout_sec = 60\n');
    // Removed from the middle: one blank line stays between its neighbours.
    const middle = 'a = 1\n\n[mcp_servers.MDZip]\ncommand = "npx"\nargs = ["-y", "@mdzip/mcp-server"]\n\n[plugins.x]\nenabled = true\n';
    expect(tomlWithoutServer(middle, 'MDZip')).toBe('a = 1\n\n[plugins.x]\nenabled = true\n');
  });

  it('connects Codex, and counts the VS Code extension’s MDZip server as connected', async () => {
    const file = '/Users/me/.codex/config.toml';
    const fs = memoryFs({ [file]: CODEX });
    expect(await setToolConnected(file, true, { platform: 'darwin', fs, toolId: 'codex' })).toEqual({ changed: true });
    expect(fs.store.get(`${file}.bak`)).toBe(CODEX);
    expect(fs.store.get(file)).toContain('[mcp_servers.MDZip]\ncommand = "npx"');
    expect(await setToolConnected(file, false, { platform: 'darwin', fs, toolId: 'codex' })).toEqual({ changed: true });
    expect(fs.store.get(file)).toBe(CODEX);

    const vscode = `${CODEX}\n[mcp_servers.MDZip]\ncommand = "node"\nargs = ["C:\\\\Users\\\\me\\\\.codex\\\\mdzip-mcp-launcher.cjs"]\n`;
    const context = {
      platform: 'darwin', env: {}, home: '/Users/me', exists: () => true, listDir: () => [],
      readFile: async () => vscode, run: async () => ({ code: 0 }),
    };
    expect(await aiToolStatus('codex', context)).toEqual({ state: 'connected', server: { name: 'MDZip', standalone: false }, file });
    await expect(setToolConnected(file, false, { platform: 'darwin', fs: memoryFs({ [file]: vscode }), toolId: 'codex' }))
      .rejects.toThrow(/wasn't added by MDZip Studio/);
  });

  it('gives Copilot its own entry form, keeping the file’s tab indent', async () => {
    expect(serverEntry('win32', 'copilot')).toEqual({ type: 'stdio', command: 'cmd', args: ['/c', 'npx', '-y', '@mdzip/mcp-server'], tools: ['*'] });
    const file = '/Users/me/.copilot/mcp-config.json';
    const original = '{\n\t"mcpServers": {\n\t\t"playwright": {\n\t\t\t"type": "stdio",\n\t\t\t"command": "npx"\n\t\t}\n\t}\n}';
    expect(jsonIndent(original)).toBe('\t');
    expect(jsonIndent('{\n    "a": 1\n}')).toBe(4);
    const fs = memoryFs({ [file]: original });
    await setToolConnected(file, true, { platform: 'darwin', fs, toolId: 'copilot' });
    expect(fs.store.get(file)).toContain('\n\t\t"MDZip": {\n\t\t\t"type": "stdio",');
    expect(JSON.parse(fs.store.get(file)).mcpServers.MDZip).toEqual({ type: 'stdio', command: 'npx', args: ['-y', '@mdzip/mcp-server'], tools: ['*'] });
  });
});
