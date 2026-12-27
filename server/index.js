/** Server entry point: npm start [-- --config <path>] */
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { usesHttps } from './https.js';

const config = loadConfig();
const app = await createApp(config);

app.server.listen(config.port, config.host, () => {
  const host = ['0.0.0.0', '::'].includes(config.host) ? 'localhost' : config.host;
  const scheme = usesHttps(config.https) ? 'https' : 'http';
  console.log(`Raumschach is running at ${scheme}://${host}:${config.port}${config.basePath}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => app.close().then(() => process.exit(0)));
}
