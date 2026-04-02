import '../src/load-env.ts';
import { PrismaClient } from '@prisma/client';
import {
  createEmailLookupHash,
  encryptAdminValue,
  hashAdminPassword,
} from '../src/utils/admin-security.ts';

const prisma = new PrismaClient();

const adminEmail = process.env.ADMIN_EMAIL ?? 'admin@ragno.local';
const adminName = process.env.ADMIN_NAME ?? 'Administrador Ragno';
const adminPassword = process.env.ADMIN_PASSWORD ?? 'ChangeMe!123';

async function main() {
  const existing = await prisma.user.findFirst({
    select: { id: true },
  });

  if (existing) {
    return;
  }

  const passwordHash = await hashAdminPassword(adminPassword);
  await prisma.user.create({
    data: {
      nameCiphertext: encryptAdminValue(adminName),
      emailCiphertext: encryptAdminValue(adminEmail),
      emailLookupHash: createEmailLookupHash(adminEmail),
      passwordHash,
      role: 'ADMIN',
    },
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
