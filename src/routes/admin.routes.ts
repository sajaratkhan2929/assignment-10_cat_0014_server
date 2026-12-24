import { WasteRequest } from '../models/wasteRequest.model.js';
import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/auth.js';
import { WasteCategory } from '../models/wasteCategory.model.js';
import { ServiceArea } from '../models/serviceArea.model.js';
import { RecyclingCenter } from '../models/recyclingCenter.model.js';
import { z } from 'zod';

const router = Router();

// --- Waste Categories ---

const wasteCategorySchema = z.object({
  name: z.string().trim().min(2),
  description: z.string().trim().min(1),
  imageUrl: z.string().url(),
  examples: z.array(z.string().trim().min(1)).min(1),
  pricePerKg: z.number().nonnegative(),
  isActive: z.boolean().optional(),
});

router.post(
  '/waste-categories',
  requireAuth,
  requireRole('ADMIN'),
  async (req, res) => {
    try {
      const data = wasteCategorySchema.parse(req.body);
      const category = await WasteCategory.create(data);
      res.status(201).json({
        success: true,
        message: 'Waste category created successfully',
        data: category,
      });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }
);

router.get('/waste-categories', requireAuth, requireRole('ADMIN'), async (req, res) => {
  try {
    const categories = await WasteCategory.find();
    res.json({ success: true, data: categories });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

router.patch(
  '/waste-categories/:id',
  requireAuth,
  requireRole('ADMIN'),
  async (req, res) => {
    try {
      const data = wasteCategorySchema.partial().parse(req.body);
      const category = await WasteCategory.findByIdAndUpdate(req.params.id, data, {
        new: true,
        runValidators: true,
      });
      if (!category) {
        return res
          .status(404)
          .json({ success: false, message: 'Category not found' });
      }
      res.json({
        success: true,
        message: 'Waste category updated successfully',
        data: category,
      });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }
);

// --- Service Areas ---

const serviceAreaSchema = z.object({
  name: z.string().min(2),
  city: z.string().trim().min(2),
  district: z.string().trim().min(2),
  description: z.string().trim().min(1),
  isActive: z.boolean().optional(),
});

router.post(
  '/service-areas',
  requireAuth,
  requireRole('ADMIN'),
  async (req, res) => {
    try {
      const data = serviceAreaSchema.parse(req.body);
      const area = await ServiceArea.create(data);
      res.status(201).json({
        success: true,
        message: 'Service area created successfully',
        data: area,
      });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }
);

router.get('/service-areas', requireAuth, requireRole('ADMIN'), async (req, res) => {
  try {
    const areas = await ServiceArea.find();
    res.json({ success: true, data: areas });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// --- Recycling Centers ---

const recyclingCenterSchema = z.object({
  name: z.string().min(2),
  city: z.string(),
  address: z.string().trim().min(3),
  acceptedCategories: z.array(z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid category ID')).min(1),
  isActive: z.boolean().optional(),
});

router.post(
  '/recycling-centers',
  requireAuth,
  requireRole('ADMIN'),
  async (req, res) => {
    try {
      const data = recyclingCenterSchema.parse(req.body);
      const center = await RecyclingCenter.create(data);
      res.status(201).json({
        success: true,
        message: 'Recycling center created successfully',
        data: center,
      });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }
);

router.get('/recycling-centers', requireAuth, requireRole('ADMIN', 'OPERATOR'), async (req, res) => {
  try {
    const centers = await RecyclingCenter.find().populate('acceptedCategories');
    res.json({ success: true, data: centers });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});


router.patch('/recycling-centers/:id', requireAuth, requireRole('ADMIN'), async (req, res) => {
  try {
    const data = recyclingCenterSchema.partial().parse(req.body);
    const center = await RecyclingCenter.findByIdAndUpdate(req.params.id, data, { new: true, runValidators: true }).populate('acceptedCategories');
    if (!center) return res.status(404).json({ success: false, message: 'Recycling center not found' });
    res.json({ success: true, message: 'Recycling center updated', data: center });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.patch('/service-areas/:id', requireAuth, requireRole('ADMIN'), async (req, res) => {
  try {
    const area = await ServiceArea.findByIdAndUpdate(req.params.id, serviceAreaSchema.partial().parse(req.body), { new: true, runValidators: true });
    if (!area) return res.status(404).json({ success: false, message: 'Area not found' });
    res.json({ success: true, message: 'Area updated', data: area });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

// Unused records are deleted. Records already used by a request are only deactivated.
const removeOrDeactivate = (model: any, usedIn: string) => async (req: any, res: any) => {
  try {
    const { id } = req.params;
    if (await WasteRequest.exists({ [usedIn]: id })) {
      await model.findByIdAndUpdate(id, { isActive: false });
      return res.json({ success: true, message: 'In use, so it was deactivated' });
    }
    await model.findByIdAndDelete(id);
    res.json({ success: true, message: 'Deleted' });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};
router.delete('/waste-categories/:id', requireAuth, requireRole('ADMIN'), removeOrDeactivate(WasteCategory, 'items.category'));
router.delete('/service-areas/:id', requireAuth, requireRole('ADMIN'), removeOrDeactivate(ServiceArea, 'serviceArea'));

export default router;
