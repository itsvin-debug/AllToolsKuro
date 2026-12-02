import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Maximize2,
  X,
  Upload,
  Music2,
  Code2,
  Download,
  FileCode2,
  Wand2,
  Copy,
  Check,
  Terminal,
  Trash2,
  VolumeX,
  SkipBack,
  SkipForward,
  Timer,
  Film,
  BookOpen,
  Camera
} from 'lucide-react';
import CosmicBackButton from '../../shared/components/CosmicBackButton';
import { copyTextToClipboard } from '../../shared/utils/clipboard';
import { KINETIC_SKILL_MARKDOWN, buildAiPromptWithSkill } from './skillBridge.js';
import {
  parseTimestampToSec,
  formatSecToMMSS,
  decodeAudioFile,
  analyzeAudioBufferWindow,
  sampleAudioTelemetryAtTime
} from './audioAnalyzer.js';
import {
  SAMPLE_LYRICS_PRESET,
  parseLyricsInput,
  tapSyncSetLineTimestamp,
  exportLyricsAsLrc,
  getDisplayLineIndexes
} from './lyricParser.js';
import {
  SUPPORTED_CODE_LANGUAGES,
  PROGRAM_CODE_TEMPLATES,
  compileLyricsToCodeProgram,
  programToSchemaJsonCode,
  compileChoreographyCode
} from './lyricToCodeCompiler.js';
import { bakeCameraTrajectory } from './cameraRig.js';
import { CINEMA_CODE_STYLES, renderSceneFrame } from './sceneRenderers.js';
import { ASPECT_RATIO_PRESETS, exportKineticVideo1080p } from './videoExporter.js';

