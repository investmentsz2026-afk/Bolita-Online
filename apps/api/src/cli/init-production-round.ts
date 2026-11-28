import * as crypto from 'crypto';
import { PrismaClient, RoundStatus } from '@prisma/client';
import {
  COMMITMENT_FORMAT_VERSION,
  DEFAULT_PAYOUT_MULTIPLIER,
  generateRoundSecretMaterial,
  encryptRoundSecretMaterial,
} from '../round-crypto';

const neonUrl =
  'postgresql://neondb_owner:npg_GLIPOqgve67S@ep-calm-cloud-bdpodjrd-pooler.c-8.us-east-2.aws.neon.tech/bolita_test?sslmode=require&channel_binding=require';

const prisma = new PrismaClient({
  datasources: { db: { url: neonUrl } },
});

async function main() {
  console.log('--- INICIALIZANDO MESA DE PRODUCCIÓN PARA DINERO REAL ---');

  // 1. Cerrar y liquidar cualquier ronda de prueba abierta
  const openRounds = await prisma.round.findMany({
    where: { status: RoundStatus.ABIERTA },
  });

  for (const r of openRounds) {
    console.log(`Cerrando ronda de prueba anterior ${r.publicCode}...`);
    await prisma.round.update({
      where: { id: r.id },
      data: {
        status: RoundStatus.LIQUIDADA,
        closedAt: new Date(),
        settledAt: new Date(),
      },
    });
  }

  // 2. Calcular la hora en punto exacta de cierre (sincronizada con reloj de pared EE.UU. :00:00)
  const now = new Date();
  const nextHour = new Date(now.getTime());
  nextHour.setUTCMinutes(0, 0, 0);
  nextHour.setUTCHours(nextHour.getUTCHours() + 1);

  // Si queda menos de 5 minutos para la hora en punto, dar la siguiente hora completa
  const closesAt =
    nextHour.getTime() - now.getTime() < 5 * 60 * 1000
      ? new Date(nextHour.getTime() + 60 * 60 * 1000)
      : nextHour;

  // 3. Generar número ganador 100% ALEATORIO puro del 1 al 100
  const randomWinner = crypto.randomInt(1, 101);
  const publicCode = `RD-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

  const secretMaterial = generateRoundSecretMaterial(publicCode, randomWinner);
  const encrypted = encryptRoundSecretMaterial({
    roundPublicCode: publicCode,
    formatVersion: secretMaterial.formatVersion,
    winningNumber: randomWinner,
    secretHex: secretMaterial.secretHex,
  });

  const created = await prisma.round.create({
    data: {
      publicCode,
      tableKey: 'MESA_PRINCIPAL',
      status: RoundStatus.ABIERTA,
      payoutMultiplier: DEFAULT_PAYOUT_MULTIPLIER,
      formatVersion: COMMITMENT_FORMAT_VERSION,
      commitmentHash: secretMaterial.commitmentHash,
      encryptedPayload: encrypted.encryptedPayload,
      encryptionIv: encrypted.encryptionIv,
      encryptionTag: encrypted.encryptionTag,
      openedAt: now,
      closesAt,
    },
  });

  console.log('✅ ¡RONDA OFICIAL DE PRODUCCIÓN CREADA CON ÉXITO!');
  console.log(`- Código: ${created.publicCode}`);
  console.log(`- Apertura: ${now.toISOString()}`);
  console.log(`- Cierre en punto: ${closesAt.toISOString()}`);
  console.log(`- Minutos hasta el cierre: ${((closesAt.getTime() - now.getTime()) / 60000).toFixed(1)} min`);
  console.log(`- Cierre de apuestas (minuto 59): ${new Date(closesAt.getTime() - 60000).toISOString()}`);
  console.log(`- Hash Criptográfico SHA-256 publicado: ${created.commitmentHash}`);
  console.log(`- Ganador secreto aleatorio generado: [PROTEGIDO CERO-CONOCIMIENTO]`);
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
