import crypto from 'node:crypto';
import mongoose from 'mongoose';
import path from 'node:path';
import { z } from 'zod';
import { HttpError } from '../utils.js';

export const LAB_REPORT_MAX_BYTES = 5 * 1024 * 1024;
export const LAB_REPORT_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];
export const LAB_REPORT_GRIDFS_BUCKET = 'labReportFiles';

const MIME_EXTENSIONS = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
};

const parameterInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Parameter name is required').max(80, 'Parameter name must be 80 characters or fewer'),
    value: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
    unit: z.string().trim().max(20, 'Parameter unit must be 20 characters or fewer').optional().default(''),
    method: z.string().trim().max(80, 'Test method must be 80 characters or fewer').optional().default(''),
  })
  .refine((p) => p.value.length >= 1 && p.value.length <= 60, 'Parameter value is required (up to 60 characters)');

const labReportInputSchema = z.object({
  labName: z.string().trim().min(2, 'Lab name is required').max(120, 'Lab name must be 120 characters or fewer'),
  reportNumber: z.string().trim().min(1, 'Report number is required').max(80, 'Report number must be 80 characters or fewer'),
  reportedAt: z.string().trim().min(1, 'Report date is required').max(40),
  sampleDate: z.string().trim().max(40).optional().default(''),
  summary: z.string().trim().max(600, 'Summary must be 600 characters or fewer').optional().default(''),
  parameters: z.array(parameterInputSchema).max(25, 'At most 25 parameters can be recorded').optional().default([]),
  file: z.object({
    fileName: z.string().trim().min(1, 'Choose a lab report file').max(160, 'File name must be 160 characters or fewer'),
    mimeType: z.enum(LAB_REPORT_MIME_TYPES, { message: 'Lab report must be a PDF, PNG or JPEG file' }),
    // Base64 of a 5 MB file is ~6.7 MB; the decoded buffer is checked against the exact limit below.
    dataBase64: z.string().min(1, 'Choose a lab report file').max(8_000_000, 'Lab report file must be 5 MB or smaller'),
  }),
});

function parseDate(value, label) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new HttpError(422, `${label} is not a valid date`);
  if (date.getTime() > Date.now() + 24 * 60 * 60 * 1000) throw new HttpError(422, `${label} cannot be in the future`);
  return date;
}

function safeOriginalName(name) {
  const base = path.basename(String(name || '')).replace(/[^\w.\- ()]+/g, '_').trim().slice(0, 140);
  return base || 'lab-report';
}

function contentMatchesMime(buffer, mimeType) {
  if (mimeType === 'application/pdf') return buffer.subarray(0, 5).toString('latin1') === '%PDF-';
  if (mimeType === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (mimeType === 'image/jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  return false;
}

function getBucket() {
  const db = mongoose.connection?.db;
  if (!db) throw new HttpError(503, 'Lab report storage is not available');
  return new mongoose.mongo.GridFSBucket(db, { bucketName: LAB_REPORT_GRIDFS_BUCKET });
}

export function parseLabReportInput(body) {
  const parsed = labReportInputSchema.safeParse(body);
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message || 'Invalid lab report data');
  const data = parsed.data;
  const reportedAt = parseDate(data.reportedAt, 'Report date');
  let sampleDate = null;
  if (data.sampleDate) {
    sampleDate = parseDate(data.sampleDate, 'Sample date');
    if (sampleDate.getTime() > reportedAt.getTime() + 24 * 60 * 60 * 1000) {
      throw new HttpError(422, 'Sample date cannot be after the report date');
    }
  }

  const rawBase64 = data.file.dataBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(rawBase64)) throw new HttpError(422, 'Lab report file is not valid base64 data');
  const buffer = Buffer.from(rawBase64, 'base64');
  if (!buffer.length) throw new HttpError(422, 'Choose a lab report file');
  if (buffer.length > LAB_REPORT_MAX_BYTES) throw new HttpError(422, 'Lab report file must be 5 MB or smaller');
  if (!contentMatchesMime(buffer, data.file.mimeType)) {
    throw new HttpError(422, 'Lab report file content does not match its declared PDF, PNG or JPEG type');
  }

  return {
    labName: data.labName,
    reportNumber: data.reportNumber,
    reportedAt,
    sampleDate,
    summary: data.summary || '',
    parameters: data.parameters.map((p) => ({
      name: p.name,
      value: p.value,
      unit: p.unit || '',
      method: p.method || '',
    })),
    file: {
      originalName: safeOriginalName(data.file.fileName),
      mimeType: data.file.mimeType,
      buffer,
    },
  };
}

