import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join, extname } from 'node:path';

const productRoutes: FastifyPluginAsync = async (fastify) => {
  const uploadDir = process.env.UPLOAD_DIR ?? './uploads';

  fastify.get('/', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request) => {
    const { search, categoryId, active } = request.query as {
      search?: string;
      categoryId?: string;
      active?: string;
    };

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
    schema: {
      body: z.object({
        name: z.string().min(2),
        slug: z.string().min(2),
        description: z.string().min(2),
        categoryId: z.string().uuid(),
        active: z.boolean().default(true),
        price: z.number().optional(),
        sku: z.string().optional(),
      }),
    },
  }, async (request, reply) => {
    const data = request.body;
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
    schema: {
      body: z.object({
        name: z.string().min(2).optional(),
        slug: z.string().min(2).optional(),
        description: z.string().min(2).optional(),
        categoryId: z.string().uuid().optional(),
        active: z.boolean().optional(),
        price: z.number().optional(),
        sku: z.string().optional(),
      }),
    },
  }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const product = await fastify.prisma.product.update({
      where: { id },
      data: request.body,
    });

    return reply.send(product);
  });

  fastify.delete('/:id', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const product = await fastify.prisma.product.update({
      where: { id },
      data: { active: false },
    });

    return reply.send(product);
  });

  fastify.post('/:id/images', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const data = await request.file();

    if (!data) {
      return reply.code(400).send({ message: 'File is required' });
    }

    await mkdir(uploadDir, { recursive: true });
    const extension = extname(data.filename) || '.jpg';
    const fileName = `${randomUUID()}${extension}`;
    const filePath = join(uploadDir, fileName);
    const buffer = await data.toBuffer();
    await writeFile(filePath, buffer);

    const url = `/uploads/${fileName}`;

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
    const { imageId } = request.params as { imageId: string };

    await fastify.prisma.productImage.delete({
      where: { id: imageId },
    });

    return reply.send({ ok: true });
  });

  fastify.patch('/:id/images/reorder', {
    preHandler: [fastify.authenticateAdmin],
    schema: {
      body: z.object({
        order: z.array(z.string().uuid()),
      }),
    },
  }, async (request, reply) => {
    const { order } = request.body;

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
    schema: {
      body: z.object({
        label: z.string().min(1),
        measurements: z.record(z.string(), z.number()),
        stock: z.number().int().optional(),
      }),
    },
  }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const size = await fastify.prisma.productSize.create({
      data: {
        productId: id,
        label: request.body.label,
        measurements: request.body.measurements,
        stock: request.body.stock,
      },
    });

    return reply.code(201).send(size);
  });

  fastify.patch('/:id/sizes/:sizeId', {
    preHandler: [fastify.authenticateAdmin],
    schema: {
      body: z.object({
        label: z.string().min(1).optional(),
        measurements: z.record(z.string(), z.number()).optional(),
        stock: z.number().int().optional(),
      }),
    },
  }, async (request, reply) => {
    const { sizeId } = request.params as { sizeId: string };
    const size = await fastify.prisma.productSize.update({
      where: { id: sizeId },
      data: request.body,
    });

    return reply.send(size);
  });

  fastify.delete('/:id/sizes/:sizeId', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { sizeId } = request.params as { sizeId: string };
    await fastify.prisma.productSize.delete({ where: { id: sizeId } });
    return reply.send({ ok: true });
  });
};

export default productRoutes;
