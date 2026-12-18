import express from 'express';
import { Notification } from '../models.js';
import { authRequired } from '../middleware.js';
import { HttpError, asyncHandler, isValidId } from '../utils.js';

const router = express.Router();
router.use(authRequired);

router.get('/', asyncHandler(async (req, res) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
  const query = { userId: req.user._id };
  if (req.query.unreadOnly === 'true') query.read = false;
  const [items, unread] = await Promise.all([
    Notification.find(query).sort({ createdAt: -1 }).limit(limit).lean(),
    Notification.countDocuments({ userId: req.user._id, read: false }),
  ]);
  res.json({
    notifications: items.map((n) => ({
      id: String(n._id),
      type: n.type,
      title: n.title,
      body: n.body,
      link: n.link,
      read: n.read,
      createdAt: n.createdAt,
    })),
    unread,
  });
}));

router.post('/read-all', asyncHandler(async (req, res) => {
  await Notification.updateMany({ userId: req.user._id, read: false }, { $set: { read: true } });
  res.json({ ok: true, unread: 0 });
}));

router.post('/:id/read', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Notification not found');
  const updated = await Notification.findOneAndUpdate(
    { _id: req.params.id, userId: req.user._id },
    { $set: { read: true } },
    { new: true }
  ).lean();
  if (!updated) throw new HttpError(404, 'Notification not found');
  const unread = await Notification.countDocuments({ userId: req.user._id, read: false });
  res.json({ ok: true, unread });
}));

export default router;