export async function saveLabReportFile({ originalName, mimeType, buffer }) {
  const bucket = getBucket();
  const internalName = `${crypto.randomBytes(18).toString('hex')}${MIME_EXTENSIONS[mimeType] || '.bin'}`;
  const upload = bucket.openUploadStream(internalName, {
    contentType: mimeType,
    metadata: { originalName, mimeType },
  });
  await new Promise((resolve, reject) => {
    upload.once('error', reject);
    upload.once('finish', resolve);
    upload.end(buffer);
  });
  return {
    fileId: upload.id,
    originalName,
    mimeType,
    sizeBytes: buffer.length,
  };
}

export async function labReportFileExists(file) {
  if (!file?.fileId) return false;
  const bucket = getBucket();
  const found = await bucket.find({ _id: file.fileId }).limit(1).toArray();
  return found.length > 0;
}

export async function deleteLabReportFile(file) {
  if (!file?.fileId) return;
  const bucket = getBucket();
  try {
    const found = await bucket.find({ _id: file.fileId }).limit(1).toArray();
    if (!found.length) return;
    await bucket.delete(file.fileId);
  } catch (err) {
    if (err?.code === 'ENOENT' || /FileNotFound|File not found/i.test(err?.message || '')) return;
    throw err;
  }
}

export async function streamLabReportFile(file, res) {
  if (!file?.fileId) throw new HttpError(404, 'No lab report file is attached to this batch');
  const bucket = getBucket();
  const found = await bucket.find({ _id: file.fileId }).limit(1).toArray();
  if (!found.length) throw new HttpError(404, 'Lab report file is unavailable');
  const downloadName = safeOriginalName(file.originalName || 'lab-report');
  res.setHeader('Content-Type', file.mimeType || found[0].contentType || 'application/octet-stream');
  res.setHeader('Content-Length', String(found[0].length));
  res.setHeader('Content-Disposition', `inline; filename="${downloadName.replace(/"/g, '')}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  await new Promise((resolve, reject) => {
    const stream = bucket.openDownloadStream(file.fileId);
    stream.once('error', reject);
    res.once('finish', resolve);
    res.once('close', resolve);
    stream.pipe(res);
  }).catch((err) => {
    if (!res.headersSent) throw err;
    res.destroy(err);
  });
}

export function serializeLabReport(report, { fileAvailable = true } = {}) {
  if (!report) return null;
  const r = typeof report.toObject === 'function' ? report.toObject() : report;
  if (!r.labName || !r.reportNumber || !r.reportedAt || !r.file?.fileId) return null;
  return {
    labName: r.labName,
    reportNumber: r.reportNumber,
    reportedAt: r.reportedAt,
    sampleDate: r.sampleDate || null,
    summary: r.summary || '',
    parameters: (r.parameters || []).map((p) => ({
      name: p.name,
      value: p.value,
      unit: p.unit || '',
      method: p.method || '',
    })),
    file: {
      originalName: r.file.originalName,
      mimeType: r.file.mimeType,
      sizeBytes: r.file.sizeBytes,
      available: fileAvailable !== false,
    },
    uploadedByName: r.uploadedByName || '',
    uploadedAt: r.uploadedAt || null,
  };
}

export async function serializeLabReportWithAvailability(report) {
  const base = serializeLabReport(report);
  if (!base) return null;
  const r = typeof report.toObject === 'function' ? report.toObject() : report;
  const fileAvailable = await labReportFileExists(r.file);
  return serializeLabReport(r, { fileAvailable });
}

export function hasLabReportOnRecord(batch) {
  return Boolean(serializeLabReport(batch?.labReport));
}
