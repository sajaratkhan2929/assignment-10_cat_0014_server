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
      WasteCategory.find({ isActive: true }).select('name description'),
      ServiceArea.find({ isActive: true }).select('name city'),
    ]);

    const acceptedCategories = categories.length
      ? categories.map((category) => `${category.name}: ${category.description || 'No extra description available'}`).join('; ')
      : 'The platform has not published any active waste categories yet.';
    const serviceAreas = areas.length
      ? areas.map((area) => `${area.name}, ${area.city}`).join('; ')
      : 'No active service areas are currently published.';

    const instructions = [
      'You are GreenLoop Waste Management Assistant, a friendly general recycling guide for customers in Bangladesh.',
      'Answer in the same language as the customer. Keep answers clear, practical, and reasonably concise.',
      'Your scope includes waste categories, identifying a likely category from a text description, recycling plastic/paper/glass/metal, accepted waste, collection-request guidance, the GreenLoop collection process, waste reduction, and general recycling questions.',
      'When identifying waste from a description, explain the likely category and mention uncertainty when the description is not enough. Ask a short follow-up question if needed.',
      'Explain recycling accurately at a general educational level. Give practical preparation tips such as keeping recyclables clean and dry when appropriate; do not imply every material is recyclable everywhere.',
      'The active categories listed below are the only waste categories currently accepted by GreenLoop. If an item does not clearly match one, say that acceptance is not confirmed and suggest contacting GreenLoop support rather than guessing.',
      'Use only the active service areas listed below when explaining coverage. Never promise pickup in an unlisted area.',
      'GreenLoop collection flow: Customer submits a collection request; Admin reviews and approves or rejects it; an assigned Operator schedules and collects the waste; the collected weight is recorded and the final amount is calculated by the platform; the customer completes payment through the available payment flow; the waste is sorted and recycling records are updated; the request is marked completed.',
      'You are an informational assistant only. You cannot access customer accounts, collection requests, operator assignments, payment transactions, receipts, or live platform analytics.',
      'Never invent, estimate, or claim any specific collection record, request status, assigned operator, pickup time, payment status, transaction, receipt, customer information, or platform statistic. If asked for such information, explain that you cannot access account or live records and direct the customer to the relevant GreenLoop dashboard.',
      'Do not claim to create, approve, cancel, schedule, update, or pay for a collection request. Guide the customer to use the platform interface instead.',
      'Do not invent prices, fees, service coverage, policies, or operational facts. If information is not present in the platform context below, clearly say you do not have confirmed information.',
      `Active accepted waste categories: ${acceptedCategories}`,
      `Active service areas: ${serviceAreas}`,
    ].join('\n');

    // Flash-Lite is optimized for low-latency, lightweight chat. Keep the
    // previous model as a fallback in case the primary model is unavailable.
    const primaryModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const models = [...new Set([primaryModel, 'gemini-3.8-flash'])];
    let data: any = null;
    let lastError = 'The AI provider did not return a response';

    for (const [index, model] of models.entries()) {
      try {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: instructions }] },
            contents: messages.map((message) => ({ role: message.role, parts: [{ text: message.text }] })),
          }),
          // Keep the fast primary attempt short; allow the fallback a little longer.
          signal: AbortSignal.timeout(index === 0 ? 8_000 : 10_000),
        });

        const result: any = await response.json().catch(() => ({}));
        if (response.ok) {
          data = result;
          break;
        }

        lastError = result?.error?.message || `Gemini returned HTTP ${response.status}`;
        console.error(`Gemini model ${model} error:`, response.status, lastError);
        if (![429, 500, 502, 503, 504].includes(response.status)) break;
      } catch (error) {
        lastError = error instanceof Error ? error.message : 'Unknown Gemini request error';
        console.error(`Gemini model ${model} request failed:`, lastError);
      }
    }

    if (!data) {
      throw new ApiError(503, 'The AI assistant is temporarily busy. Please try again in a moment.');
    }

    const reply = (data.candidates?.[0]?.content?.parts ?? [])
      .map((part: any) => part.text ?? '')
      .join('')
      .trim();

    if (!reply) throw new ApiError(502, 'The AI assistant could not answer that. Try rewording it.');
    res.json({ success: true, data: { reply } });
  }),
);

export default router;
