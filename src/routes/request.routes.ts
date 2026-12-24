import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { ObjectId } from 'mongodb';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middlewares/auth.js';
import { Notification } from '../models/notification.model.js';
import { RecyclingCenter } from '../models/recyclingCenter.model.js';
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
  timeSlot: z.enum(['9 AM - 12 PM', '12 PM - 3 PM', '3 PM - 6 PM']),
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

    const admins = await mongoose.connection
      .getClient()
      .db()
      .collection('user')
      .find({ role: 'ADMIN', isActive: { $ne: false } }, { projection: { _id: 1 } })
      .toArray();
    if (admins.length) {
      await Notification.insertMany(
        admins.map((admin) => ({
          user: admin._id,
          message: `New collection request ${request.requestNumber} has been submitted.`,
        })),
      );
    }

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

// Operator: only the requests assigned to them
router.get(
  '/assigned',
  requireAuth,
  requireRole('OPERATOR'),
  catchAsync(async (req, res) => {
    const requests = await WasteRequest.find({ assignedOperator: req.user!.id }).sort({ createdAt: -1 });
    res.json({ success: true, data: requests });
  }),
);

router.patch(
  '/:id/schedule',
  requireAuth,
  requireRole('OPERATOR'),
  catchAsync(async (req, res) => {
    const id = objectId.parse(req.params.id);
    const data = z
      .object({ confirmedDate: z.coerce.date(), confirmedTimeSlot: z.enum(['9 AM - 12 PM', '12 PM - 3 PM', '3 PM - 6 PM']) })
      .parse(req.body);
    if (data.confirmedDate.toISOString().slice(0, 10) < new Date().toISOString().slice(0, 10)) {
      throw new ApiError(400, 'Pickup date cannot be in the past');
    }
    const request = await WasteRequest.findOneAndUpdate(
      { _id: id, assignedOperator: req.user!.id, status: { $in: ['APPROVED', 'SCHEDULED'] } },
      { ...data, status: 'SCHEDULED' },
      { new: true },
    );
    if (!request) throw new ApiError(400, 'This request cannot be scheduled');
    await Notification.create({
      user: request.customer,
      message: `Pickup for ${request.requestNumber} is scheduled for ${data.confirmedDate.toISOString().slice(0, 10)} (${request.confirmedTimeSlot}).`,
    });
    res.json({ success: true, message: 'Pickup scheduled', data: request });
  }),
);

// Record actual weights. The server alone calculates the final fee.
router.patch(
  '/:id/collect',
  requireAuth,
  requireRole('OPERATOR'),
  catchAsync(async (req, res) => {
    const id = objectId.parse(req.params.id);
    const { weights, notes, proofImageUrl } = z
      .object({
        weights: z.record(z.number().finite().min(0)),
        notes: z.string().max(500).optional(),
        proofImageUrl: z.string().url().optional(),
      })
      .parse(req.body);

    const request = await WasteRequest.findOne({
      _id: id,
      assignedOperator: req.user!.id,
      status: 'SCHEDULED',
    });
    if (!request) throw new ApiError(400, 'Schedule the pickup before recording collection');

    const expectedCategoryIds = request.items.map((item) => String(item.category));
    const suppliedCategoryIds = Object.keys(weights);
    if (
      suppliedCategoryIds.length !== expectedCategoryIds.length ||
      suppliedCategoryIds.some((categoryId) => !expectedCategoryIds.includes(categoryId))
    ) {
      throw new ApiError(400, 'Submit an actual weight for every selected category only');
    }

    let total = 0;
    for (const item of request.items) {
      const weight = weights[String(item.category)];
      if (weight === undefined) throw new ApiError(400, `Enter the weight of ${item.categoryName}`);
      item.actualWeight = weight;
      total += weight * item.unitPrice;
    }
    request.finalFee = Math.round(total * 100) / 100;
    request.collectionNotes = notes;
    request.proofImageUrl = proofImageUrl;
    request.collectedAt = new Date();
    request.status = 'COLLECTED';
    await request.save();
    await Notification.create({
      user: request.customer,
      message: `Your waste collection for ${request.requestNumber} is complete. The final fee is being reviewed.`,
    });

    res.json({ success: true, message: `Collection saved. Review the calculated final fee: ৳${request.finalFee}`, data: request });
  }),
);

// Operator confirms the server-calculated final fee after collection.
router.patch(
  '/:id/confirm-fee',
  requireAuth,
  requireRole('OPERATOR'),
  catchAsync(async (req, res) => {
    const id = objectId.parse(req.params.id);
    const request = await WasteRequest.findOne({
      _id: id,
      assignedOperator: req.user!.id,
      status: 'COLLECTED',
    });
    if (!request || request.finalFee === undefined) {
      throw new ApiError(400, 'Only a collected request with a calculated fee can be confirmed');
    }
    request.status = 'AWAITING_PAYMENT';
    request.paymentStatus = 'UNPAID';
    await request.save();
    await Notification.create({
      user: request.customer,
      message: `Final collection fee for ${request.requestNumber} is ৳${request.finalFee}. You can now pay securely.`,
    });
    res.json({ success: true, message: 'Final fee confirmed. Customer can now pay.', data: request });
  }),
);

