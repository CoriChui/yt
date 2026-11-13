// The server parts the local sound pages share (the studio, the house picker): a 127.0.0.1 server under a random token path
// that stops after some idle minutes, plus the small answer and path helpers.
import crypto from 'node:crypto';
import http from 'node:http';

export const SOUND_TYPES = { '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.m4a': 'audio/mp4' };

export const send = (res, code, type, body) => {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(body);
};
export const json = (res, code, data) => send(res, code, 'application/json', JSON.stringify(data));
export const notFound = (res) => send(res, 404, 'text/plain', 'not found');

/** The request path as decoded segments after the token, or null for a bad path (a segment holding "/", "\" or a dot segment). */
export function segmentsOf(reqUrl, token) {
  const raw = String(reqUrl).split('?')[0].split('/');
  if (raw[0] !== '' || raw[1] !== token) return null;
  const segs = [];
  for (const s of raw.slice(2)) {
    let d;
    try {
      d = decodeURIComponent(s);
    } catch {
      return null;
    }
    if (d.includes('/') || d.includes('\\') || d === '.' || d === '..' || d.includes('\0')) return null;
    segs.push(d);
  }
  return segs;
}

export function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (c) => {
      body += c;
      if (body.length > limit) {
        reject(new Error('too big'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('the body must be JSON'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * Starts the token server. handle(req, res, segs, query) gets the decoded segments after the token and the query; it answers
 * the routes of the page. The token path without its slash is redirected to /<token>/ here, anything without the token is a 404,
 * and a handler that throws (before or after it returns its promise) answers 413 for "too big", 500 for the server's own fault
 * (a TypeError, a RangeError, a ReferenceError, or a system error with a code such as ENOENT) and 400 for any other refusal.
 * The server keeps running either way. The server stops after idleMinutes with no request.
 * Resolves { url, port, token, close, closed }; closed resolves when the server stops (idle or close).
 */
/** The answer code for an error a handler threw: see startTokenServer. */
const statusOf = (e) => {
  if (e?.message === 'too big') return 413;
  if (e instanceof TypeError || e instanceof RangeError || e instanceof ReferenceError || typeof e?.code === 'string') return 500;
  return 400;
};

export async function startTokenServer({ port = 0, idleMinutes, handle }) {
  const token = crypto.randomBytes(16).toString('hex');
  let idle;
  let stopped;
  const closed = new Promise((r) => {
    stopped = r;
  });

  const server = http.createServer((req, res) => {
    touch();
    const segs = segmentsOf(req.url, token);
    if (!segs) return notFound(res);
    if (segs.length === 0 && req.method === 'GET') {
      // the page's links are relative to the token folder
      res.writeHead(302, { location: `/${token}/`, 'cache-control': 'no-store' });
      return res.end();
    }
    const query = new URL(req.url, 'http://127.0.0.1').searchParams;
    // a handler that throws before it returns its promise is caught here too, so one bad request never stops the server
    Promise.resolve()
      .then(() => handle(req, res, segs, query))
      .catch((e) => {
        if (!res.headersSent) json(res, statusOf(e), { error: String(e?.message ?? e) });
      });
  });
  const stop = () => {
    clearTimeout(idle);
    server.close();
    server.closeIdleConnections?.();
  };
  function touch() {
    clearTimeout(idle);
    idle = setTimeout(stop, idleMinutes * 60000).unref();
  }
  server.on('close', () => stopped());
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  touch();
  const bound = server.address().port;
  return {
    url: `http://127.0.0.1:${bound}/${token}/`,
    port: bound,
    token,
    closed,
    close: () =>
      new Promise((r) => {
        clearTimeout(idle);
        if (!server.listening) return r();
        server.close(() => r());
        server.closeAllConnections?.();
      }),
  };
}
