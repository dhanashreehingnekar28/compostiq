import mongoose from 'mongoose';

export class HttpError extends Error {
  constructor(status, message, details = undefined) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const round = (value, places = 2) => {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return null;
  const factor = 10 ** places;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
};

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const normalizePhone = (value = '') => {
  const trimmed = String(value).trim();
  const plus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  return `${plus ? '+' : ''}${digits}`;
};

export const normalizeEmail = (value) => {
  if (!value) return null;
  const v = String(value).trim().toLowerCase();
  return v || null;
};

export const startOfDay = (date = new Date()) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
};

export const endOfDay = (date = new Date()) => {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
};

export const dayKey = (date = new Date()) => new Date(date).toISOString().slice(0, 10);
export const monthKey = (date = new Date()) => new Date(date).toISOString().slice(0, 7);

export const escapeRegex = (value = '') => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const isValidId = (id) => mongoose.Types.ObjectId.isValid(String(id || ''));

export const csvEscape = (value) => {
  if (value === null || value === undefined) return '';
  const str = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return `"${str.replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
};

export const parsePagination = (query, defaultLimit = 25, maxLimit = 200) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, Number.parseInt(query.limit, 10) || defaultLimit));
  return { page, limit, skip: (page - 1) * limit };
};

export const haversineKm = (a, b) => {
  if (!a || !b || a.lat == null || a.lng == null || b.lat == null || b.lng == null) return null;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return round(2 * R * Math.asin(Math.sqrt(h)), 1);
};

export const safeUser = (user, society = null, household = null) => {
  if (!user) return null;
  return {
    id: String(user._id),
    name: user.name,
    role: user.role,
    email: user.email || '',
    phone: user.phone,
    organisation: user.organisation || '',
    societyId: user.societyId ? String(user.societyId) : null,
    society: society
      ? { id: String(society._id), name: society.name, code: society.code, area: society.area, city: society.city }
      : null,
    householdCode: household ? household.code : null,
    addresses: (user.addresses || []).map((a) => ({
      id: String(a._id),
      label: a.label,
      line1: a.line1,
      line2: a.line2,
      city: a.city,
      state: a.state,
      pincode: a.pincode,
      lat: a.lat,
      lng: a.lng,
      isDefault: a.isDefault,
    })),
  };
};

export const pick = (obj, keys) => {
  const out = {};
  for (const key of keys) if (obj[key] !== undefined) out[key] = obj[key];
  return out;
};

export const validatePhoto = (photo) => {
  if (!photo || typeof photo !== 'object') throw new HttpError(422, 'Invalid photo');
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(photo.dataUrl || '');
  if (!match) throw new HttpError(422, 'Photos must be JPEG, PNG or WebP');
  const contentType = match[1];
  const buffer = Buffer.from(match[2], 'base64');
  const maxBytes = 1_200_000;
  if (buffer.length === 0) throw new HttpError(422, 'Photo is empty');
  if (buffer.length > maxBytes) throw new HttpError(422, 'Each photo must be 1.2 MB or smaller');
  return { dataUrl: photo.dataUrl, contentType, size: buffer.length };
};
