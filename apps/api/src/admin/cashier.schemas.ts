import { z } from 'zod';

export const MIN_COIN_AMOUNT = 1;
export const MAX_COIN_AMOUNT = 1_000_000;

const strictPositiveIntAmount = z
  .number({
    required_error: 'Ingresa una cantidad de monedas.',
    invalid_type_error: 'La cantidad debe ser un número entero.',
  })
  .int('No se admiten cantidades fraccionarias ni decimales.')
  .min(MIN_COIN_AMOUNT, 'La cantidad debe ser un entero mayor a cero.')
  .max(
    MAX_COIN_AMOUNT,
    `La cantidad no puede superar ${MAX_COIN_AMOUNT.toLocaleString('es-ES')} monedas por operación.`,
  );

const idempotencyKeyField = z
  .string({
    required_error: 'Falta la clave única de operación (idempotencyKey).',
  })
  .trim()
  .min(8, 'La clave de operación debe tener al menos 8 caracteres.')
  .max(120, 'La clave de operación no puede superar 120 caracteres.');

export const rechargeSchema = z
  .object({
    publicId: z
      .string({ required_error: 'Indica el ID público del jugador.' })
      .trim()
      .toUpperCase()
      .min(4, 'Ingresa un ID público válido.')
      .max(16, 'El ID público es demasiado largo.'),
    amount: strictPositiveIntAmount,
    reference: z
      .string({
        required_error: 'Ingresa la referencia o comprobante del pago recibido.',
      })
      .trim()
      .min(3, 'La referencia del comprobante debe tener al menos 3 caracteres.')
      .max(120, 'La referencia no puede superar 120 caracteres.'),
    internalNote: z
      .string()
      .trim()
      .max(400, 'La nota interna no puede superar 400 caracteres.')
      .optional(),
    idempotencyKey: idempotencyKeyField,
  })
  .strip();

export const reserveWithdrawalSchema = z
  .object({
    publicId: z
      .string({ required_error: 'Indica el ID público del jugador.' })
      .trim()
      .toUpperCase()
      .min(4, 'Ingresa un ID público válido.')
      .max(16, 'El ID público es demasiado largo.'),
    amount: strictPositiveIntAmount,
    requestReference: z
      .string()
      .trim()
      .max(120, 'La referencia de solicitud no puede superar 120 caracteres.')
      .optional(),
    internalNote: z
      .string()
      .trim()
      .max(400, 'La nota interna no puede superar 400 caracteres.')
      .optional(),
    idempotencyKey: idempotencyKeyField,
  })
  .strip();

export const confirmWithdrawalPaymentSchema = z
  .object({
    paymentReference: z
      .string({
        required_error:
          'Ingresa la referencia de la transferencia o pago realizado.',
      })
      .trim()
      .min(3, 'La referencia de pago debe tener al menos 3 caracteres.')
      .max(120, 'La referencia de pago no puede superar 120 caracteres.'),
    internalNote: z
      .string()
      .trim()
      .max(400, 'La nota interna no puede superar 400 caracteres.')
      .optional(),
    idempotencyKey: idempotencyKeyField,
  })
  .strip();

export const cancelWithdrawalSchema = z
  .object({
    cancelReason: z
      .string({
        required_error: 'Indica el motivo por el cual se cancela el retiro.',
      })
      .trim()
      .min(4, 'El motivo de cancelación debe tener al menos 4 caracteres.')
      .max(200, 'El motivo de cancelación no puede superar 200 caracteres.'),
    internalNote: z
      .string()
      .trim()
      .max(400, 'La nota interna no puede superar 400 caracteres.')
      .optional(),
    idempotencyKey: idempotencyKeyField,
  })
  .strip();

