import { PrismaClient } from '@prisma/client';

const bolitaTestUrl =
  'postgresql://neondb_owner:npg_GLIPOqgve67S@ep-calm-cloud-bdpodjrd-pooler.c-8.us-east-2.aws.neon.tech/bolita_test?sslmode=require&channel_binding=require';

const prisma = new PrismaClient({
  datasources: { db: { url: bolitaTestUrl } },
});

async function main() {
  try {
    const transferCount = await (prisma as any).coinTransfer.count();
    console.log('Tabla coin_transfers existe! Count:', transferCount);
  } catch (err: any) {
    console.log('Tabla coin_transfers no existe todavía:', err.message);
  }

  try {
    const notifCount = await (prisma as any).notification.count();
    console.log('Tabla notifications existe! Count:', notifCount);
  } catch (err: any) {
    console.log('Tabla notifications no existe todavía:', err.message);
  }
}

main().finally(() => prisma.$disconnect());
