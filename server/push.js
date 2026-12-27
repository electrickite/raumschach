/**
 * Web Push delivery using only node:crypto.
 *
 * Implements message encryption (RFC 8291, aes128gcm) and server identification
 * (VAPID, RFC 8292). The VAPID key pair is created on first use and kept in storage.
 */
import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  sign,
} from 'node:crypto';
import { HttpError } from './errors.js';

const VAPID_SETTING = 'vapid-key';
const TOKEN_LIFETIME = 12 * 60 * 60;
const MESSAGE_LIFETIME = 24 * 60 * 60;
const SEND_TIMEOUT = 10_000;

const decode = (text) => Buffer.from(text, 'base64url');

/** Encrypts `text` for a subscription. `fixed` supplies the salt and key in tests. */
export function encryptPayload({ p256dh, auth }, text, fixed = {}) {
  const receiverPublic = decode(p256dh);
  const ecdh = createECDH('prime256v1');
  if (fixed.privateKey) ecdh.setPrivateKey(fixed.privateKey);
  else ecdh.generateKeys();
  const senderPublic = ecdh.getPublicKey();
  const salt = fixed.salt ?? randomBytes(16);

  const info = Buffer.concat([Buffer.from('WebPush: info\0'), receiverPublic, senderPublic]);
  const secret = Buffer.from(hkdfSync('sha256', ecdh.computeSecret(receiverPublic), decode(auth), info, 32));
  const key = Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: aes128gcm\0', 16));
  const nonce = Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: nonce\0', 12));

  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  const body = Buffer.concat([cipher.update(text), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()]);
  const recordSize = Buffer.alloc(4);
  recordSize.writeUInt32BE(4096);
  return Buffer.concat([salt, recordSize, Buffer.from([senderPublic.length]), senderPublic, body]);
}

function hostMatches(host, pattern) {
  return pattern.startsWith('*.') ? host.endsWith(pattern.slice(1)) : host === pattern;
}

export class PushService {
  #storage;
  #config;
  #jwk;

  constructor({ storage, config }) {
    this.#storage = storage;
    this.#config = config;
  }

  async start() {
    if (!this.#config.enabled) return;
    const saved = await this.#storage.getSetting(VAPID_SETTING);
    if (saved) {
      this.#jwk = JSON.parse(saved);
      return;
    }
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.#jwk = privateKey.export({ format: 'jwk' });
    await this.#storage.setSetting(VAPID_SETTING, JSON.stringify(this.#jwk));
  }

  /** The application server key browsers need to subscribe, or null when push is off. */
  get publicKey() {
    if (!this.#jwk) return null;
    return Buffer.concat([Buffer.from([4]), decode(this.#jwk.x), decode(this.#jwk.y)]).toString('base64url');
  }

  async subscribe(playerId, subscription) {
    if (!this.#jwk) throw new HttpError(404, 'Notifications are turned off on this server.');
    const { endpoint, keys } = subscription ?? {};
    // The server will send requests to this address, so only known push services are accepted.
    const url = URL.canParse(endpoint) ? new URL(endpoint) : null;
    const allowed =
      url?.protocol === 'https:' &&
      url.port === '' &&
      this.#config.allowedHosts.some((pattern) => hostMatches(url.hostname, pattern));
    if (!allowed) throw new HttpError(400, 'This browser uses a push service that the server does not allow.');
    const validKeys =
      typeof keys?.p256dh === 'string' && decode(keys.p256dh).length === 65 &&
      typeof keys?.auth === 'string' && decode(keys.auth).length === 16;
    if (!validKeys) throw new HttpError(400, 'Invalid push subscription.');
    await this.#storage.saveSubscription(playerId, { endpoint, p256dh: keys.p256dh, auth: keys.auth }, Date.now());
  }

  async unsubscribe(endpoint) {
    if (typeof endpoint === 'string') await this.#storage.deleteSubscription(endpoint);
  }

  async notify(playerId, message) {
    if (!this.#jwk) return;
    const subscriptions = await this.#storage.listSubscriptions(playerId);
    await Promise.allSettled(subscriptions.map((subscription) => this.#send(subscription, message)));
  }

  async #send(subscription, message) {
    try {
      const response = await fetch(subscription.endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(SEND_TIMEOUT),
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Encoding': 'aes128gcm',
          TTL: String(MESSAGE_LIFETIME),
          Urgency: 'normal',
          Authorization: this.#authorization(new URL(subscription.endpoint).origin),
        },
        body: encryptPayload(subscription, JSON.stringify(message)),
      });
      if (response.status === 404 || response.status === 410) {
        await this.#storage.deleteSubscription(subscription.endpoint);
      } else if (!response.ok) {
        console.error(`Push service replied ${response.status}: ${(await response.text()).slice(0, 200)}`);
      }
    } catch (error) {
      console.error('Push delivery failed:', error.message);
    }
  }

  #authorization(audience) {
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const expires = Math.floor(Date.now() / 1000) + TOKEN_LIFETIME;
    const unsigned = [
      encode({ typ: 'JWT', alg: 'ES256' }),
      encode({ aud: audience, exp: expires, sub: this.#config.contact }),
    ].join('.');
    const key = createPrivateKey({ key: this.#jwk, format: 'jwk' });
    const signature = sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' });
    return `vapid t=${unsigned}.${signature.toString('base64url')}, k=${this.publicKey}`;
  }
}
