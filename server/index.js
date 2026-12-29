import { createApp } from './app.js';
import { createStore } from './store/index.js';

const port = Number(process.env.PORT) || 3000;
const store = await createStore(process.env);
const app = createApp({ store, env: process.env });

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`MealMate AI listening on http://0.0.0.0:${port} (store: ${store.kind})`);
});

const shutdown = () => server.close(() => process.exit(0));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
