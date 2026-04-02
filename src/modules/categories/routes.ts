import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

const categoryBodySchema = z.object({
  name: z.string().min(2).max(80),
  slug: z.string().min(2).max(80),
});

const categoryUpdateSchema = categoryBodySchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'At least one field is required' }
);

const categoryParamsSchema = z.object({
  id: z.string().uuid(),
});

const reorderCategoriesSchema = z.object({
  order: z.array(z.string().uuid()).min(1),
});

const categoryRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/', {
    preHandler: [fastify.authenticateAdmin],
  }, async () => {
    return fastify.prisma.category.findMany({
      orderBy: [
        { sortOrder: 'asc' },
        { createdAt: 'asc' },
      ],
    });
  });

  fastify.post('/', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { name, slug } = categoryBodySchema.parse(request.body);
    const sortOrder = await fastify.prisma.category.count();
    const category = await fastify.prisma.category.create({
      data: { name, slug, sortOrder },
    });

    return reply.code(201).send(category);
  });

  fastify.patch('/reorder', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { order } = reorderCategoriesSchema.parse(request.body);
    const uniqueIds = [...new Set(order)];

    if (uniqueIds.length !== order.length) {
      return reply.code(400).send({ message: 'Category order contains duplicates' });
    }

    const categoryCount = await fastify.prisma.category.count({
      where: {
        id: { in: uniqueIds },
      },
    });

    if (categoryCount !== uniqueIds.length) {
      return reply.code(400).send({ message: 'Invalid category order payload' });
    }

    await fastify.prisma.$transaction(
      uniqueIds.map((categoryId, index) =>
        fastify.prisma.category.update({
          where: { id: categoryId },
          data: { sortOrder: index },
        })
      )
    );

    return reply.send({ ok: true });
  });

  fastify.patch('/:id', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { id } = categoryParamsSchema.parse(request.params);
    const { name, slug } = categoryUpdateSchema.parse(request.body);

    const category = await fastify.prisma.category.update({
      where: { id },
      data: { name, slug },
    });

    return reply.send(category);
  });

  fastify.delete('/:id', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { id } = categoryParamsSchema.parse(request.params);

    const productCount = await fastify.prisma.product.count({
      where: { categoryId: id },
    });

    if (productCount > 0) {
      return reply.code(400).send({ message: 'Category has products' });
    }

    await fastify.prisma.category.delete({ where: { id } });
    return reply.send({ ok: true });
  });
};

export default categoryRoutes;
