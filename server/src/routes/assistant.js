import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { authRequired, validate } from '../middleware.js';
import { Household, Society } from '../models.js';
import { asyncHandler } from '../utils.js';
import { chatWithAssistant } from '../services/assistant.js';

const router = express.Router();

const messageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1, 'Message cannot be empty').max(2000, 'Message is too long'),
});

const chatSchema = z
  .object({
    messages: z.array(messageSchema).min(1, 'Send at least one message').max(16, 'Too many messages in one request'),
    page: z.string().trim().max(60).optional().default(''),
  })
  .refine((data) => data.messages[data.messages.length - 1]?.role === 'user', {
    message: 'The last message must be from you',
    path: ['messages'],
  })
  .refine((data) => data.messages.reduce((sum, m) => sum + m.content.length, 0) <= 12000, {
    message: 'Conversation is too long. Start a new chat.',
    path: ['messages'],
  });

const assistantLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: config.assistantRateLimitMax,
  keyGenerator: (req) => `assistant:${req.user?._id || 'anon'}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'You have reached the assistant limit for now. Please try again in a few minutes.' },
});

router.post(
  '/chat',
  authRequired,
  assistantLimiter,
  validate(chatSchema),
  asyncHandler(async (req, res) => {
    const [society, household] = await Promise.all([
      req.user.societyId ? Society.findById(req.user.societyId).lean() : null,
      req.user.role === 'resident'
        ? Household.findOne({ userId: req.user._id, societyId: req.user.societyId, active: true }).lean()
        : null,
    ]);
    const reply = await chatWithAssistant({
      user: req.user,
      society,
      householdCode: household?.code || '',
      messages: req.body.messages,
      page: req.body.page,
    });
    res.json({ reply, role: req.user.role, model: config.groqModel });
  })
);

export default router;
