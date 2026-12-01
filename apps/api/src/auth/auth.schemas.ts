import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

export const registerSchema = z
  .object({
    displayName: z
      .string({
        required_error: 'Ingresa tu nombre visible.',
      })
      .trim()
      .min(2, 'El nombre visible debe tener al menos 2 caracteres.')
      .max(60, 'El nombre visible no puede superar 60 caracteres.'),
    email: z
      .string({
        required_error: 'Ingresa tu correo electrónico.',
      })
      .trim()
      .toLowerCase()
      .email('Ingresa un correo electrónico válido.')
      .max(180, 'El correo es demasiado largo.'),
    password: z
      .string({
        required_error: 'Ingresa una contraseña.',
      })
      .min(8, 'La contraseña debe tener al menos 8 caracteres.')
      .max(128, 'La contraseña no puede superar 128 caracteres.'),
    referralCode: z
      .string()
      .trim()
      .max(32, 'El código de invitación no es válido.')
      .optional()
      .transform((val) => (val && val.length > 0 ? val.toUpperCase() : undefined)),
  })
  // strip() ignora silenciosamente campos extra como "role" o "balance" para que
  // ningún intento de escalación de privilegios en el registro público surta efecto.
  .strip();

export const loginSchema = z
  .object({
    email: z
      .string({
        required_error: 'Ingresa tu correo electrónico.',
      })
      .trim()
      .toLowerCase()
      .email('Ingresa un correo electrónico válido.'),
    password: z
      .string({
        required_error: 'Ingresa tu contraseña.',
      })
      .min(1, 'Ingresa tu contraseña.'),
  })
  .strip();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;

export function validateWithZod<T extends z.ZodTypeAny>(
  schema: T,
  payload: unknown,
): z.output<T> {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || 'general';
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    const firstMessage =
      result.error.issues[0]?.message || 'Revisa los datos del formulario.';
    throw new BadRequestException({
      message: firstMessage,
      fieldErrors,
    });
  }
  return result.data;
}
