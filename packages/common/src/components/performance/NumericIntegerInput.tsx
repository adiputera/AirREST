import React, { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { sanitizeIntegerInput } from '../../lib/loadProfileMath';

export interface NumericIntegerInputProps {
  value: number;
  min: number;
  max: number;
  required?: boolean;
  /** Value committed immediately when the input is cleared while typing (for optional 0-default fields). */
  emptyFallback?: number;
  /** Value restored on blur when a non-required input is left empty or below min. */
  blurFallback?: number;
  fieldLabel?: string;
  unitLabel?: string;
  onCommit: (next: number) => void;
  onErrorChange?: (error: string | null) => void;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  title?: string;
}

export const NumericIntegerInput: React.FC<NumericIntegerInputProps> = ({
  value,
  min,
  max,
  required = false,
  emptyFallback,
  blurFallback,
  fieldLabel = t('runner.numericInput.defaultFieldLabel'),
  unitLabel,
  onCommit,
  onErrorChange,
  className = '',
  placeholder,
  disabled = false,
  title,
}) => {
  const [text, setText] = useState<string>(() => String(value));
  const lastCommittedRef = useRef<number>(value);

  useEffect(() => {
    if (value !== lastCommittedRef.current) {
      lastCommittedRef.current = value;
      setText(String(value));
    }
  }, [value]);

  const computeError = (rawText: string): string | null => {
    if (!required) return null;
    const trimmed = rawText.trim();
    if (trimmed === '') {
      return t('runner.numericInput.required', { fieldLabel });
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < min) {
      return unitLabel
        ? t('runner.numericInput.minWithUnit', { fieldLabel: fieldLabel.toLowerCase(), min, unitLabel })
        : t('runner.numericInput.min', { fieldLabel, min });
    }
    if (parsed > max) {
      return unitLabel
        ? t('runner.numericInput.maxWithUnit', { fieldLabel: fieldLabel.toLowerCase(), max, unitLabel })
        : t('runner.numericInput.max', { fieldLabel, max: max.toLocaleString() });
    }
    return null;
  };

  const error = computeError(text);
  const onErrorChangeRef = useRef(onErrorChange);
  onErrorChangeRef.current = onErrorChange;

  useEffect(() => {
    onErrorChangeRef.current?.(error);
  }, [error]);

  useEffect(() => {
    return () => {
      onErrorChangeRef.current?.(null);
    };
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = sanitizeIntegerInput(e.target.value);
    if (cleaned === '') {
      setText('');
      if (!required && emptyFallback !== undefined) {
        lastCommittedRef.current = emptyFallback;
        onCommit(emptyFallback);
      }
      return;
    }

    const parsed = Number(cleaned);
    const clampedMax = Math.min(max, parsed);
    const nextText = clampedMax !== parsed ? String(clampedMax) : cleaned;
    setText(nextText);
    if (clampedMax >= min) {
      lastCommittedRef.current = clampedMax;
      onCommit(clampedMax);
    }
  };

  const handleBlur = () => {
    if (required) return;
    if (text === '') {
      const fallback = blurFallback ?? emptyFallback ?? value;
      const clamped = Math.max(min, Math.min(max, fallback));
      lastCommittedRef.current = clamped;
      setText(String(clamped));
      if (clamped !== value) {
        onCommit(clamped);
      }
      return;
    }

    const parsed = Number(text);
    if (!Number.isFinite(parsed) || parsed < min) {
      const clamped = Math.max(min, Math.min(max, blurFallback ?? parsed));
      lastCommittedRef.current = clamped;
      setText(String(clamped));
      if (clamped !== value) {
        onCommit(clamped);
      }
    }
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      value={text}
      disabled={disabled}
      placeholder={placeholder}
      title={title}
      aria-invalid={Boolean(error)}
      onChange={handleChange}
      onBlur={handleBlur}
      className={className}
    />
  );
};
