import * as crypto from 'crypto';
import { PrismaClient } from '@prisma/client';
import {
  generateRoundSecretMaterial,
  computeCommitmentHash,
} from '../round-crypto';

const neonUrl =
  'postgresql://neondb_owner:npg_GLIPOqgve67S@ep-calm-cloud-bdpodjrd-pooler.c-8.us-east-2.aws.neon.tech/bolita_test?sslmode=require&channel_binding=require';

const prisma = new PrismaClient({
  datasources: { db: { url: neonUrl } },
});

async function run() {
  const activeRound = await prisma.round.findFirst({
    where: { status: 'ABIERTA' },
    orderBy: { createdAt: 'desc' },
  });

  if (!activeRound) {
    console.log('No active round found');
    return;
  }

  console.log('Ronda ABIERTA encontrada:', activeRound.publicCode);

  // Generamos el material secreto para el 86
  const secretMaterial = generateRoundSecretMaterial(activeRound.publicCode, 86);
  console.log('Commitment Hash:', secretMaterial.commitmentHash);

  // Clave que usa Vercel por defecto cuando process.env.ROUND_SECRET_ENCRYPTION_KEY no está definido en Vercel
  const vercelDefaultKey = crypto
    .createHash('sha256')
    .update('bolita_round_secret_encryption_master_key_default_2026', 'utf8')
    .digest();

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', vercelDefaultKey, iv);
  cipher.setAAD(Buffer.from(activeRound.publicCode.toUpperCase(), 'utf8'));

  const plaintext = JSON.stringify({
    v: secretMaterial.formatVersion,
    r: activeRound.publicCode.toUpperCase(),
    w: 86,
    s: secretMaterial.secretHex,
  });

  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  // Test de descifrado local con la clave de Vercel
  const decipher = crypto.createDecipheriv('aes-256-gcm', vercelDefaultKey, iv);
  decipher.setAAD(Buffer.from(activeRound.publicCode.toUpperCase(), 'utf8'));
  decipher.setAuthTag(tag);
  const decStr = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]).toString('utf8');
  console.log('Descifrado verificado OK:', decStr);

  // Actualizar en Neon
  await prisma.round.update({
    where: { id: activeRound.id },
    data: {
      commitmentHash: secretMaterial.commitmentHash,
      encryptedPayload: encrypted.toString('hex'),
      encryptionIv: iv.toString('hex'),
      encryptionTag: tag.toString('hex'),
      closesAt: new Date(Date.now() + 5 * 60 * 1000), // Dar 5 minutos completos desde ahora
    },
  });

  console.log('¡Ronda actualizada exitosamente en Neon con clave compatible con Vercel y 5 minutos nuevos!');
  await prisma.$disconnect();
}

run().catch(console.error);
