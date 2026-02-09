import { PrismaClient } from '@prisma/client';
import { FastifyPluginAsync } from 'fastify';

const prismaPlugin: FastifyPluginAsync = async (fastify) => {
  const prisma = new PrismaClient();
  await prisma.$connect();

  fastify.decorate('prisma', prisma);

  fastify.addHook('onClose', async (instance) => {
    await instance.prisma.$disconnect();
  });
};

export default prismaPlugin;

declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient;
  }
}
