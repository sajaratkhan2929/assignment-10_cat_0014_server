import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middlewares/auth.js';
import { ServiceArea } from '../models/serviceArea.model.js';
import { WasteCategory } from '../models/wasteCategory.model.js';
import { ApiError } from '../utils/ApiError.js';
import { catchAsync } from '../utils/catchAsync.js';

const router = Router();

const chatSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(['user', 'model']), text: z.string().trim().min(1).max(4000) }))
    .min(1)
    .max(20),
});

router.post(
  '/chat',
  requireAuth,
  catchAsync(async (req, res) => {
    const { messages } = chatSchema.parse(req.body);
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new ApiError(500, 'The AI assistant is not set up yet');

    const [categories, areas] = await Promise.all([
      WasteCategory.find({ isActive: true }).select('name description pricePerKg'),
      ServiceArea.find({ isActive: true }).select('name city'),
    ]);
    const instructions = [
      'You are the GreenLoop assistant for a waste collection and recycling platform in Bangladesh.',
      'Answer only about waste sorting, recycling, pickups and using GreenLoop. Keep answers short and reply in the language the user writes in.',
      'Use only the prices and areas below. If you do not know something, say so.',
      `Categories: ${categories.map((c) => `${c.name} (BDT ${c.pricePerKg}/kg): ${c.description}`).join('; ')}`,
      `Service areas: ${areas.map((a) => `${a.name}, ${a.city}`).join('; ')}`,
      'Pickup steps: Request pickup, Admin approval, Operator schedules and collects, customer pays with SSLCommerz, recycling, completed.',
    ].join('\n');

    const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: instructions }] },
        contents: messages.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const data: any = await response.json();
    if (!response.ok) {
      console.error('Gemini error:', response.status, data?.error?.message);
      throw new ApiError(502, 'The AI assistant could not answer. Please try again.');
    }
    const reply = (data.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? '').join('').trim();
    if (!reply) throw new ApiError(502, 'The AI assistant could not answer that. Try rewording it.');
    res.json({ success: true, data: { reply } });
  }),
);

export default router;