// Record how one collected category was processed
router.patch(
  '/:id/recycle',
  requireAuth,
  requireRole('OPERATOR'),
  catchAsync(async (req, res) => {
    const id = objectId.parse(req.params.id);
    const data = z
      .object({
        category: objectId,
        recyclableWeight: z.number().finite().min(0),
        nonRecyclableWeight: z.number().finite().min(0),
        centerId: objectId.optional(),
        notes: z.string().max(500).optional(),
      })
      .parse(req.body);

    const request = await WasteRequest.findOne({ _id: id, assignedOperator: req.user!.id, status: 'PAID' });
    if (!request) throw new ApiError(400, 'Only a paid request can be processed');
    const item = request.items.find((i) => String(i.category) === data.category);
    if (!item) throw new ApiError(404, 'Category not found in this request');

    const actual = item.actualWeight ?? 0;
    if (Math.abs(data.recyclableWeight + data.nonRecyclableWeight - actual) > 0.001) {
      throw new ApiError(400, `Recyclable and non-recyclable weight must add up to ${actual} kg`);
    }
    const center = data.centerId
      ? await RecyclingCenter.findOne({ _id: data.centerId, isActive: true })
      : null;
    if (data.centerId && !center) {
      throw new ApiError(400, 'Choose an active recycling center');
    }
    if (
      center &&
      center.acceptedCategories.length > 0 &&
      !center.acceptedCategories.some((acceptedId) => String(acceptedId) === data.category)
    ) {
      throw new ApiError(400, 'This recycling center does not accept the selected waste category');
    }

    item.set({
      recyclableWeight: data.recyclableWeight,
      nonRecyclableWeight: data.nonRecyclableWeight,
      centerName: center?.name,
      centerId: center?._id,
      processingNotes: data.notes,
      processingStatus: 'PROCESSED',
    });
    await request.save();
    res.json({ success: true, message: `${item.categoryName} processed`, data: request });
  }),
);

// Complete a paid request once every category is processed
router.patch(
  '/:id/complete',
  requireAuth,
  requireRole('OPERATOR'),
  catchAsync(async (req, res) => {
    const id = objectId.parse(req.params.id);
    const request = await WasteRequest.findOne({ _id: id, assignedOperator: req.user!.id, status: 'PAID' });
    if (!request) throw new ApiError(400, 'Only a paid request can be completed');
    if (request.items.some((i) => i.processingStatus !== 'PROCESSED')) {
      throw new ApiError(400, 'Process every waste category first');
    }
    const recycledWeight = request.items.reduce((sum, i) => sum + (i.recyclableWeight ?? 0), 0);
    const centerName = [...new Set(request.items.map((i) => i.centerName).filter(Boolean))].join(', ');
    request.set({ recycling: { centerName, recycledWeight }, status: 'COMPLETED', completedAt: new Date() });
    await request.save();
    await Notification.create({
      user: request.customer,
      message: `Recycling for ${request.requestNumber} is complete. Thank you for choosing GreenLoop!`,
    });
    res.json({ success: true, message: 'Request completed', data: request });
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

    const operator = request.assignedOperator
      ? await mongoose.connection
          .getClient()
          .db()
          .collection('user')
          .findOne(
            { _id: new ObjectId(String(request.assignedOperator)) },
            { projection: { _id: 0, name: 1, email: 1, phone: 1 } },
          )
      : null;

    res.json({ success: true, data: { ...request.toObject(), operator } });
  }),
);

// Customer cancels their own request before collection starts
router.patch(
  '/:id/cancel',
  requireAuth,
  requireRole('CUSTOMER'),
  catchAsync(async (req, res) => {
    const id = objectId.parse(req.params.id);
    const request = await WasteRequest.findOneAndUpdate(
      { _id: id, customer: req.user!.id, status: { $in: ['REQUESTED', 'APPROVED', 'SCHEDULED'] } },
      { status: 'CANCELLED' },
      { new: true },
    );
    if (!request) throw new ApiError(400, 'This request cannot be cancelled now');
    res.json({ success: true, message: 'Request cancelled', data: request });
  }),
);

// Admin can cancel a request only before collection starts.
router.patch(
  '/:id/admin-cancel',
  requireAuth,
  requireRole('ADMIN'),
  catchAsync(async (req, res) => {
    const id = objectId.parse(req.params.id);
    const existing = await WasteRequest.findOne({ _id: id, status: { $in: ['REQUESTED', 'APPROVED', 'SCHEDULED'] } });
    if (!existing) throw new ApiError(400, 'This request cannot be cancelled after collection starts');

    const request = await WasteRequest.findOneAndUpdate(
      { _id: id, status: { $in: ['REQUESTED', 'APPROVED', 'SCHEDULED'] } },
      { $set: { status: 'CANCELLED' }, $unset: { assignedOperator: 1, confirmedDate: 1, confirmedTimeSlot: 1 } },
      { new: true },
    );
    if (!request) throw new ApiError(400, 'This request cannot be cancelled after collection starts');

    const notifications = [
      { user: request.customer, message: `Your request ${request.requestNumber} was cancelled by the Admin.` },
    ];
    if (existing.assignedOperator) {
      notifications.push({
        user: existing.assignedOperator,
        message: `Request ${request.requestNumber} was cancelled by the Admin and removed from your assignments.`,
      });
    }
    await Notification.insertMany(notifications);
    res.json({ success: true, message: 'Request cancelled', data: request });
  }),
);

