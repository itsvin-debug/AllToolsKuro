import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { Volume2, VolumeX, RotateCcw, CheckCheck } from 'lucide-react';
import { renderStickerCanvasFrame } from './soundStickerComposer';
import { createSnippetPlayer, parseDecimalSafe } from './audioTrimmerEngine';

function formatShortSec(sec = 0) {
  const safe = Math.max(0, parseDecimalSafe(sec, 0));
  const mins = Math.floor(safe / 60);
  const rem = (safe % 60).toFixed(1).padStart(4, '0');
  return `${mins}:${rem}`;
}

/**
 * Simulasi Pratinjau Stiker Suara WA Live:
 * - Video auto-loop mulus di rentang [videoStartSec, videoEndSec] dalam kotak 1:1
 * - Teks meme & framing (Crop Penuh / Pas) tampil real-time
 * - Ketuk stiker / ikon speaker kiri atas untuk sinkronkan suara [startSec, endSec]
 */
export default function WaSoundStickerPreview({
  sourceMedia,
  videoPreviewUrl = '',
  isVideoSource,
  audioBuffer,
  waveformPeaks = [],
  startSec = 0,
  endSec = 0,
  videoStartSec = 0,
  videoEndSec = 0,
  volume = 1.0,
  fadeSmooth = true,
  isPausedForRender = false,
  renderOptions = {}
}) {
  const canvasRef = useRef(null);
  const previewVideoRef = useRef(null);
  const playerRef = useRef(null);
  const rafRef = useRef(0);
  const motionRafRef = useRef(0);
  const isPlayingRef = useRef(false);
  const elapsedRef = useRef(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const safeStartSec = parseDecimalSafe(startSec, 0);
  const fallbackEnd = audioBuffer?.duration ? Number(audioBuffer.duration.toFixed(1)) : 0;
  const safeEndSec = parseDecimalSafe(endSec, fallbackEnd);
  const rawAudioClip = Math.max(0, Number((safeEndSec - safeStartSec).toFixed(1)));
  const audioClipDuration = audioBuffer ? Math.max(0.2, rawAudioClip || fallbackEnd || 0.2) : 0;

  const vStart = Math.max(0, parseDecimalSafe(videoStartSec, 0));
  const vidNaturalDur = Number.isFinite(sourceMedia?.duration) && sourceMedia.duration > 0 ? sourceMedia.duration : 30;
  const vEndRaw = parseDecimalSafe(videoEndSec, Math.min(vidNaturalDur, vStart + 3.5));
  const vEnd = Math.max(vStart + 0.3, Math.min(vidNaturalDur, vEndRaw || vidNaturalDur));
  const videoClipDuration = isVideoSource ? Math.max(0.5, Number((vEnd - vStart).toFixed(1))) : 0;
  const clipDuration = audioBuffer
    ? Math.max(videoClipDuration, audioClipDuration)
    : videoClipDuration;

  const liveRangeRef = useRef({
    vStart,
    vEnd,
    safeStartSec,
    safeEndSec,
    clipDuration
  });
  liveRangeRef.current = {
    vStart,
    vEnd,
    safeStartSec,
    safeEndSec,
    clipDuration
  };

  const effectiveVideoUrl = useMemo(() => {
    if (!isVideoSource) return '';
    return videoPreviewUrl || sourceMedia?.currentSrc || sourceMedia?.src || '';
  }, [isVideoSource, videoPreviewUrl, sourceMedia]);

  useEffect(() => {
    playerRef.current = createSnippetPlayer();
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (motionRafRef.current) cancelAnimationFrame(motionRafRef.current);
      playerRef.current?.stop();
    };
  }, []);

  const drawFrame = useCallback(
    (tInsideClip = elapsedRef.current) => {
      const canvas = canvasRef.current;
      if (!canvas || isVideoSource) return;
      const ctx = canvas.getContext('2d', { alpha: true });

      const pulseIdx = waveformPeaks.length > 0
        ? Math.min(waveformPeaks.length - 1, Math.floor((tInsideClip / Math.max(0.2, clipDuration)) * waveformPeaks.length))
        : 0;
      const audioPulse = isPlayingRef.current ? (waveformPeaks[pulseIdx] || 0.25) : 0;

      renderStickerCanvasFrame(
        ctx,
        sourceMedia,
        { ...renderOptions, audioPulse, forVideoBackground: false },
        tInsideClip
      );
    },
    [sourceMedia, isVideoSource, renderOptions, waveformPeaks, clipDuration]
  );

  useEffect(() => {
    if (!isVideoSource && !isPlayingRef.current) {
      drawFrame(elapsedRef.current);
    }
  }, [drawFrame, isVideoSource, sourceMedia, renderOptions, startSec, endSec]);

  // Putar animasi efek gerak foto secara live meskipun suara belum diketuk
  useEffect(() => {
    if (isVideoSource || !sourceMedia || !renderOptions?.motionEffect || renderOptions.motionEffect === 'static') {
      if (motionRafRef.current) {
        cancelAnimationFrame(motionRafRef.current);
        motionRafRef.current = 0;
      }
      return undefined;
    }

    const t0 = performance.now();
    const animatePhoto = () => {
      if (!isPlayingRef.current) {
        drawFrame(((performance.now() - t0) / 1000) % Math.max(1, clipDuration || 3));
      }
      motionRafRef.current = requestAnimationFrame(animatePhoto);
    };
    motionRafRef.current = requestAnimationFrame(animatePhoto);
    return () => {
      if (motionRafRef.current) {
        cancelAnimationFrame(motionRafRef.current);
        motionRafRef.current = 0;
      }
    };
  }, [isVideoSource, sourceMedia, renderOptions?.motionEffect, clipDuration, drawFrame]);

  // Lepas slot hardware decoder <video> pratinjau saat render/antrean aktif atau saat komponen ditutup
  useEffect(() => {
    if (!isPausedForRender) return undefined;
    stopPreview();
    const vid = previewVideoRef.current;
    if (vid) {
      try {
        vid.pause();
        vid.removeAttribute('src');
        vid.load();
      } catch {}
    }
    return undefined;
  }, [isPausedForRender, stopPreview]);

  useEffect(() => {
    return () => {
      const vid = previewVideoRef.current;
      if (vid) {
        try {
          vid.pause();
          vid.removeAttribute('src');
          vid.load();
        } catch {}
      }
    };
  }, []);

  // Sinkronkan auto-loop video preview secara real-time saat batas [vStart, vEnd] berubah
  useEffect(() => {
    if (isPausedForRender) return;
    const vid = previewVideoRef.current;
    if (!isVideoSource || !effectiveVideoUrl || !vid) return;
    vid.muted = true;
    try {
      if (vid.readyState >= 1) {
        const cur = vid.currentTime || 0;
        if (cur < vStart - 0.05 || cur >= vEnd - 0.04) {
          vid.currentTime = Math.min(vStart, Math.max(0, (vid.duration || vEnd) - 0.1));
        }
      }
      if (vid.paused) vid.play().catch(() => {});
    } catch {}
  }, [isVideoSource, effectiveVideoUrl, isPausedForRender, vStart, vEnd]);

  const stopPreview = useCallback(() => {
    isPlayingRef.current = false;
    setIsPlaying(false);
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    playerRef.current?.stop();
  }, []);

  useEffect(() => {
    stopPreview();
    elapsedRef.current = 0;
    setElapsedSec(0);
    if (!isVideoSource) drawFrame(0);
  }, [sourceMedia, audioBuffer, startSec, endSec, videoStartSec, videoEndSec, isVideoSource, stopPreview, drawFrame]);

  const startPlaybackCycle = useCallback(
    async (initialOffset = 0) => {
      if (!sourceMedia && !audioBuffer) return;

      const resumeOffset = initialOffset >= clipDuration - 0.08 ? 0 : initialOffset;
      elapsedRef.current = resumeOffset;
      setElapsedSec(resumeOffset);
      isPlayingRef.current = true;
      setIsPlaying(true);

      const vid = previewVideoRef.current;
      if (isVideoSource && vid) {
        try {
          const span = Math.max(0.2, vEnd - vStart);
          vid.muted = true;
          vid.currentTime = vStart + (resumeOffset % span);
          await vid.play();
        } catch {}
      }

      const startWall = performance.now();
      const tick = () => {
        if (!isPlayingRef.current) return;
        const t = resumeOffset + (performance.now() - startWall) / 1000;
        if (t >= clipDuration) {
          elapsedRef.current = clipDuration;
          setElapsedSec(clipDuration);
          if (!isVideoSource) drawFrame(clipDuration);
          if (!audioBuffer) {
            startPlaybackCycle(0);
          }
          return;
        }
        elapsedRef.current = t;
        setElapsedSec(t);
        if (!isVideoSource) drawFrame(t);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);

      if (audioBuffer) {
        playerRef.current?.play(audioBuffer, safeStartSec, safeEndSec, volume, {
          offsetInside: resumeOffset,
          fadeSmooth,
          onTick: (sec) => {
            elapsedRef.current = sec;
          },
          onEnded: () => {
            if (!isPlayingRef.current) return;
            stopPreview();
            elapsedRef.current = 0;
            setElapsedSec(0);
            const vEl = previewVideoRef.current;
            if (isVideoSource && vEl) {
              try {
                vEl.currentTime = liveRangeRef.current.vStart;
              } catch {}
            } else {
              drawFrame(0);
            }
          }
        });
      }
    },
    [sourceMedia, audioBuffer, clipDuration, isVideoSource, drawFrame, safeStartSec, safeEndSec, vStart, vEnd, volume, fadeSmooth]
  );

  const handleToggleSound = () => {
    if (isPlayingRef.current) {
      stopPreview();
      return;
    }
    startPlaybackCycle(0);
  };

  const handleRestart = () => {
    stopPreview();
    elapsedRef.current = 0;
    setElapsedSec(0);
    if (!isVideoSource) drawFrame(0);
    setTimeout(() => {
      startPlaybackCycle(0);
    }, 30);
  };

  const handleScrub = (nextSec) => {
    const clamped = Math.max(0, Math.min(clipDuration, Number(nextSec) || 0));
    if (isPlayingRef.current) stopPreview();
    elapsedRef.current = clamped;
    setElapsedSec(clamped);
    const vid = previewVideoRef.current;
    if (isVideoSource && vid) {
      const span = Math.max(0.2, vEnd - vStart);
      try {
        vid.currentTime = vStart + (clamped % span);
      } catch {}
    }
    if (!isVideoSource) drawFrame(clamped);
  };

  const progressPct = Math.max(0, Math.min(100, (elapsedSec / Math.max(0.2, clipDuration)) * 100));
  const stickerBgStyle = useMemo(() => {
    if (renderOptions?.bgStyle === 'transparent') {
      return {
        backgroundImage:
          'linear-gradient(45deg, #d4d4d8 25%, transparent 25%), linear-gradient(-45deg, #d4d4d8 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #d4d4d8 75%), linear-gradient(-45deg, transparent 75%, #d4d4d8 75%)',
        backgroundSize: '16px 16px',
        backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
        backgroundColor: '#f4f4f5'
      };
    }
    if (renderOptions?.bgStyle === 'blur') {
      return { backgroundColor: '#18181b' };
    }
    return { backgroundColor: renderOptions?.bgColor || '#111827' };
  }, [renderOptions?.bgStyle, renderOptions?.bgColor]);

  const memeText = String(renderOptions?.stickerText || '').trim().toUpperCase();
  const memePosClass =
    renderOptions?.textPosition === 'top'
      ? 'top-2.5'
      : renderOptions?.textPosition === 'middle'
        ? 'top-1/2 -translate-y-1/2'
        : 'bottom-2.5';
  const memeFontPx = Math.max(12, Math.min(28, Math.round((Number(renderOptions?.textSize) || 46) * 0.42)));

  return (
    <div className="bg-white border-2 border-black shadow-[4px_4px_0px_#000] p-3 sm:p-4 space-y-3 min-w-0">
      <div className="flex items-center justify-between gap-2 pb-2 border-b-2 border-black">
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-2 py-0.5 bg-emerald-400 border border-black font-black text-[10px] uppercase shrink-0">
            Simulasi Live WA
          </span>
          <h3 className="font-black text-xs sm:text-sm uppercase text-black truncate">
            Stiker Suara WA
          </h3>
        </div>
        <span className="text-[10px] font-mono font-bold px-2 py-0.5 bg-neutral-100 border border-black shrink-0">
          {isVideoSource
            ? audioClipDuration > videoClipDuration + 0.2
              ? `Loop ${videoClipDuration.toFixed(1)}s Video`
              : `${videoClipDuration.toFixed(1)}s Video`
            : '1:1 Foto'}
        </span>
      </div>

      {/* Panggung Simulasi Chat WhatsApp Terbaru */}
      <div
        className="border-2 border-black p-4 sm:p-5 flex flex-col items-end justify-center relative overflow-hidden min-h-[270px]"
        style={{
          background: 'linear-gradient(155deg, #6b889c 0%, #577387 52%, #4a6578 100%)'
        }}
      >
        <div className="w-full flex items-center justify-between text-[10px] font-mono font-bold text-white/90 pb-3 gap-2">
          <span className="truncate">Chat Diri Sendiri (You)</span>
          <span className="shrink-0">{isPlaying ? 'SUARA AKTIF' : 'KETUK STIKER UNTUK SUARA'}</span>
        </div>

        {/* OBJEK STIKER SUARA TUNGGAL: Kotak 1:1 Live Looping Tanpa Bingkai Bubble */}
        <div className="flex flex-col items-end select-none">
          <div
            onClick={handleToggleSound}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleToggleSound();
              }
            }}
            style={stickerBgStyle}
            className="relative w-52 h-52 sm:w-56 sm:h-56 aspect-square rounded-lg overflow-hidden cursor-pointer group active:scale-[0.98] transition-transform"
            title="Ketuk stiker atau ikon pojok kiri atas untuk nyalakan/matikan suara"
            aria-label={isPlaying ? 'Matikan suara stiker' : 'Putar suara stiker'}
          >
            {isVideoSource && effectiveVideoUrl && !isPausedForRender ? (
              <>
                <video
                  ref={previewVideoRef}
                  src={effectiveVideoUrl}
                  muted
                  playsInline
                  webkit-playsinline="true"
                  autoPlay
                  preload="auto"
                  onLoadedMetadata={(e) => {
                    const vid = e.currentTarget;
                    const { vStart: liveStart, vEnd: liveEnd } = liveRangeRef.current;
                    try {
                      vid.currentTime = Math.min(liveStart, Math.max(0, (vid.duration || liveEnd) - 0.1));
                      vid.play().catch(() => {});
                    } catch {}
                  }}
                  onTimeUpdate={(e) => {
                    const vid = e.currentTarget;
                    const { vStart: liveStart, vEnd: liveEnd } = liveRangeRef.current;
                    if (vid.currentTime >= liveEnd - 0.04 || vid.currentTime < liveStart - 0.05) {
                      try {
                        vid.currentTime = liveStart;
                        if (vid.paused) vid.play().catch(() => {});
                      } catch {}
                    }
                  }}
                  className={`w-full h-full block ${
                    renderOptions?.cropMode === 'contain' ? 'object-contain' : 'object-cover'
                  }`}
                />
                {memeText && (
                  <div
                    className={`pointer-events-none absolute inset-x-2 text-center font-black uppercase leading-tight break-words text-white ${memePosClass}`}
                    style={{
                      fontSize: `${memeFontPx}px`,
                      textShadow:
                        '-2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000, 0 2px 4px rgba(0,0,0,0.85)'
                    }}
                  >
                    {memeText}
                  </div>
                )}
              </>
            ) : isVideoSource && isPausedForRender ? (
              <div className="w-full h-full flex items-center justify-center p-4 text-center text-[11px] font-black text-white bg-black/55">
                Merakit stiker video...
              </div>
            ) : (
              <canvas
                ref={canvasRef}
                width={512}
                height={512}
                className="w-full h-full block object-cover"
              />
            )}

            {!sourceMedia && (
              <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-xs font-bold text-neutral-800 bg-white/85">
                Pilih Foto / Video di Langkah 1 untuk melihat pratinjau Stiker Suara WA
              </div>
            )}

            {/* Ikon Speaker Bulat Gelap di Pojok Kiri Atas Persis WA Terbaru */}
            <span
              className={`absolute top-2.5 left-2.5 w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-sm transition-all ${
                isPlaying
                  ? 'bg-emerald-600/90 text-white ring-2 ring-white/85 animate-pulse'
                  : 'bg-black/60 text-white group-hover:bg-black/75'
              }`}
            >
              {isPlaying ? (
                <Volume2 className="w-4 h-4 stroke-[2.4]" />
              ) : (
                <VolumeX className="w-4 h-4 stroke-[2.4]" />
              )}
            </span>

            {isPlaying && (
              <div className="absolute bottom-0 inset-x-0 h-1 bg-black/30">
                <div
                  style={{ width: `${progressPct}%` }}
                  className="h-full bg-emerald-400 transition-[width] duration-75"
                />
              </div>
            )}
          </div>

          {/* Pill Timestamp Melayang di Pojok Kanan Bawah Stiker */}
          <div className="mt-1.5 px-2.5 py-0.5 rounded-full bg-[#1d5e80] text-white font-sans text-[11px] font-semibold inline-flex items-center gap-1 shadow-sm">
            <span>12.21</span>
            <CheckCheck className="w-3.5 h-3.5 text-sky-300" />
          </div>
        </div>
      </div>

      {/* Kontrol Cek Detik di Luar Objek Stiker */}
      <div className="bg-neutral-50 border-2 border-black p-2.5 space-y-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleSound}
            disabled={!sourceMedia && !audioBuffer}
            className={`flex-1 py-2 px-3 disabled:opacity-40 border-2 border-black shadow-[2px_2px_0px_#000] active:translate-x-0.5 active:translate-y-0.5 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
              isPlaying ? 'bg-neutral-900 text-white' : 'bg-emerald-400 hover:bg-emerald-300 text-black'
            }`}
          >
            {isPlaying ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            <span>{isPlaying ? 'Matikan Suara Stiker' : 'Putar Stiker Suara'}</span>
          </button>

          <button
            type="button"
            onClick={handleRestart}
            disabled={!sourceMedia && !audioBuffer}
            className="p-2 bg-white hover:bg-neutral-100 disabled:opacity-40 border-2 border-black shadow-[2px_2px_0px_#000] cursor-pointer"
            title="Putar ulang preview dari awal potongan"
            aria-label="Putar ulang preview"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 text-[10px] font-mono font-bold">
          <span>{formatShortSec(elapsedSec)}</span>
          <input
            type="range"
            min={0}
            max={Math.max(0.2, clipDuration)}
            step={0.05}
            value={Math.min(Math.max(0.2, clipDuration), elapsedSec)}
            disabled={!audioBuffer && !sourceMedia}
            onChange={(e) => handleScrub(e.target.value)}
            className="flex-1 accent-black cursor-pointer h-2"
            aria-label="Cek detik preview stiker suara"
          />
          <span>{formatShortSec(clipDuration)}</span>
        </div>
      </div>
    </div>
  );
}
