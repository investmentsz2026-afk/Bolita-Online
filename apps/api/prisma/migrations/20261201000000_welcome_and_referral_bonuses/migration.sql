-- Agregar tipos de movimiento para Bono de Bienvenida (primeros 200) y Bono por Referido (25 + 25)
ALTER TYPE "MovementType" ADD VALUE IF NOT EXISTS 'BONO_BIENVENIDA';
ALTER TYPE "MovementType" ADD VALUE IF NOT EXISTS 'BONO_REFERIDO';

-- Columnas de trazabilidad de referidos y bonos en usuarios
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "referred_by_id" UUID,
  ADD COLUMN IF NOT EXISTS "welcome_bonus_granted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "referral_bonus_granted" BOOLEAN NOT NULL DEFAULT false;

-- Llave foránea de referido (idempotente)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_referred_by_id_fkey'
  ) THEN
    ALTER TABLE "users"
      ADD CONSTRAINT "users_referred_by_id_fkey"
      FOREIGN KEY ("referred_by_id") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Índice para consultas rápidas de invitados por jugador
CREATE INDEX IF NOT EXISTS "users_referred_by_id_idx" ON "users"("referred_by_id");
