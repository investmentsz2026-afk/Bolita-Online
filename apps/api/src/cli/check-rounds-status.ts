import { PrismaClient } from '@prisma/client';

const neonUrl =
  'postgresql://neondb_owner:npg_GLIPOqgve67S@ep-calm-cloud-bdpodjrd-pooler.c-8.us-east-2.aws.neon.tech/bolita_test?sslmode=require&channel_binding=require';

const prisma = new PrismaClient({
  datasources: { db: { url: neonUrl } },
});

async function main() {
  const rounds = await prisma.round.findMany({
    orderBy: { createdAt: 'desc' },
    take: 6,
  });

  for (const r of rounds) {
    console.log(
      JSON.stringify(
        {
          code: r.publicCode,
          status: r.status,
          winner: r.revealedWinningNumber,
          secret: r.revealedSecretHex ? r.revealedSecretHex.substring(0, 10) + '...' : null,
          closesAt: r.closesAt.toISOString(),
          incidentReason: r.incidentReason,
        },
        null,
        2,
      ),
    );
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
