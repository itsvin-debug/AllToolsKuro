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
  SlidersHorizontal,
  Sparkles,
  Video,
  ShieldCheck,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  AudioWaveform
} from 'lucide-react';
import CosmicBackButton from '../../shared/components/CosmicBackButton';
import { copyTextToClipboard } from '../../shared/utils/clipboard';
import { OptionFieldHeader } from './OptionFieldHeader.jsx';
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
import {
  DEFAULT_DIRECTION_CONFIG,
  TEXT_DIRECTION_CHIPS,
  parseEditReferenceText
} from './textDirectionEngine.js';
import { analyzeReferenceVideoFile } from './videoRefAnalyzer.js';
import { verifySoundMatchesLyrics } from './audioLyricVerifier.js';
import { transcribeSoundToLyrics } from './audioTranscriber.js';
import { bakeCameraTrajectory } from './cameraRig.js';
import { CINEMA_CODE_STYLES, renderSceneFrame } from './sceneRenderers.js';
import { ASPECT_RATIO_PRESETS, exportKineticVideo1080p } from './videoExporter.js';

const TRANSITION_STYLE_OPTIONS = [
  { id: 'camera-glide', label: 'Smooth Camera Glide' },
  { id: 'snap-cut', label: 'Snap Cut' },
  { id: 'zoom-focus', label: 'Zoom-In Focus' },
  { id: 'glitch-shift', label: 'Subtle Glitch Shift' },
  { id: 'vertical-mask', label: 'Vertical Mask Reveal' }
];

const LAYOUT_VARIANT_OPTIONS = [
  { id: 'full-ide', label: 'Full IDE + Minimap + Terminal' },
  { id: 'clean-frameless', label: 'Clean Frameless Code' },
  { id: 'split-diff', label: 'Split Diff Cinema' },
  { id: 'floating-glass', label: 'Floating Glass Editor' }
];

const CURSOR_STYLE_OPTIONS = [
  { id: 'block', label: 'Amber Block' },
  { id: 'thin-bar', label: 'Thin Bar (|)' },
  { id: 'underline', label: 'Underline (_)' },
  { id: 'minimal-pulse', label: 'Minimal Pulse' }
];

const OUTRO_STYLE_OPTIONS = [
  { id: 'terminal-error', label: 'Terminal Error Klasik' },
  { id: 'melancholy-trace', label: 'Stack-Trace Melankolis' },
  { id: 'clean-exit', label: 'Clean Exit Status 0' },
  { id: 'silent-fade', label: 'Silent Fade Out' }
];

