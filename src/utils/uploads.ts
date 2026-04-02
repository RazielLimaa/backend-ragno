import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { MultipartFile } from '@fastify/multipart';

const imageMimeTypeExtensions: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export const allowedImageMimeTypes = new Set(Object.keys(imageMimeTypeExtensions));

export function isAllowedImageMimeType(mimeType: string) {
  return allowedImageMimeTypes.has(mimeType);
}

export function getImageExtension(mimeType: string) {
  return imageMimeTypeExtensions[mimeType];
}

export function getMaxUploadFileSizeBytes() {
  const parsedValue = Number(process.env.MAX_UPLOAD_FILE_SIZE_MB ?? 70);

  if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
    return 70 * 1024 * 1024;
  }

  return Math.floor(parsedValue * 1024 * 1024);
}

export async function persistImageUpload(
  file: MultipartFile,
  uploadDir: string,
) {
  const extension = getImageExtension(file.mimetype);

  if (!extension) {
    throw new Error('Unsupported image mime type');
  }

  await mkdir(uploadDir, { recursive: true });

  const fileName = `${randomUUID()}${extension}`;
  const filePath = join(uploadDir, fileName);
  const buffer = await file.toBuffer();

  await writeFile(filePath, buffer);

  return {
    fileName,
    filePath,
    url: `/uploads/${fileName}`,
  };
}
