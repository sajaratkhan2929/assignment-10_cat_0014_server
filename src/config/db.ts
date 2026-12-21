import mongoose from 'mongoose';
import { env } from './env.js';

export const connectDB = async (): Promise<boolean> => {
  if (!env.MONGODB_URI) {
    console.warn('[DB] MONGODB_URI is not set yet. Running server without database connection.');
    return false;
  }

  try {
    const conn = await mongoose.connect(env.MONGODB_URI);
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
