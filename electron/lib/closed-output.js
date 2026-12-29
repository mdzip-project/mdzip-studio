// Studio started from a terminal writes its messages there. Once that's gone (a
// closed window or remote connection, a finished `| head`), the next message
// fails, and Electron shows an uncaught error for it. There's nowhere left to
// say so, and nothing's wrong with Studio, so it carries on.
function ignoreClosedOutput(streams = [process.stdout, process.stderr]) {
  for (const stream of streams) stream?.on('error', () => {});
}

module.exports = { ignoreClosedOutput };
