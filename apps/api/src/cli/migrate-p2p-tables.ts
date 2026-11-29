import { PrismaClient } from '@prisma/client';

const dbs = [
  'postgresql://neondb_owner:npg_GLIPOqgve67S@ep-calm-cloud-bdpodjrd-pooler.c-8.us-east-2.aws.neon.tech/bolita_test?sslmode=require&channel_binding=require',
  'postgresql://neondb_owner:npg_GLIPOqgve67S@ep-calm-cloud-bdpodjrd-pooler.c-8.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require',
];

async function migrate(url: string, name: string) {
  console.log(`Migrando ${name}...`);
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    // 1. Enum MovementType
    try {
      await prisma.$executeRawUnsafe(
        `ALTER TYPE "MovementType" ADD VALUE IF NOT EXISTS 'TRANSFERENCIA_ENVIADA'`,
      );
      await prisma.$executeRawUnsafe(
        `ALTER TYPE "MovementType" ADD VALUE IF NOT EXISTS 'TRANSFERENCIA_RECIBIDA'`,
      );
      console.log(`- Enums actualizados en ${name}`);
    } catch (e: any) {
      console.log(`- Aviso al agregar enum en ${name}:`, e.message);
    }

    // 2. Table coin_transfers
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "coin_transfers" (
        "id" UUID NOT NULL DEFAULT gen_random_uuid(),
        "sender_id" UUID NOT NULL,
        "recipient_id" UUID NOT NULL,
        "amount" INTEGER NOT NULL,
        "message" VARCHAR(200),
        "idempotency_key" VARCHAR(120),
        "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "coin_transfers_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "coin_transfers_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT "coin_transfers_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
      );
    `);

    await prisma.$executeRawUnsafe(
      `CREATE UNIQUE INDEX IF NOT EXISTS "coin_transfers_idempotency_key_key" ON "coin_transfers"("idempotency_key")`,
    );
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "coin_transfers_sender_id_created_at_idx" ON "coin_transfers"("sender_id", "created_at")`,
    );
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "coin_transfers_recipient_id_created_at_idx" ON "coin_transfers"("recipient_id", "created_at")`,
    );
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "coin_transfers_created_at_idx" ON "coin_transfers"("created_at")`,
    );
    console.log(`- Tabla coin_transfers creada con índices en ${name}`);

    // 3. Table notifications
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "notifications" (
        "id" UUID NOT NULL DEFAULT gen_random_uuid(),
        "user_id" UUID NOT NULL,
        "type" VARCHAR(50) NOT NULL,
        "title" VARCHAR(120) NOT NULL,
        "message" VARCHAR(500) NOT NULL,
        "amount" INTEGER,
        "read" BOOLEAN NOT NULL DEFAULT false,
        "link_url" VARCHAR(200),
        "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "notifications_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
      );
    `);

    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "notifications_user_id_read_created_at_idx" ON "notifications"("user_id", "read", "created_at")`,
    );
    console.log(`- Tabla notifications creada con índices en ${name}`);
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  for (const url of dbs) {
    const dbName = url.includes('bolita_test') ? 'bolita_test' : 'neondb';
    await migrate(url, dbName);
  }
  console.log('¡Todas las migraciones se aplicaron con éxito!');
}

main().catch(console.error);
