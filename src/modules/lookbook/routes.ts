import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { isAllowedImageMimeType, persistImageUpload } from '../../utils/uploads.js';

const lookbookParamsSchema = z.object({
  entryId: z.string().uuid(),
});

const lookbookUpdateSchema = z.object({
  title: z.string().min(1).max(160).optional(),
  modelName: z.string().min(1).max(120).optional().nullable(),
  clothingLabel: z.string().min(1).max(160).optional().nullable(),
  description: z.string().min(1).max(2000).optional().nullable(),
  alt: z.string().min(1).max(160).optional().nullable(),
  ctaLabel: z.string().min(1).max(80).optional().nullable(),
  ctaHref: z.string().min(1).max(500).optional().nullable(),
  isActive: z.boolean().optional(),
}).refine(
  (data) => Object.keys(data).length > 0,
  { message: 'At least one field is required' }
);

const lookbookCreateSchema = z.object({
  title: z.string().min(1).max(160),
  modelName: z.string().min(1).max(120).optional().nullable(),
  clothingLabel: z.string().min(1).max(160).optional().nullable(),
  description: z.string().min(1).max(2000).optional().nullable(),
  alt: z.string().min(1).max(160).optional().nullable(),
  ctaLabel: z.string().min(1).max(80).optional().nullable(),
  ctaHref: z.string().min(1).max(500).optional().nullable(),
  isActive: z.boolean().optional(),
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

const lookbookRoutes: FastifyPluginAsync = async (fastify) => {
  const uploadDir = process.env.UPLOAD_DIR ?? './uploads';

  fastify.get('/', {
    preHandler: [fastify.authenticateAdmin],
  }, async () => {
    const items = await fastify.prisma.lookbookEntry.findMany({
      orderBy: [
        { sortOrder: 'asc' },
        { createdAt: 'asc' },
      ],
    });

    return { items };
  });

  fastify.post('/', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const file = await request.file();

    if (!file) {
      return reply.code(400).send({ message: 'File is required' });
    }

    if (!isAllowedImageMimeType(file.mimetype)) {
      return reply.code(400).send({ message: 'Invalid image type' });
    }

    const rawTitle = getMultipartFieldValue(file.fields, 'title');
    if (!rawTitle) {
      return reply.code(400).send({ message: 'Title is required' });
    }

    const metadata = lookbookCreateSchema.parse({
      title: rawTitle,
      modelName: getMultipartFieldValue(file.fields, 'modelName'),
      clothingLabel: getMultipartFieldValue(file.fields, 'clothingLabel'),
      description: getMultipartFieldValue(file.fields, 'description'),
      alt: getMultipartFieldValue(file.fields, 'alt'),
      ctaLabel: getMultipartFieldValue(file.fields, 'ctaLabel'),
      ctaHref: getMultipartFieldValue(file.fields, 'ctaHref'),
      isActive: getMultipartFieldValue(file.fields, 'isActive') === undefined
        ? undefined
        : getMultipartFieldValue(file.fields, 'isActive') === 'true',
    });

    const { url } = await persistImageUpload(file, uploadDir);

    const sortOrder = await fastify.prisma.lookbookEntry.count();
    const entry = await fastify.prisma.lookbookEntry.create({
      data: {
        title: metadata.title,
        modelName: metadata.modelName ?? undefined,
        clothingLabel: metadata.clothingLabel ?? undefined,
        description: metadata.description ?? undefined,
        imageUrl: url,
        alt: metadata.alt ?? undefined,
        ctaLabel: metadata.ctaLabel ?? undefined,
        ctaHref: metadata.ctaHref ?? undefined,
        isActive: metadata.isActive ?? true,
        sortOrder,
      },
    });

    return reply.code(201).send(entry);
  });

  fastify.post('/:entryId/image', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { entryId } = lookbookParamsSchema.parse(request.params);
    const file = await request.file();

    if (!file) {
      return reply.code(400).send({ message: 'File is required' });
    }

    if (!isAllowedImageMimeType(file.mimetype)) {
      return reply.code(400).send({ message: 'Invalid image type' });
    }

    const { url } = await persistImageUpload(file, uploadDir);

    const entry = await fastify.prisma.lookbookEntry.update({
      where: { id: entryId },
      data: {
        imageUrl: url,
      },
    });

    return reply.send(entry);
  });

  fastify.patch('/:entryId', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { entryId } = lookbookParamsSchema.parse(request.params);
    const body = lookbookUpdateSchema.parse(request.body);

    const entry = await fastify.prisma.lookbookEntry.update({
      where: { id: entryId },
      data: {
        title: body.title,
        modelName: body.modelName === null ? null : body.modelName ?? undefined,
        clothingLabel: body.clothingLabel === null ? null : body.clothingLabel ?? undefined,
        description: body.description === null ? null : body.description ?? undefined,
        alt: body.alt === null ? null : body.alt ?? undefined,
        ctaLabel: body.ctaLabel === null ? null : body.ctaLabel ?? undefined,
        ctaHref: body.ctaHref === null ? null : body.ctaHref ?? undefined,
        isActive: body.isActive,
      },
    });

    return reply.send(entry);
  });

  fastify.patch('/reorder', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { order } = reorderSchema.parse(request.body);
    const uniqueIds = [...new Set(order)];

    if (uniqueIds.length !== order.length) {
      return reply.code(400).send({ message: 'Lookbook order contains duplicates' });
    }

    const itemCount = await fastify.prisma.lookbookEntry.count({
      where: {
        id: { in: uniqueIds },
      },
    });

    if (itemCount !== uniqueIds.length) {
      return reply.code(400).send({ message: 'Invalid lookbook order payload' });
    }

    await fastify.prisma.$transaction(
      uniqueIds.map((entryId, index) =>
        fastify.prisma.lookbookEntry.update({
          where: { id: entryId },
          data: { sortOrder: index },
        })
      )
    );

    return reply.send({ ok: true });
  });

  fastify.delete('/:entryId', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { entryId } = lookbookParamsSchema.parse(request.params);

    await fastify.prisma.lookbookEntry.delete({
      where: { id: entryId },
    });

    return reply.send({ ok: true });
  });
};

export default lookbookRoutes;
