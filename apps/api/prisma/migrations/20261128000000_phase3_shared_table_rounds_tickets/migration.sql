-- AlterEnum: añade el tipo de movimiento APUESTA
ALTER TYPE "MovementType" ADD VALUE IF NOT EXISTS 'APUESTA';

-- CreateEnum: estados de una ronda de sorteo
CREATE TYPE "RoundStatus" AS ENUM ('ABIERTA', 'CERRADA_PENDIENTE', 'INCIDENCIA');

-- CreateTable: rondas de la mesa compartida con ganador secreto cifrado y huella SHA-256
CREATE TABLE "rounds" (
    "id" UUID NOT NULL,
    "public_code" VARCHAR(24) NOT NULL,
    "table_key" VARCHAR(32) NOT NULL DEFAULT 'MESA_PRINCIPAL',
    "status" "RoundStatus" NOT NULL DEFAULT 'ABIERTA',
    "format_version" VARCHAR(32) NOT NULL DEFAULT 'BOLITA-SHA256-V1',
    "commitment_hash" VARCHAR(64) NOT NULL,
    "encrypted_payload" TEXT NOT NULL,
    "encryption_iv" VARCHAR(64) NOT NULL,
    "encryption_tag" VARCHAR(64) NOT NULL,
    "payout_multiplier" INTEGER NOT NULL DEFAULT 70,
    "opened_at" TIMESTAMP(3) NOT NULL,
    "closes_at" TIMESTAMP(3) NOT NULL,
    "closed_at" TIMESTAMP(3),
    "incident_reason" VARCHAR(300),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rounds_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "rounds_payout_multiplier_positive_chk" CHECK ("payout_multiplier" > 0),
    CONSTRAINT "rounds_closes_after_open_chk" CHECK ("closes_at" > "opened_at")
);

-- CreateTable: tickets verificables de apuestas emitidos a los jugadores
CREATE TABLE "tickets" (
    "id" UUID NOT NULL,
    "ticket_code" VARCHAR(24) NOT NULL,
    "round_id" UUID NOT NULL,
    "round_public_id" VARCHAR(24) NOT NULL,
    "player_id" UUID NOT NULL,
    "chosen_number" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "multiplier" INTEGER NOT NULL DEFAULT 70,
    "possible_payout" INTEGER NOT NULL,
    "commitment_hash" VARCHAR(64) NOT NULL,
    "idempotency_key" VARCHAR(120) NOT NULL,
    "accepted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tickets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tickets_chosen_number_range_chk" CHECK ("chosen_number" >= 1 AND "chosen_number" <= 100),
    CONSTRAINT "tickets_amount_positive_chk" CHECK ("amount" > 0),
    CONSTRAINT "tickets_multiplier_positive_chk" CHECK ("multiplier" > 0),
    CONSTRAINT "tickets_possible_payout_chk" CHECK ("possible_payout" = "amount" * "multiplier")
);

-- AlterTable: vincular movimiento con su ticket emitido
ALTER TABLE "movements"
ADD COLUMN "ticket_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "rounds_public_code_key" ON "rounds"("public_code");

-- Índice único parcial en PostgreSQL: impide que dos procesos abran a la vez dos rondas ABIERTA para la misma mesa
CREATE UNIQUE INDEX "rounds_one_open_per_table_idx" ON "rounds"("table_key") WHERE ("status" = 'ABIERTA');

-- CreateIndex
CREATE INDEX "rounds_table_key_status_idx" ON "rounds"("table_key", "status");

-- CreateIndex
CREATE INDEX "rounds_closes_at_idx" ON "rounds"("closes_at");

-- CreateIndex
CREATE UNIQUE INDEX "tickets_ticket_code_key" ON "tickets"("ticket_code");

-- CreateIndex
CREATE UNIQUE INDEX "tickets_idempotency_key_key" ON "tickets"("idempotency_key");

-- CreateIndex
CREATE INDEX "tickets_player_id_accepted_at_idx" ON "tickets"("player_id", "accepted_at");

-- CreateIndex
CREATE INDEX "tickets_round_id_chosen_number_idx" ON "tickets"("round_id", "chosen_number");

-- CreateIndex
CREATE UNIQUE INDEX "movements_ticket_id_key" ON "movements"("ticket_id");

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_round_id_fkey" FOREIGN KEY ("round_id") REFERENCES "rounds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_player_id_fkey" FOREIGN KEY ("player_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movements" ADD CONSTRAINT "movements_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
