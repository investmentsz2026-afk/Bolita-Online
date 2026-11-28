import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { User, UserRole } from '@prisma/client';
import { Request, Response } from 'express';
import { AuthService, SESSION_COOKIE_NAME } from './auth.service';

export const ROLES_KEY = 'bolita_roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

export interface AuthenticatedRequest extends Request {
  user?: User;
  csrfToken?: string;
}

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const res = context.switchToHttp().getResponse<Response>();

    // Evitar almacenamiento en caché de respuestas privadas
    res.setHeader(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, proxy-revalidate',
    );
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (!rawToken) {
      throw new UnauthorizedException({
        message: 'Debes iniciar sesión para acceder a esta sección.',
      });
    }

    const session = await this.authService.getSessionByRawToken(rawToken);
    if (!session) {
      res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
      throw new UnauthorizedException({
        message: 'Tu sesión ha expirado. Inicia sesión nuevamente.',
      });
    }

    // Protección contra CSRF en métodos que modifican estado
    const method = req.method.toUpperCase();
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      const headerCsrf = req.headers['x-csrf-token'];
      const requestedWith = req.headers['x-requested-with'];
      const csrfMatches =
        typeof headerCsrf === 'string' && headerCsrf === session.csrfSecret;
      const customHeaderPresent =
        typeof requestedWith === 'string' &&
        requestedWith.toLowerCase() === 'bolita-web';

      if (!csrfMatches && !customHeaderPresent) {
        throw new ForbiddenException({
          message:
            'Solicitud rechazada por protección contra solicitudes falsificadas (CSRF).',
        });
      }
    }

    req.user = session.user;
    req.csrfToken = session.csrfSecret;

    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (requiredRoles && requiredRoles.length > 0) {
      if (!requiredRoles.includes(session.user.role)) {
        throw new ForbiddenException({
          message: 'No tienes permisos para acceder a este recurso.',
        });
      }
    }

    return true;
  }
}
