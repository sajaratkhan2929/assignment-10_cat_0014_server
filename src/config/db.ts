import mongoose from 'mongoose';
import { env } from './env.js';

export const connectDB = async (): Promise<boolean> => {
  if (!env.MONGODB_URI) {
    console.warn('[DB] MONGODB_URI is not set yet. Running server without database connection.');
    return false;
  }

  if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
    return true;
  }

  try {
    // Keep each Vercel function's pool small. Serverless instances scale
    // horizontally, so the driver's default pool of 100 can overwhelm
    // a small Atlas cluster when several instances start together.
    const conn = await mongoose.connect(env.MONGODB_URI, {
      maxPoolSize: 10,
      minPoolSize: 0,
      maxIdleTimeMS: 10000,
      serverSelectionTimeoutMS: 10000,
      connectTimeoutMS: 10000,
      socketTimeoutMS: 45000,
      retryReads: true,
      retryWrites: true,
    });
    console.log(`[DB] MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
    return true;
  } catch (error) {
    console.error('[DB] MongoDB connection error:', error);
    throw error;
  }
};

export const getDbStatus = (): string => {
  const states: Record<number, string> = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return states[mongoose.connection.readyState] ?? 'unknown';
};
