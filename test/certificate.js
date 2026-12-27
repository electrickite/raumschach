/** Creates a self-signed certificate for localhost, so that no key has to be kept with the tests. */
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const der = (tag, ...contents) => {
  const body = Buffer.concat(contents);
  let size = [0x82, body.length >> 8, body.length & 255];
  if (body.length < 256) size = [0x81, body.length];
  if (body.length < 128) size = [body.length];
  return Buffer.concat([Buffer.from([tag, ...size]), body]);
};
const sequence = (...contents) => der(0x30, ...contents);
const time = (date) => der(0x17, Buffer.from(`${date.toISOString().replace(/[-:T]/g, '').slice(2, 14)}Z`));
const oid = (hex) => der(0x06, Buffer.from(hex, 'hex'));
const pem = (label, data) =>
  `-----BEGIN ${label}-----\n${data.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END ${label}-----\n`;

const DAY = 24 * 60 * 60 * 1000;
const COMMON_NAME = '550403';
const SUBJECT_ALT_NAME = '551d11';
const ECDSA_SHA256 = '2a8648ce3d040302';

/** Returns { key, cert } as PEM text, the key encrypted if a passphrase is given. */
export function createCertificate(passphrase) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const algorithm = sequence(oid(ECDSA_SHA256));
  const name = sequence(der(0x31, sequence(oid(COMMON_NAME), der(0x0c, Buffer.from('localhost')))));
  const alternativeName = sequence(der(0x82, Buffer.from('localhost')));
  const details = sequence(
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, Buffer.from([1]), randomBytes(8)),
    algorithm,
    name,
    sequence(time(new Date(Date.now() - DAY)), time(new Date(Date.now() + DAY))),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, sequence(sequence(oid(SUBJECT_ALT_NAME), der(0x04, alternativeName)))),
  );
  const signature = sign('sha256', details, privateKey);
  const encryption = passphrase ? { cipher: 'aes-256-cbc', passphrase } : {};
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem', ...encryption }),
    cert: pem('CERTIFICATE', sequence(details, algorithm, der(0x03, Buffer.from([0]), signature))),
  };
}
