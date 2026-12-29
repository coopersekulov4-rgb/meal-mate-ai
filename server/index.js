import { createApp } from './app.js';
import { createStore } from './store/index.js';

const port = Number(process.env.PORT) || 3000;
const store = await createStore(process.env);
const app = createApp({ store, env: process.env });

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`MealMate AI listening on http://0.0.0.0:${port} (store: ${store.kind}${store.fallbackActive ? ', degraded fallback' : ''})`);
});

let shuttingDown = false;
const shutdown = (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ${signal} received, shutting down`);
  const force = setTimeout(() => process.exit(1), 10_000);
  force.unref();
  server.close(async () => {
    try {
      await store.close?.();
      clearTimeout(force);
      process.exit(0);
    } catch (err) {
      console.error('[server] shutdown error:', err.message);
      process.exit(1);
    }
  });
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => {
  console.error('[server] unhandled rejection:', err?.message || err);
});
