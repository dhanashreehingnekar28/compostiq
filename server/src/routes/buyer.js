import express from 'express';
import { z } from 'zod';
import { Society, User } from '../models.js';
import { authRequired, requireRole } from '../middleware.js';
import { HttpError, asyncHandler, normalizeEmail, safeUser } from '../utils.js';
import { writeAudit } from '../services/core.js';

const router = express.Router();
router.use(authRequired, requireRole('resident', 'buyer'));

async function me(user) {
  const society = user.societyId ? await Society.findById(user.societyId).lean() : null;
  return safeUser(user, society);
}

router.get('/profile', asyncHandler(async (req, res) => {
  res.json({ user: await me(req.user) });
}));

const profileSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(80).optional(),
  organisation: z.string().trim().max(120).optional(),
  email: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().email('Enter a valid email').nullable().optional()),
});

router.put('/profile', asyncHandler(async (req, res) => {
  const parsed = profileSchema.safeParse(req.body || {});
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message || 'Invalid profile');
  const user = await User.findById(req.user._id);
  if (parsed.data.name !== undefined) user.name = parsed.data.name;
  if (parsed.data.organisation !== undefined) user.organisation = parsed.data.organisation;
  if (parsed.data.email !== undefined) {
    const email = normalizeEmail(parsed.data.email) || undefined;
    if (email) {
      const exists = await User.findOne({ email, _id: { $ne: user._id } }).lean();
      if (exists) throw new HttpError(409, 'That email is already in use');
    }
    user.email = email;
  }
  await user.save();
  await writeAudit({ req, action: 'profile.update', targetType: 'User', targetId: user._id });
  res.json({ user: await me(user) });
}));

const addressSchema = z.object({
  label: z.string().trim().max(40).optional().default('Address'),
  line1: z.string().trim().min(3, 'Address line is required').max(160),
  line2: z.string().trim().max(160).optional().default(''),
  city: z.string().trim().min(2, 'City is required').max(80),
  state: z.string().trim().max(80).optional().default(''),
  pincode: z.string().trim().max(12).optional().default(''),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  isDefault: z.boolean().optional(),
});

router.post('/addresses', asyncHandler(async (req, res) => {
  const parsed = addressSchema.safeParse(req.body || {});
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message || 'Invalid address');
  const user = await User.findById(req.user._id);
  if (user.addresses.length >= 6) throw new HttpError(409, 'You can save up to 6 addresses');
  const makeDefault = parsed.data.isDefault || user.addresses.length === 0;
  if (makeDefault) user.addresses.forEach((a) => { a.isDefault = false; });
  user.addresses.push({ ...parsed.data, isDefault: makeDefault });
  await user.save();
  await writeAudit({ req, action: 'address.create', targetType: 'User', targetId: user._id });
  res.status(201).json({ user: await me(user) });
}));

router.put('/addresses/:id', asyncHandler(async (req, res) => {
  const parsed = addressSchema.partial().safeParse(req.body || {});
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message || 'Invalid address');
  const user = await User.findById(req.user._id);
  const addr = user.addresses.id(req.params.id);
  if (!addr) throw new HttpError(404, 'Address not found');
  Object.assign(addr, parsed.data);
  if (parsed.data.isDefault) user.addresses.forEach((a) => { a.isDefault = String(a._id) === String(addr._id); });
  await user.save();
  res.json({ user: await me(user) });
}));

router.post('/addresses/:id/default', asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  const addr = user.addresses.id(req.params.id);
  if (!addr) throw new HttpError(404, 'Address not found');
  user.addresses.forEach((a) => { a.isDefault = String(a._id) === String(addr._id); });
  await user.save();
  res.json({ user: await me(user) });
}));

router.delete('/addresses/:id', asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  const addr = user.addresses.id(req.params.id);
  if (!addr) throw new HttpError(404, 'Address not found');
  const wasDefault = addr.isDefault;
  addr.deleteOne();
  if (wasDefault && user.addresses.length) user.addresses[0].isDefault = true;
  await user.save();
  res.json({ user: await me(user) });
}));

export default router;
