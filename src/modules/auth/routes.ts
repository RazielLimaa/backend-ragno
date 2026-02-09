import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import bcrypt from 'bcryptjs';

const authRoutes: FastifyPluginAsync = async (fastify) => {
  const refreshSecret = process.env.JWT_REFRESH_SECRET ?? 'refresh-secret';
  const accessTtl = process.env.JWT_ACCESS_TTL ?? '15m';
  const refreshTtl = process.env.JWT_REFRESH_TTL ?? '7d';

  fastify.post('/login', {
    schema: {
      body: z.object({
        email: z.string().email(),
        password: z.string().min(6),
      }),
    },
  }, async (request, reply) => {
    const { email, password } = request.body;
    const user = await fastify.prisma.user.findUnique({ where: { email } });

    if (!user) {
      return reply.code(401).send({ message: 'Invalid credentials' });
    }

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      return reply.code(401).send({ message: 'Invalid credentials' });
    }

    const accessToken = fastify.jwt.sign(
      { sub: user.id, role: user.role, email: user.email },
      { expiresIn: accessTtl }
    );
    const refreshToken = fastify.jwt.sign(
      { sub: user.id, role: user.role, email: user.email },
      { secret: refreshSecret, expiresIn: refreshTtl }
    );

    await fastify.prisma.refreshToken.create({
      data: {
        token: refreshToken,
        userId: user.id,
      },
    });

    return reply.send({ accessToken, refreshToken });
  });

  fastify.post('/refresh', {
    schema: {
      body: z.object({
        refreshToken: z.string(),
      }),
    },
  }, async (request, reply) => {
    const { refreshToken } = request.body;

    const stored = await fastify.prisma.refreshToken.findUnique({
      where: { token: refreshToken },
    });

    if (!stored || stored.revokedAt) {
      return reply.code(401).send({ message: 'Invalid refresh token' });
    }

    let payload: { sub: string; role: string; email: string };
    try {
      payload = fastify.jwt.verify(refreshToken, { secret: refreshSecret });
    } catch (error) {
      return reply.code(401).send({ message: 'Invalid refresh token' });
    }

    const accessToken = fastify.jwt.sign(
      { sub: payload.sub, role: payload.role, email: payload.email },
      { expiresIn: accessTtl }
    );

    return reply.send({ accessToken });
  });

  fastify.post('/logout', {
    preHandler: [fastify.authenticateAdmin],
    schema: {
      body: z.object({
        refreshToken: z.string(),
      }),
    },
  }, async (request, reply) => {
    const { refreshToken } = request.body;

    await fastify.prisma.refreshToken.updateMany({
      where: { token: refreshToken },
      data: { revokedAt: new Date() },
    });

    return reply.send({ ok: true });
  });
};

export default authRoutes;
