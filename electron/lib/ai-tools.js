const path = require('path');

// Help > System Integration's AI tools: connecting MDZip's standalone MCP
// server (@mdzip/mcp-server) to the AI apps on this computer, so they can
// read, search and edit .mdz files. The apps start the server themselves
// with npx; Studio only adds (or removes) its entry in each app's list of
// MCP servers. Electron-free: the file system and process runner are passed
// in, so this is unit-testable; main.js wires the real ones.

const MCP_PACKAGE = '@mdzip/mcp-server';
// The name Studio gives its entry. Another MDZip server already there, under
// any name (the VS Code extension's, one set up by hand), counts as connected.
const MCP_ENTRY_NAME = 'MDZip';
// The server needs Node.js 20 or later (npx comes with it).
const NODE_MIN_VERSION = 20;
const NODE_URL = 'https://nodejs.org/en/download';

// How the server starts. Windows runs npx through cmd: npx is a .cmd there,
// which apps that start programs directly can't run.
function serverCommand(platform) {
  return platform === 'win32'
    ? { command: 'cmd', args: ['/c', 'npx', '-y', MCP_PACKAGE] }
    : { command: 'npx', args: ['-y', MCP_PACKAGE] };
}

// The entry an app's config gets. Copilot's names the transport and offers
// all the server's tools (its docs' form; the CLI and VS Code read it).
function serverEntry(platform, toolId) {
  const command = serverCommand(platform);
  return toolId === 'copilot' ? { type: 'stdio', ...command, tools: ['*'] } : command;
}

// The apps, in the order their cards show. `kind`: how Studio connects it:
// 'json' and 'toml' change the app's settings file (only its MCP servers);
// 'cli' runs the app's own command in a terminal window. `url`: where to get it
// (its card's title links there).
const AI_TOOLS = Object.freeze([
  { id: 'claude-desktop', url: 'https://claude.ai/download', name: 'Claude Desktop', kind: 'json', restart: 'Quit Claude Desktop completely and open it again for this to take effect. Closing its window may leave it running; if it does, end it from Task Manager (Windows) or with Quit in its menu (Mac).' },
  { id: 'claude-code', url: 'https://claude.com/product/claude-code', name: 'Claude Code', kind: 'cli', restart: 'Claude Code sessions started from now on can use it.' },
  // One settings file for the Codex app, CLI and IDE extension.
  { id: 'codex', url: 'https://openai.com/codex/', name: 'Codex', kind: 'toml', restart: 'Restart the Codex app, or start a new Codex session, for this to take effect.' },
  // One settings file for the Copilot CLI and Copilot in VS Code.
  { id: 'copilot', url: 'https://github.com/features/copilot', name: 'GitHub Copilot', kind: 'json', restart: 'New Copilot CLI sessions can use it. In VS Code, start a new chat; if it doesn’t show, restart VS Code.' },
  // Grok Build, once called Cursor: still id 'cursor', and still ~/.cursor.
  { id: 'cursor', url: 'https://cursor.com', name: 'Grok Build', kind: 'json', restart: 'Restart Grok Build for this to take effect.' },
]);

const joinFor = (platform) => (platform === 'win32' ? path.win32.join : path.posix.join);

// Where Claude Desktop keeps its config, and whether it's installed. On
// Windows, Anthropic's installer installs it as an app package (MSIX, signed
// by Anthropic, not from the Store), which keeps its AppData in the
// package's own folder, so its config is there; an older, unpackaged
// install keeps it in %APPDATA%\Claude. `exists(path)`, `listDir(path)`: sync.
function claudeDesktopConfig({ platform, env, home, exists, listDir }) {
  if (platform === 'win32') {
    const packages = env.LOCALAPPDATA ? path.win32.join(env.LOCALAPPDATA, 'Packages') : null;
    const packageName = packages ? safeList(listDir, packages).find((name) => /^Claude_[a-z0-9]+$/i.test(name)) : null;
    if (packageName) {
      return { installed: true, file: path.win32.join(packages, packageName, 'LocalCache', 'Roaming', 'Claude', 'claude_desktop_config.json') };
    }
    const folder = env.APPDATA ? path.win32.join(env.APPDATA, 'Claude') : null;
    return { installed: Boolean(folder && exists(folder)), file: folder ? path.win32.join(folder, 'claude_desktop_config.json') : null };
  }
  if (platform === 'darwin') {
    const folder = path.posix.join(home, 'Library', 'Application Support', 'Claude');
    return { installed: exists(folder) || exists('/Applications/Claude.app'), file: path.posix.join(folder, 'claude_desktop_config.json') };
  }
  // No Claude Desktop for Linux.
  return { installed: false, file: null };
}

