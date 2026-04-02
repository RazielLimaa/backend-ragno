import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { isAllowedImageMimeType, persistImageUpload } from '../../utils/uploads.js';

const storefrontKey = 'main';

const bannerParamsSchema = z.object({
  bannerId: z.string().uuid(),
});

const bannerUpdateSchema = z.object({
  title: z.string().min(1).max(160).optional().nullable(),
  subtitle: z.string().min(1).max(500).optional().nullable(),
  alt: z.string().min(1).max(160).optional().nullable(),
  ctaLabel: z.string().min(1).max(80).optional().nullable(),
  ctaHref: z.string().min(1).max(500).optional().nullable(),
  isActive: z.boolean().optional(),
});

const featuredProductsSchema = z.object({
  productIds: z.array(z.string().uuid()).max(12),
});

const reorderSchema = z.object({
  order: z.array(z.string().uuid()).min(1),
});

function getMultipartFieldValue(
  fields: Record<string, unknown>,
  fieldName: string
) {
  const value = fields[fieldName];

  if (!value || Array.isArray(value) || typeof value !== 'object' || !('value' in value)) {
    return undefined;
  }

  return typeof value.value === 'string' ? value.value : undefined;
}

async function ensureStorefrontSettings(fastify: FastifyInstance) {
  return fastify.prisma.storefrontSettings.upsert({
    where: { key: storefrontKey },
    update: {},
    create: { key: storefrontKey },
  });
}

const storefrontRoutes: FastifyPluginAsync = async (fastify) => {
  const uploadDir = process.env.UPLOAD_DIR ?? './uploads';

  fastify.get('/homepage', {
    preHandler: [fastify.authenticateAdmin],
  }, async () => {
    await ensureStorefrontSettings(fastify);

    return fastify.prisma.storefrontSettings.findUnique({
      where: { key: storefrontKey },
      include: {
        heroBanners: {
          orderBy: { sortOrder: 'asc' },
        },
        featuredProducts: {
          orderBy: { sortOrder: 'asc' },
          include: {
            product: {
              include: {
                category: true,
                images: { orderBy: { sortOrder: 'asc' } },
                sizes: { orderBy: { label: 'asc' } },
              },
            },
          },
        },
      },
    });
  });

  fastify.post('/homepage/banners', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    await ensureStorefrontSettings(fastify);
    const file = await request.file();

    if (!file) {
      return reply.code(400).send({ message: 'File is required' });
    }

    if (!isAllowedImageMimeType(file.mimetype)) {
      return reply.code(400).send({ message: 'Invalid image type' });
    }

    const { url } = await persistImageUpload(file, uploadDir);

    const metadata = bannerUpdateSchema.parse({
      title: getMultipartFieldValue(file.fields, 'title'),
      subtitle: getMultipartFieldValue(file.fields, 'subtitle'),
      alt: getMultipartFieldValue(file.fields, 'alt'),
      ctaLabel: getMultipartFieldValue(file.fields, 'ctaLabel'),
      ctaHref: getMultipartFieldValue(file.fields, 'ctaHref'),
      isActive: getMultipartFieldValue(file.fields, 'isActive') === undefined
        ? undefined
        : getMultipartFieldValue(file.fields, 'isActive') === 'true',
    });

    const sortOrder = await fastify.prisma.heroBanner.count({
      where: { settingsKey: storefrontKey },
    });

    const banner = await fastify.prisma.heroBanner.create({
      data: {
        settingsKey: storefrontKey,
        imageUrl: url,
        title: metadata.title ?? undefined,
        subtitle: metadata.subtitle ?? undefined,
        alt: metadata.alt ?? undefined,
        ctaLabel: metadata.ctaLabel ?? undefined,
        ctaHref: metadata.ctaHref ?? undefined,
        isActive: metadata.isActive ?? true,
        sortOrder,
      },
    });

    return reply.code(201).send(banner);
  });

  fastify.post('/homepage/banners/:bannerId/image', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { bannerId } = bannerParamsSchema.parse(request.params);
    const file = await request.file();

    if (!file) {
      return reply.code(400).send({ message: 'File is required' });
    }

    if (!isAllowedImageMimeType(file.mimetype)) {
      return reply.code(400).send({ message: 'Invalid image type' });
    }

    const { url } = await persistImageUpload(file, uploadDir);

    const banner = await fastify.prisma.heroBanner.update({
      where: { id: bannerId },
      data: {
        imageUrl: url,
      },
    });

    return reply.send(banner);
  });

  fastify.patch('/homepage/banners/:bannerId', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { bannerId } = bannerParamsSchema.parse(request.params);
    const body = bannerUpdateSchema.parse(request.body);

    const banner = await fastify.prisma.heroBanner.update({
      where: { id: bannerId },
      data: {
        title: body.title === null ? null : body.title ?? undefined,
        subtitle: body.subtitle === null ? null : body.subtitle ?? undefined,
        alt: body.alt === null ? null : body.alt ?? undefined,
        ctaLabel: body.ctaLabel === null ? null : body.ctaLabel ?? undefined,
        ctaHref: body.ctaHref === null ? null : body.ctaHref ?? undefined,
        isActive: body.isActive,
      },
    });

    return reply.send(banner);
  });

  fastify.patch('/homepage/banners/reorder', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { order } = reorderSchema.parse(request.body);
    const bannerCount = await fastify.prisma.heroBanner.count({
      where: {
        settingsKey: storefrontKey,
        id: { in: order },
      },
    });

    if (bannerCount !== order.length) {
      return reply.code(400).send({ message: 'Invalid banner order payload' });
    }

    await Promise.all(
      order.map((bannerId, index) =>
        fastify.prisma.heroBanner.update({
          where: { id: bannerId },
          data: { sortOrder: index },
        })
      )
    );

    return reply.send({ ok: true });
  });

  fastify.delete('/homepage/banners/:bannerId', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { bannerId } = bannerParamsSchema.parse(request.params);
    await fastify.prisma.heroBanner.delete({
      where: { id: bannerId },
    });

    return reply.send({ ok: true });
  });

  fastify.put('/homepage/featured-products', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    await ensureStorefrontSettings(fastify);
    const { productIds } = featuredProductsSchema.parse(request.body);

    const uniqueProductIds = [...new Set(productIds)];
    const products = uniqueProductIds.length
      ? await fastify.prisma.product.findMany({
          where: {
            id: { in: uniqueProductIds },
            active: true,
          },
          select: { id: true },
        })
      : [];

    if (products.length !== uniqueProductIds.length) {
      return reply.code(400).send({ message: 'Only active products can be featured on the homepage' });
    }

    await fastify.prisma.$transaction([
      fastify.prisma.featuredProduct.deleteMany({
        where: { settingsKey: storefrontKey },
      }),
      ...uniqueProductIds.map((productId, index) =>
        fastify.prisma.featuredProduct.create({
          data: {
            settingsKey: storefrontKey,
            productId,
            sortOrder: index,
          },
        })
      ),
    ]);

    const featuredProducts = await fastify.prisma.featuredProduct.findMany({
      where: { settingsKey: storefrontKey },
      orderBy: { sortOrder: 'asc' },
      include: {
        product: {
          include: {
            category: true,
            images: { orderBy: { sortOrder: 'asc' } },
            sizes: { orderBy: { label: 'asc' } },
          },
        },
      },
    });

    return reply.send({ items: featuredProducts });
  });
};

export default storefrontRoutes;
