import type { IncomingMessage, ServerResponse } from 'node:http';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDB } from '../src/config/db.js';

const app = createApp();
let ready: Promise<boolean> | undefined;

async function ensureDatabaseConnection(): Promise<boolean> {
  if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
    return true;
  }

  // Share one connection attempt between concurrent requests in this
  // serverless function instance instead of starting parallel attempts.
  if (!ready) {
    ready = (mongoose.connection.readyState === 2
      ? mongoose.connection.asPromise().then(() => Boolean(mongoose.connection.db))
      : connectDB()
    ).finally(() => {
      ready = undefined;
    });
  }

  return ready;
}

// Vercel has no app.listen: it calls this function for each request.
export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
) {
  try {
    const connected = await ensureDatabaseConnection();

    if (!connected || !mongoose.connection.db) {
      res.statusCode = 503;
      res.end('Database connection unavailable');
      return;
    }
  } catch (error) {
    console.error('[DB] Connection failed:', error);
    res.statusCode = 503;
    res.end('Database connection failed');
    return;
  }

  app(req, res);
}
