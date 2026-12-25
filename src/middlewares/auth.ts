import type { NextFunction, Request, Response } from 'express';
import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from 'jose';
import { ObjectId } from 'mongodb';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { getAuth, type UserRole } from '../lib/auth.js';
import { ApiError } from '../utils/ApiError.js';
import { catchAsync } from '../utils/catchAsync.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  phone: string;
  address: string;
  image: string | null;
  isActive: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

let cachedJwks: ReturnType<typeof createLocalJWKSet> | null = null;
let cachedAt = 0;
const JWKS_CACHE_MS = 5 * 60 * 1000;

const getLocalJwks = async (forceRefresh = false) => {
  const now = Date.now();
  if (!forceRefresh && cachedJwks && now - cachedAt < JWKS_CACHE_MS) {
    return cachedJwks;
  }

  const jwks = (await getAuth().api.getJwks()) as JSONWebKeySet;
  cachedJwks = createLocalJWKSet(jwks);
  cachedAt = now;
  return cachedJwks;
};

const verifyBearerJwt = async (token: string) => {
  const verifyOptions = {
    issuer: env.BETTER_AUTH_URL,
    audience: env.CLIENT_URL,
  };

  try {
    const jwks = await getLocalJwks(false);
    return await jwtVerify(token, jwks, verifyOptions);
  } catch (err) {
    // Retry once after refreshing JWKS in case signing keys rotated
    const jwks = await getLocalJwks(true);
    return await jwtVerify(token, jwks, verifyOptions);
  }
};

const findLiveUser = async (userId: string): Promise<AuthenticatedUser | null> => {
  const db = mongoose.connection.getClient().db();
  const filter = ObjectId.isValid(userId)
    ? { $or: [{ _id: new ObjectId(userId) }, { id: userId }] }
    : { $or: [{ _id: userId as unknown as ObjectId }, { id: userId }] };

  const doc = await db.collection('user').findOne(filter);
  if (!doc) return null;

  return {
    id: (typeof doc.id === 'string' && doc.id) || String(doc._id),
    email: String(doc.email ?? ''),
    name: String(doc.name ?? ''),
    role: String(doc.role ?? 'CUSTOMER').toUpperCase() as UserRole,
    phone: String(doc.phone ?? ''),
    address: String(doc.address ?? ''),
    image: typeof doc.image === 'string' ? doc.image : null,
    isActive: doc.isActive !== false,
  };
};

export const requireAuth = catchAsync(async (req: Request, _res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new ApiError(401, 'Authentication required. Please provide a Bearer token.');
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    throw new ApiError(401, 'Authentication token is missing.');
  }

  let userId: string | undefined;
  try {
    const { payload } = await verifyBearerJwt(token);
    userId =
      (typeof payload.id === 'string' && payload.id) ||
      (typeof payload.sub === 'string' && payload.sub) ||
      undefined;
  } catch {
    throw new ApiError(401, 'Invalid or expired authentication token.');
  }

  if (!userId) {
    throw new ApiError(401, 'Authentication token does not contain a valid user ID.');
  }

  const user = await findLiveUser(userId);
  if (!user) {
    throw new ApiError(401, 'User account not found.');
  }

  if (!user.isActive) {
    throw new ApiError(403, 'Your account has been deactivated. Please contact support.');
  }

  req.user = user;
  next();
});

export const requireRole = (...allowedRoles: UserRole[]) => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required.'));
    }

    if (!allowedRoles.some((role) => role === String(req.user!.role).toUpperCase())) {
      return next(
        new ApiError(403, 'Access denied. You do not have permission to perform this action.'),
      );
    }

    next();
  };
};

export const requireOwnershipOrAdmin = (
  getOwnerId: (req: Request) => string | undefined | Promise<string | undefined>,
) => {
  return catchAsync(async (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      throw new ApiError(401, 'Authentication required.');
    }

    if (req.user.role === 'ADMIN') {
      return next();
    }

    const ownerId = await getOwnerId(req);
    if (!ownerId || ownerId !== req.user.id) {
      throw new ApiError(403, 'Access denied. You can only access your own resources.');
    }

    next();
  });
};
