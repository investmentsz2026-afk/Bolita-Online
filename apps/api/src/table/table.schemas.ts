import { z } from 'zod';
import { MAX_COIN_AMOUNT, MIN_COIN_AMOUNT } from '../admin/cashier.schemas';

export const placeBetSchema = z
  .object({
    roundPublicId: z
      .string({
        required_error: 'Falta el identificador de la ronda activa.',
      })
      .trim()
      .toUpperCase()
      .min(4, 'Identificador de ronda inválido.')
      .max(24, 'Identificador de ronda inválido.'),
    chosenNumber: z
      .number({
        required_error: 'Elige un número del 1 al 100.',
        invalid_type_error: 'El número elegido debe ser un entero del 1 al 100.',
      })
      .int('El número elegido debe ser un entero sin decimales.')
      .min(1, 'El número elegido debe estar entre 1 y 100.')
      .max(100, 'El número elegido debe estar entre 1 y 100.'),
    amount: z
      .number({
        required_error: 'Ingresa la cantidad de monedas a apostar.',
        invalid_type_error: 'El importe debe ser un número entero positivo.',
      })
      .int('No se admiten cantidades fraccionarias ni decimales.')
      .min(MIN_COIN_AMOUNT, 'El importe mínimo de apuesta es 1 moneda.')
      .max(
        MAX_COIN_AMOUNT,
        `El importe no puede superar ${MAX_COIN_AMOUNT.toLocaleString('es-ES')} monedas.`,
      ),
    idempotencyKey: z
      .string({
        required_error: 'Falta la clave única de confirmación de la jugada.',
      })
      .trim()
      .min(8, 'La clave de confirmación debe tener al menos 8 caracteres.')
      .max(120, 'La clave de confirmación es demasiado larga.'),
  })
  .strip();

export type PlaceBetInput = z.output<typeof placeBetSchema>;
