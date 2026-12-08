import React from 'react';
import { Info } from 'lucide-react';
import type { PlatformPerformanceLimits } from '../../lib/loadProfileMath';

interface PlatformGuardrailBannerProps {
  platformId?: 'extension' | 'desktop' | 'android' | 'web';
  limits: PlatformPerformanceLimits;
  goalLabel?: string;
}

function getGuardrailBannerCopy(
  platformId: PlatformGuardrailBannerProps['platformId'],
  limits: PlatformPerformanceLimits,
  goalLabel: string
): { title: string; body: string } {
  if (platformId === 'extension') {
    return {
      title: `Browser Extension Guardrail (Max ${limits.maxVUs} VUs)`,
      body: `Chromium caps HTTP/1.1 to ${limits.http1ConnectionLimit || 6} concurrent sockets per host. For true ${goalLabel} up to 10,000 VUs, use AirREST Desktop.`,
    };
  }
  if (platformId === 'android') {
    return {
      title: `Android Smoke Mode (Max ${limits.maxVUs} VUs)`,
      body: `Meant only for preview and quick smoke checks, not real performance testing. Mobile runtimes cap virtual users for stability—use AirREST Desktop for true ${goalLabel} up to 10,000 VUs.`,
    };
  }
  return {
    title: `Web Guardrail (Max ${limits.maxVUs} VUs)`,
    body: `Web runtimes cap virtual users for stability. Use AirREST Desktop for true ${goalLabel} up to 10,000 VUs.`,
  };
}

/**
 * Displays the platform virtual-user guardrail banner above Load and Stress test settings.
 */
export const PlatformGuardrailBanner: React.FC<PlatformGuardrailBannerProps> = ({
  platformId,
  limits,
  goalLabel = 'high-load testing',
}) => {
  if (!limits.isBoundedJsOnly) {
    return null;
  }

  const { title, body } = getGuardrailBannerCopy(platformId, limits, goalLabel);

  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-sky-500/25 bg-sky-500/10 px-3 py-2 text-xs text-sky-700 dark:text-sky-300">
      <Info className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <span className="font-semibold">{title}:</span> {body}
      </div>
    </div>
  );
};
