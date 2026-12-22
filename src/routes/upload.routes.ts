import express, { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { ApiError } from '../utils/ApiError.js';
import { catchAsync } from '../utils/catchAsync.js';

const router = Router();

router.post(
  '/',
  requireAuth,
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '2mb' }),
  catchAsync(async (req, res) => {
    const key = process.env.IMGBB_API_KEY;
    if (!key) throw new ApiError(500, 'Image upload is not set up yet');
    if (!Buffer.isBuffer(req.body) || !req.body.length) {
      throw new ApiError(400, 'Choose a JPG, PNG or WebP image');
    }
    const response = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      body: new URLSearchParams({ image: req.body.toString('base64') }),
      signal: AbortSignal.timeout(30_000),
    });
    const data: any = await response.json();
    if (!response.ok || !data.data?.url) throw new ApiError(502, 'Image upload failed. Please try again.');
    res.json({ success: true, data: { url: data.data.url } });
  }),
);

export default router;
