/** Command that creates or updates the database schema: npm run migrate [-- --config <path>] */
import { loadConfig } from './config.js';
import { openStorage } from './storage/index.js';

const storage = await openStorage(loadConfig().storage);
const applied = await storage.migrate();
await storage.close();
console.log(applied.length > 0 ? `Applied: ${applied.join(', ')}` : 'The database schema is up to date.');
