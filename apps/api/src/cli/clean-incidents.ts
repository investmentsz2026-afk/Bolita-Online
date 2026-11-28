import { PrismaClient, RoundStatus } from '@prisma/client';

const neonUrl =
  'postgresql://neondb_owner:npg_GLIPOqgve67S@ep-calm-cloud-bdpodjrd-pooler.c-8.us-east-2.aws.neon.tech/bolita_test?sslmode=require&channel_binding=require';

const prisma = new PrismaClient({
  datasources: { db: { url: neonUrl } },
});

async function main() {
  // Ajustar RD-2UKK9C y RD-5P5XJG al pasado
  const targets = ['RD-2UKK9C', 'RD-5P5XJG'];
  for (const code of targets) {
    const round = await prisma.round.findUnique({ where: { publicCode: code } });
    if (round) {
      const pastOpened = new Date(Date.now() - 48 * 3600 * 1000);
      const pastClosed = new Date(Date.now() - 47 * 3600 * 1000);
      await prisma.round.update({
        where: { id: round.id },
        data: {
          openedAt: pastOpened,
          closesAt: pastClosed,
          closedAt: pastClosed,
        },
      });
      console.log(`Ronda antigua ${code} ajustada al pasado correctamente.`);
    }
  }

  // Comprobar la ronda más reciente terminada
  const latestSettled = await prisma.round.findFirst({
    where: {
      status: RoundStatus.LIQUIDADA,
    },
    orderBy: { createdAt: 'desc' },
  });
  console.log(`Última ronda liquidada según createdAt: ${latestSettled?.publicCode}, ganador: ${latestSettled?.revealedWinningNumber}`);
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
