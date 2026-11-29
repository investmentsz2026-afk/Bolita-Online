import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export const OfflineBanner: React.FC = () => {
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (!isOffline) {
    return null;
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="sticky top-0 z-50 w-full border-b border-[#FFC83D]/55 bg-[#1B1406] px-4 py-2 text-[#FFF5CC] shadow-sm"
    >
      <div className="mx-auto flex max-w-5xl items-center gap-2 text-xs font-bold">
        <WifiOff className="h-4 w-4 shrink-0 text-[#FFC83D]" aria-hidden="true" />
        <span>
          Sin conexión a internet. Revisa tu red para actualizar tu saldo o
          iniciar sesión.
        </span>
      </div>
    </div>
  );
};
