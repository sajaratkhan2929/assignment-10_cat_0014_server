import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middlewares/auth.js';
import { ServiceArea } from '../models/serviceArea.model.js';
import { WasteCategory } from '../models/wasteCategory.model.js';
import { WasteRequest } from '../models/wasteRequest.model.js';
import { ApiError } from '../utils/ApiError.js';
import { catchAsync } from '../utils/catchAsync.js';

const router = Router();
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID');

const createSchema = z.object({
  items: z
    .array(
      z.object({
        category: objectId,
        estimatedWeight: z.number().positive().min(0.1),
        description: z.string().max(500).optional(),
        imageUrl: z.string().url().optional(),
      }),
    )
    .min(1),
  pickupAddress: z.string().trim().min(5),
  serviceArea: objectId,
  preferredDate: z.coerce.date(),
  timeSlot: z.string().min(1),
  instructions: z.string().max(500).optional(),
});

// Customer creates a pickup request
router.post(
  '/',
  requireAuth,
  requireRole('CUSTOMER'),
  catchAsync(async (req, res) => {
    const user = req.user!;
    const data = createSchema.parse(req.body);

    const today = new Date().toISOString().slice(0, 10);
    if (data.preferredDate.toISOString().slice(0, 10) < today) {
      throw new ApiError(400, 'Pickup date cannot be in the past');
    }

    if (!(await ServiceArea.exists({ _id: data.serviceArea, isActive: true }))) {
      throw new ApiError(400, 'Please choose an active service area');
    }

    const ids = data.items.map((item) => item.category);
    if (new Set(ids).size !== ids.length) {
      throw new ApiError(400, 'Each waste category can be selected only once');
    }
    const categories = await WasteCategory.find({ _id: { $in: ids }, isActive: true });

    // Prices always come from the database, never from the browser
    const items = data.items.map((item) => {
      const category = categories.find((c) => String(c._id) === item.category);
      if (!category) throw new ApiError(400, 'A selected category is not available');
      return { ...item, categoryName: category.name, unitPrice: category.pricePerKg };
    });

    const total = items.reduce((sum, i) => sum + i.estimatedWeight * i.unitPrice, 0);

    const request = await WasteRequest.create({
      ...data,
      items,
      requestNumber: `GL-${today.replaceAll('-', '')}-${randomBytes(3).toString('hex').toUpperCase()}`,
      customer: user.id,
      customerName: user.name,
      customerEmail: user.email,
      customerPhone: user.phone,
      estimatedFee: Math.round(total * 100) / 100,
    });

    res.status(201).json({ success: true, message: 'Request submitted', data: request });
  }),
);

// Customer's own requests
router.get(
  '/me',
  requireAuth,
  catchAsync(async (req, res) => {
    const requests = await WasteRequest.find({ customer: req.user!.id })
      .populate('serviceArea')
      .sort({ createdAt: -1 });
    res.json({ success: true, data: requests });
  }),
);

// All requests (Admin only)
router.get(
  '/',
  requireAuth,
  requireRole('ADMIN'),
  catchAsync(async (_req, res) => {
    const requests = await WasteRequest.find().populate('serviceArea').sort({ createdAt: -1 });
    res.json({ success: true, data: requests });
  }),
);

// One request: Admin, its owner, or its assigned Operator
router.get(
  '/:id',
  requireAuth,
  catchAsync(async (req, res) => {
    const user = req.user!;
    const id = objectId.parse(req.params.id);
    const request = await WasteRequest.findById(id).populate('serviceArea');
    if (!request) throw new ApiError(404, 'Request not found');

    const allowed =
      user.role === 'ADMIN' ||
      String(request.customer) === user.id ||
      String(request.assignedOperator) === user.id;
    if (!allowed) throw new ApiError(403, 'Access denied');

    res.json({ success: true, data: request });
  }),
);

export default router;
