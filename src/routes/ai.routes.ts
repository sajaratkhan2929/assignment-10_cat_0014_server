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
    const groqKey = process.env.GROQ_API_KEY;
    if (!key && !groqKey) throw new ApiError(500, 'The AI assistant is not set up yet');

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
    ].join('\\n');

    // Try Gemini first, then switch to an independent provider if Gemini is unavailable.
    // Keep the total request time bounded for the Vercel function runtime.
    const primaryModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const fallbackModel = 'gemini-3.8-flash';
    const retryableStatuses = new Set([429, 500, 502, 503, 504]);
    let reply = '';

    const geminiAttempts = [
      { model: primaryModel, timeoutMs: 8_000 },
      { model: fallbackModel, timeoutMs: 8_000 },
    ];

    if (key) {
      for (const [index, attempt] of geminiAttempts.entries()) {
      try {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${attempt.model}:generateContent`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: instructions }] },
              contents: messages.map((message) => ({ role: message.role, parts: [{ text: message.text }] })),
            }),
            signal: AbortSignal.timeout(attempt.timeoutMs),
          },
        );

        const result: any = await response.json().catch(() => ({}));
        if (response.ok) {
          reply = (result.candidates?.[0]?.content?.parts ?? [])
            .map((part: any) => part.text ?? '')
            .join('')
            .trim();
          if (reply) break;
          console.warn(`Gemini attempt ${index + 1} (${attempt.model}) returned an empty response`);
        } else {
          const providerMessage = result?.error?.message || `HTTP ${response.status}`;
          console.warn(`Gemini attempt ${index + 1} (${attempt.model}) returned ${response.status}: ${providerMessage}`);
          if (!retryableStatuses.has(response.status)) break;
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown request error';
        console.warn(`Gemini attempt ${index + 1} (${attempt.model}) failed: ${message}`);
      }
    }

    }

    // Groq uses an independent OpenAI-compatible API and is only called when configured.
    if (!reply && groqKey) {
      const groqModel = process.env.GROQ_MODEL || 'openai/gpt-oss-20b';
      try {
        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${groqKey}`,
          },
          body: JSON.stringify({
            model: groqModel,
            messages: [
              { role: 'system', content: instructions },
              ...messages.map((message) => ({
                role: message.role === 'model' ? 'assistant' : 'user',
                content: message.text,
              })),
            ],
            max_completion_tokens: 700,
            temperature: 0.5,
          }),
          signal: AbortSignal.timeout(10_000),
        });

        const result: any = await response.json().catch(() => ({}));
        if (response.ok) {
          reply = result.choices?.[0]?.message?.content?.trim() || '';
          if (!reply) console.warn(`Groq fallback (${groqModel}) returned an empty response`);
        } else {
          const providerMessage = result?.error?.message || `HTTP ${response.status}`;
          console.warn(`Groq fallback (${groqModel}) returned ${response.status}: ${providerMessage}`);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown request error';
        console.warn(`Groq fallback (${groqModel}) failed: ${message}`);
      }
    }

    if (!reply) {
      throw new ApiError(503, 'The AI assistant is temporarily busy. Please try again in a moment.');
    }

    res.json({ success: true, data: { reply } });
  }),
);

export default router;
