/** Tests how configuration files are merged over the defaults, and the HTTPS settings. */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import tls from 'node:tls';
import { PROJECT_ROOT, loadConfig } from '../server/config.js';
import { createServer } from '../server/https.js';
import { createCertificate } from './certificate.js';
import { startServer } from './server-helpers.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'raumschach-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));

/** Writes files into a new config directory and loads the server.json in it. */
function configure(files) {
  const directory = fs.mkdtempSync(path.join(root, 'config-'));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(directory, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  }
  return { directory, config: loadConfig(path.join(directory, 'server.json')) };
}

test('the defaults apply without any other files', () => {
  const { config } = configure({});
  assert.equal(config.port, 8080);
  assert.equal(config.storage.file, path.join(PROJECT_ROOT, 'data', 'raumschach.sqlite'));
  assert.deepEqual([...config.variants.keys()], ['standard']);
  assert.ok(config.timeControls.some(({ initial, increment }) => initial && !increment));
});

test('settings are merged over the defaults, with paths relative to their own file', () => {
  const { directory, config } = configure({
    'server.json': { port: 9000, storage: { file: 'games.sqlite' }, push: { contact: 'mailto:me@example.com' }, timeControls: null },
  });
  assert.equal(config.port, 9000);
  assert.equal(config.storage.file, path.join(directory, 'games.sqlite'));
  assert.equal(config.storage.driver, 'sqlite');
  assert.equal(config.push.contact, 'mailto:me@example.com');
  assert.ok(config.push.allowedHosts.length > 0);
  assert.deepEqual(config.timeControls, []);
});

test('variants can be added, changed and turned off', () => {
  const standard = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'config/default/variants/standard.json'), 'utf8'));
  const added = configure({ 'variants/mine.json': { ...standard, id: 'mine', name: 'Mine' } });
  assert.deepEqual([...added.config.variants.keys()], ['standard', 'mine']);

  const changed = configure({ 'variants/standard.json': { rules: { repetitionClaim: 5 } } });
  const { definition, hash } = changed.config.variants.get('standard');
  assert.equal(definition.rules.repetitionClaim, 5);
  assert.deepEqual(definition.rules.deadMaterial, standard.rules.deadMaterial);
  assert.notEqual(hash, configure({}).config.variants.get('standard').hash);

  const replaced = configure({
    'server.json': { defaultVariant: 'mine' },
    'variants/mine.json': { ...standard, id: 'mine', name: 'Mine' },
    'variants/standard.json': { enabled: false },
  });
  assert.deepEqual([...replaced.config.variants.keys()], ['mine']);
  assert.throws(() => configure({ 'variants/standard.json': { enabled: false } }), /No variants are enabled/);
});

test('the server uses HTTPS when the section is filled in', async () => {
  const { key, cert } = createCertificate('secret');
  const { config } = configure({
    'server.json': { https: { key: 'tls/key.pem', cert: 'tls/cert.pem', passphrase: 'secret' } },
    'tls/key.pem': key,
    'tls/cert.pem': cert,
  });
  const { app } = await startServer({ https: config.https });
  const { port } = app.server.address();
  const [response] = await once(https.get({ port, host: '127.0.0.1', servername: 'localhost', ca: cert, path: '/api/config' }), 'response');
  assert.equal(response.statusCode, 200);
  response.resume();

  const socket = tls.connect({ port, host: '127.0.0.1', servername: 'localhost', ca: cert });
  socket.write(
    'GET /api/live HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n',
  );
  const [reply] = await once(socket, 'data');
  assert.match(reply.toString('latin1'), /^HTTP\/1\.1 101 /);
  socket.destroy();
  await app.close();
});

test('mistakes in the HTTPS settings are explained', () => {
  const { directory } = configure({ 'key.pem': 'nonsense' });
  const file = path.join(directory, 'key.pem');
  assert.throws(() => createServer({ key: file }), /both key and cert/);
  assert.throws(() => createServer({ key: file, cert: 'missing.pem' }), /Cannot read https\.cert/);
  assert.throws(() => createServer({ key: file, cert: file }), /cannot be used/);
  assert.throws(() => createServer({ certificate: file }), /Unknown https settings: certificate/);
});
