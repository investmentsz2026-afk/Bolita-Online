import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from './ui/Button';

interface CopyPlayerIdButtonProps {
  publicId: string;
  size?: 'sm' | 'default';
  label?: string;
}

export const CopyPlayerIdButton: React.FC<CopyPlayerIdButtonProps> = ({
  publicId,
  size = 'sm',
  label = 'Copiar ID',
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(publicId);
      setCopied(true);
      toast.success('ID copiado', {
        description: `Tu identificador ${publicId} está en el portapapeles.`,
      });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = publicId;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      toast.success('ID copiado', {
        description: `Tu identificador ${publicId} está en el portapapeles.`,
      });
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <Button
      type="button"
      variant="secondary"
      size={size}
      onClick={handleCopy}
      aria-label={`Copiar ID de jugador ${publicId}`}
      className="border-amber-400/55 bg-[#0A162D]/90 text-white shadow-[0_0_14px_rgba(251,191,36,0.18)] hover:border-amber-400 hover:bg-amber-400/10"
    >
      {copied ? (
        <>
          <Check className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <span>Copiado</span>
        </>
      ) : (
        <>
          <Copy className="h-4 w-4 text-amber-400" aria-hidden="true" />
          <span>{label}</span>
        </>
      )}
    </Button>
  );
};
