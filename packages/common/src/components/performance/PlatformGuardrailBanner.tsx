import React from 'react';
import { Info } from 'lucide-react';
import type { PlatformPerformanceLimits } from '../../lib/loadProfileMath';
import { t } from '../../i18n';

interface PlatformGuardrailBannerProps {
  platformId?: 'extension' | 'desktop' | 'android' | 'ios' | 'web';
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
      title: t('runner.guardrail.extensionTitle', { maxVUs: limits.maxVUs }),
      body: t('runner.guardrail.extensionBody', {
        connectionLimit: limits.http1ConnectionLimit || 6,
        goalLabel,
      }),
    };
  }
  if (platformId === 'android') {
    return {
      title: t('runner.guardrail.androidTitle', { maxVUs: limits.maxVUs }),
      body: t('runner.guardrail.androidBody', { goalLabel }),
    };
  }
  if (platformId === 'ios') {
    return {
      title: t('runner.guardrail.iosTitle', { maxVUs: limits.maxVUs }),
      body: t('runner.guardrail.iosBody', { goalLabel }),
    };
  }
  return {
    title: t('runner.guardrail.webTitle', { maxVUs: limits.maxVUs }),
    body: t('runner.guardrail.webBody', { goalLabel }),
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
