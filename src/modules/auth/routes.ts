import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  createEmailLookupHash,
  encryptAdminValue,
  hashAdminPassword,
  sanitizeAdminUser,
  validateSetupKey,
  verifyAdminPassword,
} from '../../utils/admin-security.js';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

const bootstrapSchema = z.object({
  setupKey: z.string().min(16),
  name: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(12),
}).superRefine((data, ctx) => {
  const strongPasswordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{12,}$/;

  if (!strongPasswordRegex.test(data.password)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['password'],
      message: 'Password must be at least 12 characters and include uppercase, lowercase, number and symbol',
    });
  }
});

const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

const authRoutes: FastifyPluginAsync = async (fastify) => {
  const accessTtl = process.env.JWT_ACCESS_TTL ?? '15m';
  const refreshTtl = process.env.JWT_REFRESH_TTL ?? '7d';

  fastify.post('/bootstrap', async (request, reply) => {
    const body = bootstrapSchema.parse(request.body);

    if (!validateSetupKey(body.setupKey)) {
      return reply.code(403).send({ message: 'Invalid setup key' });
    }

    const existingAdmin = await fastify.prisma.user.findFirst({
      select: { id: true },
    });

    if (existingAdmin) {
      return reply.code(403).send({ message: 'Admin account already initialized' });
    }

    const passwordHash = await hashAdminPassword(body.password);
    const admin = await fastify.prisma.user.create({
      data: {
        nameCiphertext: encryptAdminValue(body.name),
        emailCiphertext: encryptAdminValue(body.email),
        emailLookupHash: createEmailLookupHash(body.email),
        passwordHash,
        role: 'ADMIN',
      },
    });

    return reply.code(201).send({
      admin: sanitizeAdminUser(admin),
    });
  });

  fastify.post('/login', async (request, reply) => {
    const { email, password } = loginSchema.parse(request.body);
    const emailLookupHash = createEmailLookupHash(email);
    const user = await fastify.prisma.user.findUnique({
      where: { emailLookupHash },
    });

    if (!user) {
      return reply.code(401).send({ message: 'Invalid credentials' });
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      return reply.code(423).send({
        message: 'Admin account temporarily locked after repeated invalid attempts',
        lockedUntil: user.lockedUntil,
      });
    }

    const isValid = await verifyAdminPassword(password, user.passwordHash);
    if (!isValid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= MAX_LOGIN_ATTEMPTS;

      await fastify.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: shouldLock ? 0 : nextAttempts,
          lockedUntil: shouldLock
            ? new Date(Date.now() + LOCK_MINUTES * 60 * 1000)
            : null,
        },
      });

      return reply.code(401).send({ message: 'Invalid credentials' });
    }

    await fastify.prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });

    const accessToken = fastify.jwt.sign(
      { sub: user.id, role: user.role },
      { expiresIn: accessTtl }
    );
    const refreshToken = fastify.jwt.sign(
      { sub: user.id, role: user.role },
      { expiresIn: refreshTtl }
    );

    await fastify.prisma.refreshToken.create({
      data: {
        token: refreshToken,
        userId: user.id,
      },
    });

    return reply.send({ accessToken, refreshToken });
  });

  fastify.post('/refresh', async (request, reply) => {
    const { refreshToken } = refreshSchema.parse(request.body);

    const stored = await fastify.prisma.refreshToken.findUnique({
      where: { token: refreshToken },
    });

    if (!stored || stored.revokedAt) {
      return reply.code(401).send({ message: 'Invalid refresh token' });
    }

    let payload: { sub: string; role: string };
    try {
      payload = fastify.jwt.verify(refreshToken);
    } catch (error) {
      return reply.code(401).send({ message: 'Invalid refresh token' });
    }

    const user = await fastify.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        role: true,
        lockedUntil: true,
      },
    });

    if (!user || (user.lockedUntil && user.lockedUntil > new Date())) {
      return reply.code(401).send({ message: 'Invalid refresh token' });
    }

    const accessToken = fastify.jwt.sign(
      { sub: user.id, role: user.role },
      { expiresIn: accessTtl }
    );

    return reply.send({ accessToken });
  });

  fastify.get('/me', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const user = await fastify.prisma.user.findUnique({
      where: { id: request.user.sub },
      select: {
        id: true,
        role: true,
        emailCiphertext: true,
        nameCiphertext: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      return reply.code(404).send({ message: 'User not found' });
    }

    return reply.send(sanitizeAdminUser(user));
  });

  fastify.post('/logout', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { refreshToken } = refreshSchema.parse(request.body);

    await fastify.prisma.refreshToken.updateMany({
      where: {
        token: refreshToken,
        userId: request.user.sub,
      },
      data: { revokedAt: new Date() },
    });

    return reply.send({ ok: true });
  });
};

export default authRoutes;
