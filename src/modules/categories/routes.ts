import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

const categoryRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/', {
    preHandler: [fastify.authenticateAdmin],
  }, async () => {
    return fastify.prisma.category.findMany({ orderBy: { createdAt: 'desc' } });
  });

  fastify.post('/', {
    preHandler: [fastify.authenticateAdmin],
    schema: {
      body: z.object({
        name: z.string().min(2),
        slug: z.string().min(2),
      }),
    },
  }, async (request, reply) => {
    const { name, slug } = request.body;
    const category = await fastify.prisma.category.create({
      data: { name, slug },
    });

    return reply.code(201).send(category);
  });

  fastify.patch('/:id', {
    preHandler: [fastify.authenticateAdmin],
    schema: {
      body: z.object({
        name: z.string().min(2).optional(),
        slug: z.string().min(2).optional(),
      }),
    },
  }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { name, slug } = request.body;

    const category = await fastify.prisma.category.update({
      where: { id },
      data: { name, slug },
    });

    return reply.send(category);
  });

  fastify.delete('/:id', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { id } = request.params as { id: string };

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
