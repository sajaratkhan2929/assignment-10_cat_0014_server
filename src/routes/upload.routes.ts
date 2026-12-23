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
    const image = req.body as Buffer;
    const isJpeg = image.length >= 3 && image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff;
    const isPng =
      image.length >= 8 &&
      image.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isWebp =
      image.length >= 12 &&
      image.toString('ascii', 0, 4) === 'RIFF' &&
      image.toString('ascii', 8, 12) === 'WEBP';
    const contentType = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
    const validImage =
      (contentType === 'image/jpeg' && isJpeg) ||
      (contentType === 'image/png' && isPng) ||
      (contentType === 'image/webp' && isWebp);
    if (!validImage) {
      throw new ApiError(400, 'The file content does not match a supported image type');
    }

    const response = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      body: new URLSearchParams({ image: image.toString('base64') }),
      signal: AbortSignal.timeout(30_000),
    });
    const data: any = await response.json();
    if (!response.ok || !data.data?.url) throw new ApiError(502, 'Image upload failed. Please try again.');
    res.json({ success: true, data: { url: data.data.url } });
  }),
);

export default router;