export function LyricMotionView({ onBack, onShowToast }) {
  const [inputMode, setInputMode] = useState('lyrics'); // 'lyrics' | 'code'
  const [songTitle, setSongTitle] = useState('Heart');
  const [artist, setArtist] = useState('Midnight Studio');
  const [codeLanguage, setCodeLanguage] = useState('javascript');

  const [lyricsText, setLyricsText] = useState(SAMPLE_LYRICS_PRESET);
  const [codeText, setCodeText] = useState(PROGRAM_CODE_TEMPLATES.schemaJsonHeart.code);

  const [selectedStyle, setSelectedStyle] = useState('oled-vscode-amber');
  const [autoCutAngles, setAutoCutAngles] = useState(true);
  const [aspectRatio, setAspectRatio] = useState('9:16');
  const [manualBpm, setManualBpm] = useState(115);

  // Audio state
  const [audioFileName, setAudioFileName] = useState('');
  const [audioBuffer, setAudioBuffer] = useState(null);
  const [audioAnalysis, setAudioAnalysis] = useState(null);
  const [startOffsetInput, setStartOffsetInput] = useState('00:00');
  const [isDecodingAudio, setIsDecodingAudio] = useState(false);
  const [isDragOverStage, setIsDragOverStage] = useState(false);

  // Playback & Tap-Sync state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [tapCursor, setTapCursor] = useState(0);
  const [stageModalOpen, setStageModalOpen] = useState(false);

  // Modals & Console state
  const [skillModalOpen, setSkillModalOpen] = useState(false);
  const [copiedSkill, setCopiedSkill] = useState(false);
  const [copiedAiPrompt, setCopiedAiPrompt] = useState(false);
  const [runtimeConsoleError, setRuntimeConsoleError] = useState('');

  // Export state
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportResult, setExportResult] = useState(null);
  const [videoModalOpen, setVideoModalOpen] = useState(false);

  const previewCanvasRef = useRef(null);
  const fullscreenCanvasRef = useRef(null);
  const resultVideoRef = useRef(null);
  const lrcInputRef = useRef(null);
  const audioInputRef = useRef(null);
  const exportAbortRef = useRef(null);
  const playbackRafRef = useRef(null);
  const currentTimeRef = useRef(0);
  const audioPlayCtxRef = useRef(null);
  const audioPlaySrcRef = useRef(null);
  const prevExportUrlRef = useRef('');

  const notify = useCallback((msg, type = 'info') => {
    if (typeof onShowToast === 'function') {
      onShowToast(msg, type);
    }
  }, [onShowToast]);

  const audioDurationSec = audioBuffer ? audioBuffer.duration : 0;
  const startOffsetSec = useMemo(
    () => parseTimestampToSec(startOffsetInput, audioDurationSec > 0 ? Math.max(0, audioDurationSec - 1) : Infinity),
    [startOffsetInput, audioDurationSec]
  );

  const effectiveBpm = audioAnalysis?.detectedBpm || manualBpm;

  useEffect(() => {
    if (!audioBuffer) {
      setAudioAnalysis(null);
      return;
    }
    const remaining = Math.max(2, audioBuffer.duration - startOffsetSec);
    const analysis = analyzeAudioBufferWindow(audioBuffer, startOffsetSec, Math.min(180, remaining));
    setAudioAnalysis(analysis);
  }, [audioBuffer, startOffsetSec]);

  // Compile raw lyrics / .lrc into poetic syntax-highlighted code lines + terminal outro
  const parsedLyrics = useMemo(() => {
    const remainingAudio = audioBuffer ? Math.max(5, audioBuffer.duration - startOffsetSec) : 0;
    return parseLyricsInput(lyricsText, {
      bpm: effectiveBpm,
      targetDurationSec: remainingAudio > 0 ? Math.min(remainingAudio, 95) : 0
    });
  }, [lyricsText, effectiveBpm, audioBuffer, startOffsetSec]);

  const lyricsCodeProgram = useMemo(() => {
    return compileLyricsToCodeProgram({
      cues: parsedLyrics.cues,
      totalDurationSec: parsedLyrics.totalDurationSec,
      songTitle: songTitle.trim() || 'Heart',
      artist: artist.trim() || 'Midnight Studio',
      language: codeLanguage,
      theme: selectedStyle
    });
  }, [parsedLyrics, songTitle, artist, codeLanguage, selectedStyle]);

  const compiledDirectCode = useMemo(() => {
    if (inputMode !== 'code') {
      return {
        ok: true,
        kind: 'lyrics',
        program: lyricsCodeProgram,
        totalDurationSec: lyricsCodeProgram.totalDurationSec,
        renderFn: null,
        error: null
      };
    }
    const fallbackDur = audioBuffer
      ? Math.max(5, Math.min(95, audioBuffer.duration - startOffsetSec))
      : lyricsCodeProgram.totalDurationSec || 14;
    return compileChoreographyCode(codeText, {
      theme: selectedStyle,
      durationSec: fallbackDur
    });
  }, [inputMode, codeText, lyricsCodeProgram, audioBuffer, startOffsetSec, selectedStyle]);

  const activeProgram = inputMode === 'code' && compiledDirectCode.kind === 'json'
    ? compiledDirectCode.program
    : lyricsCodeProgram;

  const customRenderFn = inputMode === 'code' && compiledDirectCode.kind === 'js'
    ? compiledDirectCode.renderFn
    : null;

  const totalDurationSec = useMemo(() => {
    if (inputMode === 'code') {
      if (compiledDirectCode.kind === 'js' && audioBuffer) {
        return Math.max(5, Math.min(95, audioBuffer.duration - startOffsetSec));
      }
      return Math.max(3, compiledDirectCode.totalDurationSec || 14);
    }
    return Math.max(3, lyricsCodeProgram.totalDurationSec || 14);
  }, [inputMode, compiledDirectCode, lyricsCodeProgram, audioBuffer, startOffsetSec]);

  // Bake 120Hz deterministic spring camera trajectory whenever program/audio/angle mode changes
  const cameraTimeline = useMemo(() => {
    if (!activeProgram) return null;
    return bakeCameraTrajectory({
      program: activeProgram,
      audioAnalysis,
      fallbackBpm: effectiveBpm,
      autoCutAngles
    });
  }, [activeProgram, audioAnalysis, effectiveBpm, autoCutAngles]);

  const displayLines = useMemo(() => getDisplayLineIndexes(lyricsText), [lyricsText]);
  const aspectSpec = ASPECT_RATIO_PRESETS[aspectRatio] || ASPECT_RATIO_PRESETS['9:16'];

  const previewDims = useMemo(() => {
    if (aspectRatio === '16:9') return { width: 960, height: 540 };
    if (aspectRatio === '1:1') return { width: 640, height: 640 };
    return { width: 540, height: 960 };
  }, [aspectRatio]);

  useEffect(() => {
    setRuntimeConsoleError('');
  }, [codeText, inputMode]);

  const stopLiveAudioNode = useCallback(() => {
    try {
      audioPlaySrcRef.current?.stop();
    } catch {
      // Ignore already stopped source node
    }
    audioPlaySrcRef.current = null;
    if (audioPlayCtxRef.current) {
      audioPlayCtxRef.current.close().catch(() => {});
      audioPlayCtxRef.current = null;
    }
  }, []);

  const startLiveAudioFrom = useCallback(async (localTimeSec) => {
    stopLiveAudioNode();
    if (!audioBuffer) return;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(ctx.destination);

    const absoluteOffset = Math.min(
      Math.max(0, audioBuffer.duration - 0.05),
      startOffsetSec + Math.max(0, localTimeSec)
    );
    const playLen = Math.max(0.05, totalDurationSec - localTimeSec);
    src.start(0, absoluteOffset, playLen);

    audioPlayCtxRef.current = ctx;
    audioPlaySrcRef.current = src;
  }, [audioBuffer, startOffsetSec, totalDurationSec, stopLiveAudioNode]);

  const drawFrameAt = useCallback((t) => {
    const audioTelemetry = sampleAudioTelemetryAtTime(audioAnalysis, t, effectiveBpm);
    const targets = [
      previewCanvasRef.current,
      stageModalOpen ? fullscreenCanvasRef.current : null
    ].filter(Boolean);

    for (const canvas of targets) {
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      renderSceneFrame({
        ctx,
        width: canvas.width,
        height: canvas.height,
        time: t,
        duration: totalDurationSec,
        program: activeProgram,
        cameraTimeline,
        preset: selectedStyle,
        audio: audioTelemetry,
        customRenderFn,
        onRuntimeError: (msg) => setRuntimeConsoleError((prev) => (prev === msg ? prev : msg))
      });
    }
  }, [audioAnalysis, effectiveBpm, totalDurationSec, activeProgram, cameraTimeline, selectedStyle, customRenderFn, stageModalOpen]);

  function clampTime(val, max) {
    return Math.max(0, Math.min(max, Number(val) || 0));
  }

  useEffect(() => {
    currentTimeRef.current = clampTime(currentTime, totalDurationSec);
    drawFrameAt(currentTimeRef.current);
  }, [currentTime, totalDurationSec, drawFrameAt]);

  useEffect(() => {
    if (!isPlaying) {
      stopLiveAudioNode();
      if (playbackRafRef.current) {
        cancelAnimationFrame(playbackRafRef.current);
        playbackRafRef.current = null;
      }
      return undefined;
    }

    let lastTs = performance.now();
    startLiveAudioFrom(currentTimeRef.current);

    const tick = (now) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      let nextTime = currentTimeRef.current + dt;
      if (nextTime >= totalDurationSec) {
        nextTime = 0;
        startLiveAudioFrom(0);
      }
      currentTimeRef.current = nextTime;
      setCurrentTime(nextTime);
      drawFrameAt(nextTime);
      playbackRafRef.current = requestAnimationFrame(tick);
    };

    playbackRafRef.current = requestAnimationFrame(tick);
    return () => {
      stopLiveAudioNode();
      if (playbackRafRef.current) {
        cancelAnimationFrame(playbackRafRef.current);
        playbackRafRef.current = null;
      }
    };
  }, [isPlaying, totalDurationSec, drawFrameAt, startLiveAudioFrom, stopLiveAudioNode]);

  useEffect(() => {
    return () => {
      if (prevExportUrlRef.current) {
        URL.revokeObjectURL(prevExportUrlRef.current);
        prevExportUrlRef.current = '';
      }
      exportAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (skillModalOpen) setSkillModalOpen(false);
        if (videoModalOpen) setVideoModalOpen(false);
        if (stageModalOpen) setStageModalOpen(false);
        return;
      }

      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        const next = clampTime(currentTimeRef.current - 5, totalDurationSec);
        currentTimeRef.current = next;
        setCurrentTime(next);
        if (isPlaying) startLiveAudioFrom(next);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        const next = clampTime(currentTimeRef.current + 5, totalDurationSec);
        currentTimeRef.current = next;
        setCurrentTime(next);
        if (isPlaying) startLiveAudioFrom(next);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        currentTimeRef.current = 0;
        setCurrentTime(0);
        if (isPlaying) startLiveAudioFrom(0);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        setStageModalOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [skillModalOpen, videoModalOpen, stageModalOpen, totalDurationSec, isPlaying, startLiveAudioFrom]);

  const handleAudioFileLoad = async (file) => {
    if (!file) return;
    setIsDecodingAudio(true);
    try {
      const decoded = await decodeAudioFile(file);
      setAudioBuffer(decoded);
      setAudioFileName(file.name);
      if (songTitle === 'Heart') {
        const cleanTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
        if (cleanTitle) setSongTitle(cleanTitle.slice(0, 32));
      }
      setIsPlaying(false);
      currentTimeRef.current = 0;
      setCurrentTime(0);
      notify(`Audio "${file.name}" dimuat (${formatSecToMMSS(decoded.duration)}).`, 'success');
    } catch (err) {
      notify(err?.message || 'Gagal membaca file audio.', 'error');
    } finally {
      setIsDecodingAudio(false);
    }
  };

  const handleStageDrop = (e) => {
    e.preventDefault();
    setIsDragOverStage(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      handleAudioFileLoad(file);
    }
  };

  const handleLrcImport = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setLyricsText(String(reader.result || ''));
      setTapCursor(0);
      notify(`File "${file.name}" berhasil dimuat.`, 'success');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleTapSyncStep = () => {
    if (displayLines.length === 0) {
      notify('Tambahkan minimal 1 baris lirik dulu sebelum Tap-Sync.', 'error');
      return;
    }
    const targetIdx = Math.min(tapCursor, displayLines.length - 1);
    const targetLine = displayLines[targetIdx];
    const updated = tapSyncSetLineTimestamp(lyricsText, targetLine.rawIndex, currentTimeRef.current);
    setLyricsText(updated);

    const nextCursor = targetIdx + 1 < displayLines.length ? targetIdx + 1 : 0;
    setTapCursor(nextCursor);
    notify(`Baris ${targetIdx + 1} di-sync ke ${formatSecToMMSS(currentTimeRef.current)}.`, 'success');
  };

  const handleConvertToCodeMode = () => {
    const jsonSchema = programToSchemaJsonCode(lyricsCodeProgram);
    setCodeText(jsonSchema);
    setInputMode('code');
    notify('Lirik & Terminal Outro diubah menjadi Schema Kode JSON!', 'success');
  };

  const handleCopyAiPrompt = async () => {
    const prompt = buildAiPromptWithSkill({
      songTitle: songTitle.trim() || 'Heart',
      artist: artist.trim() || 'Midnight Studio',
      language: codeLanguage,
      lyricsText,
      theme: selectedStyle,
      bpm: effectiveBpm
    });
    const res = await copyTextToClipboard(prompt);
    if (res?.success) {
      setCopiedAiPrompt(true);
      setTimeout(() => setCopiedAiPrompt(false), 2000);
      notify('Prompt AI + SKILL.md Film Kode disalin ke clipboard!', 'success');
    } else {
      notify(res?.message || 'Gagal menyalin ke clipboard.', 'error');
    }
  };

  const handleCopySkill = async () => {
    const res = await copyTextToClipboard(KINETIC_SKILL_MARKDOWN);
    if (res?.success) {
      setCopiedSkill(true);
      setTimeout(() => setCopiedSkill(false), 2000);
      notify('Isi SKILL.md berhasil disalin!', 'success');
    } else {
      notify(res?.message || 'Gagal menyalin SKILL.md.', 'error');
    }
  };

  const handleDownloadSkillFile = () => {
    const blob = new Blob([KINETIC_SKILL_MARKDOWN], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kinetic-lyric-motion-SKILL.md';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleGenerateVideo1080p = async () => {
    if (inputMode === 'code' && !compiledDirectCode.ok) {
      notify(`Perbaiki error di Editor Kode dulu: ${compiledDirectCode.error}`, 'error');
      return;
    }

    setIsPlaying(false);
    setIsExporting(true);
    setExportProgress(0);
    setRuntimeConsoleError('');

    const controller = new AbortController();
    exportAbortRef.current = controller;

    try {
      const result = await exportKineticVideo1080p({
        aspectRatio,
        durationSec: totalDurationSec,
        program: activeProgram,
        cameraTimeline,
        preset: selectedStyle,
        bpm: effectiveBpm,
        audioBuffer,
        audioAnalysis,
        startOffsetSec,
        customRenderFn,
        signal: controller.signal,
        onProgress: (pct) => setExportProgress(pct),
        onRuntimeError: (msg) => setRuntimeConsoleError(msg)
      });

      if (prevExportUrlRef.current && prevExportUrlRef.current !== result.url) {
        URL.revokeObjectURL(prevExportUrlRef.current);
      }
      prevExportUrlRef.current = result.url;
      setExportResult(result);
      notify(`Render 1080p selesai (${result.width}x${result.height}, ${result.sizeMb} MB)!`, 'success');
    } catch (err) {
      notify(err?.message || 'Render 1080p terhenti.', 'error');
    } finally {
      setIsExporting(false);
      exportAbortRef.current = null;
    }
  };

  const handleOpenResultFullscreen = async () => {
    const vid = resultVideoRef.current;
    if (vid && typeof vid.requestFullscreen === 'function') {
      try {
        await vid.requestFullscreen();
        return;
      } catch {
        // Fallback modal below for iOS/mobile browsers
      }
    }
    setVideoModalOpen(true);
  };

  const codeLineNumbers = useMemo(() => {
    const count = Math.max(12, String(codeText || '').split('\n').length);
    return Array.from({ length: count }, (_, idx) => idx + 1);
  }, [codeText]);

  const seekStep = (deltaSec) => {
    const next = clampTime(currentTimeRef.current + deltaSec, totalDurationSec);
    currentTimeRef.current = next;
    setCurrentTime(next);
    if (isPlaying) startLiveAudioFrom(next);
  };

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 pt-3 pb-28 space-y-5">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CosmicBackButton onClick={onBack} label="Kembali ke Beranda" />

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-black text-[#ff7a18] border-2 border-black rounded-lg text-[11px] font-black uppercase tracking-wider shadow-[2px_2px_0px_#000]">
            <Code2 className="w-3.5 h-3.5" />
            CODE-LYRICS FILM • 1080P 60FPS
          </span>

          <button
            type="button"
            onClick={() => setSkillModalOpen(true)}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-100 border-2 border-black rounded-lg text-xs font-extrabold text-black shadow-[2px_2px_0px_#000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all"
          >
            <BookOpen className="w-4 h-4" />
            Lihat / Unduh SKILL.md
          </button>
        </div>
      </div>

      {/* Studio Banner */}
      <section className="bg-white border-2 border-black rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_#000]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 shrink-0 rounded-xl bg-[#050507] text-[#ff7a18] border-2 border-black flex items-center justify-center shadow-[2px_2px_0px_#000]">
              <Code2 className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                Kinetic Lyric Studio
              </h1>
              <p className="text-xs sm:text-sm text-slate-700 font-medium mt-0.5 leading-relaxed">
                Ubah lirik lagu atau file .LRC menjadi Film Kode Sinematik dengan syntax highlighting asli,
                kamera pegas 120Hz mengikuti kursor ketik, jeda instrumental puitis, dan Terminal Outro 1080p.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="px-3 py-1.5 bg-slate-100 border-2 border-black rounded-lg text-xs font-bold text-slate-900 font-mono">
              {activeProgram?.fileName || 'heart.js'} ({activeProgram?.lines?.length || 0} baris)
            </div>
            <div className="px-3 py-1.5 bg-slate-100 border-2 border-black rounded-lg text-xs font-bold text-slate-900">
              {Math.round(effectiveBpm)} BPM • {formatSecToMMSS(totalDurationSec)}
            </div>
          </div>
        </div>
      </section>

      {/* Main workspace grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left column: Input Modes + Audio + 6 Cinema Styles */}
        <div className="lg:col-span-7 space-y-5 min-w-0">
          {/* Dual Mode Tabs */}
          <section className="bg-white border-2 border-black rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_#000] space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setInputMode('lyrics')}
                className={`min-h-[44px] px-3 py-2.5 rounded-xl border-2 border-black text-xs sm:text-sm font-black flex items-center justify-center gap-2 transition-all ${
                  inputMode === 'lyrics'
                    ? 'bg-[#050507] text-[#ff7a18] shadow-[3px_3px_0px_#000]'
                    : 'bg-slate-100 text-slate-900 hover:bg-slate-200'
                }`}
              >
                <Music2 className="w-4 h-4 shrink-0" />
                <span>Lirik Lagu / .LRC</span>
              </button>

              <button
                type="button"
                onClick={() => setInputMode('code')}
                className={`min-h-[44px] px-3 py-2.5 rounded-xl border-2 border-black text-xs sm:text-sm font-black flex items-center justify-center gap-2 transition-all ${
                  inputMode === 'code'
                    ? 'bg-[#050507] text-[#38bdf8] shadow-[3px_3px_0px_#000]'
                    : 'bg-slate-100 text-slate-900 hover:bg-slate-200'
                }`}
              >
                <FileCode2 className="w-4 h-4 shrink-0" />
                <span>Kode Langsung (JSON / JS)</span>
              </button>
            </div>

            {inputMode === 'lyrics' ? (
              <div className="space-y-3">
                {/* Song Metadata & Programming Language Row */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-black uppercase text-slate-800 mb-1">
                      Judul Lagu
                    </label>
                    <input
                      type="text"
                      value={songTitle}
                      onChange={(e) => setSongTitle(e.target.value)}
                      placeholder="Heart"
                      className="w-full min-h-[44px] px-3 bg-slate-50 border-2 border-black rounded-xl text-xs sm:text-sm font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-black uppercase text-slate-800 mb-1">
                      Artis / Mood
                    </label>
                    <input
                      type="text"
                      value={artist}
                      onChange={(e) => setArtist(e.target.value)}
                      placeholder="Midnight Studio"
                      className="w-full min-h-[44px] px-3 bg-slate-50 border-2 border-black rounded-xl text-xs sm:text-sm font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-black uppercase text-slate-800 mb-1">
                      Bahasa Kode
                    </label>
                    <select
                      value={codeLanguage}
                      onChange={(e) => setCodeLanguage(e.target.value)}
                      className="w-full min-h-[44px] px-3 bg-slate-50 border-2 border-black rounded-xl text-xs sm:text-sm font-bold text-slate-900"
                    >
                      {SUPPORTED_CODE_LANGUAGES.map((lang) => (
                        <option key={lang.id} value={lang.id}>{lang.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Action toolbar */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setLyricsText(SAMPLE_LYRICS_PRESET);
                      setSongTitle('Heart');
                      setArtist('Midnight Studio');
                      setTapCursor(0);
                      notify('Contoh lirik puitis dimuat.', 'info');
                    }}
                    className="min-h-[44px] px-3 py-2 bg-slate-100 hover:bg-slate-200 border-2 border-black rounded-lg text-xs font-extrabold text-slate-900"
                  >
                    Isi Contoh Puitis
                  </button>

                  <button
                    type="button"
                    onClick={() => lrcInputRef.current?.click()}
                    className="min-h-[44px] px-3 py-2 bg-slate-100 hover:bg-slate-200 border-2 border-black rounded-lg text-xs font-extrabold text-slate-900 inline-flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Impor .LRC
                  </button>
                  <input
                    ref={lrcInputRef}
                    type="file"
                    accept=".lrc,.txt,text/plain"
                    onChange={handleLrcImport}
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={handleTapSyncStep}
                    className="min-h-[44px] px-3 py-2 bg-[#050507] hover:bg-slate-900 text-[#ff7a18] border-2 border-black rounded-lg text-xs font-black inline-flex items-center gap-1.5 shadow-[2px_2px_0px_#000] active:translate-x-[1px] active:translate-y-[1px]"
                  >
                    <Timer className="w-3.5 h-3.5" />
                    Tap-Sync ({Math.min(tapCursor + 1, Math.max(1, displayLines.length))}/{Math.max(1, displayLines.length)})
                  </button>

                  <button
                    type="button"
                    onClick={handleConvertToCodeMode}
                    className="min-h-[44px] px-3 py-2 bg-[#E0F2FE] hover:bg-[#BAE6FD] border-2 border-black rounded-lg text-xs font-black text-slate-900 inline-flex items-center gap-1.5"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    Ubah ke Mode Kode
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setLyricsText('');
                      setTapCursor(0);
                    }}
                    className="min-h-[44px] px-3 py-2 bg-red-50 hover:bg-red-100 border-2 border-black rounded-lg text-xs font-extrabold text-red-900 inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Bersihkan
                  </button>
                </div>

                <textarea
                  value={lyricsText}
                  onChange={(e) => setLyricsText(e.target.value)}
                  rows={8}
                  spellCheck={false}
                  placeholder="Tempel lirik lagu biasa per baris atau format [00:12.40] Teks lirik..."
                  className="w-full p-3.5 bg-slate-50 border-2 border-black rounded-xl font-mono text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-black leading-relaxed"
                />

                <p className="text-xs text-slate-700 font-medium">
                  Setiap baris otomatis dikompilasi menjadi sintaks kode ber-syntax-highlight + Terminal Outro di penutup lagu.
                  Baris kosong di antara bait menjadi jeda komentar ritmis <code className="px-1 bg-slate-200 rounded">// ......</code>.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  {Object.values(PROGRAM_CODE_TEMPLATES).map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        setCodeText(tpl.code);
                        notify(`Template dimuat: ${tpl.label}`, 'info');
                      }}
                      className="min-h-[44px] px-3 py-2 bg-slate-100 hover:bg-slate-200 border-2 border-black rounded-lg text-xs font-extrabold text-slate-900 text-left"
                    >
                      {tpl.label}
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={handleCopyAiPrompt}
                    className="min-h-[44px] px-3 py-2 bg-[#050507] hover:bg-slate-900 text-[#ff7a18] border-2 border-black rounded-lg text-xs font-black inline-flex items-center gap-1.5 shadow-[2px_2px_0px_#000]"
                  >
                    {copiedAiPrompt ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Salin Prompt AI + SKILL.md
                  </button>

                  {compiledDirectCode.kind === 'json' && compiledDirectCode.ok && compiledDirectCode.program && (
                    <button
                      type="button"
                      onClick={() => {
                        const lrc = exportLyricsAsLrc(
                          compiledDirectCode.program.lines
                            .filter((l) => !l.isHeader && !l.isImport && !l.isComment && l.rawLyric)
                            .map((l) => ({ start: l.start, text: l.rawLyric }))
                        );
                        if (lrc) {
                          setLyricsText(lrc);
                          setInputMode('lyrics');
                          notify('Lirik dari JSON disinkronkan ke tab Lirik!', 'success');
                        }
                      }}
                      className="min-h-[44px] px-3 py-2 bg-emerald-100 hover:bg-emerald-200 border-2 border-black rounded-lg text-xs font-extrabold text-emerald-950"
                    >
                      Sinkron ke Tab Lirik
                    </button>
                  )}
                </div>

                <div className="flex border-2 border-black rounded-xl overflow-hidden bg-[#090b10] text-slate-100">
                  <div
                    aria-hidden="true"
                    className="select-none py-3 px-2.5 bg-[#050507] border-r border-slate-800 text-right font-mono text-xs text-slate-500 leading-[1.6] shrink-0"
                  >
                    {codeLineNumbers.map((n) => (
                      <div key={n}>{n}</div>
                    ))}
                  </div>
                  <textarea
                    value={codeText}
                    onChange={(e) => setCodeText(e.target.value)}
                    rows={12}
                    spellCheck={false}
                    className="w-full p-3 bg-transparent font-mono text-xs text-slate-100 focus:outline-none leading-[1.6] overflow-x-auto whitespace-pre"
                  />
                </div>

                <div
                  className={`p-3 rounded-xl border-2 border-black text-xs font-mono flex items-start gap-2 break-words ${
                    !compiledDirectCode.ok || runtimeConsoleError
                      ? 'bg-red-50 text-red-900'
                      : 'bg-emerald-50 text-emerald-950'
                  }`}
                >
                  <Terminal className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1 break-all">
                    {!compiledDirectCode.ok ? (
                      <span>{compiledDirectCode.error}</span>
                    ) : runtimeConsoleError ? (
                      <span>Runtime Error: {runtimeConsoleError}</span>
                    ) : (
                      <span>
                        Compiler Ready ({compiledDirectCode.kind.toUpperCase()}):{' '}
                        {compiledDirectCode.kind === 'json'
                          ? `${compiledDirectCode.program?.lines?.length || 0} baris kode + Terminal Outro (${formatSecToMMSS(totalDurationSec)})`
                          : 'Fungsi renderFrame() aktif di sandbox aman'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Audio + Start Offset + 6 Cinema Styles + Aspect Ratio */}
          <section className="bg-white border-2 border-black rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_#000] space-y-4">
            <h2 className="text-sm sm:text-base font-black text-slate-900 uppercase tracking-wide">
              Audio (Opsional), Kamera & 6 Gaya Film Kode
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 bg-slate-50 border-2 border-black rounded-xl space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-900">Audio Track / Sound</span>
                  {audioBuffer && (
                    <button
                      type="button"
                      onClick={() => {
                        setAudioBuffer(null);
                        setAudioFileName('');
                        setStartOffsetInput('00:00');
                        notify('Audio dihapus, berjalan dalam mode visual sunyi.', 'info');
                      }}
                      className="text-xs font-bold text-red-700 hover:underline inline-flex items-center gap-1"
                    >
                      <VolumeX className="w-3.5 h-3.5" />
                      Hapus
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={isDecodingAudio}
                  onClick={() => audioInputRef.current?.click()}
                  className="w-full min-h-[44px] px-3 py-2 bg-white hover:bg-slate-100 border-2 border-black rounded-lg text-xs font-extrabold text-slate-900 flex items-center justify-center gap-2 truncate"
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    {isDecodingAudio
                      ? 'Menganalisis BPM...'
                      : audioFileName || 'Pilih .MP3 / .WAV / .M4A / .OGG'}
                  </span>
                </button>
                <input
                  ref={audioInputRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleAudioFileLoad(file);
                    e.target.value = '';
                  }}
                  className="hidden"
                />

                <p className="text-[11px] font-medium text-slate-700">
                  {audioBuffer
                    ? `Durasi penuh ${formatSecToMMSS(audioBuffer.duration)} • BPM audio: ${audioAnalysis?.detectedBpm || 115}`
                    : 'Atau Drag & Drop file audio langsung ke Stage Preview.'}
                </p>
              </div>

              <div className="p-3 bg-slate-50 border-2 border-black rounded-xl space-y-2.5">
                <label className="block text-xs font-black text-slate-900">
                  Mulai dari (MM:SS)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={startOffsetInput}
                    onChange={(e) => setStartOffsetInput(e.target.value)}
                    placeholder="00:00"
                    className="w-28 min-h-[44px] px-3 bg-white border-2 border-black rounded-lg font-mono text-sm font-bold text-slate-900"
                  />
                  <span className="text-xs font-bold text-slate-700">
                    Detik ke-{Math.round(startOffsetSec)}
                  </span>
                </div>

                {!audioBuffer ? (
                  <div className="pt-1">
                    <div className="flex justify-between text-xs font-bold text-slate-800 mb-1">
                      <span>Tempo Ketik Manual</span>
                      <span>{manualBpm} BPM</span>
                    </div>
                    <input
                      type="range"
                      min="70"
                      max="160"
                      value={manualBpm}
                      onChange={(e) => setManualBpm(Number(e.target.value))}
                      className="w-full accent-black cursor-pointer"
                    />
                  </div>
                ) : (
                  <p className="text-[11px] font-medium text-emerald-950 bg-emerald-100 border border-emerald-400 rounded-md px-2 py-1">
                    Kecepatan ketik & skala pernapasan kamera tersinkron ke BPM audio.
                  </p>
                )}
              </div>
            </div>

            {/* Aspect Ratio & Auto-Cut Angles toggle */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="block text-xs font-black text-slate-900 mb-2">
                  Aspek Rasio & Resolusi 1080p
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {Object.values(ASPECT_RATIO_PRESETS).map((ratio) => (
                    <button
                      key={ratio.id}
                      type="button"
                      onClick={() => setAspectRatio(ratio.id)}
                      className={`min-h-[44px] px-2 py-2 rounded-xl border-2 border-black text-xs font-black transition-all ${
                        aspectRatio === ratio.id
                          ? 'bg-[#050507] text-[#ff7a18] shadow-[2px_2px_0px_#000]'
                          : 'bg-slate-100 text-slate-900 hover:bg-slate-200'
                      }`}
                    >
                      {ratio.shortLabel}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setAutoCutAngles((v) => !v)}
                  className={`w-full min-h-[44px] px-3 py-2 rounded-xl border-2 border-black text-xs font-black flex items-center justify-between gap-2 transition-all ${
                    autoCutAngles
                      ? 'bg-[#050507] text-white shadow-[2px_2px_0px_#000]'
                      : 'bg-slate-100 text-slate-900'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <Camera className="w-4 h-4 text-[#ff7a18]" />
                    Auto-Cut Camera Angles
                  </span>
                  <span className="px-2 py-0.5 rounded bg-white text-black text-[10px] font-black">
                    {autoCutAngles ? 'ON' : 'OFF'}
                  </span>
                </button>
              </div>
            </div>

            {/* 6 Anti-Slop Cinema Code Styles */}
            <div>
              <label className="block text-xs font-black text-slate-900 mb-2">
                6 Variasi Gaya Film Kode (Zero AI Slop)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {CINEMA_CODE_STYLES.map((style) => {
                  const active = selectedStyle === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => setSelectedStyle(style.id)}
                      className={`min-h-[44px] p-2.5 rounded-xl border-2 border-black text-left transition-all flex items-start gap-2.5 ${
                        active
                          ? 'bg-[#050507] text-white shadow-[3px_3px_0px_#ff7a18]'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-900'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        style={{ backgroundColor: style.bg, borderColor: style.cursorColor }}
                        className="w-4 h-4 rounded-sm border-2 shrink-0 mt-0.5"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-black leading-tight">{style.name}</div>
                        <div className={`text-[11px] font-medium mt-0.5 line-clamp-2 ${active ? 'text-slate-300' : 'text-slate-700'}`}>
                          {style.desc}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </div>

        {/* Right column: Live Stage Preview + Transport + 1080p Exporter */}
        <div className="lg:col-span-5 space-y-5 min-w-0">
          <section
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOverStage(true);
            }}
            onDragLeave={() => setIsDragOverStage(false)}
            onDrop={handleStageDrop}
            className={`bg-white border-2 border-black rounded-2xl p-4 shadow-[4px_4px_0px_#000] space-y-3.5 transition-colors ${
              isDragOverStage ? 'ring-4 ring-[#ff7a18] bg-amber-50' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#ff7a18] border border-black" />
                <span className="text-xs sm:text-sm font-black text-slate-900">
                  Live Stage Preview
                </span>
              </div>

              <button
                type="button"
                onClick={() => setStageModalOpen(true)}
                className="min-h-[44px] px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border-2 border-black rounded-lg text-xs font-extrabold text-slate-900 inline-flex items-center gap-1.5"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Fullscreen (F)
              </button>
            </div>

            <div className="relative bg-[#050507] border-2 border-black rounded-xl overflow-hidden flex items-center justify-center">
              <canvas
                ref={previewCanvasRef}
                width={previewDims.width}
                height={previewDims.height}
                className="w-full max-h-[420px] object-contain block"
              />
              {isDragOverStage && (
                <div className="absolute inset-0 bg-black/85 flex flex-col items-center justify-center text-white p-4 text-center">
                  <Upload className="w-8 h-8 text-[#ff7a18] mb-2" />
                  <p className="text-sm font-black">Lepas audio untuk sinkron otomatis dengan Film Kode</p>
                </div>
              )}
            </div>

            {/* Scrubber */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-mono font-bold text-slate-800">
                <span>{formatSecToMMSS(currentTime)}</span>
                <span>{formatSecToMMSS(totalDurationSec)}</span>
              </div>

              <input
                type="range"
                min={0}
                max={totalDurationSec}
                step={0.05}
                value={Math.min(currentTime, totalDurationSec)}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  currentTimeRef.current = val;
                  setCurrentTime(val);
                  if (isPlaying) startLiveAudioFrom(val);
                }}
                aria-label="Timeline video"
                className="w-full accent-black cursor-pointer"
              />

              {/* Responsive 4-button transport grid (unobstructed on 360px-430px phones) */}
              <div className="grid grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => seekStep(-5)}
                  aria-label="Mundur 5 detik"
                  className="min-h-[44px] px-2 py-2 bg-slate-100 hover:bg-slate-200 border-2 border-black rounded-xl flex items-center justify-center gap-1 text-xs font-extrabold text-slate-900"
                >
                  <SkipBack className="w-4 h-4 shrink-0" />
                  <span>-5d</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsPlaying((prev) => !prev)}
                  className="min-h-[44px] px-2 py-2 bg-[#050507] text-[#ff7a18] border-2 border-black rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-[2px_2px_0px_#000] active:translate-x-[1px] active:translate-y-[1px]"
                >
                  {isPlaying ? <Pause className="w-4 h-4 shrink-0" /> : <Play className="w-4 h-4 shrink-0" />}
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => seekStep(5)}
                  aria-label="Maju 5 detik"
                  className="min-h-[44px] px-2 py-2 bg-slate-100 hover:bg-slate-200 border-2 border-black rounded-xl flex items-center justify-center gap-1 text-xs font-extrabold text-slate-900"
                >
                  <span>+5d</span>
                  <SkipForward className="w-4 h-4 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    currentTimeRef.current = 0;
                    setCurrentTime(0);
                    if (isPlaying) startLiveAudioFrom(0);
                  }}
                  aria-label="Ulangi dari awal"
                  className="min-h-[44px] px-2 py-2 bg-slate-100 hover:bg-slate-200 border-2 border-black rounded-xl text-xs font-extrabold text-slate-900 flex items-center justify-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>Reset</span>
                </button>
              </div>

              <p className="text-[11px] font-medium text-slate-600 text-center">
                Pintasan keyboard: Spasi (Play/Pause), Panah Kiri/Kanan (+/- 5d), R (Reset), F (Fullscreen)
              </p>
            </div>

            {/* Export 1080p Action */}
            <div className="pt-1 space-y-2">
              {!isExporting ? (
                <button
                  type="button"
                  onClick={handleGenerateVideo1080p}
                  className="w-full min-h-[48px] px-4 py-3 bg-[#050507] hover:bg-slate-900 text-[#ff7a18] border-2 border-black rounded-xl text-sm font-black flex items-center justify-center gap-2 shadow-[4px_4px_0px_#ff7a18] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all"
                >
                  <Film className="w-5 h-5" />
                  <span>Generate Video HD 1080p ({aspectSpec.width}x{aspectSpec.height})</span>
                </button>
              ) : (
                <div className="p-3 bg-[#050507] text-white border-2 border-black rounded-xl space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-black">
                    <span>Merender Native 1080p @ 60 FPS (14 Mbps)...</span>
                    <span className="text-[#ff7a18]">{exportProgress}%</span>
                  </div>
                  <div className="w-full h-3 bg-slate-800 rounded-full overflow-hidden border border-slate-700">
                    <div
                      className="h-full bg-[#ff7a18] transition-all duration-150"
                      style={{ width: `${exportProgress}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => exportAbortRef.current?.abort()}
                    className="w-full min-h-[44px] py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-black border border-white/20"
                  >
                    Batalkan Render
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Pre-Download Result Card */}
          {exportResult && (
            <section className="bg-white border-2 border-black rounded-2xl p-4 shadow-[4px_4px_0px_#000] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-slate-900">
                  Hasil Video HD Siap Diputar
                </span>
                <span className="px-2.5 py-1 bg-[#050507] text-[#ff7a18] border-2 border-black rounded-lg text-[11px] font-black">
                  FULL HD 1080p ({exportResult.width}×{exportResult.height}) • {exportResult.fps} FPS • {exportResult.sizeMb} MB
                </span>
              </div>

              <div className="bg-black border-2 border-black rounded-xl overflow-hidden">
                <video
                  ref={resultVideoRef}
                  src={exportResult.url}
                  controls
                  playsInline
                  loop
                  className="w-full max-h-[360px] object-contain mx-auto block"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleOpenResultFullscreen}
                  className="min-h-[44px] px-3 py-2.5 bg-slate-100 hover:bg-slate-200 border-2 border-black rounded-xl text-xs font-black text-slate-900 flex items-center justify-center gap-1.5"
                >
                  <Maximize2 className="w-4 h-4" />
                  Full Screen
                </button>

                <a
                  href={exportResult.url}
                  download={`kuro-code-lyric-1080p.${exportResult.fileExtension}`}
                  className="min-h-[44px] px-3 py-2.5 bg-emerald-400 hover:bg-emerald-300 border-2 border-black rounded-xl text-xs font-black text-black flex items-center justify-center gap-1.5 shadow-[2px_2px_0px_#000]"
                >
                  <Download className="w-4 h-4" />
                  Download Video HD 1080p
                </a>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Modal: Stage Fullscreen */}
      {stageModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/95 flex flex-col items-center justify-center p-3 sm:p-6"
        >
          <div className="w-full max-w-4xl flex items-center justify-between mb-3 text-white">
            <span className="text-xs font-mono font-bold">
              STAGE FULLSCREEN • {formatSecToMMSS(currentTime)} / {formatSecToMMSS(totalDurationSec)}
            </span>
            <button
              type="button"
              onClick={() => setStageModalOpen(false)}
              aria-label="Tutup stage fullscreen"
              className="min-h-[44px] min-w-[44px] px-3 py-2 bg-white text-black border-2 border-black rounded-xl font-black text-xs inline-flex items-center gap-1"
            >
              <X className="w-4 h-4" />
              Tutup
            </button>
          </div>

          <canvas
            ref={fullscreenCanvasRef}
            width={previewDims.width}
            height={previewDims.height}
            className="max-w-full max-h-[78vh] object-contain border-2 border-white/25 rounded-xl"
          />
        </div>
      )}

      {/* Modal Fallback: Full Viewport Black Overlay Video */}
      {videoModalOpen && exportResult && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black flex flex-col items-center justify-center p-3"
        >
          <button
            type="button"
            onClick={() => setVideoModalOpen(false)}
            aria-label="Tutup video layar penuh"
            className="absolute top-4 right-4 z-10 min-h-[44px] min-w-[44px] bg-white text-black border-2 border-black rounded-full flex items-center justify-center shadow-lg"
          >
            <X className="w-5 h-5" />
          </button>

          <video
            src={exportResult.url}
            controls
            autoPlay
            playsInline
            loop
            className="max-w-full max-h-[90vh] object-contain"
          />
        </div>
      )}

      {/* Modal: SKILL.md Spec Viewer & Downloader */}
      {skillModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setSkillModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[85vh] bg-white border-2 border-black rounded-2xl shadow-[6px_6px_0px_#000] flex flex-col overflow-hidden"
          >
            <div className="p-4 border-b-2 border-black flex items-center justify-between gap-2 bg-[#050507] text-white">
              <div className="flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-[#ff7a18]" />
                <h2 className="text-sm sm:text-base font-black">
                  kinetic-lyric-motion / SKILL.md
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setSkillModalOpen(false)}
                aria-label="Tutup modal SKILL"
                className="min-h-[44px] min-w-[44px] bg-white text-black border-2 border-black rounded-xl flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <pre className="flex-1 overflow-auto p-4 bg-[#090b10] text-slate-100 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words">
              {KINETIC_SKILL_MARKDOWN}
            </pre>

            <div className="p-3 sm:p-4 border-t-2 border-black bg-slate-50 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleCopySkill}
                className="min-h-[44px] px-4 py-2 bg-white hover:bg-slate-100 border-2 border-black rounded-xl text-xs font-black text-black inline-flex items-center gap-1.5"
              >
                {copiedSkill ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                Salin Isi SKILL.md
              </button>

              <button
                type="button"
                onClick={handleDownloadSkillFile}
                className="min-h-[44px] px-4 py-2 bg-[#050507] text-[#ff7a18] border-2 border-black rounded-xl text-xs font-black inline-flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                Unduh SKILL.md
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
