import { FastifyPluginAsync } from 'fastify';
import fastifyJwt from '@fastify/jwt';

const authPlugin: FastifyPluginAsync = async (fastify) => {
  const accessSecret = process.env.JWT_ACCESS_SECRET ?? 'access-secret';

  await fastify.register(fastifyJwt, {
    secret: accessSecret,
  });

  fastify.decorate('authenticateAdmin', async (request, reply) => {
    try {
      await request.jwtVerify();
    } catch (error) {
      reply.code(401).send({ message: 'Unauthorized' });
      return;
    }

    if (request.user.role !== 'ADMIN') {
      reply.code(403).send({ message: 'Forbidden' });
    }
  });
};

export default authPlugin;

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; role: string; email: string };
    user: { sub: string; role: string; email: string };
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    authenticateAdmin: (request: any, reply: any) => Promise<void>;
  }
}
