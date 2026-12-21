const dns = require('dns');
const https = require('https');
const net = require('net');

// Downloads one image from the web for File > Download Web Images… (studio#45),
// only after the user says yes. The rules (spec §9.2, plus not letting a
// document reach the user's own network):
// - https: only, checked again after each redirect;
// - no address on this computer or the local network, checked when the
//   connection is made (so a public name that resolves to one is refused too);
// - no cookies, credentials or referrer: plain Node https, not the browser;
// - a time limit and a size limit, and it can be canceled.
// Electron-free so it's unit-testable; main.js wires it to IPC.

const DEFAULTS = Object.freeze({
  timeoutMs: 20_000,
  maxBytes: 20 * 1024 * 1024,
  maxRedirects: 5,
  // A 429 (too many requests) is retried once, after Retry-After seconds
  // (at most this long) or a short pause.
  maxRetryWaitMs: 5_000,
  defaultRetryWaitMs: 1_500,
});

function retryWaitMs(retryAfter, { maxRetryWaitMs, defaultRetryWaitMs }) {
  const seconds = Number(retryAfter);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, maxRetryWaitMs);
  const date = Date.parse(retryAfter ?? '');
  if (Number.isFinite(date)) return Math.min(Math.max(0, date - Date.now()), maxRetryWaitMs);
  return defaultRetryWaitMs;
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new FetchFailure('canceled'));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new FetchFailure('canceled')); }, { once: true });
  });
}

const blocked = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64],
  ['2001:db8::', 32], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
]) blocked.addSubnet(address, prefix, 'ipv6');

/** Whether an IP address is on this computer, the local network, or otherwise not a public address. */
function isBlockedAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return blocked.check(address, 'ipv4');
  if (family !== 6) return true;
  const lower = address.toLowerCase();
  // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible forms: judge the IPv4 part.
  const mapped = /^(?:::ffff:|::)(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped) return isBlockedAddress(mapped[1]);
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
  if (mappedHex) {
    const high = parseInt(mappedHex[1], 16);
    const low = parseInt(mappedHex[2], 16);
    return isBlockedAddress(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
  }
  return blocked.check(address, 'ipv6');
}

class FetchFailure extends Error {
  constructor(reason, status) {
    super(reason);
    this.reason = reason;
    this.status = status;
  }
}

// A dns.lookup replacement for https.request: resolves, then refuses the
// connection if any address is a local one. Checking here, at connect time,
// means the address checked is the one connected to.
function guardedLookup(lookup) {
  return (hostname, options, callback) => {
    lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error);
      const list = Array.isArray(addresses) ? addresses : [{ address: addresses, family: options?.family || 4 }];
      if (!list.length) return callback(new FetchFailure('network'));
      if (list.some((entry) => isBlockedAddress(entry.address))) return callback(new FetchFailure('local-address'));
      if (options?.all) return callback(null, list);
      return callback(null, list[0].address, list[0].family);
    });
  };
}

function statusReason(status) {
  if (status === 404 || status === 410) return 'not-found';
  if (status >= 500) return 'server-error';
  return 'refused';
}

function checkUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new FetchFailure('network');
  }
  if (url.protocol !== 'https:') throw new FetchFailure('not-https');
  if (url.username || url.password) throw new FetchFailure('refused');
  // A literal address is checked here too (lookup isn't called for one).
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && isBlockedAddress(host)) throw new FetchFailure('local-address');
  if (/^localhost$|\.localhost$|\.local$/i.test(host)) throw new FetchFailure('local-address');
  return url;
}

function requestOnce(url, { request, lookup, maxBytes, signal, userAgent }) {
  return new Promise((resolve, reject) => {
    const req = request(url, {
      method: 'GET',
      lookup: guardedLookup(lookup),
      headers: {
        'User-Agent': userAgent,
        Accept: 'image/avif,image/webp,image/png,image/svg+xml,image/*;q=0.8',
        'Accept-Encoding': 'identity',
      },
      agent: false,
    }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        resolve({ redirect: new URL(res.headers.location, url).toString() });
        return;
      }
      if (status < 200 || status >= 300) {
        res.resume();
        const failure = new FetchFailure(statusReason(status), status);
        failure.retryAfter = res.headers['retry-after'];
        reject(failure);
        return;
      }
      const length = Number(res.headers['content-length']);
      if (Number.isFinite(length) && length > maxBytes) {
        res.destroy();
        reject(new FetchFailure('too-large'));
        return;
      }
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > maxBytes) {
          res.destroy();
          reject(new FetchFailure('too-large'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => resolve({ bytes: new Uint8Array(Buffer.concat(chunks)) }));
      res.on('error', () => reject(new FetchFailure('network')));
    });
    const onAbort = () => req.destroy(new FetchFailure('canceled'));
    signal?.addEventListener('abort', onAbort, { once: true });
    req.on('error', (error) => reject(error instanceof FetchFailure ? error : error?.reason ? error : new FetchFailure('network')));
    req.on('close', () => signal?.removeEventListener('abort', onAbort));
    req.end();
  });
}

/**
 * Fetches one image. Resolves `{ ok: true, bytes }` or `{ ok: false, reason, status? }`
 * (reasons as in @mdzip/editor's MdzipWebImageFailureReason); never throws.
 * `request` and `lookup` are injectable for tests.
 */
async function fetchWebImage(rawUrl, options = {}) {
  const {
    timeoutMs = DEFAULTS.timeoutMs,
    maxBytes = DEFAULTS.maxBytes,
    maxRedirects = DEFAULTS.maxRedirects,
    request = https.request,
    lookup = dns.lookup,
    signal,
    userAgent = 'MDZip-Studio',
    maxRetryWaitMs = DEFAULTS.maxRetryWaitMs,
    defaultRetryWaitMs = DEFAULTS.defaultRetryWaitMs,
  } = options;
  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  signal?.addEventListener('abort', onOuterAbort, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  try {
    let url = checkUrl(rawUrl);
    let retried = false;
    for (let hop = 0; ; hop++) {
      let result;
      try {
        result = await requestOnce(url, { request, lookup, maxBytes, signal: controller.signal, userAgent });
      } catch (error) {
        if (error?.status !== 429 || retried) throw error;
        retried = true;
        await wait(retryWaitMs(error.retryAfter, { maxRetryWaitMs, defaultRetryWaitMs }), controller.signal);
        hop -= 1;
        continue;
      }
      if (result.bytes) return { ok: true, bytes: result.bytes };
      if (hop >= maxRedirects) throw new FetchFailure('refused');
      url = checkUrl(result.redirect);
    }
  } catch (error) {
    if (timedOut) return { ok: false, reason: 'timeout' };
    const reason = error instanceof FetchFailure ? error.reason : 'network';
    return { ok: false, reason, ...(error?.status ? { status: error.status } : {}) };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onOuterAbort);
  }
}

module.exports = { DEFAULTS, fetchWebImage, isBlockedAddress };
