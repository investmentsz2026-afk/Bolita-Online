/**
 * Configuración centralizada de Bolita Online (Fase 1).
 * El número de WhatsApp del administrador se define en un único lugar.
 */

const metaEnv = (import.meta as any).env || {};

export const APP_CONFIG = {
  appName: 'Bolita Online',
  tagline:
    'Elige un número del 1 al 100. Cada hora se revela un ganador para toda la mesa.',
  tableClosedLabel: 'Aún no hay una ronda abierta',
  apiBaseUrl:
    metaEnv.VITE_API_URL ||
    (import.meta.env.PROD ? '/api' : 'http://localhost:4000/api'),
  adminWhatsapp: {
    rawNumber: metaEnv.VITE_ADMIN_WHATSAPP_NUMBER || '17577141110',
    displayNumber:
      metaEnv.VITE_ADMIN_WHATSAPP_DISPLAY || '+1 (757) 714-1110',
  },
} as const;

export function buildWhatsAppUrl(message: string): string {
  const baseUrl = `https://wa.me/${APP_CONFIG.adminWhatsapp.rawNumber}`;
  const encodedText = encodeURIComponent(message);
  return `${baseUrl}?text=${encodedText}`;
}

export function buildRechargeWhatsAppMessage(
  amount: number,
  publicId: string,
): string {
  return `Hola, quiero recargar ${amount} monedas. Mi ID de jugador es ${publicId}`;
}

export function buildWithdrawWhatsAppMessage(
  amount: number,
  publicId: string,
): string {
  return `Hola, quiero retirar ${amount} monedas. Mi ID de jugador es ${publicId}`;
}

export function buildGeneralSupportWhatsAppMessage(publicId?: string): string {
  if (publicId) {
    return `Hola, necesito ayuda con mi cuenta de Bolita Online. Mi ID de jugador es ${publicId}`;
  }
  return 'Hola, quiero información sobre Bolita Online.';
}
