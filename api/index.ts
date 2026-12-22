import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../src/app.js';
import { connectDB } from '../src/config/db.js';

const app = createApp();
let ready: Promise<boolean> | undefined;

// Vercel has no app.listen: it calls this function for each request
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    await (ready ??= connectDB());
  } catch {
    ready = undefined; // try again on the next request
    res.statusCode = 503;
    res.end('Database connection failed');
    return;
  }
  app(req, res);
}
