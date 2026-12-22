import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/auth.js';
import { WasteRequest } from '../models/wasteRequest.model.js';
import { User } from '../models/user.model.js';
import { z } from 'zod';

const router = Router();

const wasteRequestSchema = z.object({
  wasteCategory: z.string().min(1),
  serviceArea: z.string().min(1),
  scheduledDate: z.string().datetime(),
  quantity: z.number().int().nonnegative().default(1),
  notes: z.string().optional(),
});

router.post(
  '/',
  requireAuth,
  async (req, res) => {
    try {
      const user = req.user!;
      const data = wasteRequestSchema.parse(req.body);
      const request = await WasteRequest.create({
        customer: user.id,
        wasteCategory: data.wasteCategory,
        serviceArea: data.serviceArea,
        scheduledDate: new Date(data.scheduledDate),
        quantity: data.quantity,
        notes: data.notes,
        status: 'pending',
        isPaid: false,
        paymentStatus: 'pending',
      });
      res.status(201).json({
        success: true,
        message: 'Waste collection request created successfully',
        data: request,
      });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }
);

// Get my requests (customer)
router.get(
  '/me',
  requireAuth,
  async (req, res) => {
    try {
      const user = req.user!;
      const requests = await WasteRequest.find({
        customer: user.id,
      })
        .populate('wasteCategory')
        .populate('serviceArea')
        .sort({ createdAt: -1 });
      res.json({ success: true, data: requests });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }
);

// Get request by ID (for all roles)
router.get(
  '/:id',
  requireAuth,
  async (req, res) => {
    try {
      const user = req.user!;
      const request = await WasteRequest.findById(req.params.id)
        .populate('customer', '-password')
        .populate('wasteCategory')
        .populate('serviceArea')
        .populate('assignedOperator', '-password');

      if (!request) {
        return res.status(404).json({
          success: false,
          message: 'Request not found',
        });
      }

      // Authorization check: Only owner, admin, or assigned operator can view
      const isAdmin = user.role === 'ADMIN';
      const isOwner = (request.customer as any)._id.toString() === user.id;
      const isOperator = user.role === 'OPERATOR';

      if (!isAdmin && !isOwner && !isOperator) {
        return res.status(403).json({
          success: false,
          message: 'Access denied',
        });
      }

      res.json({
        success: true,
        data: request,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }
);

// Get all requests (admin + operator)
router.get(
  '/',
  requireAuth, requireRole('ADMIN'),
  async (req, res) => {
    try {
      const requests = await WasteRequest.find()
        .populate('customer')
        .populate('wasteCategory')
        .populate('serviceArea')
        .sort({ createdAt: -1 });
      res.json({ success: true, data: requests });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }
);

// Update request status (operator/admin)
router.patch(
  '/:id',
  requireAuth, requireRole('ADMIN'),
  async (req, res) => {
    try {
      const { status } = z
        .object({ status: z.enum(['pending', 'accepted', 'in_progress', 'completed', 'cancelled']) })
        .parse(req.body);

      const request = await WasteRequest.findByIdAndUpdate(
        req.params.id,
        { status },
        { new: true }
      );

      if (!request) {
        return res.status(404).json({
          success: false,
          message: 'Request not found',
        });
      }

      res.json({
        success: true,
        message: 'Request status updated successfully',
        data: request,
      });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }
);

export default router;