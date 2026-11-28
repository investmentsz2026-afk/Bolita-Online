-- CreateTable: system_settings
CREATE TABLE IF NOT EXISTS "system_settings" (
    "key" VARCHAR(64) NOT NULL,
    "value" TEXT NOT NULL,
    "description" VARCHAR(255),
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("key")
);

-- Seed default settings
INSERT INTO "system_settings" ("key", "value", "description")
VALUES
    ('MAX_EXPOSURE_PER_NUMBER', '0', 'Límite máximo de premio comprometido por número en monedas (0 = ilimitado)'),
    ('REAL_OPERATIONS_ENABLED', 'false', 'Control explícito del operador para habilitar apuestas y recargas reales en producción'),
    ('REAL_BETS_ENABLED', 'false', 'Habilitar apuestas reales en producción'),
    ('REAL_RECHARGES_ENABLED', 'false', 'Habilitar recargas reales en producción')
ON CONFLICT ("key") DO NOTHING;