export const balanceCorrectionSchema = z
  .object({
    publicId: z
      .string({ required_error: 'Indica el ID público del jugador.' })
      .trim()
      .toUpperCase()
      .min(4, 'Ingresa un ID público válido.')
      .max(16, 'El ID público es demasiado largo.'),
    direction: z.enum(['AGREGAR', 'QUITAR'], {
      required_error: 'Selecciona si deseas agregar o quitar monedas.',
    }),
    amount: strictPositiveIntAmount,
    reason: z
      .string({
        required_error: 'El motivo de la corrección es obligatorio.',
      })
      .trim()
      .min(5, 'Describe el motivo de la corrección (mínimo 5 caracteres).')
      .max(220, 'El motivo no puede superar 220 caracteres.'),
    reference: z
      .string()
      .trim()
      .max(120, 'La referencia no puede superar 120 caracteres.')
      .optional(),
    internalNote: z
      .string()
      .trim()
      .max(400, 'La nota interna no puede superar 400 caracteres.')
      .optional(),
    idempotencyKey: idempotencyKeyField,
  })
  .strip();

export const updatePlayerStatusSchema = z
  .object({
    status: z.enum(['ACTIVO', 'BLOQUEADO'], {
      required_error: 'Indica el nuevo estado de la cuenta.',
    }),
    reason: z
      .string()
      .trim()
      .max(220, 'El motivo no puede superar 220 caracteres.')
      .optional(),
  })
  .strip();

export const createStaffSchema = z
  .object({
    displayName: z
      .string({ required_error: 'Ingresa el nombre visible.' })
      .trim()
      .min(2, 'El nombre visible debe tener al menos 2 caracteres.')
      .max(60, 'El nombre visible no puede superar 60 caracteres.'),
    email: z
      .string({ required_error: 'Ingresa el correo electrónico.' })
      .trim()
      .toLowerCase()
      .email('Ingresa un correo electrónico válido.')
      .max(180, 'El correo es demasiado largo.'),
    password: z
      .string({ required_error: 'Ingresa una contraseña.' })
      .min(8, 'La contraseña debe tener al menos 8 caracteres.')
      .max(128, 'La contraseña no puede superar 128 caracteres.'),
    role: z.enum(['MODERADOR', 'ADMINISTRADOR'], {
      required_error: 'Selecciona el rol del personal.',
    }),
    dailyRechargeLimit: z
      .number({
        invalid_type_error: 'El límite diario debe ser un número entero.',
      })
      .int('El límite diario debe ser un número entero.')
      .min(0, 'El límite diario no puede ser negativo.')
      .max(10_000_000, 'El límite diario no puede superar 10,000,000.')
      .default(0),
    confirmAdminGrant: z.boolean().optional(),
  })
  .strip();

export const updateStaffSchema = z
  .object({
    role: z.enum(['MODERADOR', 'ADMINISTRADOR']).optional(),
    status: z.enum(['ACTIVO', 'BLOQUEADO']).optional(),
    dailyRechargeLimit: z
      .number({
        invalid_type_error: 'El límite diario debe ser un número entero.',
      })
      .int('El límite diario debe ser un número entero.')
      .min(0, 'El límite diario no puede ser negativo.')
      .max(10_000_000, 'El límite diario no puede superar 10,000,000.')
      .optional(),
    confirmAdminGrant: z.boolean().optional(),
  })
  .strip();

export type RechargeInput = z.output<typeof rechargeSchema>;
export type ReserveWithdrawalInput = z.output<typeof reserveWithdrawalSchema>;
export type ConfirmWithdrawalPaymentInput = z.output<
  typeof confirmWithdrawalPaymentSchema
>;
export type CancelWithdrawalInput = z.output<typeof cancelWithdrawalSchema>;
export type BalanceCorrectionInput = z.output<typeof balanceCorrectionSchema>;
export type UpdatePlayerStatusInput = z.output<typeof updatePlayerStatusSchema>;
export type CreateStaffInput = z.output<typeof createStaffSchema>;
export type UpdateStaffInput = z.output<typeof updateStaffSchema>;
