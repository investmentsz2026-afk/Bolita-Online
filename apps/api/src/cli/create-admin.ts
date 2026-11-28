import { PrismaClient, UserRole, UserStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import * as readline from 'readline';
import { z } from 'zod';
import { generatePublicPlayerId } from '../common/public-id';
import { requireDatabaseEnv } from '../config/env';

const cliSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, 'El nombre visible debe tener al menos 2 caracteres.')
    .max(60, 'El nombre visible no puede superar 60 caracteres.'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Debes proporcionar un correo electrónico válido.'),
  password: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres.')
    .max(128, 'La contraseña no puede superar 128 caracteres.'),
  role: z.enum(['ADMINISTRADOR', 'MODERADOR']).default('ADMINISTRADOR'),
});

function parseArgs(argv: string[]) {
  const result: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const [key, inlineVal] = arg.slice(2).split('=');
      if (inlineVal !== undefined) {
        result[key] = inlineVal;
      } else if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
        result[key] = argv[i + 1];
        i++;
      }
    }
  }
  return result;
}

function askQuestion(
  rl: readline.Interface,
  promptText: string,
): Promise<string> {
  return new Promise((resolve) => {
    rl.question(promptText, (answer) => resolve(answer));
  });
}

async function generateUniqueId(prisma: PrismaClient): Promise<string> {
  for (let i = 0; i < 15; i++) {
    const candidate = generatePublicPlayerId();
    const existing = await prisma.user.findUnique({
      where: { publicId: candidate },
      select: { id: true },
    });
    if (!existing) return candidate;
  }
  throw new Error('No fue posible generar un ID único.');
}

async function main() {
  try {
    requireDatabaseEnv();
  } catch (err: any) {
    console.error(err?.message || err);
    process.exit(1);
  }

  const args = parseArgs(process.argv.slice(2));

  let displayName = args.name || args.nombre || process.env.ADMIN_NAME || '';
  let email = args.email || args.correo || process.env.ADMIN_EMAIL || '';
  let password =
    args.password || args.clave || process.env.ADMIN_PASSWORD || '';
  const roleInput = (args.role || args.rol || 'ADMINISTRADOR').toUpperCase();

  if (!displayName || !email || !password) {
    if (!process.stdin.isTTY) {
      console.error(
        'Error: Debes proporcionar --name, --email y --password (sin credenciales predeterminadas).',
      );
      console.error(
        'Ejemplo: npm run create-admin -- --name "Nombre Admin" --email "tu-correo@dominio.com" --password "TuClaveSegura"',
      );
      process.exit(1);
    }

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    console.log(
      '=== Creación segura de Administrador / Personal — Bolita Online ===',
    );
    if (!displayName) {
      displayName = await askQuestion(rl, 'Nombre visible: ');
    }
    if (!email) {
      email = await askQuestion(rl, 'Correo electrónico: ');
    }
    if (!password) {
      password = await askQuestion(rl, 'Contraseña (mínimo 8 caracteres): ');
    }
    rl.close();
  }

  const parsed = cliSchema.safeParse({
    displayName,
    email,
    password,
    role: roleInput === 'MODERADOR' ? 'MODERADOR' : 'ADMINISTRADOR',
  });

  if (!parsed.success) {
    console.error('Error de validación:');
    for (const issue of parsed.error.issues) {
      console.error(` - ${issue.message}`);
    }
    process.exit(1);
  }

  const prisma = new PrismaClient();
  try {
    await prisma.$connect();

    const passwordHash = await argon2.hash(parsed.data.password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });

    const existing = await prisma.user.findUnique({
      where: { email: parsed.data.email },
    });

    if (existing) {
      const updated = await prisma.user.update({
        where: { id: existing.id },
        data: {
          displayName: parsed.data.displayName,
          passwordHash,
          role: parsed.data.role as UserRole,
          status: UserStatus.ACTIVO,
        },
      });
      console.log(
        `Cuenta actualizada con éxito -> Rol: ${updated.role} | Correo: ${updated.email} | ID público: ${updated.publicId}`,
      );
    } else {
      const publicId = await generateUniqueId(prisma);
      const created = await prisma.user.create({
        data: {
          publicId,
          displayName: parsed.data.displayName,
          email: parsed.data.email,
          passwordHash,
          role: parsed.data.role as UserRole,
          status: UserStatus.ACTIVO,
          balance: 0,
        },
      });
      console.log(
        `Cuenta creada con éxito -> Rol: ${created.role} | Correo: ${created.email} | ID público: ${created.publicId}`,
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('No se pudo crear la cuenta:', err?.message || err);
  process.exit(1);
});
