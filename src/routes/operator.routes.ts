import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/auth';
import { User } from '../models/user.model';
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