// Grok Build's (once Cursor's) global MCP list: ~/.cursor/mcp.json. The
// folder is there once it has run.
function cursorConfig({ platform, home, exists }) {
  const folder = joinFor(platform)(home, '.cursor');
  return { installed: exists(folder), file: joinFor(platform)(folder, 'mcp.json') };
}

// Codex's settings, shared by its app, CLI and IDE extension:
// ~/.codex/config.toml, or in $CODEX_HOME.
function codexConfig({ platform, env, home, exists }) {
  const folder = env.CODEX_HOME || joinFor(platform)(home, '.codex');
  return { installed: exists(folder), file: joinFor(platform)(folder, 'config.toml') };
}

// GitHub Copilot's MCP list, shared by the Copilot CLI and Copilot in VS
// Code: ~/.copilot/mcp-config.json, or in $COPILOT_HOME.
function copilotConfig({ platform, env, home, exists }) {
  const folder = env.COPILOT_HOME || joinFor(platform)(home, '.copilot');
  return { installed: exists(folder), file: joinFor(platform)(folder, 'mcp-config.json') };
}

// Claude Code's user settings, which hold its user-scope MCP servers:
// ~/.claude.json, or in $CLAUDE_CONFIG_DIR when that's set.
function claudeCodeConfigFile({ platform, env, home }) {
  return env.CLAUDE_CONFIG_DIR ? joinFor(platform)(env.CLAUDE_CONFIG_DIR, '.claude.json') : joinFor(platform)(home, '.claude.json');
}

function safeList(listDir, folder) {
  try {
    return listDir(folder) ?? [];
  } catch {
    return [];
  }
}

// ---- JSON settings (Claude Desktop, Grok Build, Copilot, Claude Code) ---------

// Reads a config file's JSON: { config } ({} when there's no file yet), or
// { error } when it isn't JSON Studio can safely change (it's then left alone).
function parseConfig(text) {
  if (text === null || text === undefined || !String(text).trim()) return { config: {} };
  try {
    const config = JSON.parse(String(text).replace(/^﻿/, ''));
    if (!config || typeof config !== 'object' || Array.isArray(config)) return { error: 'not-an-object' };
    if (config.mcpServers !== undefined && (typeof config.mcpServers !== 'object' || config.mcpServers === null || Array.isArray(config.mcpServers))) {
      return { error: 'not-an-object' };
    }
    return { config };
  } catch {
    return { error: 'not-json' };
  }
}

// Whether a server's name and command line are MDZip's: 'standalone' when it
// runs @mdzip/mcp-server (Studio's entry, or the same set up by hand), which
// Studio may remove; 'other' for another MDZip server (the VS Code
// extension's launcher, anything named MDZip); null otherwise.
function mdzipKind(name, line) {
  if (line.includes(MCP_PACKAGE)) return 'standalone';
  if (/^mdzip$/i.test(name) || /mdzip-mcp/i.test(line)) return 'other';
  return null;
}

// An MDZip MCP server in a config's mcpServers, or null: { name, standalone }.
// A standalone one wins over another listed first.
function findMdzipServer(config) {
  const servers = config?.mcpServers;
  if (!servers || typeof servers !== 'object') return null;
  let other = null;
  for (const [name, entry] of Object.entries(servers)) {
    const line = [entry?.command, ...(Array.isArray(entry?.args) ? entry.args : [])].map(String).join(' ');
    const kind = mdzipKind(name, line);
    if (kind === 'standalone') return { name, standalone: true };
    if (kind && !other) other = { name, standalone: false };
  }
  return other;
}

// A free name for Studio's entry: MDZip, or "MDZip 2"... when that's taken.
function freeName(taken) {
  let name = MCP_ENTRY_NAME;
  for (let n = 2; taken.has(name); n += 1) name = `${MCP_ENTRY_NAME} ${n}`;
  return name;
}

// The config with Studio's entry added, everything else kept.
function withServer(config, platform, toolId) {
  const servers = { ...(config.mcpServers ?? {}) };
  servers[freeName(new Set(Object.keys(servers)))] = serverEntry(platform, toolId);
  return { ...config, mcpServers: servers };
}

