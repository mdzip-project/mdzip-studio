import { spawnSync } from 'node:child_process';
import { Writable } from 'node:stream';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ignoreClosedOutput } from './closed-output.js';

const closed = () => new Writable({
  write(_chunk, _encoding, done) { done(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })); },
});

describe('ignoreClosedOutput', () => {
  it('carries on when the output has gone away', async () => {
    const stream = closed();
    ignoreClosedOutput([stream, undefined]);
    stream.write('a message');
    await new Promise((resolve) => setImmediate(resolve));
    expect(stream.destroyed).toBe(true);
  });

  it("covers this process's own output", () => {
    const lib = JSON.stringify(path.join(import.meta.dirname, 'closed-output.js'));
    const script = `require(${lib}).ignoreClosedOutput(); process.exit(process.stdout.listenerCount('error') && process.stderr.listenerCount('error') ? 0 : 1)`;
    expect(spawnSync(process.execPath, ['-e', script]).status).toBe(0);
  });
});
