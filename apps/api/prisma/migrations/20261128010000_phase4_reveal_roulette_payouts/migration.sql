-- AlterEnum: añade el tipo de movimiento PREMIO y el estado de ronda LIQUIDADA
ALTER TYPE "MovementType" ADD VALUE IF NOT EXISTS 'PREMIO';
ALTER TYPE "RoundStatus" ADD VALUE IF NOT EXISTS 'LIQUIDADA';

-- CreateEnum: estados de resolución de un ticket tras el cierre de la ronda
CREATE TYPE "TicketStatus" AS ENUM ('PENDIENTE', 'GANADOR', 'SIN_PREMIO');

-- AlterTable: campos de revelación verificada, inicio de giro y auditoría de liquidación en rounds
ALTER TABLE "rounds"
ADD COLUMN "revealed_winning_number" INTEGER,
ADD COLUMN "revealed_secret_hex" VARCHAR(128),
ADD COLUMN "revealed_at" TIMESTAMP(3),
ADD COLUMN "spin_started_at" TIMESTAMP(3),
ADD COLUMN "settled_at" TIMESTAMP(3),
ADD COLUMN "winning_tickets_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "expected_total_payout" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "credited_total_payout" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "rounds"
ADD CONSTRAINT "rounds_revealed_winning_number_range_chk"
CHECK ("revealed_winning_number" IS NULL OR ("revealed_winning_number" >= 1 AND "revealed_winning_number" <= 100));

-- AlterTable: estado de resolución y premio acreditado en tickets
ALTER TABLE "tickets"
ADD COLUMN "status" "TicketStatus" NOT NULL DEFAULT 'PENDIENTE',
ADD COLUMN "credited_payout" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "payout_reference" VARCHAR(160),
ADD COLUMN "resolved_at" TIMESTAMP(3);

ALTER TABLE "tickets"
ADD CONSTRAINT "tickets_credited_payout_non_negative_chk"
CHECK ("credited_payout" >= 0);

-- AlterTable: vínculo único 1:1 en PostgreSQL entre un movimiento de PREMIO y el ticket ganador (impide acreditar dos veces el mismo ticket)
ALTER TABLE "movements"
ADD COLUMN "prize_ticket_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "movements_prize_ticket_id_key" ON "movements"("prize_ticket_id");
CREATE INDEX "rounds_revealed_at_idx" ON "rounds"("revealed_at");
CREATE INDEX "tickets_round_id_status_idx" ON "tickets"("round_id", "status");

-- AddForeignKey
ALTER TABLE "movements" ADD CONSTRAINT "movements_prize_ticket_id_fkey" FOREIGN KEY ("prize_ticket_id") REFERENCES "tickets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
