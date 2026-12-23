import { Router } from 'express';
import { ObjectId } from 'mongodb';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requireAuth } from '../middlewares/auth.js';
import { ApiError } from '../utils/ApiError.js';
import { catchAsync } from '../utils/catchAsync.js';

const router = Router();

const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80).optional(),
    phone: z.string().trim().max(25).refine((value) => value === '' || value.length >= 6, 'Enter a valid phone number').optional(),
    address: z.string().trim().max(250).optional(),
    image: z.string().url('Image must be a valid URL').nullable().optional(),
  })
  .strict();

const buildUserFilter = (userId: string) =>
  ObjectId.isValid(userId)
    ? { $or: [{ _id: new ObjectId(userId) }, { id: userId }] }
    : { $or: [{ _id: userId as unknown as ObjectId }, { id: userId }] };

// GET /api/users/me - returns logged-in user's profile
router.get(
  '/me',
  requireAuth,
  catchAsync(async (req, res) => {
    res.json({
      success: true,
      data: req.user,
    });
  }),
);

// PATCH /api/users/me - update own profile (role, email, and isActive cannot be changed here)
router.patch(
  '/me',
  requireAuth,
  catchAsync(async (req, res) => {
    const parsed = updateProfileSchema.parse(req.body);
    const updates: Record<string, unknown> = {};

    if (parsed.name !== undefined) updates.name = parsed.name;
    if (parsed.phone !== undefined) updates.phone = parsed.phone;
    if (parsed.address !== undefined) updates.address = parsed.address;
    if (parsed.image !== undefined) updates.image = parsed.image;

    if (Object.keys(updates).length === 0) {
      throw new ApiError(400, 'Please provide at least one field to update.');
    }

    updates.updatedAt = new Date();

    const db = mongoose.connection.getClient().db();
    const filter = buildUserFilter(req.user!.id);
    const result = await db.collection('user').findOneAndUpdate(
      filter,
      { $set: updates },
      { returnDocument: 'after' },
    );

    if (!result) {
      throw new ApiError(404, 'User account not found.');
    }

    res.json({
      success: true,
      message: 'Profile updated successfully.',
      data: {
        id: (typeof result.id === 'string' && result.id) || String(result._id),
        email: String(result.email ?? ''),
        name: String(result.name ?? ''),
        role: result.role ?? 'CUSTOMER',
        phone: String(result.phone ?? ''),
        address: String(result.address ?? ''),
        image: typeof result.image === 'string' ? result.image : null,
        isActive: result.isActive !== false,
      },
    });
  }),
);

export default router;
