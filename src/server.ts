import Fastify from 'fastify';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { ZodTypeProvider } from '@fastify/type-provider-zod';
import { join } from 'node:path';
import prismaPlugin from './plugins/prisma.js';
import authPlugin from './plugins/auth.js';
import authRoutes from './modules/auth/routes.js';
import categoryRoutes from './modules/categories/routes.js';
import productRoutes from './modules/products/routes.js';

const uploadDir = process.env.UPLOAD_DIR ?? './uploads';

const app = Fastify({ logger: true }).withTypeProvider<ZodTypeProvider>();

await app.register(multipart);
await app.register(fastifyStatic, {
  root: join(process.cwd(), uploadDir),
  prefix: '/uploads/',
});
await app.register(prismaPlugin);
await app.register(authPlugin);

await app.register(authRoutes, { prefix: '/admin/auth' });
await app.register(categoryRoutes, { prefix: '/admin/categories' });
await app.register(productRoutes, { prefix: '/admin/products' });

const port = Number(process.env.PORT ?? 3000);

app.listen({ port, host: '0.0.0.0' }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});
