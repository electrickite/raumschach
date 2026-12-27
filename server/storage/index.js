/**
 * Storage driver registry.
 *
 * A driver is a module exporting createStorage(options), which returns an object
 * with the asynchronous methods listed in docs/storage.md. The "driver" setting is
 * either a name from the table below or a path to a custom module, relative to the
 * config directory.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DRIVERS = {
  sqlite: './sqlite.js',
};

export async function openStorage(options) {
  const { driver, directory } = options;
  const location = Object.hasOwn(DRIVERS, driver)
    ? DRIVERS[driver]
    : pathToFileURL(path.resolve(directory, driver)).href;
  const { createStorage } = await import(location);
  return createStorage(options);
}
