/** Tests for live updates, clocks that expire, and WebSocket protocol handling. */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import net from 'node:net';
import { after, before, test } from 'node:test';
import { acceptKey } from '../server/websocket.js';
import { connect, newKey, startServer } from './server-helpers.js';

let server;
before(async () => {
  server = await startServer({ timeControls: [{ name: 'Blink', initial: 0.3, increment: 0 }] });
});
after(() => server.app.close());

test('handshake key matches the RFC 6455 example', () => {
  assert.equal(acceptKey('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
});

test('players and spectators receive moves as they are made', async () => {
  const white = newKey();
  const black = newKey();
  const created = await server.call('POST', 'games', { key: white, body: { variant: 'standard', seat: 'white' } });
  const { id } = created.body;
  const player = await connect(server.base, white);
  const spectator = await connect(server.base, newKey());
  const stranger = await connect(server.base, newKey());
  spectator.send({ type: 'watch', game: id });
  await server.call('POST', `games/${id}/join`, { key: black });
  assert.equal((await player.next((m) => m.event?.type === 'joined')).game.status, 'active');
  await spectator.next((m) => m.event?.type === 'joined');

  await server.call('POST', `games/${id}/actions`, { key: white, body: { type: 'move', ply: 0, move: 'Ac2-Ac3' } });
  const update = await spectator.next((m) => m.event?.type === 'moved');
  assert.equal(update.event.notation, 'Ac2-Ac3');
  assert.equal(update.game.moves.length, 1);
  await assert.rejects(stranger.next((m) => m.type === 'game'));
  for (const { socket } of [player, spectator, stranger]) socket.close();
});

test('a player who runs out of time loses without anyone acting', async () => {
  const key = newKey();
  const { body } = await server.call('POST', 'games', {
    key,
    body: { variant: 'standard', seat: 'both', timeControl: 'Blink' },
  });
  const live = await connect(server.base, key);
  for (const [ply, move] of ['Ac2-Ac3', 'Ec4-Ec3'].entries()) {
    await server.call('POST', `games/${body.id}/actions`, { key, body: { type: 'move', ply, move } });
  }
  const end = await live.next((m) => m.event?.type === 'finished');
  assert.deepEqual([end.game.result, end.game.reason], ['0-1', 'timeout']);
  live.socket.close();
});

async function rawSocket() {
  const { hostname, port } = new URL(server.base);
  const socket = net.connect(Number(port), hostname);
  socket.write(
    `GET /api/live HTTP/1.1\r\nHost: ${hostname}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
      'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n',
  );
  await once(socket, 'data');
  return socket;
}

const masked = (first, text) => {
  const body = Buffer.from(text);
  const mask = Buffer.from([1, 2, 3, 4]);
  return Buffer.concat([Buffer.from([first, 0x80 | body.length]), mask, body.map((byte, i) => byte ^ mask[i % 4])]);
};

test('fragmented messages split across packets are reassembled', async () => {
  const socket = await rawSocket();
  const frames = Buffer.concat([masked(0x01, '{"type":"he'), masked(0x89, 'hi'), masked(0x80, 'llo"}')]);
  socket.write(frames.subarray(0, 9));
  await new Promise((resolve) => setTimeout(resolve, 20));
  socket.write(frames.subarray(9));
  let received = Buffer.alloc(0);
  while (!received.includes('ready')) received = Buffer.concat([received, (await once(socket, 'data'))[0]]);
  assert.deepEqual([...received.subarray(0, 4)], [0x8a, 2, 0x68, 0x69]);
  socket.destroy();
});

test('unmasked and oversized frames close the connection', async () => {
  for (const [frame, code] of [
    [Buffer.from([0x81, 0x01, 0x61]), 1002],
    [Buffer.from([0x81, 0xfe, 0xff, 0xff, 1, 2, 3, 4]), 1009],
  ]) {
    const socket = await rawSocket();
    socket.write(frame);
    const [data] = await once(socket, 'data');
    assert.equal(data[0], 0x88);
    assert.equal(data.readUInt16BE(2), code);
    socket.destroy();
  }
});
