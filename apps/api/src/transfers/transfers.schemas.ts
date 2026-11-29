import { z } from 'zod';

export const searchRecipientSchema = z.object({
  publicId: z
    .string({ required_error: 'Ingresa el ID del jugador' })
    .trim()
    .min(3, 'El ID debe tener al menos 3 caracteres')
    .max(20, 'ID no válido'),
});

export const sendTransferSchema = z.object({
  recipientPublicId: z
    .string({ required_error: 'El ID del receptor es requerido' })
    .trim()
    .min(3, 'ID de receptor no válido')
    .max(20, 'ID de receptor no válido'),
  amount: z
    .number({ required_error: 'Ingresa la cantidad de monedas a enviar' })
    .int('La cantidad debe ser un número entero')
    .min(1, 'La cantidad mínima a enviar es 1 moneda')
    .max(1_000_000, 'Importe máximo por transferencia excedido'),
  message: z
    .string()
    .trim()
    .max(180, 'El mensaje no puede superar 180 caracteres')
    .optional(),
  idempotencyKey: z
    .string()
    .trim()
    .max(120)
    .optional(),
});

export type SearchRecipientInput = z.infer<typeof searchRecipientSchema>;
export type SendTransferInput = z.infer<typeof sendTransferSchema>;
