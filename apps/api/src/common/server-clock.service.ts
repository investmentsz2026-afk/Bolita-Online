import { Injectable } from '@nestjs/common';

/**
 * Autoridad de reloj del servidor.
 * En operación normal devuelve siempre `new Date()`.
 * En pruebas automatizadas permite fijar o adelantar el reloj del servidor
 * de forma controlada para verificar cierres de ronda sin esperar una hora,
 * manteniendo la duración estándar de 1 hora (3 600 000 ms).
 */
@Injectable()
export class ServerClockService {
  private overrideNowMs: number | null = null;

  now(): Date {
    if (this.overrideNowMs !== null) {
      return new Date(this.overrideNowMs);
    }
    return new Date();
  }

  nowMs(): number {
    return this.now().getTime();
  }

  isControlled(): boolean {
    return this.overrideNowMs !== null;
  }

  setControlledTime(dateOrMs: Date | number | null): void {
    if (dateOrMs === null) {
      this.overrideNowMs = null;
      return;
    }
    this.overrideNowMs =
      typeof dateOrMs === 'number' ? dateOrMs : dateOrMs.getTime();
  }

  advanceTimeMs(deltaMs: number): Date {
    const base = this.nowMs();
    this.overrideNowMs = base + deltaMs;
    return new Date(this.overrideNowMs);
  }
}
