import { Router } from 'express';
import { ServiceArea } from '../models/serviceArea.model.js';
import { WasteCategory } from '../models/wasteCategory.model.js';
import { catchAsync } from '../utils/catchAsync.js';

const router = Router();

// Safe to show to visitors: active categories and areas only
router.get(
  '/home',
  catchAsync(async (_req, res) => {
    const [categories, areas] = await Promise.all([
      WasteCategory.find({ isActive: true }).select('name description imageUrl examples pricePerKg').sort({ name: 1 }),
      ServiceArea.find({ isActive: true }).select('name city').sort({ name: 1 }),
    ]);
    res.json({ success: true, data: { categories, areas } });
  }),
);

export default router;
