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
    // Better Auth v1 expects account-linking settings under the account option.
    // Google is trusted so existing users can link a matching Google identity.
    account: {
      accountLinking: {
        enabled: true,
        trustedProviders: ['google'],
        // Existing unverified users may only be linked through the guarded
        // Google flow below. Keep this compatibility switch scoped by policy.
        requireLocalEmailVerified: false,
      },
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
      validateUserInfo: async ({ user: providerUser, source }, context) => {
        if (
          source.action !== 'link-account' ||
          source.method !== 'oauth' ||
          source.oauth?.providerId !== 'google'
        ) {
          return;
        }

        // Never link an account unless Google explicitly confirms ownership
        // of the exact email address being linked.
        const googleEmailVerified =
          source.oauth.profile?.email_verified === true ||
          source.oauth.profile?.email_verified === 'true';

        if (!googleEmailVerified || user.emailVerified !== true) {
          return {
            error: 'google_email_not_verified',
            errorDescription: 'Use a Google account with a verified email address.',
          };
        }

        const email = user.email?.trim().toLowerCase();
        if (!email) {
          return {
            error: 'google_email_missing',
            errorDescription: 'Google did not provide a verified email address.',
          };
        }

        const match = await context.context.internalAdapter.findUserByEmail(email, {
          includeAccounts: true,
        });
        if (!match) return;

        const existingUser = match.user as typeof match.user & {
          role?: UserRole;
          isActive?: boolean;
        };

        // The only unverified local records eligible for this one-time
        // Google proof are active Operator accounts provisioned by an Admin.
        // Unverified Customer/Admin records remain protected from implicit
        // linking, preventing the general pre-registration account-takeover
        // scenario described in Better Auth's security guidance.
        if (
          !existingUser.emailVerified &&
          (existingUser.role !== 'OPERATOR' || existingUser.isActive !== true)
        ) {
          return {
            error: 'local_email_not_verified',
            errorDescription: 'This account must verify its email before Google sign-in can be linked.',
          };
        }
      },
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
