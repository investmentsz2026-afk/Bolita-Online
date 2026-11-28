import React, { useEffect, useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { apiRequest } from '../lib/api';

interface TableStatusResponse {
  environment?: {
    isDemo: boolean;
    databaseName: string;
    badgeLabel: string | null;
  };
}

export const DemoModeBanner: React.FC = () => {
  const [envInfo, setEnvInfo] = useState<{
    isDemo: boolean;
    databaseName: string;
    badgeLabel: string | null;
  } | null>(null);

  useEffect(() => {
    let mounted = true;
    apiRequest<TableStatusResponse>('/table/status', { method: 'GET' })
      .then((data) => {
        if (mounted && data?.environment?.isDemo) {
          setEnvInfo(data.environment);
        }
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  if (!envInfo?.isDemo) {
    return null;
  }

  return (
    <div
      role="status"
      data-testid="demo-mode-banner"
      className="w-full border-b border-mint-border bg-mint px-3 py-1.5 text-petrol"
    >
      <div className="mx-auto flex max-w-5xl items-center justify-center gap-1.5 text-center text-xs font-extrabold tracking-tight">
        <FlaskConical
          className="h-3.5 w-3.5 shrink-0 text-forest"
          aria-hidden="true"
        />
        <span>Modo demo · Sin dinero real</span>
      </div>
    </div>
  );
};