// The config without the entry `name`; mcpServers stays, possibly empty.
function withoutServer(config, name) {
  const servers = { ...(config.mcpServers ?? {}) };
  delete servers[name];
  return { ...config, mcpServers: servers };
}

// The indent a JSON file uses (a tab, or its number of spaces), so a file
// Studio changes keeps its look. Two spaces when there's nothing to go by.
function jsonIndent(text) {
  const match = /\n([ \t]+)\S/.exec(String(text ?? ''));
  if (!match) return 2;
  return match[1].startsWith('\t') ? '\t' : match[1].length;
}

// ---- TOML settings (Codex) ------------------------------------------------

// A TOML dotted key ('mcp_servers."MDZip 2"') as its parts, or null when
// Studio can't read it.
function tomlKeyParts(text) {
  const parts = [];
  let rest = String(text).trim();
  while (rest) {
    let match;
    if ((match = /^([A-Za-z0-9_-]+)/.exec(rest))) {
      parts.push(match[1]);
    } else if ((match = /^"((?:[^"\\]|\\.)*)"/.exec(rest))) {
      try {
        parts.push(JSON.parse(`"${match[1]}"`));
      } catch {
        return null;
      }
    } else if ((match = /^'([^']*)'/.exec(rest))) {
      parts.push(match[1]);
    } else {
      return null;
    }
    rest = rest.slice(match[0].length).trim();
    if (!rest) break;
    if (!rest.startsWith('.')) return null;
    rest = rest.slice(1).trim();
  }
  return parts.length ? parts : null;
}