export function LyricMotionView({ onBack, onShowToast }) {
  // Core mode & content
  const [inputMode, setInputMode] = useState('lyrics'); // 'lyrics' | 'code'
  const [songTitle, setSongTitle] = useState('Heart');
  const [artist, setArtist] = useState('Midnight Studio');
  const [codeLanguage, setCodeLanguage] = useState('javascript');
  const [lyricsText, setLyricsText] = useState(SAMPLE_LYRICS_PRESET);
  const [codeText, setCodeText] = useState(PROGRAM_CODE_TEMPLATES.schemaJsonHeart.code);

  // Guides & panels visibility
  const [guideOpen, setGuideOpen] = useState(false);
  const [proOpen, setProOpen] = useState(true);

  // Style & ratio baseline
  const [selectedStyle, setSelectedStyle] = useState('oled-vscode-amber');
  const [aspectRatio, setAspectRatio] = useState('9:16');
  const [manualBpm, setManualBpm] = useState(115);

  // Feature 1: Text Direction
  const [directionText, setDirectionText] = useState('');
  const parsedDirection = useMemo(() => parseEditReferenceText(directionText), [directionText]);

  // Feature 2: Video Reference + Strict Gatekeeper
  const [videoRefStatus, setVideoRefStatus] = useState({ state: 'idle', progress: 0, result: null, fileName: '' });

  // Pro Controls (explicit user overrides blended cleanly over Text Direction & Video DNA)
  const [proControls, setProControls] = useState({
    transitionStyle: null,
    layoutVariant: null,
    cursorStyle: null,
    cursorGlowIntensity: 0.55,
    typingSpeedMultiplier: null,
    cameraSmoothness: null,
    fontScale: null,
    beatZoomStrength: 0.35,
    showLineNumbers: true,
    showMinimap: true,
    showTerminalOutro: true,
    filmGrain: null,
    autoCutAngles: true,
    outroStyle: null,
    syntaxPatternMode: 'auto-rotate',
    customFileName: '',
    customErrorMessage: '',
    customFinalComment: ''
  });

  // Audio + Sound-Lyric Verification state
  const [audioFileName, setAudioFileName] = useState('');
  const [audioRawBytes, setAudioRawBytes] = useState(null);
  const [audioBuffer, setAudioBuffer] = useState(null);
  const [audioAnalysis, setAudioAnalysis] = useState(null);
  const [startOffsetInput, setStartOffsetInput] = useState('00:00');
  const [isDecodingAudio, setIsDecodingAudio] = useState(false);
  const [isDragOverStage, setIsDragOverStage] = useState(false);
  const [audioVerification, setAudioVerification] = useState({
    verified: true,
    status: 'idle',
    scorePct: 100,
    reasons: [],
    badgeTitle: 'Mode Visual Sunyi (Tanpa Audio)',
    details: 'Unggah audio MP3/WAV/M4A untuk verifikasi vokal & sinkronisasi otomatis.',
    vocalSegments: []
  });

  // Mode 2: Sound Saja (Auto-Deteksi Lirik AI) state
  const [autoLanguageHint, setAutoLanguageHint] = useState('auto');
  const [autoMaxClipSec, setAutoMaxClipSec] = useState(35);
  const [autoTranscribeStatus, setAutoTranscribeStatus] = useState({
    state: 'idle', // 'idle' | 'running' | 'done'
    stageText: '',
    ok: true,
    mode: '',
    notice: '',
    detectedLanguage: 'auto',
    lineCount: 0
  });

  // Playback & UI refs
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [tapCursor, setTapCursor] = useState(0);
  const [stageModalOpen, setStageModalOpen] = useState(false);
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
  const videoRefInputRef = useRef(null);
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

  // Run multi-layer Sound <-> Lyrics verification automatically whenever audio/lyrics/title/offset changes
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      const parsedCheck = parseLyricsInput(lyricsText, { bpm: effectiveBpm });
      const res = await verifySoundMatchesLyrics({
        arrayBuffer: audioRawBytes,
        fileName: audioFileName,
        audioBuffer,
        songTitle,
        lyricsText,
        startOffsetSec,
        durationSec: audioBuffer ? Math.min(120, Math.max(3, audioBuffer.duration - startOffsetSec)) : null,
        hasManualLrc: parsedCheck.hasTimestamps
      });
      if (!cancelled) {
        setAudioVerification(res);
      }
    };
    check();
    return () => { cancelled = true; };
  }, [audioRawBytes, audioFileName, audioBuffer, songTitle, lyricsText, startOffsetSec, effectiveBpm]);

  // Merge effective Studio Options: Baseline <- Video DNA <- Text Direction <- Explicit Pro Overrides
  const effectiveStudioOptions = useMemo(() => {
    const dna = videoRefStatus.result?.passed ? videoRefStatus.result : null;
    return {
      ...DEFAULT_DIRECTION_CONFIG,
      ...(dna?.dna ? {
        typingSpeedMultiplier: dna.dna.typingTempoScale,
        transitionStyle: dna.dna.recommendedTransition,
        cameraSmoothness: dna.dna.cameraEnergy === 'dinamis' ? 0.36 : 0.62
      } : {}),
      ...(dna?.palette ? { videoDnaPalette: dna.palette } : {}),
      ...(parsedDirection.hasCustomDirection ? parsedDirection : {}),
      // Explicit Pro sliders/selects win when touched
      transitionStyle: proControls.transitionStyle ?? (parsedDirection.hasCustomDirection ? parsedDirection.transitionStyle : (dna?.dna?.recommendedTransition || DEFAULT_DIRECTION_CONFIG.transitionStyle)),
      layoutVariant: proControls.layoutVariant ?? (parsedDirection.hasCustomDirection ? parsedDirection.layoutVariant : DEFAULT_DIRECTION_CONFIG.layoutVariant),
      cursorStyle: proControls.cursorStyle ?? (parsedDirection.hasCustomDirection ? parsedDirection.cursorStyle : DEFAULT_DIRECTION_CONFIG.cursorStyle),
      cursorGlowIntensity: proControls.cursorGlowIntensity ?? parsedDirection.cursorGlowIntensity,
      typingSpeedMultiplier: proControls.typingSpeedMultiplier ?? (parsedDirection.hasCustomDirection ? parsedDirection.typingSpeedMultiplier : (dna?.dna?.typingTempoScale || 1.0)),
      cameraSmoothness: proControls.cameraSmoothness ?? (parsedDirection.hasCustomDirection ? parsedDirection.cameraSmoothness : 0.58),
      fontScale: proControls.fontScale ?? (parsedDirection.hasCustomDirection ? parsedDirection.fontScale : 1.0),
      beatZoomStrength: proControls.beatZoomStrength ?? parsedDirection.beatZoomStrength,
      filmGrain: proControls.filmGrain ?? parsedDirection.filmGrain,
      outroStyle: proControls.outroStyle ?? (parsedDirection.hasCustomDirection ? parsedDirection.outroStyle : 'terminal-error'),
      showLineNumbers: proControls.showLineNumbers,
      showMinimap: proControls.showMinimap,
      showTerminalOutro: proControls.showTerminalOutro,
      autoCutAngles: proControls.autoCutAngles
    };
  }, [videoRefStatus, parsedDirection, proControls]);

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
      theme: selectedStyle,
      vocalSegments: audioVerification.verified ? audioVerification.vocalSegments : null,
      hasManualTimestamps: parsedLyrics.hasTimestamps,
      customFileName: proControls.customFileName,
      customErrorMessage: proControls.customErrorMessage,
      customFinalComment: proControls.customFinalComment,
      outroStyle: effectiveStudioOptions.outroStyle,
      syntaxPatternMode: proControls.syntaxPatternMode
    });
  }, [
    parsedLyrics,
    songTitle,
    artist,
    codeLanguage,
    selectedStyle,
    audioVerification,
    proControls.customFileName,
    proControls.customErrorMessage,
    proControls.customFinalComment,
    proControls.syntaxPatternMode,
    effectiveStudioOptions.outroStyle
  ]);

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

  const cameraTimeline = useMemo(() => {
    if (!activeProgram) return null;
    return bakeCameraTrajectory({
      program: activeProgram,
      audioAnalysis,
      fallbackBpm: effectiveBpm,
      autoCutAngles: effectiveStudioOptions.autoCutAngles,
      studioOptions: effectiveStudioOptions
    });
  }, [activeProgram, audioAnalysis, effectiveBpm, effectiveStudioOptions]);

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
      // Ignore already stopped source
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
        studioOptions: effectiveStudioOptions,
        onRuntimeError: (msg) => setRuntimeConsoleError((prev) => (prev === msg ? prev : msg))
      });
    }
  }, [
    audioAnalysis,
    effectiveBpm,
    totalDurationSec,
    activeProgram,
    cameraTimeline,
    selectedStyle,
    customRenderFn,
    effectiveStudioOptions,
    stageModalOpen
  ]);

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
      const rawBuf = await file.arrayBuffer();
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) throw new Error('Browser tidak mendukung Web Audio API.');

      const decoded = await decodeAudioFile(file);
      setAudioRawBytes(rawBuf);
      setAudioBuffer(decoded);
      setAudioFileName(file.name);
      setIsPlaying(false);
      currentTimeRef.current = 0;
      setCurrentTime(0);
      notify(`Audio "${file.name}" dimuat (${formatSecToMMSS(decoded.duration)}). Menjalankan audit vokal...`, 'info');
    } catch (err) {
      notify(err?.message || 'Gagal membaca file audio.', 'error');
    } finally {
      setIsDecodingAudio(false);
    }
  };

  const handleVideoRefUpload = async (file) => {
    if (!file) return;
    setVideoRefStatus({ state: 'analyzing', progress: 5, result: null, fileName: file.name });
    try {
      const res = await analyzeReferenceVideoFile(file, (pct) => {
        setVideoRefStatus((prev) => ({ ...prev, progress: pct }));
      });
      setVideoRefStatus({ state: 'done', progress: 100, result: res, fileName: file.name });
      if (res.passed) {
        notify(`Referensi video LOLOS (${res.confidencePct}%) & gaya DNA diterapkan!`, 'success');
      } else {
        notify(`Referensi video ditolak (${res.confidencePct}%): bukan video Code Motion Graphic.`, 'error');
      }
    } catch (err) {
      setVideoRefStatus({
        state: 'done',
        progress: 100,
        fileName: file.name,
        result: { passed: false, confidencePct: 0, reason: err?.message || 'Gagal menganalisis video referensi.' }
      });
      notify(err?.message || 'Gagal menganalisis video referensi.', 'error');
    }
  };

  const handleStageDrop = (e) => {
    e.preventDefault();
    setIsDragOverStage(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) handleAudioFileLoad(file);
  };

  const handleLrcImport = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setLyricsText(String(reader.result || ''));
      setTapCursor(0);
      notify(`File "${file.name}" dimuat.`, 'success');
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
    setCodeText(programToSchemaJsonCode(lyricsCodeProgram));
    setInputMode('code');
    notify('Lirik & Terminal Outro diubah menjadi Schema Kode JSON!', 'success');
  };

  const handleAutoTranscribeAudio = async () => {
    if (!audioBuffer) {
      notify('Unggah file audio lagu dulu di tombol Audio atau Stage Preview.', 'error');
      return;
    }
    setIsPlaying(false);
    setAutoTranscribeStatus({
      state: 'running',
      stageText: 'Memulai analisis pita vokal 300-3400Hz...',
      ok: true,
      mode: '',
      notice: '',
      detectedLanguage: autoLanguageHint,
      lineCount: 0
    });

    try {
      const result = await transcribeSoundToLyrics({
        audioBuffer,
        startOffsetSec,
        maxClipSec: autoMaxClipSec,
        languageHint: autoLanguageHint,
        endpoint: '/api/chat',
        onStage: (msg) => {
          setAutoTranscribeStatus((prev) => ({ ...prev, stageText: msg }));
        }
      });

      if (!result.ok) {
        setAutoTranscribeStatus({
          state: 'done',
          stageText: '',
          ok: false,
          mode: result.mode,
          notice: result.message || 'Audio tidak memiliki vokal jelas untuk ditranskrip.',
          detectedLanguage: autoLanguageHint,
          lineCount: 0
        });
        notify(result.message || 'Gagal mendeteksi vokal pada audio.', 'error');
        return;
      }

      setLyricsText(result.lrcText);
      setTapCursor(0);
      setAutoTranscribeStatus({
        state: 'done',
        stageText: '',
        ok: true,
        mode: result.mode,
        notice: result.notice || 'Transkripsi vokal & timestamp .LRC selesai.',
        detectedLanguage: result.detectedLanguage || autoLanguageHint,
        lineCount: result.lines.length
      });
      notify(result.notice || `Berhasil memetakan ${result.lines.length} baris lirik dari audio!`, 'success');
    } catch (err) {
      setAutoTranscribeStatus({
        state: 'done',
        stageText: '',
        ok: false,
        mode: 'error',
        notice: err?.message || 'Gagal menjalankan Auto-Deteksi Lirik.',
        detectedLanguage: autoLanguageHint,
        lineCount: 0
      });
      notify(err?.message || 'Gagal menjalankan Auto-Deteksi Lirik.', 'error');
    }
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
      notify('Prompt AI + SKILL.md disalin ke clipboard!', 'success');
    } else {
      notify(res?.message || 'Gagal menyalin.', 'error');
    }
  };

  const handleCopySkill = async () => {
    const res = await copyTextToClipboard(KINETIC_SKILL_MARKDOWN);
    if (res?.success) {
      setCopiedSkill(true);
      setTimeout(() => setCopiedSkill(false), 2000);
      notify('Isi SKILL.md disalin!', 'success');
    } else {
      notify(res?.message || 'Gagal menyalin.', 'error');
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
    if (inputMode === 'lyrics' && audioBuffer && !audioVerification.verified) {
      notify(`Generasi dibatalkan: ${audioVerification.details}`, 'error');
      return;
    }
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
        studioOptions: effectiveStudioOptions,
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
        // Fallback overlay below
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

  const isAudioRejected = Boolean(inputMode === 'lyrics' && audioBuffer && audioVerification.status === 'rejected');

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 pt-3 pb-32 space-y-5">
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

      {/* Studio Hero Banner */}
      <section className="bg-white border-2 border-black rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_#000] space-y-3">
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
                Buat Film Kode Sinematik 1080p dari lirik lagu/.LRC dengan Arahan Teks, Ekstraktor Video Referensi,
                Verifikasi Vokal 300-3400Hz, dan Kontrol Pro Lengkap.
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

        {/* Collapsible Feature & Workflow Guide */}
        <div className="border-t-2 border-slate-200 pt-2.5">
          <button
            type="button"
            onClick={() => setGuideOpen((o) => !o)}
            className="w-full min-h-[44px] px-3 py-2 bg-slate-50 hover:bg-slate-100 border-2 border-black rounded-xl text-xs font-black text-slate-900 flex items-center justify-between gap-2"
          >
            <span className="inline-flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-[#ff7a18]" />
              Panduan Lengkap Fitur & Cara Kerja (4 Langkah Mudah)
            </span>
            {guideOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {guideOpen && (
            <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border-2 border-black">
                <div className="font-black text-slate-900">1. Lirik & Sound Audit</div>
                <p className="text-slate-700 mt-1 leading-relaxed">
                  Tulis lirik atau impor .LRC, lalu unggah audio opsional. Sistem otomatis mengecek metadata lagu & vokal 300-3400Hz agar lirik tepat mengikuti penyanyi.
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border-2 border-black">
                <div className="font-black text-slate-900">2. Arahan Teks / Referensi Video</div>
                <p className="text-slate-700 mt-1 leading-relaxed">
                  Ketik keinginan editan (mis. "zoom dekat, glitch halus, merah crimson") atau unggah video referensi code motion untuk menyalin palet & temponya.
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border-2 border-black">
                <div className="font-black text-slate-900">3. Studio Pro Controls</div>
                <p className="text-slate-700 mt-1 leading-relaxed">
                  Atur transisi, layout IDE/Frameless, bentuk kursor, kecepatan ketik, kehalusan pegas kamera 120Hz, ukuran font, hingga teks Terminal Outro.
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border-2 border-black">
                <div className="font-black text-slate-900">4. Preview & Export HD 1080p</div>
                <p className="text-slate-700 mt-1 leading-relaxed">
                  Putar pratinjau langsung di Stage atau layar penuh (F), lalu render video 60 FPS (14 Mbps) siap tonton Full Screen dan download.
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Main 2-column workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column */}
        <div className="lg:col-span-7 space-y-5 min-w-0">
          {/* Card 1: Dual Mode Lyrics & Code Editor */}
          <section className="bg-white border-2 border-black rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_#000] space-y-4">
            <OptionFieldHeader
              title="1. Sumber Input (Pilih 1 dari 3 Jalur)"
              summary="Pilih Mode 1 (Lirik + Sound), Mode 2 (Sound Saja - Auto-Deteksi Lirik AI), atau Mode 3 (Kode Langsung JSON/JS)."
              detail="Mode 2 cocok jika Anda hanya punya file lagu tanpa teks lirik: sistem memetakan frasa vokal 300-3400Hz & mengekstrak lirik ke timestamp .LRC otomatis."
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setInputMode('lyrics')}
                className={`min-h-[44px] px-3 py-2 rounded-xl border-2 border-black text-xs font-black flex items-center justify-center gap-1.5 transition-all ${
                  inputMode === 'lyrics'
                    ? 'bg-[#050507] text-[#ff7a18] shadow-[3px_3px_0px_#000]'
                    : 'bg-slate-100 text-slate-900 hover:bg-slate-200'
                }`}
              >
                <Music2 className="w-4 h-4 shrink-0" />
                <span>1. Lirik + Sound</span>
              </button>

              <button
                type="button"
                onClick={() => setInputMode('auto-sound')}
                className={`min-h-[44px] px-3 py-2 rounded-xl border-2 border-black text-xs font-black flex items-center justify-center gap-1.5 transition-all ${
                  inputMode === 'auto-sound'
                    ? 'bg-[#050507] text-emerald-400 shadow-[3px_3px_0px_#000]'
                    : 'bg-slate-100 text-slate-900 hover:bg-slate-200'
                }`}
              >
                <AudioWaveform className="w-4 h-4 shrink-0" />
                <span>2. Sound Saja (Auto AI)</span>
              </button>

              <button
                type="button"
                onClick={() => setInputMode('code')}
                className={`min-h-[44px] px-3 py-2 rounded-xl border-2 border-black text-xs font-black flex items-center justify-center gap-1.5 transition-all ${
                  inputMode === 'code'
                    ? 'bg-[#050507] text-[#38bdf8] shadow-[3px_3px_0px_#000]'
                    : 'bg-slate-100 text-slate-900 hover:bg-slate-200'
                }`}
              >
                <FileCode2 className="w-4 h-4 shrink-0" />
                <span>3. Kode Langsung</span>
              </button>
            </div>

            {inputMode === 'auto-sound' ? (
              <div className="space-y-3 p-3.5 bg-slate-50 border-2 border-black rounded-xl">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-400 text-black border border-black rounded-md text-[11px] font-black uppercase">
                    <Sparkles className="w-3.5 h-3.5" />
                    Auto-Deteksi Lirik dari Sound
                  </span>
                  <span className="text-[11px] font-bold text-slate-700">
                    {audioFileName ? `Audio aktif: ${audioFileName}` : 'Belum ada audio diunggah'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-black uppercase text-slate-800 mb-1">
                      Bahasa Vokal
                    </label>
                    <select
                      value={autoLanguageHint}
                      onChange={(e) => setAutoLanguageHint(e.target.value)}
                      className="w-full min-h-[44px] px-3 bg-white border-2 border-black rounded-xl text-xs font-bold text-slate-900"
                    >
                      <option value="auto">Auto-Deteksi (ID / EN / Mix)</option>
                      <option value="id">Bahasa Indonesia</option>
                      <option value="en">English</option>
                      <option value="ja">Japanese</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-black uppercase text-slate-800 mb-1">
                      Bahasa Kode Video
                    </label>
                    <select
                      value={codeLanguage}
                      onChange={(e) => setCodeLanguage(e.target.value)}
                      className="w-full min-h-[44px] px-3 bg-white border-2 border-black rounded-xl text-xs font-bold text-slate-900"
                    >
                      {SUPPORTED_CODE_LANGUAGES.map((lang) => (
                        <option key={lang.id} value={lang.id}>{lang.label}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-black uppercase text-slate-800 mb-1">
                      Durasi Klip Transkrip
                    </label>
                    <select
                      value={autoMaxClipSec}
                      onChange={(e) => setAutoMaxClipSec(Number(e.target.value))}
                      className="w-full min-h-[44px] px-3 bg-white border-2 border-black rounded-xl text-xs font-bold text-slate-900"
                    >
                      <option value={20}>20 Detik Pertama (Cepat)</option>
                      <option value={35}>35 Detik (Disarankan)</option>
                      <option value={45}>45 Detik (Maksimal)</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isDecodingAudio}
                    onClick={() => audioInputRef.current?.click()}
                    className="min-h-[44px] px-3.5 py-2 bg-white hover:bg-slate-100 border-2 border-black rounded-xl text-xs font-black text-slate-900 inline-flex items-center gap-2"
                  >
                    <Upload className="w-4 h-4" />
                    <span>{audioFileName ? 'Ganti File Lagu' : 'Unggah File Lagu (.MP3/.WAV/.M4A)'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={autoTranscribeStatus.state === 'running' || !audioBuffer}
                    onClick={handleAutoTranscribeAudio}
                    className={`min-h-[44px] flex-1 px-4 py-2 border-2 border-black rounded-xl text-xs font-black inline-flex items-center justify-center gap-2 transition-all ${
                      !audioBuffer || autoTranscribeStatus.state === 'running'
                        ? 'bg-slate-200 text-slate-600 cursor-not-allowed'
                        : 'bg-[#050507] text-emerald-400 hover:bg-slate-900 shadow-[3px_3px_0px_#000]'
                    }`}
                  >
                    <AudioWaveform className="w-4 h-4" />
                    <span>
                      {autoTranscribeStatus.state === 'running'
                        ? 'Sedang Memindai Vokal...'
                        : 'Deteksi Lirik Otomatis dari Sound'}
                    </span>
                  </button>
                </div>

                {autoTranscribeStatus.state === 'running' && (
                  <div className="p-2.5 bg-amber-50 border-2 border-black rounded-lg text-xs font-bold text-slate-900">
                    {autoTranscribeStatus.stageText}
                  </div>
                )}

                {autoTranscribeStatus.state === 'done' && (
                  <div
                    className={`p-3 rounded-xl border-2 border-black text-xs font-medium space-y-1 ${
                      autoTranscribeStatus.ok ? 'bg-emerald-50 text-emerald-950' : 'bg-red-50 text-red-950'
                    }`}
                  >
                    <div className="font-black">
                      {autoTranscribeStatus.mode === 'gemini-multimodal'
                        ? 'Transkrip AI Multimodal Berhasil'
                        : autoTranscribeStatus.ok
                          ? 'Penyelarasan Frasa Vokal Lokal Siap'
                          : 'Audio Tidak Mengandung Vokal Jelas'}
                    </div>
                    <p>{autoTranscribeStatus.notice}</p>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-black uppercase text-slate-800">
                      Hasil Lirik .LRC Otomatis (Bisa Disunting Langsung)
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setInputMode('lyrics')}
                        className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-black rounded-md text-[11px] font-black text-slate-900"
                      >
                        Sunting di Mode 1
                      </button>
                      <button
                        type="button"
                        onClick={handleConvertToCodeMode}
                        className="px-2.5 py-1 bg-[#E0F2FE] hover:bg-[#BAE6FD] border border-black rounded-md text-[11px] font-black text-slate-900"
                      >
                        Ubah ke Kode JSON
                      </button>
                    </div>
                  </div>
                  <textarea
                    value={lyricsText}
                    onChange={(e) => setLyricsText(e.target.value)}
                    rows={6}
                    spellCheck={false}
                    placeholder="Hasil lirik ber-timestamp [mm:ss.xx] otomatis muncul di sini setelah menekan Deteksi Lirik..."
                    className="w-full p-3 bg-white border-2 border-black rounded-xl font-mono text-xs text-slate-900 leading-relaxed"
                  />
                </div>
              </div>
            ) : inputMode === 'lyrics' ? (
              <div className="space-y-3">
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
                    className="min-h-[44px] px-3 py-2 bg-[#050507] hover:bg-slate-900 text-[#ff7a18] border-2 border-black rounded-lg text-xs font-black inline-flex items-center gap-1.5 shadow-[2px_2px_0px_#000]"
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
                  rows={7}
                  spellCheck={false}
                  placeholder="Tempel lirik per baris, format [00:12.40], atau tag baris opsional seperti [zoom:1.5, glitch] Lirik spesial..."
                  className="w-full p-3.5 bg-slate-50 border-2 border-black rounded-xl font-mono text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-black leading-relaxed"
                />

                <p className="text-[11px] text-slate-700 font-medium">
                  Tag baris opsional: tulis <code className="px-1 bg-slate-200 rounded font-bold">[zoom:1.5, glitch, color:#38bdf8]</code> di depan baris untuk efek khusus pada baris itu. Baris kosong otomatis menjadi jeda komentar <code className="px-1 bg-slate-200 rounded">// ......</code>.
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
                    rows={11}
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

          {/* Card 2: NEW Feature 1 - Text Direction */}
          <section className="bg-white border-2 border-black rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_#000] space-y-3">
            <OptionFieldHeader
              title="2. Referensi Editan via Teks (Arahan Gaya & Gerak)"
              summary="Jelaskan gaya video yang Anda mau memakai bahasa sehari-hari untuk langsung mengatur kamera, ketikan, transisi, dan kursor."
              detail="Contoh: 'awal pelan zoom dekat, pas pertengahan transisi cepat & sedikit glitch, warna aksen merah crimson, kursor garis tipis, font agak besar, penutup terminal error pelan'."
            />

            <textarea
              value={directionText}
              onChange={(e) => setDirectionText(e.target.value)}
              rows={2}
              placeholder="Contoh: awal pelan zoom dekat, pas pertengahan transisi cepat & sedikit glitch, warna aksen merah crimson, kursor garis tipis..."
              className="w-full p-3 bg-slate-50 border-2 border-black rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-black"
            />

            {/* 6 Quick One-Click Direction Chips */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {TEXT_DIRECTION_CHIPS.map((chip) => {
                const isSelected = directionText.trim() === chip.prompt.trim();
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setDirectionText(isSelected ? '' : chip.prompt)}
                    className={`min-h-[44px] p-2 rounded-xl border-2 border-black text-left transition-all ${
                      isSelected
                        ? 'bg-[#050507] text-white shadow-[2px_2px_0px_#ff7a18]'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-900'
                    }`}
                  >
                    <div className="text-xs font-black flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#ff7a18] shrink-0" />
                      <span className="truncate">{chip.label}</span>
                    </div>
                    <div className={`text-[11px] mt-0.5 line-clamp-1 ${isSelected ? 'text-slate-300' : 'text-slate-700'}`}>
                      {chip.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active Direction Parameters Summary */}
            <div className="p-2.5 bg-slate-50 border-2 border-black rounded-xl flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-black uppercase text-slate-800 mr-1">Parameter Aktif:</span>
              {parsedDirection.activeBadges.map((badge) => (
                <span
                  key={badge}
                  className="px-2 py-0.5 bg-[#050507] text-[#ff7a18] rounded-md text-[11px] font-bold"
                >
                  {badge}
                </span>
              ))}
              {directionText && (
                <button
                  type="button"
                  onClick={() => setDirectionText('')}
                  className="ml-auto text-[11px] font-black text-red-700 hover:underline"
                >
                  Reset Arahan Teks
                </button>
              )}
            </div>
          </section>

          {/* Card 3: NEW Feature 2 - Video Reference + Strict Gatekeeper */}
          <section className="bg-white border-2 border-black rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_#000] space-y-3">
            <OptionFieldHeader
              title="3. Referensi Editan via Video (Ekstrak Gaya Code Motion)"
              summary="Unggah contoh video Code/Lyric Motion Graphic. Sistem mengecek 20 frame dan menolak video kamera/vlog biasa secara otomatis."
              detail="Validasi mengecek keseragaman latar belakang, pola baris teks horizontal, disiplin palet kode, dan koherensi gerakan (wajib >= 62%). Jika lolos, palet warna & tempo editan video tersebut otomatis diterapkan."
            />

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={videoRefStatus.state === 'analyzing'}
                onClick={() => videoRefInputRef.current?.click()}
                className="min-h-[44px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200 border-2 border-black rounded-xl text-xs font-black text-slate-900 inline-flex items-center gap-2"
              >
                <Video className="w-4 h-4" />
                <span>
                  {videoRefStatus.state === 'analyzing'
                    ? `Memindai Frame (${videoRefStatus.progress}%)...`
                    : videoRefStatus.fileName
                      ? `Ganti Video: ${videoRefStatus.fileName}`
                      : 'Unggah Video Referensi (.MP4 / .WEBM / .MOV)'}
                </span>
              </button>
              <input
                ref={videoRefInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleVideoRefUpload(file);
                  e.target.value = '';
                }}
                className="hidden"
              />

              {videoRefStatus.result && (
                <button
                  type="button"
                  onClick={() => setVideoRefStatus({ state: 'idle', progress: 0, result: null, fileName: '' })}
                  className="min-h-[44px] px-3 py-2 bg-red-50 hover:bg-red-100 border-2 border-black rounded-xl text-xs font-black text-red-900"
                >
                  Reset Gaya Video
                </button>
              )}
            </div>

            {videoRefStatus.result && (
              <div
                className={`p-3 rounded-xl border-2 border-black text-xs space-y-2 ${
                  videoRefStatus.result.passed
                    ? 'bg-emerald-50 text-emerald-950'
                    : 'bg-red-50 text-red-950'
                }`}
              >
                <div className="font-black flex items-center gap-2">
                  {videoRefStatus.result.passed
                    ? <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                    : <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" />}
                  <span>{videoRefStatus.result.reason}</span>
                </div>

                {videoRefStatus.result.metrics && (
                  <div className="text-[11px] font-mono text-slate-800">
                    BgUniformity: {Math.round(videoRefStatus.result.metrics.backgroundUniformity * 100)}% •
                    TextBands: {Math.round(videoRefStatus.result.metrics.horizontalTextBandScore * 100)}% •
                    Palette: {Math.round(videoRefStatus.result.metrics.paletteDisciplineScore * 100)}% •
                    Motion: {Math.round(videoRefStatus.result.metrics.motionCoherenceScore * 100)}%
                  </div>
                )}

                {videoRefStatus.result.passed && videoRefStatus.result.palette && (
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <div className="flex items-center gap-1.5">
                      {[
                        videoRefStatus.result.palette.bgColor,
                        videoRefStatus.result.palette.primaryTextColor,
                        videoRefStatus.result.palette.accentColor1,
                        videoRefStatus.result.palette.accentColor2
                      ].map((hex, i) => (
                        <span
                          key={`${hex}-${i}`}
                          title={hex}
                          style={{ backgroundColor: hex }}
                          className="w-5 h-5 rounded border border-black inline-block"
                        />
                      ))}
                    </div>
                    <span className="font-bold">
                      Tempo: {videoRefStatus.result.dna?.cutCadence} • Kamera: {videoRefStatus.result.dna?.cameraEnergy}
                    </span>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Card 4: Audio + Sound-Lyric Verifier + 6 Cinema Styles */}
          <section className="bg-white border-2 border-black rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_#000] space-y-4">
            <OptionFieldHeader
              title="4. Audio Track, Verifikasi Vokal & 6 Gaya Film Kode"
              summary="Audio disinkronkan langsung ke frasa suara manusia (300-3400Hz) dan diverifikasi kecocokannya dengan judul serta kepadatan lirik."
              detail="Jika Anda mengunggah audio yang tidak cocok (judul ID3/MP4 berbeda jauh, audio tanpa vokal, atau kepadatan suku kata mustahil), sistem otomatis menandai peringatan dan menahan render agar hasil tidak asal-asalan."
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 bg-slate-50 border-2 border-black rounded-xl space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-900">Audio Track / Sound</span>
                  {audioBuffer && (
                    <button
                      type="button"
                      onClick={() => {
                        setAudioRawBytes(null);
                        setAudioBuffer(null);
                        setAudioFileName('');
                        setStartOffsetInput('00:00');
                        notify('Audio dihapus, kembali ke mode visual sunyi.', 'info');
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
                      ? 'Menganalisis Beat & Vokal...'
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
                    Vocal-Phrase Auto-Alignment mengikuti masuk-keluarnya vokal penyanyi!
                  </p>
                )}
              </div>
            </div>

            {/* Sound <-> Lyrics Verification Status Card (Mode 1) */}
            {audioBuffer && inputMode === 'lyrics' && (
              <div
                className={`p-3 rounded-xl border-2 border-black text-xs space-y-1.5 ${
                  audioVerification.verified
                    ? 'bg-emerald-50 text-emerald-950'
                    : 'bg-red-50 text-red-950'
                }`}
              >
                <div className="font-black flex items-center gap-2">
                  {audioVerification.verified
                    ? <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                    : <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" />}
                  <span>{audioVerification.badgeTitle}</span>
                </div>
                <p className="font-medium leading-relaxed">{audioVerification.details}</p>
              </div>
            )}

            {/* Aspect ratio */}
            <div>
              <OptionFieldHeader
                title="Aspek Rasio & Resolusi Export 1080p"
                summary="Pilih format vertikal Reels/TikTok (9:16), Feed kotak (1:1), atau YouTube layar lebar (16:9)."
              />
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

            {/* 6 Anti-Slop Cinema Code Styles */}
            <div>
              <OptionFieldHeader
                title="6 Variasi Gaya Film Kode (Zero AI Slop)"
                summary="Tema warna IDE sinematik yang menentukan tampilan syntax highlighting, warna latar kanvas, dan gaya kursor dasar."
              />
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

          {/* Card 5: NEW Feature 4 - Kustomisasi Lanjutan (Studio Pro Controls) */}
          <section className="bg-white border-2 border-black rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_#000] space-y-4">
            <button
              type="button"
              onClick={() => setProOpen((o) => !o)}
              className="w-full min-h-[44px] flex items-center justify-between gap-2 text-left"
            >
              <div>
                <h2 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-[#ff7a18]" />
                  <span>5. Kustomisasi Lanjutan (Studio Pro Controls)</span>
                </h2>
                <p className="text-[11px] font-medium text-slate-700 mt-0.5">
                  Atur transisi baris, tata letak editor, kursor, fisika pegas kamera, elemen layar, dan isi Terminal Outro sesuka hati.
                </p>
              </div>
              {proOpen ? <ChevronUp className="w-5 h-5 shrink-0" /> : <ChevronDown className="w-5 h-5 shrink-0" />}
            </button>

            {proOpen && (
              <div className="space-y-4 pt-2 border-t-2 border-slate-200">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <OptionFieldHeader
                      title="Gaya Transisi Baris"
                      summary="Cara perpindahan kamera & teks saat memasuki baris kode baru."
                      detail="Smooth Camera Glide (pegas mulus), Snap Cut (potongan tegas), Zoom-In Focus (dorong ke baris baru), Glitch Shift (geser kromatik mikro), Vertical Mask (masuk vertikal bergaya Apple Keynote)."
                    />
                    <select
                      value={effectiveStudioOptions.transitionStyle}
                      onChange={(e) => setProControls((p) => ({ ...p, transitionStyle: e.target.value }))}
                      className="w-full min-h-[44px] px-3 bg-slate-50 border-2 border-black rounded-xl text-xs font-bold text-slate-900"
                    >
                      {TRANSITION_STYLE_OPTIONS.map((o) => (
                        <option key={o.id} value={o.id}>{o.label}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <OptionFieldHeader
                      title="Tata Letak Panggung Kode"
                      summary="Bingkai IDE penuh atau tampilan tipografi kode tanpa border."
                      detail="Full IDE menampilkan border jendela & minimap saat zoom-out; Clean Frameless menghilangkan border; Split Diff memberi tanda +/- ala Git; Floating Glass memberi panel transparan modern."
                    />
                    <select
                      value={effectiveStudioOptions.layoutVariant}
                      onChange={(e) => setProControls((p) => ({ ...p, layoutVariant: e.target.value }))}
                      className="w-full min-h-[44px] px-3 bg-slate-50 border-2 border-black rounded-xl text-xs font-bold text-slate-900"
                    >
                      {LAYOUT_VARIANT_OPTIONS.map((o) => (
                        <option key={o.id} value={o.id}>{o.label}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <OptionFieldHeader
                      title="Gaya Kursor Ketik"
                      summary="Bentuk penunjuk aktif yang bergerak mengikuti huruf demi huruf."
                      detail="Amber Block memunculkan kotak blok solid; Thin Bar memberi garis tipis klasik; Underline meletakkan garis bawah; Minimal Pulse berkedip halus."
                    />
                    <select
                      value={effectiveStudioOptions.cursorStyle}
                      onChange={(e) => setProControls((p) => ({ ...p, cursorStyle: e.target.value }))}
                      className="w-full min-h-[44px] px-3 bg-slate-50 border-2 border-black rounded-xl text-xs font-bold text-slate-900"
                    >
                      {CURSOR_STYLE_OPTIONS.map((o) => (
                        <option key={o.id} value={o.id}>{o.label}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <OptionFieldHeader
                      title="Mode Outro Penutup"
                      summary="Animasi terminal eksekusi di bagian akhir lagu."
                      detail="Terminal Error Klasik menjalankan file lalu menampilkan pesan error puitis; Melancholy Trace menambah nuansa lambat; Clean Exit berakhir dengan kode status 0; Silent Fade menghilang tenang."
                    />
                    <select
                      value={effectiveStudioOptions.outroStyle}
                      onChange={(e) => setProControls((p) => ({ ...p, outroStyle: e.target.value }))}
                      className="w-full min-h-[44px] px-3 bg-slate-50 border-2 border-black rounded-xl text-xs font-bold text-slate-900"
                    >
                      {OUTRO_STYLE_OPTIONS.map((o) => (
                        <option key={o.id} value={o.id}>{o.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="p-3 bg-slate-50 border-2 border-black rounded-xl">
                    <OptionFieldHeader
                      title={`Kecepatan Ketik (${Number(effectiveStudioOptions.typingSpeedMultiplier).toFixed(2)}x)`}
                      summary="Mempercepat atau memperlambat ketikan karakter di dalam durasi tiap baris."
                    />
                    <input
                      type="range"
                      min="0.5"
                      max="2.0"
                      step="0.05"
                      value={effectiveStudioOptions.typingSpeedMultiplier}
                      onChange={(e) => setProControls((p) => ({ ...p, typingSpeedMultiplier: Number(e.target.value) }))}
                      className="w-full accent-black cursor-pointer"
                    />
                  </div>

                  <div className="p-3 bg-slate-50 border-2 border-black rounded-xl">
                    <OptionFieldHeader
                      title={`Kehalusan Pegas Kamera (${Math.round(effectiveStudioOptions.cameraSmoothness * 100)}%)`}
                      summary="Nilai rendah membuat kamera sigap mengikuti beat; nilai tinggi memberi luncuran sinematik lambat."
                    />
                    <input
                      type="range"
                      min="0.15"
                      max="0.90"
                      step="0.05"
                      value={effectiveStudioOptions.cameraSmoothness}
                      onChange={(e) => setProControls((p) => ({ ...p, cameraSmoothness: Number(e.target.value) }))}
                      className="w-full accent-black cursor-pointer"
                    />
                  </div>

                  <div className="p-3 bg-slate-50 border-2 border-black rounded-xl">
                    <OptionFieldHeader
                      title={`Skala Ukuran Font (${Number(effectiveStudioOptions.fontScale).toFixed(2)}x)`}
                      summary="Mengatur ukuran huruf kode tanpa mengorbankan ketajaman resolusi 1080p."
                    />
                    <input
                      type="range"
                      min="0.80"
                      max="1.40"
                      step="0.05"
                      value={effectiveStudioOptions.fontScale}
                      onChange={(e) => setProControls((p) => ({ ...p, fontScale: Number(e.target.value) }))}
                      className="w-full accent-black cursor-pointer"
                    />
                  </div>

                  <div className="p-3 bg-slate-50 border-2 border-black rounded-xl">
                    <OptionFieldHeader
                      title={`Beat Zoom & Glow Kursor (${Math.round(effectiveStudioOptions.beatZoomStrength * 100)}% / ${Math.round(effectiveStudioOptions.cursorGlowIntensity * 100)}%)`}
                      summary="Mengatur denyut zoom kecil saat bass masuk serta seberapa terang cahaya lokal di sekitar kursor."
                    />
                    <div className="space-y-1.5">
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        aria-label="Intensitas Beat Zoom"
                        value={effectiveStudioOptions.beatZoomStrength}
                        onChange={(e) => setProControls((p) => ({ ...p, beatZoomStrength: Number(e.target.value) }))}
                        className="w-full accent-black cursor-pointer"
                      />
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        aria-label="Intensitas Glow Kursor"
                        value={effectiveStudioOptions.cursorGlowIntensity}
                        onChange={(e) => setProControls((p) => ({ ...p, cursorGlowIntensity: Number(e.target.value) }))}
                        className="w-full accent-black cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                {/* Element Toggles */}
                <div>
                  <OptionFieldHeader
                    title="Elemen Visual Layar"
                    summary="Nyalakan atau matikan komponen detail di atas panggung IDE."
                  />
                  <div className="flex flex-wrap gap-2">
                    {[
                      { key: 'showLineNumbers', label: 'Nomor Baris', val: effectiveStudioOptions.showLineNumbers },
                      { key: 'showMinimap', label: 'Minimap Kanan', val: effectiveStudioOptions.showMinimap },
                      { key: 'showTerminalOutro', label: 'Panel Terminal Outro', val: effectiveStudioOptions.showTerminalOutro },
                      { key: 'filmGrain', label: 'Film Grain Halus', val: effectiveStudioOptions.filmGrain },
                      { key: 'autoCutAngles', label: 'Auto-Dynamic Camera Cuts', val: effectiveStudioOptions.autoCutAngles }
                    ].map((tgl) => (
                      <button
                        key={tgl.key}
                        type="button"
                        onClick={() => setProControls((p) => ({ ...p, [tgl.key]: !tgl.val }))}
                        className={`min-h-[44px] px-3 py-2 rounded-xl border-2 border-black text-xs font-black transition-all ${
                          tgl.val
                            ? 'bg-[#050507] text-[#ff7a18]'
                            : 'bg-slate-100 text-slate-800'
                        }`}
                      >
                        {tgl.val ? 'ON • ' : 'OFF • '}
                        {tgl.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Terminal Outro Customization */}
                <div className="p-3 bg-slate-50 border-2 border-black rounded-xl space-y-2.5">
                  <OptionFieldHeader
                    title="Kustomisasi Terminal Outro (Opsional)"
                    summary="Ubah nama file virtual serta pesan error atau komentar terakhir pada terminal penutup."
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={proControls.customFileName}
                      onChange={(e) => setProControls((p) => ({ ...p, customFileName: e.target.value }))}
                      placeholder="Nama file (mis. senja.js)"
                      className="min-h-[44px] px-3 bg-white border-2 border-black rounded-lg text-xs font-mono font-bold text-slate-900"
                    />
                    <input
                      type="text"
                      value={proControls.customErrorMessage}
                      onChange={(e) => setProControls((p) => ({ ...p, customErrorMessage: e.target.value }))}
                      placeholder="Pesan output/error custom"
                      className="min-h-[44px] px-3 bg-white border-2 border-black rounded-lg text-xs font-mono font-bold text-slate-900"
                    />
                    <input
                      type="text"
                      value={proControls.customFinalComment}
                      onChange={(e) => setProControls((p) => ({ ...p, customFinalComment: e.target.value }))}
                      placeholder="Komentar akhir (mis. // selalu)"
                      className="min-h-[44px] px-3 bg-white border-2 border-black rounded-lg text-xs font-mono font-bold text-slate-900"
                    />
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Live Stage Preview + Transport + 1080p Exporter */}
        <div className="lg:col-span-5 space-y-5 min-w-0 lg:sticky lg:top-4">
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
                  <p className="text-sm font-black">Lepas audio untuk audit vokal & sinkron Film Kode</p>
                </div>
              )}
            </div>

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
                Pintasan: Spasi (Play/Pause), Panah Kiri/Kanan (+/- 5d), R (Reset), F (Fullscreen)
              </p>
            </div>

            <div className="pt-1 space-y-2">
              {!isExporting ? (
                <button
                  type="button"
                  disabled={isAudioRejected}
                  onClick={handleGenerateVideo1080p}
                  className={`w-full min-h-[48px] px-4 py-3 border-2 border-black rounded-xl text-sm font-black flex items-center justify-center gap-2 transition-all ${
                    isAudioRejected
                      ? 'bg-red-100 text-red-900 cursor-not-allowed opacity-85'
                      : 'bg-[#050507] hover:bg-slate-900 text-[#ff7a18] shadow-[4px_4px_0px_#ff7a18] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none'
                  }`}
                >
                  <Film className="w-5 h-5" />
                  <span>
                    {isAudioRejected
                      ? 'Perbaiki Kecocokan Audio & Lirik Dulu'
                      : `Generate Video HD 1080p (${aspectSpec.width}x${aspectSpec.height})`}
                  </span>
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

      {/* Modals */}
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
