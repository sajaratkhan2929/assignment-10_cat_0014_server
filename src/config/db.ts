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
    // Vercel creates multiple serverless instances under concurrent traffic.
    // Keep each instance's pool and parallel connection attempts small so a
    // free/shared Atlas cluster is not overwhelmed during cold starts.
    const conn = await mongoose.connect(env.MONGODB_URI, {
      maxPoolSize: 5,
      maxConnecting: 2,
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
