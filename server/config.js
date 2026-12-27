/**
 * Configuration loading.
 *
 * The files in config/default belong to the project. A file with the same name in
 * config, or beside the file given with --config <path>, is merged over its default,
 * and variants without a default counterpart are added to the list. Paths inside a
 * file are relative to that file's own directory.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileVariant } from '../shared/variant.js';
import { HTTPS_FILES } from './https.js';

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = path.join(PROJECT_ROOT, 'config');
const DEFAULTS = path.join(CONFIG, 'default');

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read ${file}: ${error.message}`);
  }
};

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Merges objects key by key. Other values, including lists, are replaced, and null removes a key. */
export function overlay(base, changes) {
  const result = { ...base };
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) delete result[key];
    else result[key] = isObject(value) && isObject(base[key]) ? overlay(base[key], value) : value;
  }
  return result;
}

/** "chess", "/chess" and "/chess/" all become "/chess/"; the root is "/". */
export function normalizeBasePath(value = '/') {
  const trimmed = value.replace(/^\/+|\/+$/g, '');
  return trimmed ? `/${trimmed}/` : '/';
}

function checkTimeControls(controls) {
  for (const control of controls) {
    const positive = (value) => Number.isFinite(value) && value > 0;
    const valid = positive(control.perMove) !== positive(control.initial);
    if (!control.name || !valid) {
      throw new Error(`Invalid time control ${JSON.stringify(control)}: give a name and either initial or perMove.`);
    }
  }
}

const jsonFiles = (directory) =>
  fs.existsSync(directory) ? fs.readdirSync(directory).filter((name) => name.endsWith('.json')) : [];

/**
 * Loads all variants in file name order, except that the default comes first. Files
 * of the same name in several directories are merged, later directories taking priority.
 */
export function loadVariants(directories, defaultId) {
  const variants = new Map();
  for (const file of [...new Set(directories.flatMap(jsonFiles))].sort()) {
    const { enabled = true, ...definition } = directories
      .map((directory) => path.join(directory, file))
      .filter((source) => fs.existsSync(source))
      .map(readJson)
      .reduce(overlay);
    if (!enabled) continue;
    const variant = compileVariant(definition);
    if (variants.has(variant.id)) throw new Error(`${file}: variant id "${variant.id}" is already in use.`);
    variants.set(variant.id, { hash: hashDefinition(definition), definition });
  }
  if (variants.size === 0) throw new Error(`No variants are enabled in ${directories.join(' or ')}.`);
  if (defaultId === undefined) return variants;
  if (!variants.has(defaultId)) throw new Error(`defaultVariant "${defaultId}" is not one of the enabled variants.`);
  return new Map([[defaultId, variants.get(defaultId)], ...variants]);
}

export function hashDefinition(definition) {
  return createHash('sha256').update(JSON.stringify(definition)).digest('hex').slice(0, 32);
}

/** Reads a server.json, making the file paths in it absolute. */
function readSettings(file) {
  const settings = readJson(file);
  const directory = path.dirname(file);
  const absolute = (value) => (typeof value === 'string' ? path.resolve(directory, value) : value);
  if (settings.storage?.file && settings.storage.file !== ':memory:') settings.storage.file = absolute(settings.storage.file);
  for (const key of HTTPS_FILES) {
    const value = settings.https?.[key];
    if (value) settings.https[key] = Array.isArray(value) ? value.map(absolute) : absolute(value);
  }
  return settings;
}

function configFile(argv = process.argv.slice(2)) {
  const flag = argv.indexOf('--config');
  if (flag < 0) return path.join(CONFIG, 'server.json');
  const file = path.resolve(argv[flag + 1] ?? '');
  if (!fs.existsSync(file)) throw new Error(`There is no configuration file at ${file}.`);
  return file;
}

/** Loads the settings in `file`, which need not exist, over the defaults. */
export function loadConfig(file = configFile()) {
  const directory = path.dirname(file);
  let config = readSettings(path.join(DEFAULTS, 'server.json'));
  if (fs.existsSync(file)) config = overlay(config, readSettings(file));

  config.basePath = normalizeBasePath(config.basePath);
  config.timeControls ??= [];
  checkTimeControls(config.timeControls);
  config.push ??= { enabled: false };
  config.storage = { ...config.storage, directory };
  const variantDirectories = [path.join(DEFAULTS, 'variants'), path.resolve(directory, config.variantsDirectory ?? 'variants')];
  config.variants = loadVariants(variantDirectories, config.defaultVariant);
  return config;
}
