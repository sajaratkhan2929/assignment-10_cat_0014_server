import mongoose from 'mongoose';
import { toNodeHandler } from 'better-auth/node';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { getDbStatus } from './config/db.js';
import { env } from './config/env.js';
import { getAuth } from './lib/auth.js';
import { globalErrorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import userRoutes from './routes/user.routes.js';
import adminRoutes from './routes/admin.routes.js';
import operatorRoutes from './routes/operator.routes.js';
import requestRoutes from './routes/request.routes.js';
import paymentRoutes from './routes/payment.routes.js';
import publicRoutes from './routes/public.routes.js';
import uploadRoutes from './routes/upload.routes.js';
import aiRoutes from './routes/ai.routes.js';
import statsRoutes from './routes/stats.routes.js';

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

  // Mount Better Auth handler BEFORE express.json() so it can read the raw request body
  app.all('/api/auth/*', (req, res, next) => {
    if (!mongoose.connection.db) {
      res.status(503).json({
        success: false,
        message: 'Authentication service is unavailable because the database is not connected.',
      });
      return;
    }
    const handler = toNodeHandler(getAuth());
    Promise.resolve(handler(req, res)).catch(next);
  });

  // Body & cookie parsers (for our Express REST API routes)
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

  // REST API routes
  app.use('/api/users', userRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/operators', operatorRoutes);
  app.use('/api/requests', requestRoutes);
  app.use('/api/payments', paymentRoutes);
  app.use('/api/public', publicRoutes);
  app.use('/api/stats', statsRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/uploads', uploadRoutes);

  // 404 and global error handlers (must stay last)
  app.use(notFoundHandler);
  app.use(globalErrorHandler);

  return app;
};
