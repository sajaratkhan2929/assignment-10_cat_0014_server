import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/auth.js';
import { User } from '../models/user.model.js';
import { z } from 'zod';

const router = Router();

const operatorSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  phone: z.string().min(8),
});

router.post(
  '/operators',
  requireAuth,
  requireRole('ADMIN'),
  async (req, res) => {
    try {
      const data = operatorSchema.parse(req.body);
      // Check if user with this email already exists
      const existingUser = await User.findOne({ email: data.email });
      if (existingUser) {
        return res.status(400).json({
          success: false,
          message: 'User with this email already exists',
        });
      }
      // Create user with role OPERATOR
      const user = await User.create({
        ...data,
        role: 'OPERATOR',
        isActive: true,
      });
      res.status(201).json({
        success: true,
        message: 'Operator created successfully',
        data: user,
      });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }
);

// Get operator by ID (for admin/operator view)
router.get(
  '/operators/:id',
  requireAuth,
  requireRole('ADMIN'),
  async (req, res) => {
    try {
      const operator = await User.findById(req.params.id).select('-password');
      if (!operator) {
        return res.status(404).json({
          success: false,
          message: 'Operator not found',
        });
      }
      res.json({
        success: true,
        data: operator,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }
);

// Toggle operator status (activate/deactivate)
router.patch(
  '/operators/:id/status',
  requireAuth,
  requireRole('ADMIN'),
  async (req, res) => {
    try {
      const { isActive } = z
        .object({
          isActive: z.boolean(),
        })
        .parse(req.body);

      const operator = await User.findByIdAndUpdate(
        req.params.id,
        { isActive },
        { new: true }
      ).select('-password');

      if (!operator) {
        return res.status(404).json({
          success: false,
          message: 'Operator not found',
        });
      }

      res.json({
        success: true,
        message: isActive ? 'Operator activated' : 'Operator deactivated',
        data: operator,
      });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }
);

// Delete operator (soft delete - deactivate instead of removing)
router.delete(
  '/operators/:id',
  requireAuth,
  requireRole('ADMIN'),
  async (req, res) => {
    try {
      const operator = await User.findByIdAndUpdate(
        req.params.id,
        { isActive: false },
        { new: true }
      ).select('-password');

      if (!operator) {
        return res.status(404).json({
          success: false,
          message: 'Operator not found',
        });
      }

      res.json({
        success: true,
        message: 'Operator deactivated',
        data: operator,
      });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }
);

// Get all operators (for admin view)
router.get(
  '/operators',
  requireAuth,
  requireRole('ADMIN'),
  async (req, res) => {
    try {
      const operators = await User.find({ role: 'OPERATOR', isActive: true });
      res.json({
        success: true,
        data: operators,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }
);

export default router;