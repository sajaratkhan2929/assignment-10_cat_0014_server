import { createApp } from './app.js';
import { connectDB } from './config/db.js';
import { env } from './config/env.js';

const startServer = async () => {
  await connectDB();

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    console.log(`[SERVER] GreenLoop API running at http://localhost:${env.PORT}`);
    console.log(`[SERVER] Health check: http://localhost:${env.PORT}/api/health`);
  });

  const shutdown = (signal: string) => {
    console.log(`\n[SERVER] Received ${signal}. Shutting down gracefully...`);
    server.close(() => {
      console.log('[SERVER] HTTP server closed.');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

startServer().catch((err) => {
  console.error('[SERVER] Failed to start:', err);
  process.exit(1);
});
