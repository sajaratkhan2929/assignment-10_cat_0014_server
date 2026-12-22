import { Router } from 'express';
import { ObjectId } from 'mongodb';
import mongoose from 'mongoose';
import { z } from 'zod';
import { getAuth } from '../lib/auth.js';
import { requireAuth, requireRole } from '../middlewares/auth.js';
import { WasteRequest } from '../models/wasteRequest.model.js';
import { ApiError } from '../utils/ApiError.js';
import { catchAsync } from '../utils/catchAsync.js';

const router = Router();
router.use(requireAuth, requireRole('ADMIN'));

// Better Auth keeps every account in the "user" collection
const users = () => mongoose.connection.getClient().db().collection('user');
const toId = (id: string) => {
  if (!/^[a-f\d]{24}$/i.test(id)) throw new ApiError(400, 'Invalid ID');
  return new ObjectId(id);
};

const createSchema = z.object({
  name: z.string().trim().min(2),
  email: z.string().trim().toLowerCase().email(),
  phone: z.string().min(8),
  password: z.string().min(8),
});

router.post(
  '/',
  catchAsync(async (req, res) => {
    const { name, email, phone, password } = createSchema.parse(req.body);
    if (await users().findOne({ email })) {
      throw new ApiError(400, 'A user with this email already exists');
    }
    // Better Auth hashes the temporary password, so the Operator can log in
    await getAuth().api.signUpEmail({ body: { name, email, password, phone } });
    await users().updateOne({ email }, { $set: { role: 'OPERATOR', isActive: true } });
    res.status(201).json({ success: true, message: 'Operator created' });
  }),
);

router.get(
  '/',
  catchAsync(async (_req, res) => {
    const operators = await users().find({ role: 'OPERATOR' }).toArray();
    res.json({ success: true, data: operators });
  }),
);

router.patch(
  '/:id',
  catchAsync(async (req, res) => {
    const data = createSchema.pick({ name: true, phone: true }).parse(req.body);
    const result = await users().updateOne({ _id: toId(req.params.id), role: 'OPERATOR' }, { $set: data });
    if (!result.matchedCount) throw new ApiError(404, 'Operator not found');
    res.json({ success: true, message: 'Operator updated' });
  }),
);

router.patch(
  '/:id/status',
  catchAsync(async (req, res) => {
    const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
    const result = await users().updateOne(
      { _id: toId(req.params.id), role: 'OPERATOR' },
      { $set: { isActive } },
    );
    if (!result.matchedCount) throw new ApiError(404, 'Operator not found');
    res.json({ success: true, message: isActive ? 'Operator activated' : 'Operator deactivated' });
  }),
);

// Unused accounts are deleted. Operators with records are only deactivated.
router.delete(
  '/:id',
  catchAsync(async (req, res) => {
    const _id = toId(req.params.id);
    if (!(await users().findOne({ _id, role: 'OPERATOR' }))) {
      throw new ApiError(404, 'Operator not found');
    }
    if (await WasteRequest.exists({ assignedOperator: _id })) {
      await users().updateOne({ _id }, { $set: { isActive: false } });
      return res.json({ success: true, message: 'Operator deactivated' });
    }
    const db = mongoose.connection.getClient().db();
    await db.collection('account').deleteMany({ userId: _id });
    await db.collection('session').deleteMany({ userId: _id });
    await users().deleteOne({ _id });
    res.json({ success: true, message: 'Operator deleted' });
  }),
);

export default router;
