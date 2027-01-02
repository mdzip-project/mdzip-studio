// Reopening Studio after a .deb or .rpm update. Electron's app.relaunch()
// starts the new copy with "no new privileges" set, which everything that copy
// starts inherits: pkexec and sudo then refuse to run, so the next update
// couldn't ask for a password. A copy started by Node has the usual rights.
const { readFileSync } = require('fs');

// Waits for `pid` to end (one Studio at a time), then becomes the new copy.
const WAIT_THEN_START = 'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; shift; exec "$@"';

function startAfterExit({ spawn, pid, execPath, args = [] }) {
  const child = spawn('/bin/sh', ['-c', WAIT_THEN_START, 'sh', String(pid), execPath, ...args], { detached: true, stdio: 'ignore' });
  child.on?.('error', () => {});
  child.unref();
}

// Whether this copy can't ask for a password: app.relaunch() in an earlier
// version started it. It can once it's been closed and opened again.
function lacksNewPrivileges(read = () => readFileSync('/proc/self/status', 'utf8')) {
  try {
    return /^NoNewPrivs:\s*1\s*$/m.test(read());
  } catch {
    return false;
  }
}

module.exports = { lacksNewPrivileges, startAfterExit };
