type DecimalLike = {
  toNumber?: () => number;
};

export function decimalToNumber(value: DecimalLike | string | number | null | undefined) {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === 'number') {
    return value;
  }

  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isNaN(parsed) ? null : parsed;
  }

  if (typeof value.toNumber === 'function') {
    return value.toNumber();
  }

  const parsed = Number(value);
  return Number.isNaN(parsed) ? null : parsed;
}

export function generateOrderCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';

  for (let index = 0; index < 8; index += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }

  return `RGN-${suffix}`;
}

export function normalizePhone(phone: string) {
  return phone.replace(/\D/g, '');
}

type WhatsAppMessageInput = {
  orderCode: string;
  productId: string;
  productName: string;
  productSlug: string;
  sizeLabel?: string | null;
  quantity: number;
  customerName?: string | null;
};

export function buildWhatsAppMessage(input: WhatsAppMessageInput) {
  const lines = [
    'Ola, quero comprar este produto da Ragno.',
    `Pedido: ${input.orderCode}`,
    `Produto ID: ${input.productId}`,
    `Produto: ${input.productName}`,
    `Slug: ${input.productSlug}`,
    `Quantidade: ${input.quantity}`,
  ];

  if (input.sizeLabel) {
    lines.push(`Tamanho: ${input.sizeLabel}`);
  }

  if (input.customerName) {
    lines.push(`Cliente: ${input.customerName}`);
  }

  lines.push('Pode confirmar este pedido, por favor?');

  return lines.join('\n');
}

export function buildWhatsAppUrl(phone: string, message: string) {
  const normalizedPhone = normalizePhone(phone);
  return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`;
}