// A table header line ("[mcp_servers.MDZip]") as its key parts; null for any
// other line. Arrays of tables ([[x]]) are { array: true }.
function tomlHeader(line) {
  if (/^\s*\[\[/.test(line)) return { array: true };
  const match = /^\s*\[([^\]]*)\]\s*(?:#.*)?$/.exec(line);
  if (!match) return null;
  return { parts: tomlKeyParts(match[1]) };
}

// Follows a value line's open brackets and multi-line strings ("""/'''),
// skipping strings and comments, so `state` says whether the next line is
// still inside a value.
function scanTomlLine(line, state) {
  let i = 0;
  while (i < line.length) {
    if (state.multiline) {
      const close = line.indexOf(state.multiline, i);
      if (close === -1) return;
      i = close + 3;
      state.multiline = null;
      continue;
    }
    const rest = line.slice(i);
    if (rest.startsWith('"""') || rest.startsWith("'''")) {
      state.multiline = rest.slice(0, 3);
      i += 3;
      continue;
    }
    const ch = line[i];
    if (ch === '#') return;
    if (ch === '"') {
      i += 1;
      while (i < line.length && line[i] !== '"') i += line[i] === '\\' ? 2 : 1;
      i += 1;
      continue;
    }
    if (ch === "'") {
      const close = line.indexOf("'", i + 1);
      i = close === -1 ? line.length : close + 1;
      continue;
    }
    if (ch === '[') state.depth += 1;
    if (ch === ']') state.depth = Math.max(0, state.depth - 1);
    i += 1;
  }
}

// The MCP servers in Codex's config.toml: { servers: [{ name, start, end,
// text }] } (lines start..end-1 hold its table and its subtables), or
// { error } when they're written some way Studio doesn't change (an inline
// table, dotted keys, a header it can't read).
function parseTomlServers(text) {
  const lines = String(text ?? '').replace(/^﻿/, '').split(/\r?\n/);
  const servers = [];
  let current = null;
  let inRoot = true;
  // Inside a value that spans lines (an array, a multi-line string), a line
  // that looks like a header isn't one.
  const state = { depth: 0, multiline: null };
  for (let i = 0; i < lines.length; i += 1) {
    const header = state.depth === 0 && !state.multiline ? tomlHeader(lines[i]) : null;
    if (!header) scanTomlLine(lines[i], state);
    if (header) {
      inRoot = false;
      if (current) {
        current.end = i;
        current = null;
      }
      if (header.array) continue;
      if (!header.parts) return { error: 'unreadable-header' };
      if (header.parts[0] === 'mcp_servers') {
        if (header.parts.length === 1) return { error: 'unsupported-layout' };
        const owner = servers.find((server) => server.name === header.parts[1]);
        // A subtable ([mcp_servers.x.env]) right after its server's table belongs to it.
        if (owner && header.parts.length > 2 && owner.end === i) {
          current = owner;
          continue;
        }
        if (owner) return { error: 'unsupported-layout' };
        current = { name: header.parts[1], start: i, end: lines.length };
        servers.push(current);
      }
      continue;
    }
    // mcp_servers set with dotted keys or an inline table at the top level.
    if (inRoot && /^\s*(?:mcp_servers|"mcp_servers"|'mcp_servers')\s*[.=]/.test(lines[i])) return { error: 'unsupported-layout' };
  }
  for (const server of servers) server.text = lines.slice(server.start, server.end).join('\n');
  return { servers, lines };
}

// An MDZip server in Codex's config.toml, as findMdzipServer: from each
// server's table text, so its command and args are matched however they're
// written.
function findMdzipServerToml(servers) {
  let other = null;
  for (const server of servers) {
    const kind = mdzipKind(server.name, server.text);
    if (kind === 'standalone') return { name: server.name, standalone: true };
    if (kind && !other) other = { name: server.name, standalone: false };
  }
  return other;
}

// A TOML basic string.
const tomlString = (value) => JSON.stringify(String(value));

// A TOML key part: bare when it can be, quoted otherwise.
const tomlKey = (value) => (/^[A-Za-z0-9_-]+$/.test(value) ? value : tomlString(value));

// config.toml with Studio's server table added at the end; nothing else moves.
function tomlWithServer(text, platform) {
  const { servers } = parseTomlServers(text);
  const name = freeName(new Set(servers.map((server) => server.name)));
  const { command, args } = serverCommand(platform);
  const eol = /\r\n/.test(String(text ?? '')) ? '\r\n' : '\n';
  const block = [
    `[mcp_servers.${tomlKey(name)}]`,
    `command = ${tomlString(command)}`,
    `args = [${args.map(tomlString).join(', ')}]`,
    // Codex waits 10 s for a server to start by default; npx's first run
    // downloads the package first.
    'startup_timeout_sec = 60',
  ].join(eol);
  const body = String(text ?? '');
  if (!body.trim()) return `${block}${eol}`;
  const ending = body.endsWith('\n') ? '' : eol;
  return `${body}${ending}${eol}${block}${eol}`;
}

// config.toml without the server `name`'s table (and the blank lines before
// it); nothing else changes.
function tomlWithoutServer(text, name) {
  const parsed = parseTomlServers(text);
  const server = parsed.servers?.find((candidate) => candidate.name === name);
  if (!server) return String(text ?? '');
  const eol = /\r\n/.test(String(text ?? '')) ? '\r\n' : '\n';
  const lines = [...parsed.lines];
  let start = server.start;
  while (start > 0 && !lines[start - 1].trim()) start -= 1;
  let end = server.end;
  // Its own trailing blank lines go when it was last.
  if (end === lines.length) {
    lines.splice(start, end - start);
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    return lines.length ? `${lines.join(eol)}${eol}` : '';
  }
  // Keep one blank line between what was before and after it.
  lines.splice(start, end - start, ...(start > 0 ? [''] : []));
  return lines.join(eol);
}

// ---- Node.js ---------------------------------------------------------------

// Whether `node --version` answers with Node.js 20 or later:
// { ok, version } (version null when it isn't there).
async function nodeStatus(run) {
  try {
    const result = await run('node', ['--version']);
    if (result.code !== 0) return { ok: false, version: null };
    const match = /v?(\d+)\.(\d+)\.(\d+)/.exec(String(result.stdout ?? ''));
    if (!match) return { ok: false, version: null };
    return { ok: Number(match[1]) >= NODE_MIN_VERSION, version: `${match[1]}.${match[2]}.${match[3]}` };
  } catch {
    return { ok: false, version: null };
  }
}

// ---- Cards -----------------------------------------------------------------

// The MDZip server in a settings file's text, for a 'json' or 'toml' app:
// { server } (null when there's none), or { error } when Studio can't read it.
function serverInText(kind, text) {
  if (kind === 'toml') {
    const parsed = parseTomlServers(text);
    return parsed.error ? { error: parsed.error } : { server: findMdzipServerToml(parsed.servers) };
  }
  const { config, error } = parseConfig(text);
  return error ? { error } : { server: findMdzipServer(config) };
}

// One app's card state. `readFile(path)` resolves to its text, or null when
// there's no file. With `run`, Claude Code's own `claude --version` says
// whether it's installed.
//   state: 'not-found' | 'unsupported' (no such app here) | 'connected' |
//          'not-connected' | 'unreadable' (its config isn't one Studio can change)
//   server: { name, standalone } when connected; file: the config file.
async function aiToolStatus(id, { platform, env, home, exists, listDir, readFile, run }) {
  const tool = AI_TOOLS.find((candidate) => candidate.id === id);
  if (!tool) throw new Error(`No AI tool called ${id}`);
  let installed;
  let file;
  if (id === 'claude-desktop') {
    ({ installed, file } = claudeDesktopConfig({ platform, env, home, exists, listDir }));
    if (!file) return { state: 'unsupported' };
  } else if (id === 'cursor') {
    ({ installed, file } = cursorConfig({ platform, home, exists }));
  } else if (id === 'codex') {
    ({ installed, file } = codexConfig({ platform, env, home, exists }));
  } else if (id === 'copilot') {
    ({ installed, file } = copilotConfig({ platform, env, home, exists }));
  } else {
    file = claudeCodeConfigFile({ platform, env, home });
    try {
      installed = (await run('claude', ['--version'])).code === 0;
    } catch {
      installed = false;
    }
  }
  if (!installed) return { state: 'not-found', file };
  let text;
  try {
    text = await readFile(file);
  } catch {
    return { state: 'unreadable', file };
  }
  // Claude Code's file is JSON too; Studio only reads it.
  const { server, error } = serverInText(tool.kind === 'toml' ? 'toml' : 'json', text);
  if (error) return { state: 'unreadable', file };
  return server ? { state: 'connected', server, file } : { state: 'not-connected', file };
}

// Adds or removes Studio's entry in a 'json' or 'toml' app's settings file
// (`toolId`'s). Changes only its MCP servers; a file Studio can't read
// safely is left as it was (error). Before writing, the old file is kept
// beside it as <file>.bak. `fs`: { readFile(path) -> text|null,
// writeFile(path, text), copyFile(from, to), mkdir(path) }, all async.
// Resolves to { changed }.
async function setToolConnected(file, connect, { platform, fs, toolId }) {
  const tool = AI_TOOLS.find((candidate) => candidate.id === toolId);
  const kind = tool?.kind === 'toml' ? 'toml' : 'json';
  const text = await fs.readFile(file);
  const { server, error } = serverInText(kind, text);
  if (error) throw new Error(`Studio couldn't read ${file} safely, so it left it as it was.`);
  if (connect ? server : !server) return { changed: false };
  if (!connect && !server.standalone) throw new Error(`"${server.name}" wasn't added by MDZip Studio. Remove it in the app's own settings.`);
  let next;
  if (kind === 'toml') {
    next = connect ? tomlWithServer(text, platform) : tomlWithoutServer(text, server.name);
  } else {
    const { config } = parseConfig(text);
    const changed = connect ? withServer(config, platform, toolId) : withoutServer(config, server.name);
    next = `${JSON.stringify(changed, null, jsonIndent(text))}\n`;
  }
  const folder = (platform === 'win32' ? path.win32 : path.posix).dirname(file);
  await fs.mkdir(folder);
  if (text !== null && text !== undefined) await fs.copyFile(file, `${file}.bak`);
  await fs.writeFile(file, next);
  return { changed: true };
}

// Claude Code's own commands, run in a terminal window: user scope, so every
// project has it.
function claudeCodeCommand(connect, platform, name = MCP_ENTRY_NAME) {
  if (!connect) return `claude mcp remove --scope user ${quoteArg(name, platform)}`;
  const { command, args } = serverCommand(platform);
  return `claude mcp add --scope user ${quoteArg(name, platform)} -- ${[command, ...args].join(' ')}`;
}

function quoteArg(value, platform) {
  if (/^[\w@./-]+$/.test(value)) return value;
  return platform === 'win32' ? `"${value}"` : `'${value}'`;
}

module.exports = {
  AI_TOOLS,
  MCP_ENTRY_NAME,
  MCP_PACKAGE,
  NODE_MIN_VERSION,
  NODE_URL,
  aiToolStatus,
  claudeCodeCommand,
  claudeCodeConfigFile,
  claudeDesktopConfig,
  codexConfig,
  copilotConfig,
  cursorConfig,
  findMdzipServer,
  jsonIndent,
  nodeStatus,
  parseConfig,
  parseTomlServers,
  serverCommand,
  serverEntry,
  setToolConnected,
  tomlWithServer,
  tomlWithoutServer,
  withServer,
  withoutServer,
};
