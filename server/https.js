/**
 * Chooses between HTTP and HTTPS. The "https" section of the configuration names the
 * certificate files; the server speaks plain HTTP while that section is empty.
 */
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';

export const HTTPS_FILES = ['key', 'cert', 'ca', 'pfx'];
const SETTINGS = [...HTTPS_FILES, 'passphrase', 'minVersion'];

export const usesHttps = (settings) => Object.keys(settings ?? {}).length > 0;

function readFile(name, file) {
  try {
    return fs.readFileSync(file);
  } catch (error) {
    throw new Error(`Cannot read https.${name}: ${error.message}`);
  }
}

function tlsOptions(settings) {
  const unknown = Object.keys(settings).filter((name) => !SETTINGS.includes(name));
  if (unknown.length > 0) throw new Error(`Unknown https settings: ${unknown.join(', ')}.`);
  if (!settings.pfx && !(settings.key && settings.cert)) {
    throw new Error('The https settings need both key and cert, or pfx. Leave the section empty to use HTTP.');
  }
  const options = { ...settings };
  for (const name of HTTPS_FILES) {
    const files = settings[name];
    if (files) options[name] = Array.isArray(files) ? files.map((file) => readFile(name, file)) : readFile(name, files);
  }
  return options;
}

export function createServer(settings, handler) {
  if (!usesHttps(settings)) return http.createServer(handler);
  const options = tlsOptions(settings);
  try {
    return https.createServer(options, handler);
  } catch (error) {
    throw new Error(`The https certificate or key cannot be used: ${error.message}`);
  }
}
