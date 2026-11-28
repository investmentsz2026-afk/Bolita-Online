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
  return null;
};