// Admin can only change a request before collection starts
const BEFORE_COLLECTION = ['REQUESTED', 'APPROVED', 'SCHEDULED'];

// Approve and assign (or reassign) an Operator
router.patch(
  '/:id/approve',
  requireAuth,
  requireRole('ADMIN'),
  catchAsync(async (req, res) => {
    const id = objectId.parse(req.params.id);
    const { operatorId } = z.object({ operatorId: objectId }).parse(req.body);
    const operator = await mongoose.connection
      .getClient()
      .db()
      .collection('user')
      .findOne({ _id: new ObjectId(operatorId), role: 'OPERATOR', isActive: { $ne: false } });
    if (!operator) throw new ApiError(400, 'Please choose an active Operator');

    const existing = await WasteRequest.findOne({ _id: id, status: { $in: BEFORE_COLLECTION } });
    if (!existing) throw new ApiError(400, 'This request cannot be approved now');
    const previousOperatorId = existing.assignedOperator ? String(existing.assignedOperator) : '';
    const isReassignment = Boolean(previousOperatorId && previousOperatorId !== operatorId);

    const update: Record<string, unknown> = { status: 'APPROVED', assignedOperator: operatorId };
    if (isReassignment) {
      update.$unset = { confirmedDate: 1, confirmedTimeSlot: 1 };
    }
    const request = await WasteRequest.findOneAndUpdate(
      { _id: id, status: { $in: BEFORE_COLLECTION } },
      isReassignment
        ? { $set: { status: 'APPROVED', assignedOperator: operatorId }, $unset: { confirmedDate: 1, confirmedTimeSlot: 1 } }
        : { $set: update },
      { new: true },
    );
    if (!request) throw new ApiError(400, 'This request cannot be approved now');

    const notifications = [
      {
        user: request.customer,
        message: isReassignment
          ? `The Operator for your request ${request.requestNumber} has been changed.`
          : `Your request ${request.requestNumber} was approved.`,
      },
      { user: operatorId, message: `You were assigned request ${request.requestNumber}.` },
    ];
    if (isReassignment) {
      notifications.push({
        user: existing.assignedOperator!,
        message: `Request ${request.requestNumber} was reassigned to another Operator and removed from your assignments.`,
      });
    }
    await Notification.insertMany(notifications);
    res.json({ success: true, message: isReassignment ? 'Operator reassigned' : 'Request approved', data: request });
  }),
);

router.patch(
  '/:id/reject',
  requireAuth,
  requireRole('ADMIN'),
  catchAsync(async (req, res) => {
    const id = objectId.parse(req.params.id);
    const { reason } = z.object({ reason: z.string().trim().min(3) }).parse(req.body);
    const existing = await WasteRequest.findOne({ _id: id, status: { $in: BEFORE_COLLECTION } });
    if (!existing) throw new ApiError(400, 'This request cannot be rejected now');
    const request = await WasteRequest.findOneAndUpdate(
      { _id: id, status: { $in: BEFORE_COLLECTION } },
      {
        $set: { status: 'REJECTED', rejectionReason: reason },
        $unset: { assignedOperator: 1, confirmedDate: 1, confirmedTimeSlot: 1 },
      },
      { new: true },
    );
    if (!request) throw new ApiError(400, 'This request cannot be rejected now');

    const notifications = [
      { user: request.customer, message: `Your request ${request.requestNumber} was rejected: ${reason}` },
    ];
    if (existing.assignedOperator) {
      notifications.push({
        user: existing.assignedOperator,
        message: `Request ${request.requestNumber} was rejected and removed from your assignments.`,
      });
    }
    await Notification.insertMany(notifications);
    res.json({ success: true, message: 'Request rejected', data: request });
  }),
);

// Return only the signed-in user's unread notification count
router.get(
  '/notifications/unread-count',
  requireAuth,
  catchAsync(async (req, res) => {
    const count = await Notification.countDocuments({ user: req.user!.id, isRead: false });
    res.json({ success: true, data: { count } });
  }),
);

// Each user sees only their own notifications, and opening the list marks them read
router.get(
  '/notifications/me',
  requireAuth,
  catchAsync(async (req, res) => {
    await Notification.updateMany({ user: req.user!.id, isRead: false }, { isRead: true });
    const list = await Notification.find({ user: req.user!.id }).sort({ createdAt: -1 }).limit(50);
    res.json({ success: true, data: list });
  }),
);

export default router;
