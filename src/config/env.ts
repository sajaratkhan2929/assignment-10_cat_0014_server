import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  CLIENT_URL: z.string().url().default('http://localhost:3000'),
  SERVER_URL: z.string().url().default('http://localhost:5000'),
  MONGODB_URI: z.string().optional().default(''),

  // Better Auth
  BETTER_AUTH_SECRET: z.string().optional().default(''),
  BETTER_AUTH_URL: z.string().url().default('http://localhost:5000'),

  // Google OAuth
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),

  // SSLCommerz
  SSLCOMMERZ_STORE_ID: z.string().optional().default(''),
  SSLCOMMERZ_STORE_PASSWORD: z.string().optional().default(''),
  SSLCOMMERZ_IS_LIVE: z.enum(['true', 'false']).default('false'),

  // Initial Admin Seed
  ADMIN_NAME: z.string().optional().default('GreenLoop Admin'),
  ADMIN_EMAIL: z.string().email().optional().or(z.literal('')).default(''),
  ADMIN_PASSWORD: z.string().optional().default(''),
  ADMIN_PHONE: z.string().optional().default(''),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
