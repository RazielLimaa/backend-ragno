import { OrderStatus } from '@prisma/client';
import { FastifyPluginAsync } from 'fastify';
import { decimalToNumber } from '../../utils/orders.js';

const dashboardRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/overview', {
    preHandler: [fastify.authenticateAdmin],
  }, async () => {
    const lowStockThreshold = Number(process.env.LOW_STOCK_THRESHOLD ?? 3);

    const [
      totalOrders,
      pendingOrders,
      contactedOrders,
      confirmedOrders,
      cancelledOrders,
      confirmedRevenue,
      pipelineRevenue,
      topProductGroups,
      lowStockSizes,
      recentOrders,
    ] = await Promise.all([
      fastify.prisma.order.count(),
      fastify.prisma.order.count({ where: { status: OrderStatus.PENDING } }),
      fastify.prisma.order.count({ where: { status: OrderStatus.CONTACTED } }),
      fastify.prisma.order.count({ where: { status: OrderStatus.CONFIRMED } }),
      fastify.prisma.order.count({ where: { status: OrderStatus.CANCELLED } }),
      fastify.prisma.order.aggregate({
        where: { status: OrderStatus.CONFIRMED },
        _sum: { totalPrice: true },
      }),
      fastify.prisma.order.aggregate({
        where: { status: { in: [OrderStatus.PENDING, OrderStatus.CONTACTED] } },
        _sum: { totalPrice: true },
      }),
      fastify.prisma.order.groupBy({
        by: ['productId'],
        _count: {
          productId: true,
        },
        _sum: {
          totalPrice: true,
        },
        orderBy: {
          _count: {
            productId: 'desc',
          },
        },
        take: 5,
      }),
      fastify.prisma.productSize.findMany({
        where: {
          stock: {
            not: null,
            lte: lowStockThreshold,
          },
        },
        include: {
          product: true,
        },
        orderBy: { stock: 'asc' },
        take: 10,
      }),
      fastify.prisma.order.findMany({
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
        take: 10,
      }),
    ]);

    const topProductIds = topProductGroups.map((item) => item.productId);
    const topProducts = topProductIds.length
      ? await fastify.prisma.product.findMany({
          where: { id: { in: topProductIds } },
          include: {
            images: {
              orderBy: { sortOrder: 'asc' },
              take: 1,
            },
          },
        })
      : [];

    const topProductsById = new Map(topProducts.map((product) => [product.id, product]));
    const conversionRate = totalOrders === 0 ? 0 : Number(((confirmedOrders / totalOrders) * 100).toFixed(2));

    return {
      summary: {
        totalOrders,
        pendingOrders,
        contactedOrders,
        confirmedOrders,
        cancelledOrders,
        conversionRate,
        confirmedRevenue: decimalToNumber(confirmedRevenue._sum.totalPrice),
        pipelineRevenue: decimalToNumber(pipelineRevenue._sum.totalPrice),
      },
      topProducts: topProductGroups.map((item) => ({
        product: topProductsById.get(item.productId) ?? null,
        orderCount: item._count.productId,
        revenue: decimalToNumber(item._sum.totalPrice),
      })),
      lowStock: lowStockSizes.map((size) => ({
        id: size.id,
        label: size.label,
        stock: size.stock,
        product: size.product,
      })),
      recentOrders: recentOrders.map((order) => ({
        ...order,
        unitPrice: decimalToNumber(order.unitPrice),
        totalPrice: decimalToNumber(order.totalPrice),
      })),
    };
  });
};

export default dashboardRoutes;
