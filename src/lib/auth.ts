import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { jwt } from 'better-auth/plugins';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import mongoose from 'mongoose';
import { env } from '../config/env.js';

export type UserRole = 'ADMIN' | 'OPERATOR' | 'CUSTOMER';

const createAuthInstance = () => {
  if (mongoose.connection.readyState !== 1) {
    throw new Error('MongoDB must be connected before initializing Better Auth.');
  }

  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32) {
    throw new Error(
      'BETTER_AUTH_SECRET must be set in .env and be at least 32 characters long.',
    );
  }

  const client = mongoose.connection.getClient();
  const db = client.db();

  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    trustedOrigins: [env.CLIENT_URL],
    // Trust Google's verified email claims when linking an existing local account.
    // This lets existing Operator records sign in with Google without manually
    // editing each user's emailVerified flag or inserting account records.
    accountLinking: {
      enabled: true,
      trustedProviders: ['google'],
    },
    database: mongodbAdapter(db, { client }),
    // The frontend and auth API use different Vercel origins. Allow the
    // short-lived OAuth state cookie to be set and returned across that flow
    // without weakening the SameSite policy of session cookies.
    advanced: {
      cookies: {
        state: {
          attributes: {
            sameSite: 'none',
            secure: true,
          },
        },
      },
    },
    // Email registration needs a phone number
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === '/sign-up/email' && String(ctx.body?.phone ?? '').trim().length < 8) {
          throw new APIError('BAD_REQUEST', { message: 'A valid phone number is required' });
        }
      }),
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      autoSignIn: true,
    },
    ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? {
          socialProviders: {
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
            },
          },
        }
      : {}),
    user: {
      additionalFields: {
        role: {
          type: 'string',
          defaultValue: 'CUSTOMER',
          input: false,
          required: false,
        },
        phone: {
          type: 'string',
          required: false,
          input: true,
        },
        address: {
          type: 'string',
          required: false,
          input: true,
        },
        isActive: {
          type: 'boolean',
          defaultValue: true,
          input: false,
          required: false,
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // 1 day
      cookieCache: {
        enabled: true,
        maxAge: 5 * 60, // 5 minutes
      },
    },
    plugins: [
      jwt({
        jwt: {
          issuer: env.BETTER_AUTH_URL,
          audience: env.CLIENT_URL,
          expirationTime: '7d',
          definePayload: ({ user }) => ({
            id: user.id,
            email: user.email,
            name: user.name,
            role: (user as { role?: UserRole }).role ?? 'CUSTOMER',
            phone: (user as { phone?: string }).phone ?? '',
            isActive: (user as { isActive?: boolean }).isActive ?? true,
          }),
        },
      }),
    ],
  });
};

export type AuthInstance = ReturnType<typeof createAuthInstance>;

let authInstance: AuthInstance | null = null;

export const initAuth = (): AuthInstance => {
  if (!authInstance) {
    authInstance = createAuthInstance();
  }
  return authInstance;
};

export const getAuth = (): AuthInstance => {
  if (!authInstance) {
    return initAuth();
  }
  return authInstance;
};
