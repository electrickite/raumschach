/**
 * Static file serving for the client and shared directories, with ETag
 * revalidation and in-memory gzip.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { PROJECT_ROOT } from './config.js';

const compress = promisify(gzip);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.mesh': 'application/octet-stream',
};
const PRECOMPRESSED = new Set(['.png']);

const CLIENT = path.join(PROJECT_ROOT, 'client');
const SHARED = path.join(PROJECT_ROOT, 'shared');

const cache = new Map();

/** Maps a URL path (already relative to the base path) to a file, or null. */
function resolveFile(urlPath) {
  let relative;
  try {
    relative = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (relative.includes('\0') || relative.split(/[\\/]/).some((part) => part.startsWith('.'))) return null;
  const [root, rest] = relative.startsWith('shared/')
    ? [SHARED, relative.slice('shared/'.length)]
    : [CLIENT, relative || 'index.html'];
  const file = path.resolve(root, rest);
  return file.startsWith(root + path.sep) && Object.hasOwn(TYPES, path.extname(file)) ? file : null;
}

async function readCached(file) {
  const { mtimeMs, size } = await fs.stat(file);
  const stamp = `${mtimeMs}-${size}`;
  const cached = cache.get(file);
  if (cached?.stamp === stamp) return cached;
  const body = await fs.readFile(file);
  const entry = {
    stamp,
    body,
    zipped: PRECOMPRESSED.has(path.extname(file)) ? null : await compress(body),
    etag: `W/"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`,
  };
  cache.set(file, entry);
  return entry;
}

/** Sends the file and returns true, or returns false when there is no such file. */
export async function serveStatic(request, response, urlPath) {
  const file = resolveFile(urlPath);
  if (!file) return false;
  let entry;
  try {
    entry = await readCached(file);
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) return false;
    throw error;
  }

  response.setHeader('ETag', entry.etag);
  response.setHeader('Cache-Control', 'no-cache');
  response.setHeader('Vary', 'Accept-Encoding');
  if (request.headers['if-none-match'] === entry.etag) {
    response.writeHead(304).end();
    return true;
  }
  const useGzip = entry.zipped && /\bgzip\b/.test(request.headers['accept-encoding'] ?? '');
  const body = useGzip ? entry.zipped : entry.body;
  if (useGzip) response.setHeader('Content-Encoding', 'gzip');
  response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Content-Length': body.length });
  response.end(request.method === 'HEAD' ? undefined : body);
  return true;
}
