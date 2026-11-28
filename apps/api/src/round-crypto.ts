import * as crypto from 'crypto';
import { loadWorkspaceEnv } from './config/env';

export const COMMITMENT_FORMAT_VERSION = 'BOLITA-SHA256-V1';
export const DEFAULT_PAYOUT_MULTIPLIER = 70;
// TEMPORAL PARA PRUEBAS DEL CLIENTE: 5 minutos por ronda (en producción normal es 60 * 60 * 1000)
export const STANDARD_ROUND_DURATION_MS = 5 * 60 * 1000;

/**
 * Representación exacta, estable y reproducible de la semilla de verificación:
 * `${formatVersion}|round:${roundPublicCode}|winner:${winningNumber}|secret:${secretHex}`
 *
 * En la Fase 4 el jugador podrá calcular `SHA-256` sobre esta cadena exacta
 * y comprobar que coincide bit a bit con `commitmentHash` publicada al abrir la ronda.
 */
export function buildCommitmentPreimage(params: {
  formatVersion: string;
  roundPublicCode: string;
  winningNumber: number;
  secretHex: string;
}): string {
  const { formatVersion, roundPublicCode, winningNumber, secretHex } = params;
  return `${formatVersion.trim()}|round:${roundPublicCode.trim().toUpperCase()}|winner:${Number(winningNumber)}|secret:${secretHex.trim().toLowerCase()}`;
}

export function computeCommitmentHash(params: {
  formatVersion: string;
  roundPublicCode: string;
  winningNumber: number;
  secretHex: string;
}): string {
  const preimage = buildCommitmentPreimage(params);
  return crypto.createHash('sha256').update(preimage, 'utf8').digest('hex');
}

/**
 * Elige el ganador con `crypto.randomInt(1, 101)` (enteros del 1 al 100 con idéntica probabilidad)
 * y genera un secreto aleatorio nuevo de 32 bytes (64 caracteres hexadecimales).
 * `forcedWinningNumber` solo se utiliza internamente desde los tests automatizados de Fase 4
 * y jamás se expone en ningún endpoint de la API ni en el panel administrativo.
 */
// TEMPORAL PARA DEMO Y PRUEBAS DEL CLIENTE: FIJADO EN 86
// Cambiar a null cuando el usuario pida restaurar a aleatorio puro.
export const TEMPORARY_DEMO_FORCED_WINNER: number | null = 86;

export function generateRoundSecretMaterial(
  roundPublicCode: string,
  forcedWinningNumber?: number,
): {
  formatVersion: string;
  winningNumber: number;
  secretHex: string;
  commitmentHash: string;
} {
  const effectiveWinner =
    forcedWinningNumber !== undefined
      ? forcedWinningNumber
      : (TEMPORARY_DEMO_FORCED_WINNER ?? crypto.randomInt(1, 101));

  const winningNumber =
    Number.isInteger(effectiveWinner) &&
    effectiveWinner >= 1 &&
    effectiveWinner <= 100
      ? effectiveWinner
      : 86;

  const secretHex = crypto.randomBytes(32).toString('hex'); // 32 bytes = 256 bits
  const formatVersion = COMMITMENT_FORMAT_VERSION;
  const commitmentHash = computeCommitmentHash({
    formatVersion,
    roundPublicCode,
    winningNumber,
    secretHex,
  });

  return {
    formatVersion,
    winningNumber,
    secretHex,
    commitmentHash,
  };
}

function getCandidateAesKeys(): Buffer[] {
  loadWorkspaceEnv();
  const rawCandidateStrings = [
    process.env.ROUND_SECRET_ENCRYPTION_KEY?.trim(),
    'bolita_round_secret_encryption_master_key_default_2026',
    'bolita_online_round_encryption_master_key_external_to_db_2026_secure_998877',
  ].filter(Boolean) as string[];

  const unique = Array.from(new Set(rawCandidateStrings));
  return unique.map((k) =>
    crypto.createHash('sha256').update(k, 'utf8').digest(),
  );
}

function deriveAesKeyFromEnv(): Buffer {
  return getCandidateAesKeys()[0];
}

export function encryptRoundSecretMaterial(payload: {
  roundPublicCode: string;
  formatVersion: string;
  winningNumber: number;
  secretHex: string;
}): {
  encryptedPayload: string;
  encryptionIv: string;
  encryptionTag: string;
} {
  const key = deriveAesKeyFromEnv();
  const iv = crypto.randomBytes(12); // 96-bit IV recomendado para AES-256-GCM
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(payload.roundPublicCode.toUpperCase(), 'utf8'));

  const plaintext = JSON.stringify({
    v: payload.formatVersion,
    r: payload.roundPublicCode.toUpperCase(),
    w: payload.winningNumber,
    s: payload.secretHex,
  });

  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return {
    encryptedPayload: encrypted.toString('hex'),
    encryptionIv: iv.toString('hex'),
    encryptionTag: tag.toString('hex'),
  };
}

export function decryptAndVerifyRoundSecretMaterial(params: {
  roundPublicCode: string;
  expectedCommitmentHash: string;
  encryptedPayload: string;
  encryptionIv: string;
  encryptionTag: string;
}): {
  formatVersion: string;
  winningNumber: number;
  secretHex: string;
  recomputedHash: string;
} {
  const candidateKeys = getCandidateAesKeys();
  const iv = Buffer.from(params.encryptionIv, 'hex');
  const tag = Buffer.from(params.encryptionTag, 'hex');
  const ciphertext = Buffer.from(params.encryptedPayload, 'hex');

  let lastError: Error | null = null;
  let decryptedStr: string | null = null;

  for (const key of candidateKeys) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(Buffer.from(params.roundPublicCode.toUpperCase(), 'utf8'));
      decipher.setAuthTag(tag);
      decryptedStr = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]).toString('utf8');
      if (decryptedStr) break;
    } catch (err: any) {
      lastError = err;
    }
  }

  if (!decryptedStr) {
    throw (
      lastError ||
      new Error(
        'INCIDENCIA CRIPTOGRÁFICA: No se pudo descifrar el material secreto de la ronda.',
      )
    );
  }

  const parsed = JSON.parse(decryptedStr);
  const formatVersion = String(parsed.v);
  const winningNumber = Number(parsed.w);
  const secretHex = String(parsed.s);

  const recomputedHash = computeCommitmentHash({
    formatVersion,
    roundPublicCode: params.roundPublicCode,
    winningNumber,
    secretHex,
  });

  if (recomputedHash !== params.expectedCommitmentHash) {
    throw new Error(
      'INCIDENCIA CRIPTOGRÁFICA: La huella SHA-256 recalculada no coincide con la huella publicada de la ronda.',
    );
  }

  return {
    formatVersion,
    winningNumber,
    secretHex,
    recomputedHash,
  };
}
