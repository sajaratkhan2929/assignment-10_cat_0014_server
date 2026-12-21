import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { getDbStatus } from './config/db.js';
import { env } from './config/env.js';
import { globalErrorHandler, notFoundHandler } from './middlewares/errorHandler.js';

export const createApp = () => {
  const app = express();

  // Security headers
  app.use(helmet());

  // Cross-Origin Resource Sharing (allow Next.js frontend with credentials)
  app.use(
    cors({
      origin: env.CLIENT_URL,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  );

  // Request logging in development
  if (env.NODE_ENV !== 'test') {
    app.use(morgan('dev'));
  }

  // Body & cookie parsers
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  // Welcome route
  app.get('/', (_req, res) => {
    res.json({
      success: true,
      message: 'Welcome to GreenLoop Smart Waste Collection & Recycling API',
    });
  });

  // Health check route
  app.get('/api/health', (_req, res) => {
    res.json({
      success: true,
      status: 'ok',
      environment: env.NODE_ENV,
      database: getDbStatus(),
      timestamp: new Date().toISOString(),
    });
  });

  // 404 and global error handlers (must stay last)
  app.use(notFoundHandler);
  app.use(globalErrorHandler);

  return app;
};
