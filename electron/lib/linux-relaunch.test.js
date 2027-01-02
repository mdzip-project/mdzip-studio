import { spawn, spawnSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { lacksNewPrivileges, startAfterExit } from './linux-relaunch.js';

describe('startAfterExit', () => {
  it('starts Studio with its arguments as they were, detached from this copy', () => {
    const unref = vi.fn();
    const run = vi.fn(() => ({ unref }));
    startAfterExit({ spawn: run, pid: 42, execPath: '/opt/MDZip Studio/mdzip-studio', args: ['/home/me/My $notes.mdz'] });
    const [command, args, options] = run.mock.calls[0];
    expect(command).toBe('/bin/sh');
    expect(args.slice(2)).toEqual(['sh', '42', '/opt/MDZip Studio/mdzip-studio', '/home/me/My $notes.mdz']);
    expect(options).toEqual({ detached: true, stdio: 'ignore' });
    expect(unref).toHaveBeenCalled();
  });

  it.skipIf(process.platform === 'win32')('waits for the old copy to end', () => {
    const old = spawn('sleep', ['0.5']);
    let asked;
    startAfterExit({ spawn: (...call) => { asked = call; return { unref() {} }; }, pid: old.pid, execPath: '/bin/echo', args: ['a  b', '$HOME'] });
    return new Promise((resolve) => { old.on('exit', resolve); }).then(() => {
      expect(spawnSync(asked[0], asked[1], { encoding: 'utf8', timeout: 5000 }).stdout).toBe('a  b $HOME\n');
    });
  });
});

describe('lacksNewPrivileges', () => {
  it('reads it from the process status', () => {
    expect(lacksNewPrivileges(() => 'Name:\tmdzip-studio\nNoNewPrivs:\t1\nSeccomp:\t0\n')).toBe(true);
    expect(lacksNewPrivileges(() => 'Name:\tmdzip-studio\nNoNewPrivs:\t0\nSeccomp:\t0\n')).toBe(false);
    expect(lacksNewPrivileges(() => { throw new Error('ENOENT'); })).toBe(false);
  });
});
