import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { config } from '../config.js';
import { HttpError } from '../utils.js';

export const LAB_REPORT_MAX_BYTES = 3 * 1024 * 1024;
export const LAB_REPORT_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];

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
    dataBase64: z.string().min(1, 'Choose a lab report file').max(4_500_000, 'Lab report file must be 3 MB or smaller'),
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
  if (buffer.length > LAB_REPORT_MAX_BYTES) throw new HttpError(422, 'Lab report file must be 3 MB or smaller');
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
  const dir = path.resolve(config.labReportsDir);
  await fs.mkdir(dir, { recursive: true });
  const storedName = `${crypto.randomBytes(18).toString('hex')}${MIME_EXTENSIONS[mimeType] || '.bin'}`;
  await fs.writeFile(path.join(dir, storedName), buffer);
  return { storedName, originalName, mimeType, sizeBytes: buffer.length };
}

export function labReportFilePath(file) {
  if (!file?.storedName) return null;
  const dir = path.resolve(config.labReportsDir);
  const resolved = path.resolve(dir, file.storedName);
  if (!resolved.startsWith(dir + path.sep)) throw new HttpError(400, 'Invalid lab report file path');
  return resolved;
}

export async function deleteLabReportFile(file) {
  const target = labReportFilePath(file);
  if (!target) return;
  try {
    await fs.unlink(target);
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
  }
}

export function serializeLabReport(report) {
  if (!report) return null;
  const r = typeof report.toObject === 'function' ? report.toObject() : report;
  if (!r.labName || !r.reportNumber || !r.reportedAt || !r.file?.storedName) return null;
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
    },
    uploadedByName: r.uploadedByName || '',
    uploadedAt: r.uploadedAt || null,
  };
}

export function hasLabReportOnRecord(batch) {
  return Boolean(serializeLabReport(batch?.labReport));
}
