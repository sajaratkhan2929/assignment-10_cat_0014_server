import { Router } from 'express';
import { requireAuth } from '../middlewares/auth';
import { WasteRequest } from '../models/wasteRequest.model';
import { User } from '../models/user.model';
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
  '/requests',
  requireAuth,
  async (req, res) => {
    try {
      const data = wasteRequestSchema.parse(req.body);
      const request = await WasteRequest.create({
        customer: req.user.id,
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
  '/requests/me',
  requireAuth,
  async (req, res) => {
    try {
      const requests = await WasteRequest.find({
        customer: req.user.id,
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

// Get all requests (admin + operator)
router.get(
  '/requests',
  requireAuth,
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
  '/requests/:id',
  requireAuth,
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