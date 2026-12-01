const REFERRAL_STORAGE_KEY = 'bolita_referral_invite_v1';
const REFERRAL_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 días (mantiene el enlace al instalar PWA)

interface StoredReferral {
  code: string;
  savedAt: number;
}

function normalizeReferralCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase();
  if (!/^[A-Z0-9-]{3,32}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function saveReferralCode(rawCode: string): string | null {
  const code = normalizeReferralCode(rawCode);
  if (!code) return null;
  try {
    const payload: StoredReferral = { code, savedAt: Date.now() };
    window.localStorage.setItem(REFERRAL_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Modo privado o almacenamiento no disponible
  }
  return code;
}

export function captureReferralFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('ref') || params.get('invite') || params.get('codigo');
    if (raw) {
      return saveReferralCode(raw);
    }
  } catch {
    // Ignorar query malformada
  }
  return null;
}

export function getStoredReferralCode(): string | null {
  try {
    const raw = window.localStorage.getItem(REFERRAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredReferral;
    if (!parsed?.code || typeof parsed.savedAt !== 'number') {
      window.localStorage.removeItem(REFERRAL_STORAGE_KEY);
      return null;
    }
    if (Date.now() - parsed.savedAt > REFERRAL_TTL_MS) {
      window.localStorage.removeItem(REFERRAL_STORAGE_KEY);
      return null;
    }
    return normalizeReferralCode(parsed.code);
  } catch {
    return null;
  }
}

export function clearStoredReferralCode(): void {
  try {
    window.localStorage.removeItem(REFERRAL_STORAGE_KEY);
  } catch {
    // Ignorar
  }
}

export function buildReferralShareUrl(publicId: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://bolita-online.vercel.app';
  return `${origin}/?ref=${encodeURIComponent(publicId.trim().toUpperCase())}`;
}

export function buildReferralShareMessage(
  displayName: string,
  publicId: string,
  shareUrl: string,
): string {
  return `🎰 ¡Hola! Te invito a jugar en Bolita Online. Soy ${displayName} (ID: ${publicId}). Entra e instala la app desde mi enlace y ambos recibiremos 25 monedas gratis automáticamente al crear tu cuenta:\n${shareUrl}`;
}

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let deferredPwaPrompt: BeforeInstallPromptEvent | null = null;
const pwaListeners = new Set<(prompt: BeforeInstallPromptEvent | null) => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPwaPrompt = event as BeforeInstallPromptEvent;
    pwaListeners.forEach((cb) => cb(deferredPwaPrompt));
  });

  window.addEventListener('appinstalled', () => {
    deferredPwaPrompt = null;
    pwaListeners.forEach((cb) => cb(null));
  });
}

export function getDeferredInstallPrompt(): BeforeInstallPromptEvent | null {
  return deferredPwaPrompt;
}

export function subscribeInstallPrompt(
  listener: (prompt: BeforeInstallPromptEvent | null) => void,
): () => void {
  pwaListeners.add(listener);
  listener(deferredPwaPrompt);
  return () => {
    pwaListeners.delete(listener);
  };
}

export function clearDeferredInstallPrompt(): void {
  deferredPwaPrompt = null;
  pwaListeners.forEach((cb) => cb(null));
}
