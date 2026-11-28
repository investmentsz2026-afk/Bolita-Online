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
    console.log('Conectando a Neon DB bolita_test...');
    const activeRound = await prisma.round.findFirst({
      where: { status: RoundStatus.ABIERTA },
      orderBy: { createdAt: 'desc' },
    });

    if (!activeRound) {
      console.log('No hay ronda ABIERTA. Abriendo una nueva ronda de 5 minutos...');
      const publicCode = `RD-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
      const secretMaterial = generateRoundSecretMaterial(publicCode, 86);
      const encrypted = encryptRoundSecretMaterial({
        roundPublicCode: publicCode,
        formatVersion: secretMaterial.formatVersion,
        winningNumber: 86,
        secretHex: secretMaterial.secretHex,
      });

      const closesAt = new Date(Date.now() + 5 * 60 * 1000);
      const created = await prisma.round.create({
        data: {
          publicCode,
          status: RoundStatus.ABIERTA,
          payoutMultiplier: 70,
          formatVersion: secretMaterial.formatVersion,
          commitmentHash: secretMaterial.commitmentHash,
          encryptedPayload: encrypted.encryptedPayload,
          encryptionIv: encrypted.encryptionIv,
          encryptionTag: encrypted.encryptionTag,
          openedAt: new Date(),
          closesAt,
        },
      });
      console.log(`Nueva ronda ABIERTA creada: ${created.publicCode}, cierre en ${closesAt.toISOString()} con ganador #86`);
    } else {
      console.log(`Ronda ABIERTA encontrada: ${activeRound.publicCode}.`);
      console.log('Reiniciando tiempo de la ronda a exactamente 5 minutos desde ahora y asegurando ganador 86...');

      const secretMaterial = generateRoundSecretMaterial(activeRound.publicCode, 86);
      const encrypted = encryptRoundSecretMaterial({
        roundPublicCode: activeRound.publicCode,
        formatVersion: secretMaterial.formatVersion,
        winningNumber: 86,
        secretHex: secretMaterial.secretHex,
      });

      const closesAt = new Date(Date.now() + 5 * 60 * 1000);
      const updated = await prisma.round.update({
        where: { id: activeRound.id },
        data: {
          closesAt,
          commitmentHash: secretMaterial.commitmentHash,
          encryptedPayload: encrypted.encryptedPayload,
          encryptionIv: encrypted.encryptionIv,
          encryptionTag: encrypted.encryptionTag,
        },
      });
      console.log(`¡Ronda ${updated.publicCode} reiniciada a 5 minutos! Cierra en: ${closesAt.toISOString()}, Ganador fijado en 86.`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(console.error);
