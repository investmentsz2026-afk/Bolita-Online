-- CreateEnum
CREATE TYPE "MovementType" AS ENUM ('RECARGA', 'RETIRO_RESERVA', 'RETIRO_PAGO', 'RETIRO_CANCELACION', 'CORRECCION_SUMA', 'CORRECCION_RESTA');

-- CreateEnum
CREATE TYPE "MovementStatus" AS ENUM ('CONFIRMADO', 'PENDIENTE', 'PAGADO', 'CANCELADO');

-- CreateEnum
CREATE TYPE "WithdrawalStatus" AS ENUM ('PENDIENTE', 'PAGADO', 'CANCELADO');

-- AlterTable: preserva usuarios y saldos existentes; añade saldo reservado y límite diario de recarga
ALTER TABLE "users"
ADD COLUMN "reserved_balance" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "daily_recharge_limit" INTEGER NOT NULL DEFAULT 0;

-- Restricciones de integridad para impedir saldos disponibles o reservados negativos a nivel de motor PostgreSQL
ALTER TABLE "users"
ADD CONSTRAINT "users_balance_non_negative_chk" CHECK ("balance" >= 0),
ADD CONSTRAINT "users_reserved_balance_non_negative_chk" CHECK ("reserved_balance" >= 0),
ADD CONSTRAINT "users_daily_recharge_limit_non_negative_chk" CHECK ("daily_recharge_limit" >= 0);

-- CreateTable
CREATE TABLE "withdrawal_requests" (
    "id" UUID NOT NULL,
    "player_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" "WithdrawalStatus" NOT NULL DEFAULT 'PENDIENTE',
    "request_reference" VARCHAR(160),
    "payment_reference" VARCHAR(160),
    "cancel_reason" VARCHAR(240),
    "internal_note" VARCHAR(500),
    "idempotency_key" VARCHAR(120) NOT NULL,
    "reserved_by_id" UUID NOT NULL,
    "resolved_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),

    CONSTRAINT "withdrawal_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "withdrawal_requests_amount_positive_chk" CHECK ("amount" > 0)
);

-- CreateTable
CREATE TABLE "movements" (
    "id" UUID NOT NULL,
    "player_id" UUID NOT NULL,
    "operator_id" UUID NOT NULL,
    "type" "MovementType" NOT NULL,
    "status" "MovementStatus" NOT NULL DEFAULT 'CONFIRMADO',
    "concept" VARCHAR(160) NOT NULL,
    "amount" INTEGER NOT NULL,
    "balance_before" INTEGER NOT NULL,
    "balance_after" INTEGER NOT NULL,
    "reserved_before" INTEGER NOT NULL,
    "reserved_after" INTEGER NOT NULL,
    "reference" VARCHAR(160) NOT NULL,
    "recharge_receipt" VARCHAR(160),
    "reason" VARCHAR(240),
    "internal_note" VARCHAR(500),
    "idempotency_key" VARCHAR(120) NOT NULL,
    "withdrawal_id" UUID,
    "operation_day" VARCHAR(16) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "movements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "movements_amount_positive_chk" CHECK ("amount" > 0),
    CONSTRAINT "movements_balance_after_non_negative_chk" CHECK ("balance_after" >= 0),
    CONSTRAINT "movements_reserved_after_non_negative_chk" CHECK ("reserved_after" >= 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "withdrawal_requests_idempotency_key_key" ON "withdrawal_requests"("idempotency_key");

-- CreateIndex
CREATE INDEX "withdrawal_requests_player_id_status_idx" ON "withdrawal_requests"("player_id", "status");

-- CreateIndex
CREATE INDEX "withdrawal_requests_status_created_at_idx" ON "withdrawal_requests"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "movements_recharge_receipt_key" ON "movements"("recharge_receipt");

-- CreateIndex
CREATE UNIQUE INDEX "movements_idempotency_key_key" ON "movements"("idempotency_key");

-- CreateIndex
CREATE INDEX "movements_player_id_created_at_idx" ON "movements"("player_id", "created_at");

-- CreateIndex
CREATE INDEX "movements_operator_id_type_operation_day_idx" ON "movements"("operator_id", "type", "operation_day");

-- CreateIndex
CREATE INDEX "movements_created_at_idx" ON "movements"("created_at");

-- AddForeignKey
ALTER TABLE "withdrawal_requests" ADD CONSTRAINT "withdrawal_requests_player_id_fkey" FOREIGN KEY ("player_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "withdrawal_requests" ADD CONSTRAINT "withdrawal_requests_reserved_by_id_fkey" FOREIGN KEY ("reserved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "withdrawal_requests" ADD CONSTRAINT "withdrawal_requests_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movements" ADD CONSTRAINT "movements_player_id_fkey" FOREIGN KEY ("player_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movements" ADD CONSTRAINT "movements_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movements" ADD CONSTRAINT "movements_withdrawal_id_fkey" FOREIGN KEY ("withdrawal_id") REFERENCES "withdrawal_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
