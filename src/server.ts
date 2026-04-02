import './load-env.js';
import cors from '@fastify/cors';
import Fastify from 'fastify';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ZodError } from 'zod';
import prismaPlugin from './plugins/prisma.js';
import authPlugin from './plugins/auth.js';
import authRoutes from './modules/auth/routes.js';
import categoryRoutes from './modules/categories/routes.js';
import dashboardRoutes from './modules/dashboard/routes.js';
import lookbookRoutes from './modules/lookbook/routes.js';
import orderRoutes from './modules/orders/routes.js';
import productRoutes from './modules/products/routes.js';
import storeRoutes from './modules/store/routes.js';
import storefrontRoutes from './modules/storefront/routes.js';
import { getMaxUploadFileSizeBytes } from './utils/uploads.js';

const uploadDir = process.env.UPLOAD_DIR ?? './uploads';
const uploadRoot = join(process.cwd(), uploadDir);
const allowedOrigins = (process.env.CORS_ORIGIN
  ?? 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
const maxUploadFileSizeBytes = getMaxUploadFileSizeBytes();

mkdirSync(uploadRoot, { recursive: true });

const app = Fastify({ logger: true });

app.get('/healthz', async () => ({
  status: 'ok',
}));

await app.register(cors, {
  credentials: true,
  origin(origin, callback) {
    if (!origin) {
      return callback(null, true);
    }

    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(new Error('Origin not allowed by CORS'), false);
  },
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
});

await app.register(multipart, {
  limits: {
    fileSize: maxUploadFileSizeBytes,
    files: 1,
    parts: 12,
  },
  throwFileSizeLimit: true,
});
await app.register(fastifyStatic, {
  root: uploadRoot,
  prefix: '/uploads/',
});
await app.register(prismaPlugin);
await app.register(authPlugin);

app.setErrorHandler((error, request, reply) => {
  const errorCode = (error as { code?: string }).code;

  if (error instanceof ZodError) {
    return reply.code(400).send({
      message: 'Validation error',
      issues: error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  if (errorCode === 'P2002') {
    return reply.code(409).send({ message: 'Resource already exists' });
  }

  if (errorCode === 'P2025') {
    return reply.code(404).send({ message: 'Resource not found' });
  }

  if (errorCode === 'P2003') {
    return reply.code(400).send({ message: 'Related resource not found' });
  }

  if (
    error instanceof app.multipartErrors.RequestFileTooLargeError
    || errorCode === 'FST_REQ_FILE_TOO_LARGE'
  ) {
    return reply.code(413).send({ message: 'Image exceeds the upload size limit' });
  }

  if (
    error instanceof app.multipartErrors.FilesLimitError
    || error instanceof app.multipartErrors.FieldsLimitError
    || error instanceof app.multipartErrors.PartsLimitError
    || errorCode === 'FST_FILES_LIMIT'
    || errorCode === 'FST_FIELDS_LIMIT'
    || errorCode === 'FST_PARTS_LIMIT'
  ) {
    return reply.code(400).send({ message: 'Invalid multipart upload payload' });
  }

  if (errorCode === 'FST_INVALID_MULTIPART_CONTENT_TYPE') {
    return reply.code(400).send({ message: 'Request must use multipart/form-data' });
  }

  request.log.error(error);
  return reply.code(500).send({ message: 'Internal server error' });
});

await app.register(storeRoutes, { prefix: '/store' });
await app.register(authRoutes, { prefix: '/admin/auth' });
await app.register(categoryRoutes, { prefix: '/admin/categories' });
await app.register(lookbookRoutes, { prefix: '/admin/lookbook' });
await app.register(productRoutes, { prefix: '/admin/products' });
await app.register(orderRoutes, { prefix: '/admin/orders' });
await app.register(dashboardRoutes, { prefix: '/admin/dashboard' });
await app.register(storefrontRoutes, { prefix: '/admin/storefront' });

const port = Number(process.env.PORT ?? 3000);

app.listen({ port, host: '0.0.0.0' }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});
