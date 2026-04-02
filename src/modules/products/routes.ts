import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { isAllowedImageMimeType, persistImageUpload } from '../../utils/uploads.js';

const productParamsSchema = z.object({
  id: z.string().uuid(),
});

const productImageParamsSchema = z.object({
  id: z.string().uuid(),
  imageId: z.string().uuid(),
});

const productSizeParamsSchema = z.object({
  id: z.string().uuid(),
  sizeId: z.string().uuid(),
});

const productQuerySchema = z.object({
  search: z.string().trim().min(1).optional(),
  categoryId: z.string().uuid().optional(),
  active: z.enum(['true', 'false']).optional(),
});

const productBodySchema = z.object({
  name: z.string().min(2).max(120),
  slug: z.string().min(2).max(120),
  description: z.string().min(2).max(4000),
  categoryId: z.string().uuid(),
  active: z.boolean().default(true),
  price: z.number().nonnegative().optional(),
  sku: z.string().min(1).max(80).optional(),
});

const productUpdateSchema = productBodySchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'At least one field is required' }
);

const imageReorderSchema = z.object({
  order: z.array(z.string().uuid()).min(1),
});

const sizeBodySchema = z.object({
  label: z.string().min(1).max(60),
  measurements: z.record(z.string().min(1), z.number().nonnegative()),
  stock: z.number().int().min(0).optional(),
});

const sizeUpdateSchema = sizeBodySchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'At least one field is required' }
);

const productRoutes: FastifyPluginAsync = async (fastify) => {
  const uploadDir = process.env.UPLOAD_DIR ?? './uploads';

  fastify.get('/', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request) => {
    const { search, categoryId, active } = productQuerySchema.parse(request.query);

    return fastify.prisma.product.findMany({
      where: {
        categoryId: categoryId || undefined,
        active: active === undefined ? undefined : active === 'true',
        OR: search
          ? [
              { name: { contains: search, mode: 'insensitive' } },
              { slug: { contains: search, mode: 'insensitive' } },
            ]
          : undefined,
      },
      include: {
        images: { orderBy: { sortOrder: 'asc' } },
        sizes: true,
        category: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  });

  fastify.post('/', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const data = productBodySchema.parse(request.body);
    const product = await fastify.prisma.product.create({
      data: {
        name: data.name,
        slug: data.slug,
        description: data.description,
        categoryId: data.categoryId,
        active: data.active,
        price: data.price,
        sku: data.sku,
      },
    });

    return reply.code(201).send(product);
  });

  fastify.patch('/:id', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { id } = productParamsSchema.parse(request.params);
    const data = productUpdateSchema.parse(request.body);

    const product = await fastify.prisma.product.update({
      where: { id },
      data,
    });

    return reply.send(product);
  });

  fastify.delete('/:id', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { id } = productParamsSchema.parse(request.params);
    const product = await fastify.prisma.product.update({
      where: { id },
      data: { active: false },
    });

    return reply.send(product);
  });

  fastify.post('/:id/images', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { id } = productParamsSchema.parse(request.params);
    const data = await request.file();

    if (!data) {
      return reply.code(400).send({ message: 'File is required' });
    }

    if (!isAllowedImageMimeType(data.mimetype)) {
      return reply.code(400).send({ message: 'Invalid image type' });
    }

    await fastify.prisma.product.findUniqueOrThrow({
      where: { id },
      select: { id: true },
    });

    const { url } = await persistImageUpload(data, uploadDir);

    const image = await fastify.prisma.productImage.create({
      data: {
        productId: id,
        url,
      },
    });

    return reply.code(201).send(image);
  });

  fastify.delete('/:id/images/:imageId', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { id, imageId } = productImageParamsSchema.parse(request.params);

    const image = await fastify.prisma.productImage.findFirst({
      where: { id: imageId, productId: id },
      select: { id: true },
    });

    if (!image) {
      return reply.code(404).send({ message: 'Image not found' });
    }

    await fastify.prisma.productImage.delete({
      where: { id: imageId },
    });

    return reply.send({ ok: true });
  });

  fastify.patch('/:id/images/reorder', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { id } = productParamsSchema.parse(request.params);
    const { order } = imageReorderSchema.parse(request.body);

    const imageCount = await fastify.prisma.productImage.count({
      where: {
        productId: id,
        id: { in: order },
      },
    });

    if (imageCount !== order.length) {
      return reply.code(400).send({ message: 'Invalid image order payload' });
    }

    await Promise.all(
      order.map((imageId, index) =>
        fastify.prisma.productImage.update({
          where: { id: imageId },
          data: { sortOrder: index },
        })
      )
    );

    return reply.send({ ok: true });
  });

  fastify.post('/:id/sizes', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { id } = productParamsSchema.parse(request.params);
    const body = sizeBodySchema.parse(request.body);
    const size = await fastify.prisma.productSize.create({
      data: {
        productId: id,
        label: body.label,
        measurements: body.measurements,
        stock: body.stock,
      },
    });

    return reply.code(201).send(size);
  });

  fastify.patch('/:id/sizes/:sizeId', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { id, sizeId } = productSizeParamsSchema.parse(request.params);
    const body = sizeUpdateSchema.parse(request.body);

    const sizeExists = await fastify.prisma.productSize.findFirst({
      where: { id: sizeId, productId: id },
      select: { id: true },
    });

    if (!sizeExists) {
      return reply.code(404).send({ message: 'Size not found' });
    }

    const size = await fastify.prisma.productSize.update({
      where: { id: sizeId },
      data: body,
    });

    return reply.send(size);
  });

  fastify.delete('/:id/sizes/:sizeId', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { id, sizeId } = productSizeParamsSchema.parse(request.params);

    const size = await fastify.prisma.productSize.findFirst({
      where: { id: sizeId, productId: id },
      select: { id: true },
    });

    if (!size) {
      return reply.code(404).send({ message: 'Size not found' });
    }

    await fastify.prisma.productSize.delete({ where: { id: sizeId } });
    return reply.send({ ok: true });
  });
};

export default productRoutes;
