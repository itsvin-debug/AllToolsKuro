import { useState, useEffect, useRef, useCallback } from 'react';

/**
 * Animasi ketikan cepat per chunk karakter agar teks tur & chat terasa hidup tanpa lambat.
 */
export function useTypewriter(fullText, { speedMs = 14, charsPerTick = 2, enabled = true } = {}) {
  const safeText = typeof fullText === 'string' ? fullText : '';
  const [visibleCount, setVisibleCount] = useState(() => (enabled ? 0 : safeText.length));
  const timerRef = useRef(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearTimer();
    if (!enabled || !safeText) {
      setVisibleCount(safeText.length);
      return clearTimer;
    }

    setVisibleCount(0);
    const step = Math.max(1, Number(charsPerTick) || 2);
    const delay = Math.max(8, Number(speedMs) || 14);

    timerRef.current = setInterval(() => {
      setVisibleCount((prev) => {
        const next = prev + step;
        if (next >= safeText.length) {
          clearTimer();
          return safeText.length;
        }
        return next;
      });
    }, delay);

    return clearTimer;
  }, [safeText, speedMs, charsPerTick, enabled, clearTimer]);

  const skipTyping = useCallback(() => {
    clearTimer();
    setVisibleCount(safeText.length);
  }, [clearTimer, safeText.length]);

  return {
    displayedText: enabled ? safeText.slice(0, visibleCount) : safeText,
    isTyping: Boolean(enabled && visibleCount < safeText.length),
    skipTyping
  };
}
