import { loadWorkspaceEnv } from '../config/env';
loadWorkspaceEnv();
import { PrismaClient, RoundStatus } from '@prisma/client';
import {
  generateRoundSecretMaterial,
  encryptRoundSecretMaterial,
} from '../round-crypto';

process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://neondb_owner:npg_GLIPOqgve67S@ep-calm-cloud-bdpodjrd-pooler.c-8.us-east-2.aws.neon.tech/bolita_test?sslmode=require&channel_binding=require';

async function main() {
  const prisma = new PrismaClient();
  try {
    const rounds = await prisma.round.findMany({
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
    console.log('Últimas 5 rondas en DB:');
    for (const r of rounds) {
      console.log(`- ${r.publicCode}: status=${r.status}, winner=${r.revealedWinningNumber}, closesAt=${r.closesAt.toISOString()}`);
      if (r.status === RoundStatus.ABIERTA) {
        console.log(`  -> Actualizando ronda ABIERTA ${r.publicCode} para que gane 86...`);
        const secretMaterial = generateRoundSecretMaterial(r.publicCode, 86);
        const encrypted = encryptRoundSecretMaterial({
          roundPublicCode: r.publicCode,
          formatVersion: secretMaterial.formatVersion,
          winningNumber: 86,
          secretHex: secretMaterial.secretHex,
        });

        await prisma.round.update({
          where: { id: r.id },
          data: {
            commitmentHash: secretMaterial.commitmentHash,
            encryptedPayload: encrypted.encryptedPayload,
            encryptionIv: encrypted.encryptionIv,
            encryptionTag: encrypted.encryptionTag,
          },
        });
        console.log(`  -> ¡Ronda ${r.publicCode} actualizada exitosamente con ganador #86 y nuevo hash!`);
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(console.error);
