import * as crypto from 'crypto';

/**
 * Alfabeto sin caracteres ambiguos (sin 0, O, I, 1, L) para que el ID sea
 * fácil de dictar por voz y copiar sin errores, ej: BL-7K4M9Q
 */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function generatePublicPlayerId(): string {
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return `BL-${code}`;
}
