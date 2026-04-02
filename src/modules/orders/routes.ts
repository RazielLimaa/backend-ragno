import { OrderStatus } from '@prisma/client';
import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { decimalToNumber } from '../../utils/orders.js';

const orderParamsSchema = z.object({
  id: z.string().uuid(),
});

const orderQuerySchema = z.object({
  status: z.nativeEnum(OrderStatus).optional(),
  productId: z.string().uuid().optional(),
  search: z.string().trim().min(1).optional(),
  take: z.coerce.number().int().min(1).max(100).default(20),
  skip: z.coerce.number().int().min(0).default(0),
});

const updateOrderSchema = z.object({
  status: z.nativeEnum(OrderStatus).optional(),
  adminNotes: z.string().max(2000).optional().nullable(),
  customerName: z.string().min(2).max(120).optional().nullable(),
  customerPhone: z.string().min(8).max(30).optional().nullable(),
  quantity: z.number().int().min(1).max(20).optional(),
});

const serializeOrder = (order: {
  unitPrice: unknown;
  totalPrice: unknown;
} & Record<string, unknown>) => ({
  ...order,
  unitPrice: decimalToNumber(order.unitPrice as never),
  totalPrice: decimalToNumber(order.totalPrice as never),
});

const orderRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request) => {
    const query = orderQuerySchema.parse(request.query);

    const where = {
      status: query.status,
      productId: query.productId,
      OR: query.search
        ? [
            { code: { contains: query.search, mode: 'insensitive' as const } },
            { customerName: { contains: query.search, mode: 'insensitive' as const } },
            { customerPhone: { contains: query.search, mode: 'insensitive' as const } },
            { product: { name: { contains: query.search, mode: 'insensitive' as const } } },
          ]
        : undefined,
    };

    const [items, total] = await Promise.all([
      fastify.prisma.order.findMany({
        where,
        include: {
          product: {
            include: {
              images: {
                orderBy: { sortOrder: 'asc' },
                take: 1,
              },
            },
          },
          productSize: true,
        },
        orderBy: { createdAt: 'desc' },
        skip: query.skip,
        take: query.take,
      }),
      fastify.prisma.order.count({ where }),
    ]);

    return {
      items: items.map(serializeOrder),
      pagination: {
        total,
        take: query.take,
        skip: query.skip,
      },
    };
  });

  fastify.get('/:id', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { id } = orderParamsSchema.parse(request.params);
    const order = await fastify.prisma.order.findUnique({
      where: { id },
      include: {
        product: {
          include: {
            category: true,
            images: { orderBy: { sortOrder: 'asc' } },
          },
        },
        productSize: true,
      },
    });

    if (!order) {
      return reply.code(404).send({ message: 'Order not found' });
    }

    return reply.send(serializeOrder(order));
  });

  fastify.patch('/:id', {
    preHandler: [fastify.authenticateAdmin],
  }, async (request, reply) => {
    const { id } = orderParamsSchema.parse(request.params);
    const body = updateOrderSchema.parse(request.body);

    const currentOrder = await fastify.prisma.order.findUnique({
      where: { id },
      include: {
        product: true,
        productSize: true,
      },
    });

    if (!currentOrder) {
      return reply.code(404).send({ message: 'Order not found' });
    }

    const nextStatus = body.status ?? currentOrder.status;
    const nextQuantity = body.quantity ?? currentOrder.quantity;

    if (currentOrder.status === OrderStatus.CONFIRMED && nextStatus !== OrderStatus.CONFIRMED) {
      return reply.code(400).send({ message: 'Confirmed orders cannot change to another status' });
    }

    if (currentOrder.status === OrderStatus.CONFIRMED && body.quantity && body.quantity !== currentOrder.quantity) {
      return reply.code(400).send({ message: 'Cannot change quantity of a confirmed order' });
    }

    const currentUnitPrice = decimalToNumber(currentOrder.unitPrice) ?? decimalToNumber(currentOrder.product.price);
    const totalPrice = currentUnitPrice === null ? null : currentUnitPrice * nextQuantity;

    const updatedOrder = await fastify.prisma.$transaction(async (tx) => {
      if (nextStatus === OrderStatus.CONFIRMED && currentOrder.status !== OrderStatus.CONFIRMED && currentOrder.productSizeId) {
        const size = await tx.productSize.findUnique({
          where: { id: currentOrder.productSizeId },
        });

        if (!size) {
          throw new Error('SIZE_NOT_FOUND');
        }

        if (size.stock !== null && size.stock !== undefined) {
          if (size.stock < nextQuantity) {
            throw new Error('INSUFFICIENT_STOCK');
          }

          await tx.productSize.update({
            where: { id: size.id },
            data: { stock: size.stock - nextQuantity },
          });
        }
      }

      return tx.order.update({
        where: { id },
        data: {
          status: nextStatus,
          adminNotes: body.adminNotes ?? currentOrder.adminNotes,
          customerName: body.customerName ?? currentOrder.customerName,
          customerPhone: body.customerPhone ?? currentOrder.customerPhone,
          quantity: nextQuantity,
          unitPrice: currentUnitPrice,
          totalPrice,
          contactedAt:
            nextStatus === OrderStatus.CONTACTED && !currentOrder.contactedAt
              ? new Date()
              : currentOrder.contactedAt,
          confirmedAt:
            nextStatus === OrderStatus.CONFIRMED && !currentOrder.confirmedAt
              ? new Date()
              : currentOrder.confirmedAt,
          cancelledAt:
            nextStatus === OrderStatus.CANCELLED && !currentOrder.cancelledAt
              ? new Date()
              : currentOrder.cancelledAt,
        },
        include: {
          product: true,
          productSize: true,
        },
      });
    }).catch((error: Error) => {
      if (error.message === 'INSUFFICIENT_STOCK') {
        reply.code(400).send({ message: 'Insufficient stock to confirm this order' });
        return null;
      }

      if (error.message === 'SIZE_NOT_FOUND') {
        reply.code(400).send({ message: 'Selected size no longer exists' });
        return null;
      }

      throw error;
    });

    if (!updatedOrder) {
      return;
    }

    return reply.send(serializeOrder(updatedOrder));
  });
};

export default orderRoutes;
