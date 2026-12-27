/**
 * Checks push message encryption against the worked example in RFC 8291, appendix A,
 * and that a delivered request can be verified and read by its receiver.
 */
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { test } from 'node:test';
import { encryptPayload, PushService } from '../server/push.js';

test('encryption matches the RFC 8291 example', () => {
  const subscription = {
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  };
  const fixed = {
    privateKey: Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url'),
    salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'),
  };
  const message = encryptPayload(subscription, 'When I grow up, I want to be a watermelon', fixed);
  assert.equal(
    message.toString('base64url'),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK' +
      '6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
  );
});

test('a notification is signed, readable by the browser, and expired subscriptions are removed', async (t) => {
  const receiver = createECDH('prime256v1');
  receiver.generateKeys();
  const auth = randomBytes(16);
  const endpoint = 'https://fcm.googleapis.com/fcm/send/abc';
  const settings = new Map();
  const removed = [];
  const storage = {
    getSetting: async (name) => settings.get(name) ?? null,
    setSetting: async (name, value) => settings.set(name, value),
    listSubscriptions: async () => [
      { endpoint, p256dh: receiver.getPublicKey().toString('base64url'), auth: auth.toString('base64url') },
    ],
    deleteSubscription: async (address) => removed.push(address),
  };
  const push = new PushService({ storage, config: { enabled: true, contact: 'mailto:a@example.com', allowedHosts: [] } });
  await push.start();
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options });
    return new Response('', { status: 410 });
  });
  await push.notify('player', { body: 'Your move' });

  const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(requests[0].options.headers.Authorization);
  assert.equal(key, push.publicKey);
  const point = Buffer.from(key, 'base64url');
  const publicKey = createPublicKey({
    format: 'jwk',
    key: {
      kty: 'EC', crv: 'P-256',
      x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url'),
    },
  });
  const [head, claims, signature] = token.split('.');
  assert.ok(verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).aud, 'https://fcm.googleapis.com');

  const { body } = requests[0].options;
  const salt = body.subarray(0, 16);
  const sender = body.subarray(21, 86);
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), receiver.getPublicKey(), sender]);
  const secret = Buffer.from(hkdfSync('sha256', receiver.computeSecret(sender), auth, info, 32));
  const decipher = createDecipheriv(
    'aes-128-gcm',
    Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: aes128gcm\0', 16)),
    Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: nonce\0', 12)),
  );
  decipher.setAuthTag(body.subarray(-16));
  const plain = Buffer.concat([decipher.update(body.subarray(86, -16)), decipher.final()]);
  assert.equal(plain.at(-1), 2);
  assert.deepEqual(JSON.parse(plain.subarray(0, -1)), { body: 'Your move' });
  assert.deepEqual(removed, [endpoint]);
});
