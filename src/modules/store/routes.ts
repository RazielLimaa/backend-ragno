import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { buildWhatsAppMessage, buildWhatsAppUrl, decimalToNumber, generateOrderCode } from '../../utils/orders.js';

const storefrontKey = 'main';

const storeProductQuerySchema = z.object({
  search: z.string().trim().min(1).optional(),
  categoryId: z.string().uuid().optional(),
});

const storeProductParamsSchema = z.object({
  slug: z.string().min(2),
});

const createWhatsAppOrderSchema = z.object({
  productId: z.string().uuid(),
  productSizeId: z.string().uuid().optional(),
  quantity: z.number().int().min(1).max(20).default(1),
  customerName: z.string().min(2).max(120).optional(),
  customerPhone: z.string().min(8).max(30).optional(),
});

const storeRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/homepage', async () => {
    const settings = await fastify.prisma.storefrontSettings.findUnique({
      where: { key: storefrontKey },
      include: {
        heroBanners: {
          where: { isActive: true },
          orderBy: { sortOrder: 'asc' },
        },
        featuredProducts: {
          where: {
            product: {
              active: true,
            },
          },
          orderBy: { sortOrder: 'asc' },
          include: {
            product: {
              include: {
                category: true,
                images: { orderBy: { sortOrder: 'asc' } },
                sizes: { orderBy: { label: 'asc' } },
              },
            },
          },
        },
      },
    });

    const featuredProducts = settings?.featuredProducts.length
      ? settings.featuredProducts.map((entry) => entry.product)
      : await fastify.prisma.product.findMany({
          where: { active: true },
          include: {
            category: true,
            images: { orderBy: { sortOrder: 'asc' } },
            sizes: { orderBy: { label: 'asc' } },
          },
          orderBy: { createdAt: 'desc' },
          take: 8,
        });

    return {
      heroBanners: settings?.heroBanners ?? [],
      featuredProducts,
      updatedAt: settings?.updatedAt ?? null,
    };
  });

  fastify.get('/lookbook', async () => {
    const items = await fastify.prisma.lookbookEntry.findMany({
      where: { isActive: true },
      orderBy: [
        { sortOrder: 'asc' },
        { createdAt: 'asc' },
      ],
    });

    return {
      items,
      total: items.length,
    };
  });

  fastify.get('/categories', async () => {
    const categories = await fastify.prisma.category.findMany({
      include: {
        _count: {
          select: {
            products: true,
          },
        },
      },
      orderBy: [
        { sortOrder: 'asc' },
        { name: 'asc' },
      ],
    });

    return categories.map((category) => ({
      id: category.id,
      slug: category.slug,
      name: category.name,
      sortOrder: category.sortOrder,
      productCount: category._count.products,
      createdAt: category.createdAt,
    }));
  });

  fastify.get('/products', async (request) => {
    const { search, categoryId } = storeProductQuerySchema.parse(request.query);

    return fastify.prisma.product.findMany({
      where: {
        active: true,
        categoryId: categoryId || undefined,
        OR: search
          ? [
              { name: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
              { slug: { contains: search, mode: 'insensitive' } },
            ]
          : undefined,
      },
      include: {
        category: true,
        images: { orderBy: { sortOrder: 'asc' } },
        sizes: { orderBy: { label: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
    });
  });

  fastify.get('/products/:slug', async (request, reply) => {
    const { slug } = storeProductParamsSchema.parse(request.params);
    const product = await fastify.prisma.product.findFirst({
      where: {
        slug,
        active: true,
      },
      include: {
        category: true,
        images: { orderBy: { sortOrder: 'asc' } },
        sizes: { orderBy: { label: 'asc' } },
      },
    });

    if (!product) {
      return reply.code(404).send({ message: 'Product not found' });
    }

    return reply.send(product);
  });

  fastify.post('/orders/whatsapp', async (request, reply) => {
    const body = createWhatsAppOrderSchema.parse(request.body);
    const adminPhone = process.env.WHATSAPP_ADMIN_PHONE;

    if (!adminPhone) {
      return reply.code(500).send({ message: 'WHATSAPP_ADMIN_PHONE is not configured' });
    }

    const product = await fastify.prisma.product.findFirst({
      where: {
        id: body.productId,
        active: true,
      },
      include: {
        sizes: true,
      },
    });

    if (!product) {
      return reply.code(404).send({ message: 'Product not found' });
    }

    const selectedSize = body.productSizeId
      ? product.sizes.find((size) => size.id === body.productSizeId)
      : null;

    if (body.productSizeId && !selectedSize) {
      return reply.code(400).send({ message: 'Selected size does not belong to this product' });
    }

    if (selectedSize?.stock !== null && selectedSize?.stock !== undefined && selectedSize.stock < body.quantity) {
      return reply.code(400).send({ message: 'Selected size is out of stock' });
    }

    const unitPrice = decimalToNumber(product.price);
    const totalPrice = unitPrice === null ? null : unitPrice * body.quantity;
    const orderCode = generateOrderCode();
    const whatsappMessage = buildWhatsAppMessage({
      orderCode,
      productId: product.id,
      productName: product.name,
      productSlug: product.slug,
      sizeLabel: selectedSize?.label,
      quantity: body.quantity,
      customerName: body.customerName,
    });
    const whatsappUrl = buildWhatsAppUrl(adminPhone, whatsappMessage);

    const order = await fastify.prisma.order.create({
      data: {
        code: orderCode,
        productId: product.id,
        productSizeId: selectedSize?.id,
        customerName: body.customerName,
        customerPhone: body.customerPhone,
        quantity: body.quantity,
        unitPrice,
        totalPrice,
        whatsappMessage,
        whatsappUrl,
      },
      include: {
        product: true,
        productSize: true,
      },
    });

    return reply.code(201).send({
      order: {
        ...order,
        unitPrice: decimalToNumber(order.unitPrice),
        totalPrice: decimalToNumber(order.totalPrice),
      },
      whatsappUrl,
      whatsappMessage,
    });
  });
};

export default storeRoutes;
