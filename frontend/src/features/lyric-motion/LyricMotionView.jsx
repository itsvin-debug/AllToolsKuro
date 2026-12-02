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
  AudioWaveform,
  RefreshCw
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
import { verifySoundMatchesLyrics, extractAudioMetadata } from './audioLyricVerifier.js';
import { autoDetectLyricsFromAudio, formatTranscribedLinesToLrc } from './audioAutoTranscribe.js';
import { searchSyncedLyricsLrcLib, searchMultipleLrcLibCandidates } from './lrclibLookup.js';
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

const SOUND_ENGINE_OPTIONS = [
  {
    id: 'auto-hybrid',
    label: 'Auto-Hybrid (Cloud Multi-Key -> Lokal Anti-[MUSIC]) - Default',
    desc: 'Lapis 1 Cache SHA-256 (0ms) -> Lapis 2 Groq Whisper Large V3 Turbo / Gemini -> Lapis 3 Lokal Anti-[MUSIC].',
    engineMode: 'auto-hybrid',
    modelQuality: 'accurate'
  },
  {
    id: 'local-accurate',
    label: 'Lokal Whisper Base (~75MB • Seimbang)',
    desc: 'Encoder fp32 + Mid-Side Center-Vocal + window 10 detik independen tanpa batas API key.',
    engineMode: 'unlimited-local',
    modelQuality: 'accurate'
  },
  {
    id: 'local-small',
    label: 'Whisper Small (~150MB • Paling Kuat Lokal)',
    desc: 'Akurasi vokal tertinggi secara offline untuk lagu berinstrumen padat (di-cache 1x di browser).',
    engineMode: 'unlimited-local',
    modelQuality: 'small'
  },
  {
    id: 'local-fast',
    label: 'Cepat & Ringan (Whisper Tiny ~40MB)',
    desc: 'Unduh 1x lalu tersimpan permanen di browser. Cocok untuk perangkat RAM terbatas.',
    engineMode: 'unlimited-local',
    modelQuality: 'fast'
  }
];

function sliceLrclibLinesAtOffset(candidate, sliceOffsetSec, winSec) {
  if (!candidate || !Array.isArray(candidate.lines) || candidate.lines.length === 0) return [];
  const offset = Math.max(0, Number(sliceOffsetSec) || 0);
  const clipped = candidate.lines
    .filter((l) => l.end > offset && l.start < offset + winSec)
    .map((l) => ({
      start: Number(Math.max(0, l.start - offset).toFixed(3)),
      end: Number(Math.min(winSec, Math.max(0.6, l.end - offset)).toFixed(3)),
      text: l.text,
      source: 'auto-transcribed'
    }))
    .filter((l) => l.end > l.start && l.text);

  if (clipped.length > 0) return clipped;
  const fallback = candidate.lines
    .filter((l) => l.start >= offset)
    .slice(0, 10)
    .map((l, idx) => ({
      start: Number(Math.min(Math.max(0, winSec - 1), idx * 2.2).toFixed(2)),
      end: Number(Math.min(winSec, (idx + 1) * 2.2).toFixed(2)),
      text: l.text,
      source: 'auto-transcribed'
    }));
  if (fallback.length > 0) return fallback;

  return candidate.lines.slice(0, 10).map((l, idx) => ({
    start: Number((idx * 2.2).toFixed(2)),
    end: Number(Math.min(winSec, (idx + 1) * 2.2).toFixed(2)),
    text: l.text,
    source: 'auto-transcribed'
  }));
}

export function LyricMotionView({ onBack, onShowToast }) {
  // Strictly isolated state across all 3 modes (ZERO shared dummy lyrics leaking into Sound-Only!)
  const [inputMode, setInputMode] = useState('lyrics'); // 'lyrics' | 'sound-only' | 'code'
  const [songTitle, setSongTitle] = useState('Heart');
  const [artist, setArtist] = useState('Midnight Studio');
  const [codeLanguage, setCodeLanguage] = useState('javascript');

  // Mode 1 isolated state
  const [manualLyricsText, setManualLyricsText] = useState(SAMPLE_LYRICS_PRESET);

  // Mode 2 isolated state (Sound Saja - Auto-Hybrid SHA-256 Cache -> Cloud Multi-Key -> Local Anti-[MUSIC])
  const [autoLanguageHint, setAutoLanguageHint] = useState('auto');
  const [autoMaxClipSec, setAutoMaxClipSec] = useState(28);
  const [soundEngineChoice, setSoundEngineChoice] = useState('auto-hybrid');
  const [lrclibQueryTitle, setLrclibQueryTitle] = useState('');
  const [lrclibSearching, setLrclibSearching] = useState(false);
  const [lrclibCandidates, setLrclibCandidates] = useState([]);
  const [lrclibCandidateReason, setLrclibCandidateReason] = useState('');
  const [activeLrclibCandidate, setActiveLrclibCandidate] = useState(null);
  const [lrclibSectionOffsetSec, setLrclibSectionOffsetSec] = useState(0);
  const [showTechDiagnostics, setShowTechDiagnostics] = useState(false);
  const [detectedLyricsLines, setDetectedLyricsLines] = useState([]);
  const [detectedLrcText, setDetectedLrcText] = useState('');
  const [transcribeStatus, setTranscribeStatus] = useState('idle'); // 'idle' | 'loading' | 'success' | 'no_vocals' | 'error'
  const [transcribeProgress, setTranscribeProgress] = useState(0);
  const [transcribeStageText, setTranscribeStageText] = useState('');
  const [transcribeMeta, setTranscribeMeta] = useState({
    provider: '',
    detectedLanguage: 'auto',
    suggestedTitle: '',
    lineCount: 0,
    effectiveDurationSec: 0,
    errorCode: '',
    errorMessage: '',
    providerErrors: [],
    diagnostics: null
  });

  // Mode 3 isolated state
  const [codeText, setCodeText] = useState(PROGRAM_CODE_TEMPLATES.schemaJsonHeart.code);

  // Guides & panels visibility
  const [guideOpen, setGuideOpen] = useState(false);
  const [proOpen, setProOpen] = useState(true);

  // Visual theme & ratio baseline
  const [selectedStyle, setSelectedStyle] = useState('oled-vscode-amber');
  const [aspectRatio, setAspectRatio] = useState('9:16');
  const [manualBpm, setManualBpm] = useState(115);

  // Feature 1: Text Direction
  const [directionText, setDirectionText] = useState('');
  const parsedDirection = useMemo(() => parseEditReferenceText(directionText), [directionText]);

  // Feature 2: Video Reference + CV Gatekeeper
  const [videoRefStatus, setVideoRefStatus] = useState({ state: 'idle', progress: 0, result: null, fileName: '' });

  // Feature 4: Pro Controls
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

  // Audio state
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

  // Playback & UI refs
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [tapCursor, setTapCursor] = useState(0);
  const [stageModalOpen, setStageModalOpen] = useState(false);
  const [skillModalOpen, setSkillModalOpen] = useState(false);
  const [copiedSkill, setCopiedSkill] = useState(false);
  const [copiedAiPrompt, setCopiedAiPrompt] = useState(false);
  const [copiedDetectedLrc, setCopiedDetectedLrc] = useState(false);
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
  const transcribeAbortRef = useRef(null);
  const transcribeReqIdRef = useRef(0);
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

  // Exact audio duration locked for Sound-Only mode (never hardcoded 00:30!)
  const soundOnlyWindowSec = useMemo(() => {
    if (!audioBuffer) return 0;
    const remain = Math.max(1.5, audioBuffer.duration - startOffsetSec);
    return Number(Math.min(remain, autoMaxClipSec).toFixed(3));
  }, [audioBuffer, startOffsetSec, autoMaxClipSec]);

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

  // Mode 1 Sound <-> Lyrics Verification Audit
  useEffect(() => {
    if (inputMode !== 'lyrics' || !audioBuffer) {
      if (!audioBuffer) {
        setAudioVerification({
          verified: true,
          status: 'idle',
          scorePct: 100,
          reasons: [],
          badgeTitle: 'Mode Visual Sunyi (Tanpa Audio)',
          details: 'Unggah audio MP3/WAV/M4A untuk verifikasi vokal & sinkronisasi otomatis.',
          vocalSegments: []
        });
      }
      return undefined;
    }

    let cancelled = false;
    const check = async () => {
      const parsedCheck = parseLyricsInput(manualLyricsText, { bpm: effectiveBpm });
      const res = await verifySoundMatchesLyrics({
        arrayBuffer: audioRawBytes,
        fileName: audioFileName,
        audioBuffer,
        songTitle,
        lyricsText: manualLyricsText,
        startOffsetSec,
        durationSec: Math.min(120, Math.max(3, audioBuffer.duration - startOffsetSec)),
        hasManualLrc: parsedCheck.hasTimestamps
      });
      if (!cancelled) {
        setAudioVerification(res);
      }
    };
    check();
    return () => { cancelled = true; };
  }, [inputMode, audioRawBytes, audioFileName, audioBuffer, songTitle, manualLyricsText, startOffsetSec, effectiveBpm]);

  // Run 3-Tier Unlimited transcription safely with AbortController & Request ID guard
  const triggerSoundOnlyTranscription = useCallback(async (
    targetBuffer,
    targetOffset,
    targetMaxSec,
    targetLangHint,
    targetFileName,
    overrideRawBytes = null,
    overrideChoice = null
  ) => {
    const buf = targetBuffer || audioBuffer;
    if (!buf) {
      notify('Unggah file audio lagu dulu untuk mendeteksi lirik otomatis.', 'error');
      return;
    }

    transcribeAbortRef.current?.abort();
    const controller = new AbortController();
    transcribeAbortRef.current = controller;
    const reqId = ++transcribeReqIdRef.current;

    const activeOpt = SOUND_ENGINE_OPTIONS.find((o) => o.id === (overrideChoice || soundEngineChoice)) || SOUND_ENGINE_OPTIONS[0];
    const meta = extractAudioMetadata(overrideRawBytes || audioRawBytes, targetFileName || audioFileName);

    setIsPlaying(false);
    setActiveLrclibCandidate(null);
    setLrclibSectionOffsetSec(0);
    setTranscribeStatus('loading');
    setTranscribeProgress(4);
    setTranscribeStageText('Memisahkan frekuensi vokal & menghitung BPM...');
    setDetectedLyricsLines([]);
    setDetectedLrcText('');

    try {
      const result = await autoDetectLyricsFromAudio({
        audioBuffer: buf,
        startOffsetSec: targetOffset,
        targetWindowSec: targetMaxSec,
        languageHint: targetLangHint,
        engineMode: activeOpt.engineMode,
        modelQuality: activeOpt.modelQuality,
        trackTitle: lrclibQueryTitle.trim() || meta.embeddedTitle || '',
        trackArtist: meta.embeddedArtist || '',
        endpoint: '/api/chat',
        signal: controller.signal,
        onProgress: (pct, msg) => {
          if (transcribeReqIdRef.current !== reqId) return;
          setTranscribeProgress(pct);
          if (msg) setTranscribeStageText(msg);
        }
      });

      if (transcribeReqIdRef.current !== reqId) return;

      if (!result.ok) {
        setTranscribeStatus(result.status === 'no_vocals' ? 'no_vocals' : 'error');
        setDetectedLyricsLines([]);
        setDetectedLrcText('');
        setTranscribeMeta({
          provider: '',
          detectedLanguage: targetLangHint,
          suggestedTitle: '',
          lineCount: 0,
          effectiveDurationSec: result.effectiveDurationSec || 0,
          errorCode: result.code || 'TRANSCRIBE_FAILED',
          errorMessage: result.message || 'Gagal mendeteksi lirik audio.',
          providerErrors: result.providerErrors || [],
          diagnostics: result.diagnostics || null
        });
        notify(result.message || 'Transkripsi lirik gagal.', 'error');
        return;
      }

      setDetectedLyricsLines(result.lines);
      setDetectedLrcText(result.lrcText);
      setTranscribeStatus('success');
      setTranscribeProgress(100);
      setTranscribeMeta({
        provider: result.provider,
        detectedLanguage: result.detectedLanguage,
        suggestedTitle: result.suggestedTitle || targetFileName?.replace(/\.[^/.]+$/, '') || 'Sound Track',
        lineCount: result.lines.length,
        effectiveDurationSec: result.effectiveDurationSec,
        errorCode: '',
        errorMessage: '',
        providerErrors: [],
        diagnostics: result.diagnostics || null
      });
      currentTimeRef.current = 0;
      setCurrentTime(0);
      notify(`Terdeteksi ${result.lines.length} baris lirik via ${result.provider}!`, 'success');
    } catch (err) {
      if (err?.name === 'AbortError' || transcribeReqIdRef.current !== reqId) return;
      setTranscribeStatus('error');
      setDetectedLyricsLines([]);
      setDetectedLrcText('');
      setTranscribeMeta({
        provider: '',
        detectedLanguage: targetLangHint,
        suggestedTitle: '',
        lineCount: 0,
        effectiveDurationSec: soundOnlyWindowSec,
        errorCode: 'NETWORK_ERROR',
        errorMessage: err?.message || 'Gagal menghubungi layanan transkripsi AI.',
        providerErrors: [err?.message || 'Koneksi terputus'],
        diagnostics: null
      });
      notify(err?.message || 'Gagal menghubungi layanan transkripsi AI.', 'error');
    }
  }, [audioBuffer, notify, soundOnlyWindowSec, soundEngineChoice, audioRawBytes, audioFileName, lrclibQueryTitle]);

  const updateLrclibSliceOffset = useCallback((newOffsetSec, candidateOverride = null) => {
    const candidate = candidateOverride || activeLrclibCandidate;
    if (!candidate) return;
    const winSec = audioBuffer ? soundOnlyWindowSec : (candidate.durationSec || 180);
    const maxOffset = candidate.durationSec > winSec
      ? Math.max(0, Math.floor(candidate.durationSec - winSec))
      : 0;
    const safeOffset = Math.max(0, Math.min(maxOffset, Number(newOffsetSec) || 0));
    const clipped = sliceLrclibLinesAtOffset(candidate, safeOffset, winSec);

    setLrclibSectionOffsetSec(safeOffset);
    setDetectedLyricsLines(clipped);
    setDetectedLrcText(formatTranscribedLinesToLrc(clipped));
    setTranscribeStatus('success');
    setTranscribeProgress(100);
    setTranscribeMeta({
      provider: 'lrclib-synced',
      detectedLanguage: autoLanguageHint,
      suggestedTitle: candidate.title || lrclibQueryTitle.trim(),
      lineCount: clipped.length,
      effectiveDurationSec: winSec,
      errorCode: '',
      errorMessage: '',
      providerErrors: [],
      diagnostics: {
        modelId: 'lrclib-api',
        passUsed: safeOffset > 0 ? `synced-lrc-offset-${Math.round(safeOffset)}s` : 'synced-lrc-lookup',
        rawPeak: 1,
        rawRms: 0.25,
        rawTextSample: clipped.slice(0, 2).map((l) => l.text).join(' / '),
        chunkCount: clipped.length,
        cloudStatus: `LRCLIB Resmi (Mulai ${formatSecToMMSS(safeOffset)})`
      }
    });
  }, [activeLrclibCandidate, audioBuffer, soundOnlyWindowSec, autoLanguageHint, lrclibQueryTitle]);

  const applyLrclibCandidate = useCallback((candidate) => {
    if (!candidate || !Array.isArray(candidate.lines) || candidate.lines.length === 0) return;
    const initialOffset = audioBuffer ? Math.max(0, Number(startOffsetSec) || 0) : 0;
    setActiveLrclibCandidate(candidate);
    updateLrclibSliceOffset(initialOffset, candidate);
    setLrclibCandidates([]);
    setLrclibCandidateReason('');
    currentTimeRef.current = 0;
    setCurrentTime(0);
    notify(`Lirik resmi "${candidate.title}" diterapkan!`, 'success');
  }, [audioBuffer, startOffsetSec, updateLrclibSliceOffset, notify]);

  const handleManualLrclibLookup = async () => {
    const query = lrclibQueryTitle.trim();
    if (!query) {
      notify('Ketik judul lagu (dan artis opsional) untuk mencari lirik di LRCLIB.', 'error');
      return;
    }
    setLrclibSearching(true);
    setLrclibCandidates([]);
    setLrclibCandidateReason('');
    try {
      const res = await searchMultipleLrcLibCandidates({
        title: query,
        audioDurationSec: audioBuffer ? audioBuffer.duration : 0,
        maxResults: 5
      });
      if (!res.found || res.candidates.length === 0) {
        setLrclibCandidateReason(res.reason || 'Lirik tersinkron tidak ditemukan di LRCLIB.');
        notify(res.reason || 'Lirik tersinkron tidak ditemukan di LRCLIB.', 'error');
        return;
      }
      setLrclibCandidates(res.candidates);
      notify(`Ditemukan ${res.candidates.length} kandidat lirik resmi LRCLIB. Pilih salah satu lagu!`, 'success');
    } finally {
      setLrclibSearching(false);
    }
  };

  // Auto-run transcription when entering 'sound-only' with an untranscribed loaded audio file
  useEffect(() => {
    if (inputMode === 'sound-only' && audioBuffer && transcribeStatus === 'idle') {
      triggerSoundOnlyTranscription(audioBuffer, startOffsetSec, autoMaxClipSec, autoLanguageHint, audioFileName);
    }
  }, [inputMode, audioBuffer, transcribeStatus, startOffsetSec, autoMaxClipSec, autoLanguageHint, audioFileName, triggerSoundOnlyTranscription]);

  // Effective studio options including honest empty overlay status for Mode 2 Sound-Only
  const effectiveStudioOptions = useMemo(() => {
    const dna = videoRefStatus.result?.passed ? videoRefStatus.result : null;
    let emptyTitle = '// Unggah lirik atau audio untuk memulai...';
    let emptySubtitle = 'Teks lirik Anda akan diketik sinematik mengikuti irama';

    if (inputMode === 'sound-only') {
      if (!audioBuffer) {
        emptyTitle = '// Unggah sound untuk mendeteksi lirik otomatis...';
        emptySubtitle = 'Mode Sound Saja: bebas lirik dummy, 100% mengikuti audio asli';
      } else if (transcribeStatus === 'loading') {
        emptyTitle = `// ${transcribeStageText || 'Sedang mendengarkan & mendeteksi lirik...'}`;
        emptySubtitle = `Proses ${transcribeProgress}% • Durasi segmen ${formatSecToMMSS(soundOnlyWindowSec)}`;
      } else if (transcribeStatus === 'no_vocals') {
        emptyTitle = '// Tidak ada vokal bernyanyi yang terdeteksi';
        emptySubtitle = transcribeMeta.errorMessage || 'Geser Start Offset atau gunakan Mode 1';
      } else if (transcribeStatus === 'error') {
        emptyTitle = `// Transkripsi Gagal (${transcribeMeta.errorCode || 'ERROR'})`;
        emptySubtitle = transcribeMeta.errorMessage || 'Periksa koneksi / API Key transkripsi';
      }
    }

    return {
      ...DEFAULT_DIRECTION_CONFIG,
      ...(dna?.dna ? {
        typingSpeedMultiplier: dna.dna.typingTempoScale,
        transitionStyle: dna.dna.recommendedTransition,
        cameraSmoothness: dna.dna.cameraEnergy === 'dinamis' ? 0.36 : 0.62
      } : {}),
      ...(dna?.palette ? { videoDnaPalette: dna.palette } : {}),
      ...(parsedDirection.hasCustomDirection ? parsedDirection : {}),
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
      autoCutAngles: proControls.autoCutAngles,
      emptyTitle,
      emptySubtitle
    };
  }, [
    videoRefStatus,
    parsedDirection,
    proControls,
    inputMode,
    audioBuffer,
    transcribeStatus,
    transcribeStageText,
    transcribeProgress,
    transcribeMeta,
    soundOnlyWindowSec
  ]);

  // Mode 1 parsed cues (ONLY touched in Mode 1)
  const parsedManualLyrics = useMemo(() => {
    const remainingAudio = audioBuffer ? Math.max(5, audioBuffer.duration - startOffsetSec) : 0;
    return parseLyricsInput(manualLyricsText, {
      bpm: effectiveBpm,
      targetDurationSec: remainingAudio > 0 ? Math.min(remainingAudio, 95) : 0
    });
  }, [manualLyricsText, effectiveBpm, audioBuffer, startOffsetSec]);

  // Mode 2 parsed cues (ONLY reads `detectedLrcText` / `detectedLyricsLines`, NEVER reads `manualLyricsText`!)
  const parsedSoundOnlyCues = useMemo(() => {
    if (transcribeStatus !== 'success' && detectedLyricsLines.length === 0) {
      return [];
    }
    const edited = parseLyricsInput(detectedLrcText, {
      bpm: effectiveBpm,
      targetDurationSec: soundOnlyWindowSec || 10
    });
    if (edited.cues.length > 0 && edited.hasTimestamps) {
      return edited.cues.map((c) => ({ ...c, source: 'auto-transcribed' }));
    }
    return detectedLyricsLines.map((l, idx) => ({
      id: `auto_cue_${idx + 1}`,
      index: idx,
      start: l.start,
      end: l.end,
      text: l.text,
      source: 'auto-transcribed'
    }));
  }, [transcribeStatus, detectedLyricsLines, detectedLrcText, effectiveBpm, soundOnlyWindowSec]);

  // Strict isolated program builder per active mode
  const compiledProgram = useMemo(() => {
    if (inputMode === 'sound-only') {
      const titleForSound = transcribeMeta.suggestedTitle ||
        (audioFileName ? audioFileName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim() : '') ||
        'Sound Track';

      return compileLyricsToCodeProgram({
        cues: parsedSoundOnlyCues,
        totalDurationSec: soundOnlyWindowSec || transcribeMeta.effectiveDurationSec || 10,
        songTitle: titleForSound,
        artist: transcribeMeta.provider ? `AI (${transcribeMeta.provider})` : 'Vocal Track',
        language: codeLanguage,
        theme: selectedStyle,
        vocalSegments: null,
        hasManualTimestamps: true,
        lockExactCueTimestamps: true,
        customFileName: proControls.customFileName,
        customErrorMessage: proControls.customErrorMessage,
        customFinalComment: proControls.customFinalComment,
        outroStyle: effectiveStudioOptions.outroStyle,
        syntaxPatternMode: proControls.syntaxPatternMode
      });
    }

    return compileLyricsToCodeProgram({
      cues: parsedManualLyrics.cues,
      totalDurationSec: parsedManualLyrics.totalDurationSec,
      songTitle: songTitle.trim() || 'Heart',
      artist: artist.trim() || 'Midnight Studio',
      language: codeLanguage,
      theme: selectedStyle,
      vocalSegments: audioVerification.verified ? audioVerification.vocalSegments : null,
      hasManualTimestamps: parsedManualLyrics.hasTimestamps,
      customFileName: proControls.customFileName,
      customErrorMessage: proControls.customErrorMessage,
      customFinalComment: proControls.customFinalComment,
      outroStyle: effectiveStudioOptions.outroStyle,
      syntaxPatternMode: proControls.syntaxPatternMode
    });
  }, [
    inputMode,
    parsedSoundOnlyCues,
    soundOnlyWindowSec,
    transcribeMeta,
    audioFileName,
    parsedManualLyrics,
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
        kind: inputMode,
        program: compiledProgram,
        totalDurationSec: compiledProgram.totalDurationSec,
        renderFn: null,
        error: null
      };
    }
    const fallbackDur = audioBuffer
      ? Math.max(5, Math.min(95, audioBuffer.duration - startOffsetSec))
      : compiledProgram.totalDurationSec || 14;
    return compileChoreographyCode(codeText, {
      theme: selectedStyle,
      durationSec: fallbackDur
    });
  }, [inputMode, codeText, compiledProgram, audioBuffer, startOffsetSec, selectedStyle]);

  const activeProgram = inputMode === 'code' && compiledDirectCode.kind === 'json'
    ? compiledDirectCode.program
    : compiledProgram;

  const customRenderFn = inputMode === 'code' && compiledDirectCode.kind === 'js'
    ? compiledDirectCode.renderFn
    : null;

  const totalDurationSec = useMemo(() => {
    if (inputMode === 'sound-only') {
      return Math.max(2, soundOnlyWindowSec || activeProgram?.totalDurationSec || 10);
    }
    if (inputMode === 'code') {
      if (compiledDirectCode.kind === 'js' && audioBuffer) {
        return Math.max(5, Math.min(95, audioBuffer.duration - startOffsetSec));
      }
      return Math.max(3, compiledDirectCode.totalDurationSec || 14);
    }
    return Math.max(3, activeProgram?.totalDurationSec || 14);
  }, [inputMode, soundOnlyWindowSec, compiledDirectCode, activeProgram, audioBuffer, startOffsetSec]);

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

  const displayLines = useMemo(() => getDisplayLineIndexes(manualLyricsText), [manualLyricsText]);
  const aspectSpec = ASPECT_RATIO_PRESETS[aspectRatio] || ASPECT_RATIO_PRESETS['9:16'];

  const previewDims = useMemo(() => {
    if (aspectRatio === '16:9') return { width: 960, height: 540 };
    if (aspectRatio === '1:1') return { width: 640, height: 640 };
    return { width: 540, height: 960 };
  }, [aspectRatio]);

  // Identify currently sung line inside detectedLrcText while playing Sound-Only
  const activeSoundOnlyLineText = useMemo(() => {
    if (inputMode !== 'sound-only' || parsedSoundOnlyCues.length === 0) return '';
    for (let i = 0; i < parsedSoundOnlyCues.length; i += 1) {
      const c = parsedSoundOnlyCues[i];
      if (currentTime >= c.start && currentTime <= c.end + 0.15) {
        return `[${formatSecToMMSS(c.start)}] ${c.text}`;
      }
    }
    return '';
  }, [inputMode, parsedSoundOnlyCues, currentTime]);

  useEffect(() => {
    setRuntimeConsoleError('');
  }, [codeText, inputMode]);

  const stopLiveAudioNode = useCallback(() => {
    try {
      audioPlaySrcRef.current?.stop();
    } catch {
      // Ignore already stopped buffer source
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
      transcribeAbortRef.current?.abort();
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
    transcribeAbortRef.current?.abort();
    setIsDecodingAudio(true);
    try {
      const rawBuf = await file.arrayBuffer();
      const decoded = await decodeAudioFile(file);
      setAudioRawBytes(rawBuf);
      setAudioBuffer(decoded);
      setAudioFileName(file.name);
      setDetectedLyricsLines([]);
      setDetectedLrcText('');
      setTranscribeStatus('idle');
      setIsPlaying(false);
      currentTimeRef.current = 0;
      setCurrentTime(0);

      if (inputMode === 'sound-only') {
        notify(`Audio "${file.name}" (${formatSecToMMSS(decoded.duration)}) dimuat. Memulai deteksi lirik otomatis...`, 'info');
        const offset = parseTimestampToSec(startOffsetInput, Math.max(0, decoded.duration - 1));
        triggerSoundOnlyTranscription(decoded, offset, autoMaxClipSec, autoLanguageHint, file.name, rawBuf);
      } else {
        notify(`Audio "${file.name}" dimuat (${formatSecToMMSS(decoded.duration)}).`, 'success');
      }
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
      setManualLyricsText(String(reader.result || ''));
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
    const updated = tapSyncSetLineTimestamp(manualLyricsText, targetLine.rawIndex, currentTimeRef.current);
    setManualLyricsText(updated);
    const nextCursor = targetIdx + 1 < displayLines.length ? targetIdx + 1 : 0;
    setTapCursor(nextCursor);
    notify(`Baris ${targetIdx + 1} di-sync ke ${formatSecToMMSS(currentTimeRef.current)}.`, 'success');
  };

  const handleConvertToCodeMode = () => {
    setCodeText(programToSchemaJsonCode(compiledProgram));
    setInputMode('code');
    notify('Program Kode & Terminal Outro dibuka di Mode Kode Langsung!', 'success');
  };

  const handleCopyDetectedLrc = async () => {
    const res = await copyTextToClipboard(detectedLrcText);
    if (res?.success) {
      setCopiedDetectedLrc(true);
      setTimeout(() => setCopiedDetectedLrc(false), 2000);
      notify('Lirik .LRC hasil deteksi disalin!', 'success');
    } else {
      notify(res?.message || 'Gagal menyalin.', 'error');
    }
  };

  const handleCopyAiPrompt = async () => {
    const prompt = buildAiPromptWithSkill({
      songTitle: songTitle.trim() || 'Heart',
      artist: artist.trim() || 'Midnight Studio',
      language: codeLanguage,
      lyricsText: inputMode === 'sound-only' ? detectedLrcText : manualLyricsText,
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

  const isAudioRejected = Boolean(inputMode === 'lyrics' && audioBuffer && audioVerification.status === 'rejected');
  const isSoundOnlyNotReady = Boolean(inputMode === 'sound-only' && (!audioBuffer || parsedSoundOnlyCues.length === 0));

  const handleGenerateVideo1080p = async () => {
    if (isSoundOnlyNotReady) {
      notify('Unggah sound yang memiliki vokal hingga lirik terdeteksi sebelum render 1080p.', 'error');
      return;
    }
    if (isAudioRejected) {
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

  const detectedLineNumbers = useMemo(() => {
    const count = Math.max(5, String(detectedLrcText || '').split('\n').length);
    return Array.from({ length: count }, (_, idx) => idx + 1);
  }, [detectedLrcText]);

  const seekStep = (deltaSec) => {
    const next = clampTime(currentTimeRef.current + deltaSec, totalDurationSec);
    currentTimeRef.current = next;
    setCurrentTime(next);
    if (isPlaying) startLiveAudioFrom(next);
  };

  const renderTechDiagnosticsPanel = (isError = false) => {
    if (!transcribeMeta.diagnostics) return null;
    const d = transcribeMeta.diagnostics;
    return (
      <div className={`pt-1 border-t ${isError ? 'border-red-200' : 'border-slate-200'}`}>
        <button
          type="button"
          onClick={() => setShowTechDiagnostics((v) => !v)}
          className={`min-h-[36px] inline-flex items-center gap-1 text-[11px] font-black underline ${
            isError ? 'text-red-900' : 'text-slate-700 hover:text-black'
          }`}
        >
          {showTechDiagnostics ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span>Info Teknis Deteksi</span>
        </button>
        {showTechDiagnostics && (
          <div
            className={`mt-1.5 p-2 rounded-lg font-mono text-[11px] text-slate-800 space-y-0.5 break-words border ${
              isError ? 'bg-white border-red-300' : 'bg-slate-50 border-slate-300'
            }`}
          >
            <div>Model: {d.modelId} | Pass: {d.passUsed}</div>
            {d.cloudStatus && <div>Jalur: {d.cloudStatus}</div>}
            <div>
              Level Audio (Peak/RMS): {Number(d.rawPeak || 0).toFixed(3)} / {Number(d.rawRms || 0).toFixed(4)} | Jumlah Baris: {transcribeMeta.lineCount || 0}
            </div>
            <div>Cuplikan Raw Output: {d.rawTextSample || '(kosong)'}</div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 pt-3 pb-36 space-y-5">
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
                Buat Film Kode Sinematik 1080p dari Lirik + Sound, Auto-Deteksi Lirik langsung dari Sound (Multi-Bahasa),
                atau Live Code JSON/JS.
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

        {/* Collapsible Guide */}
        <div className="border-t-2 border-slate-200 pt-2.5">
          <button
            type="button"
            onClick={() => setGuideOpen((o) => !o)}
            className="w-full min-h-[44px] px-3 py-2 bg-slate-50 hover:bg-slate-100 border-2 border-black rounded-xl text-xs font-black text-slate-900 flex items-center justify-between gap-2"
          >
            <span className="inline-flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-[#ff7a18]" />
              Panduan Lengkap Fitur & Cara Kerja (3 Jalur Input)
            </span>
            {guideOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {guideOpen && (
            <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border-2 border-black">
                <div className="font-black text-slate-900">Mode 1: Lirik + Sound</div>
                <p className="text-slate-700 mt-1 leading-relaxed">
                  Tulis lirik atau impor .LRC, lalu unggah audio opsional. Sistem memverifikasi kecocokan metadata & pita vokal 300-3400Hz.
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border-2 border-black">
                <div className="font-black text-slate-900">Mode 2: Sound Saja (Auto AI)</div>
                <p className="text-slate-700 mt-1 leading-relaxed">
                  Cukup unggah lagu! Dual-engine Groq Whisper + Gemini Audio mendengarkan vokal multi-bahasa & mengunci ketikan ke timestamp asli.
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border-2 border-black">
                <div className="font-black text-slate-900">Arahan Teks & Video Ref</div>
                <p className="text-slate-700 mt-1 leading-relaxed">
                  Atur gerak kamera lewat instruksi bahasa alami, ekstrak DNA palet dari video referensi, dan sesuaikan Kontrol Pro.
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border-2 border-black">
                <div className="font-black text-slate-900">Preview & Export HD 1080p</div>
                <p className="text-slate-700 mt-1 leading-relaxed">
                  Seluruh teks dibungkus aman tanpa terpotong di portrait 9:16, siap ditonton Full Screen dan diunduh di 60 FPS (14 Mbps).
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
          {/* Card 1: 3-Mode Source Switcher */}
          <section className="bg-white border-2 border-black rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_#000] space-y-4">
            <OptionFieldHeader
              title="1. Sumber Input (Pilih 1 dari 3 Jalur)"
              summary="Mode 1 untuk tulis/impor lirik, Mode 2 untuk Auto-Deteksi Lirik langsung dari sound, dan Mode 3 untuk edit JSON/Custom JS."
              detail="Pada Mode 2 (Sound Saja), pratinjau stage diisolasi ketat: hanya menampilkan lirik asli hasil deteksi vokal dari file sound Anda (nol lirik dummy)."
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
                onClick={() => setInputMode('sound-only')}
                className={`min-h-[44px] px-3 py-2 rounded-xl border-2 border-black text-xs font-black flex items-center justify-center gap-1.5 transition-all ${
                  inputMode === 'sound-only'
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

            {inputMode === 'sound-only' ? (
              <div className="space-y-3.5 p-3.5 bg-slate-50 border-2 border-black rounded-xl">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {(() => {
                    const prov = transcribeMeta.provider;
                    let badgeText = soundEngineChoice === 'auto-hybrid'
                      ? 'AUTO-HYBRID (CACHE -> CLOUD MULTI-KEY -> LOKAL)'
                      : 'AI LOKAL UNLIMITED • TANPA API KEY';
                    let badgeClass = 'bg-emerald-400 text-black';
                    if (transcribeStatus === 'success') {
                      if (prov === 'groq-whisper') {
                        badgeText = 'CLOUD TURBO AKTIF (GROQ)';
                        badgeClass = 'bg-amber-300 text-black';
                      } else if (prov === 'gemini-audio') {
                        badgeText = 'CLOUD AI AKTIF (GEMINI)';
                        badgeClass = 'bg-sky-300 text-black';
                      } else if (prov === 'cache-local' || transcribeMeta.diagnostics?.cloudStatus?.includes('Cache')) {
                        badgeText = 'CACHE INSTAN (0ms • 0 KUOTA)';
                        badgeClass = 'bg-emerald-300 text-black';
                      } else if (prov === 'lrclib-synced') {
                        badgeText = 'LRCLIB RESMI TERSINKRON';
                        badgeClass = 'bg-sky-200 text-black';
                      } else if (prov) {
                        badgeText = `AI LOKAL UNLIMITED (${prov})`;
                        badgeClass = 'bg-emerald-400 text-black';
                      }
                    }
                    return (
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 border border-black rounded-md text-[11px] font-black uppercase ${badgeClass}`}>
                        <Sparkles className="w-3.5 h-3.5 shrink-0" />
                        <span>{badgeText}</span>
                      </span>
                    );
                  })()}
                  <span className="text-[11px] font-bold text-slate-800">
                    {audioFileName ? `${audioFileName} (${formatSecToMMSS(soundOnlyWindowSec)})` : 'Belum ada file sound'}
                  </span>
                </div>

                <div>
                  <label className="block text-[11px] font-black uppercase text-slate-800 mb-1.5">
                    Mesin Deteksi Lirik Otomatis (Gratis & Tanpa Batas Harian)
                  </label>
                  <div className="grid grid-cols-1 gap-2">
                    {SOUND_ENGINE_OPTIONS.map((opt) => {
                      const active = soundEngineChoice === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSoundEngineChoice(opt.id)}
                          className={`min-h-[44px] p-2.5 rounded-xl border-2 border-black text-left transition-all ${
                            active
                              ? 'bg-[#050507] text-white shadow-[3px_3px_0px_#34d399]'
                              : 'bg-white hover:bg-slate-100 text-slate-900'
                          }`}
                        >
                          <div className="text-xs font-black">{opt.label}</div>
                          <div className={`text-[11px] font-medium mt-0.5 ${active ? 'text-slate-300' : 'text-slate-700'}`}>
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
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
                      <option value="auto">Auto-Deteksi (99+ Bahasa)</option>
                      <option value="id">Bahasa Indonesia</option>
                      <option value="en">English</option>
                      <option value="ja">Japanese</option>
                      <option value="ko">Korean</option>
                      <option value="es">Spanish</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-black uppercase text-slate-800 mb-1">
                      Bahasa Kode Output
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
                      Batas Klip Maksimal
                    </label>
                    <select
                      value={autoMaxClipSec}
                      onChange={(e) => setAutoMaxClipSec(Number(e.target.value))}
                      className="w-full min-h-[44px] px-3 bg-white border-2 border-black rounded-xl text-xs font-bold text-slate-900"
                    >
                      <option value={28}>28 Detik (Cepat)</option>
                      <option value={56}>56 Detik</option>
                      <option value={84}>84 Detik</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isDecodingAudio}
                    onClick={() => audioInputRef.current?.click()}
                    className="min-h-[44px] flex-1 px-3.5 py-2 bg-white hover:bg-slate-100 border-2 border-black rounded-xl text-xs font-black text-slate-900 inline-flex items-center justify-center gap-2"
                  >
                    <Upload className="w-4 h-4 shrink-0" />
                    <span>{audioFileName ? 'Ganti Sound (.MP3/.WAV/.M4A)' : 'Unggah / Drop Sound Lagu'}</span>
                  </button>

                  {audioBuffer && (
                    <button
                      type="button"
                      disabled={transcribeStatus === 'loading'}
                      onClick={() => triggerSoundOnlyTranscription(audioBuffer, startOffsetSec, autoMaxClipSec, autoLanguageHint, audioFileName)}
                      className="min-h-[44px] px-4 py-2 bg-[#050507] hover:bg-slate-900 text-emerald-400 border-2 border-black rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 shadow-[2px_2px_0px_#000]"
                    >
                      <RefreshCw className={`w-4 h-4 ${transcribeStatus === 'loading' ? 'animate-spin' : ''}`} />
                      <span>Deteksi Ulang Lirik</span>
                    </button>
                  )}
                </div>

                {/* Optional Instant Free LRCLIB Synced Lyrics Lookup */}
                <div className="space-y-2">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={lrclibQueryTitle}
                      onChange={(e) => setLrclibQueryTitle(e.target.value)}
                      placeholder="Opsional: Ketik Judul Lagu untuk tarik Lirik Resmi LRCLIB (Gratis)..."
                      className="flex-1 min-h-[44px] px-3 bg-white border-2 border-black rounded-xl text-xs font-medium text-slate-900"
                    />
                    <button
                      type="button"
                      disabled={lrclibSearching}
                      onClick={handleManualLrclibLookup}
                      className="min-h-[44px] px-3.5 py-2 bg-[#E0F2FE] hover:bg-[#BAE6FD] border-2 border-black rounded-xl text-xs font-black text-slate-900 shrink-0"
                    >
                      {lrclibSearching ? 'Mencari...' : 'Cari Lirik Resmi (LRCLIB)'}
                    </button>
                  </div>

                  {lrclibCandidateReason && (
                    <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-400 rounded-lg px-2.5 py-1.5">
                      {lrclibCandidateReason}
                    </p>
                  )}

                  {lrclibCandidates.length > 0 && (
                    <div className="p-2.5 bg-slate-50 border-2 border-black rounded-xl space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-black uppercase text-slate-800">
                          Pilih Lagu Resmi LRCLIB ({lrclibCandidates.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => setLrclibCandidates([])}
                          className="text-[11px] font-bold text-slate-600 hover:text-black underline"
                        >
                          Tutup
                        </button>
                      </div>
                      <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                        {lrclibCandidates.map((cand) => (
                          <div
                            key={cand.id}
                            className="p-2 bg-white border border-black rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-black text-slate-900 truncate">
                                {cand.title} - {cand.artist}
                              </div>
                              <div className="text-[11px] font-medium text-slate-600 flex flex-wrap items-center gap-1.5">
                                <span>{cand.durationSec > 0 ? formatSecToMMSS(cand.durationSec) : 'Full'}</span>
                                <span>• {cand.lines.length} baris</span>
                                {cand.isClipDurationMismatch && (
                                  <span className="px-1.5 py-0.5 bg-amber-100 text-amber-900 rounded font-bold text-[10px]">
                                    Full-track (otomatis dipotong sesuai Start Offset)
                                  </span>
                                )}
                              </div>
                              {cand.lines[0]?.text && (
                                <div className="text-[11px] italic text-slate-500 truncate mt-0.5">
                                  &ldquo;{cand.lines[0].text}&rdquo;
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => applyLrclibCandidate(cand)}
                              className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 bg-emerald-400 hover:bg-emerald-300 border-2 border-black rounded-lg text-xs font-black text-slate-950 shrink-0"
                            >
                              Pakai Lirik Ini
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Real-Time Detected Lyrics Card */}
                <div className="p-3 bg-white border-2 border-black rounded-xl space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-black text-slate-900">
                      Hasil Deteksi Lirik dari Sound (Real-Time)
                    </span>
                    {transcribeStatus === 'success' && (
                      <span className="px-2.5 py-1 bg-emerald-100 text-emerald-950 border border-emerald-500 rounded-md text-[11px] font-black">
                        TERDETEKSI ({transcribeMeta.lineCount} Baris • Engine: {transcribeMeta.provider || 'local-whisper'} • Durasi: {formatSecToMMSS(soundOnlyWindowSec)})
                      </span>
                    )}
                  </div>

                  {transcribeStatus === 'idle' && (
                    <p className="text-xs font-medium text-slate-700 py-2">
                      Unggah atau jatuhkan file audio ke Stage Preview untuk menjalankan deteksi lirik & penguncian ketikan otomatis.
                    </p>
                  )}

                  {transcribeStatus === 'loading' && (
                    <div className="space-y-2 py-1">
                      <div className="flex justify-between text-xs font-bold text-slate-900">
                        <span>{transcribeStageText || 'Mendengarkan vokal & menyusun timestamp...'}</span>
                        <span>{transcribeProgress}%</span>
                      </div>
                      <div className="w-full h-2.5 bg-slate-200 border border-black rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 transition-all duration-200"
                          style={{ width: `${transcribeProgress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {(transcribeStatus === 'error' || transcribeStatus === 'no_vocals') && (
                    <div className="p-3 bg-red-50 border-2 border-black rounded-xl text-xs text-red-950 space-y-2">
                      <div className="font-black flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" />
                        <span>{transcribeMeta.errorCode || 'DETEKSI GAGAL'} - Lirik Dummy Diblokir</span>
                      </div>
                      <p className="font-medium leading-relaxed break-words">
                        {transcribeMeta.errorMessage}
                      </p>
                      {transcribeMeta.providerErrors?.length > 0 && (
                        <div className="text-[11px] font-mono bg-white/80 p-2 rounded border border-red-300 break-all">
                          {transcribeMeta.providerErrors.join(' | ')}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => triggerSoundOnlyTranscription(audioBuffer, startOffsetSec, autoMaxClipSec, autoLanguageHint, audioFileName)}
                          className="min-h-[44px] px-3 py-1.5 bg-black text-white rounded-lg font-black text-xs"
                        >
                          Coba Deteksi Ulang
                        </button>
                        <button
                          type="button"
                          onClick={() => setInputMode('lyrics')}
                          className="min-h-[44px] px-3 py-1.5 bg-white border-2 border-black rounded-lg font-black text-xs text-slate-900"
                        >
                          Tulis Lirik Manual di Mode 1
                        </button>
                      </div>
                      {renderTechDiagnosticsPanel(true)}
                    </div>
                  )}

                  {transcribeStatus === 'success' && (
                    <div className="space-y-2.5">
                      {activeSoundOnlyLineText && (
                        <div className="px-2.5 py-1.5 bg-[#050507] text-[#ff7a18] rounded-lg font-mono text-xs font-bold truncate">
                          Vokal Aktif: {activeSoundOnlyLineText}
                        </div>
                      )}

                      {activeLrclibCandidate && activeLrclibCandidate.durationSec > soundOnlyWindowSec + 4 && (
                        <div className="p-2.5 bg-sky-50 border-2 border-black rounded-xl space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-black uppercase text-slate-900">
                              Cocokkan Bagian Lirik (Intro / Verse / Reff / Bridge)
                            </span>
                            <span className="font-mono text-[11px] font-bold text-slate-700">
                              Mulai {formatSecToMMSS(lrclibSectionOffsetSec)} / {formatSecToMMSS(activeLrclibCandidate.durationSec)}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {[
                              { label: 'Intro', pct: 0 },
                              { label: 'Verse 1', pct: 0.16 },
                              { label: 'Reff', pct: 0.36 },
                              { label: 'Verse 2', pct: 0.56 },
                              { label: 'Bridge', pct: 0.74 }
                            ].map((secPreset) => {
                              const targetSec = Math.round(
                                Math.max(0, activeLrclibCandidate.durationSec - soundOnlyWindowSec) * secPreset.pct
                              );
                              const isNear = Math.abs(lrclibSectionOffsetSec - targetSec) <= 3;
                              return (
                                <button
                                  key={secPreset.label}
                                  type="button"
                                  onClick={() => updateLrclibSliceOffset(targetSec)}
                                  className={`min-h-[38px] px-2.5 py-1 rounded-lg border-2 border-black text-[11px] font-black transition-all ${
                                    isNear ? 'bg-[#050507] text-emerald-400' : 'bg-white hover:bg-slate-100 text-slate-900'
                                  }`}
                                >
                                  {secPreset.label} ({formatSecToMMSS(targetSec)})
                                </button>
                              );
                            })}
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={Math.max(1, Math.floor(activeLrclibCandidate.durationSec - soundOnlyWindowSec))}
                            step={1}
                            value={lrclibSectionOffsetSec}
                            onChange={(e) => updateLrclibSliceOffset(Number(e.target.value))}
                            aria-label="Geser Offset Bagian Lirik LRCLIB"
                            className="w-full accent-black cursor-pointer"
                          />
                        </div>
                      )}

                      <div className="flex border-2 border-black rounded-xl overflow-hidden bg-slate-50">
                        <div
                          aria-hidden="true"
                          className="select-none py-2.5 px-2 bg-slate-200 border-r border-black text-right font-mono text-xs text-slate-600 leading-[1.6] shrink-0"
                        >
                          {detectedLineNumbers.map((n) => (
                            <div key={n}>{n}</div>
                          ))}
                        </div>
                        <textarea
                          value={detectedLrcText}
                          onChange={(e) => setDetectedLrcText(e.target.value)}
                          rows={6}
                          spellCheck={false}
                          className="w-full p-2.5 bg-transparent font-mono text-xs text-slate-900 focus:outline-none leading-[1.6]"
                        />
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handleCopyDetectedLrc}
                          className="min-h-[44px] px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border-2 border-black rounded-lg text-xs font-black text-slate-900 inline-flex items-center gap-1.5"
                        >
                          {copiedDetectedLrc ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          Salin Lirik (.LRC)
                        </button>
                        <button
                          type="button"
                          onClick={handleConvertToCodeMode}
                          className="min-h-[44px] px-3 py-1.5 bg-[#E0F2FE] hover:bg-[#BAE6FD] border-2 border-black rounded-lg text-xs font-black text-slate-900 inline-flex items-center gap-1.5"
                        >
                          <Wand2 className="w-3.5 h-3.5" />
                          Buka di Mode Kode
                        </button>
                      </div>

                      {renderTechDiagnosticsPanel(false)}
                    </div>
                  )}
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
                      setManualLyricsText(SAMPLE_LYRICS_PRESET);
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
                      setManualLyricsText('');
                      setTapCursor(0);
                    }}
                    className="min-h-[44px] px-3 py-2 bg-red-50 hover:bg-red-100 border-2 border-black rounded-lg text-xs font-extrabold text-red-900 inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Bersihkan
                  </button>
                </div>

                <textarea
                  value={manualLyricsText}
                  onChange={(e) => setManualLyricsText(e.target.value)}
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
                          setManualLyricsText(lrc);
                          setInputMode('lyrics');
                          notify('Lirik dari JSON disinkronkan ke Mode 1!', 'success');
                        }
                      }}
                      className="min-h-[44px] px-3 py-2 bg-emerald-100 hover:bg-emerald-200 border-2 border-black rounded-lg text-xs font-extrabold text-emerald-950"
                    >
                      Sinkron ke Mode 1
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

          {/* Card 2: Text Direction */}
          <section className="bg-white border-2 border-black rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_#000] space-y-3">
            <OptionFieldHeader
              title="2. Referensi Editan via Teks (Arahan Gaya & Gerak)"
              summary="Jelaskan gaya video yang Anda mau memakai bahasa sehari-hari untuk mengatur kamera, ketikan, transisi, dan kursor."
              detail="Contoh: 'awal pelan zoom dekat, pas pertengahan transisi cepat & sedikit glitch, warna aksen merah crimson, kursor garis tipis, font agak besar, penutup terminal error pelan'."
            />

            <textarea
              value={directionText}
              onChange={(e) => setDirectionText(e.target.value)}
              rows={2}
              placeholder="Contoh: awal pelan zoom dekat, pas pertengahan transisi cepat & sedikit glitch, warna aksen merah crimson, kursor garis tipis..."
              className="w-full p-3 bg-slate-50 border-2 border-black rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-black"
            />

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

          {/* Card 3: Video Reference + Strict CV Gatekeeper */}
          <section className="bg-white border-2 border-black rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_#000] space-y-3">
            <OptionFieldHeader
              title="3. Referensi Editan via Video (Ekstrak Gaya Code Motion)"
              summary="Unggah contoh video Code/Lyric Motion Graphic. Sistem mengecek 20 frame dan menolak video kamera/vlog biasa secara otomatis."
              detail="Validasi mengecek keseragaman latar belakang, pola baris teks horizontal, disiplin palet kode, dan koherensi gerakan (wajib >= 62%). Jika lolos, palet & tempo video tersebut otomatis diterapkan."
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

          {/* Card 4: Audio Track + Verification + 6 Styles */}
          <section className="bg-white border-2 border-black rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_#000] space-y-4">
            <OptionFieldHeader
              title="4. Audio Track, Start Offset & 6 Gaya Film Kode"
              summary="Audio disinkronkan presisi ke frasa vokal/timestamp. Pilih aspek rasio serta salah satu dari 6 gaya visual film kode."
              detail="Pada Mode 1, kecocokan audio & lirik diaudit melalui header ID3/MP4 dan pita vokal 300-3400Hz. Pada Mode 2, lirik langsung dideteksi dari audio ini."
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 bg-slate-50 border-2 border-black rounded-xl space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-900">Audio Track / Sound</span>
                  {audioBuffer && (
                    <button
                      type="button"
                      onClick={() => {
                        transcribeAbortRef.current?.abort();
                        setAudioRawBytes(null);
                        setAudioBuffer(null);
                        setAudioFileName('');
                        setStartOffsetInput('00:00');
                        setDetectedLyricsLines([]);
                        setDetectedLrcText('');
                        setTranscribeStatus('idle');
                        notify('Audio dihapus.', 'info');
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
                      ? 'Menganalisis Audio...'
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
                    {inputMode === 'sound-only'
                      ? 'Durasi & ketikan terkunci presisi pada audio klip.'
                      : 'Vocal-Phrase Alignment aktif mengikuti vokal penyanyi.'}
                  </p>
                )}
              </div>
            </div>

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

            <div>
              <OptionFieldHeader
                title="6 Variasi Gaya Film Kode (Zero AI Slop)"
                summary="Tema warna IDE sinematik yang menentukan warna latar kanvas, pewarnaan sintaks, dan karakter kursor."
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

          {/* Card 5: Pro Controls */}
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
                  Atur transisi baris, tata letak editor, kursor, fisika pegas kamera, elemen layar, dan Terminal Outro.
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
                      detail="Smooth Camera Glide (pegas mulus), Snap Cut (potongan tegas), Zoom-In Focus (dorong ke baris baru), Glitch Shift (geser kromatik mikro), Vertical Mask (masuk vertikal)."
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
                      detail="Full IDE menampilkan border jendela & minimap saat zoom-out; Clean Frameless menghilangkan border; Split Diff memberi tanda +/-; Floating Glass memberi panel transparan."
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
                      detail="Amber Block memunculkan kotak blok solid; Thin Bar memberi garis tipis; Underline meletakkan garis bawah; Minimal Pulse berkedip halus."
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
                      detail="Terminal Error Klasik menjalankan file lalu menampilkan pesan error puitis; Melancholy Trace menambah nuansa lambat; Clean Exit status 0; Silent Fade menghilang tenang."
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="p-3 bg-slate-50 border-2 border-black rounded-xl">
                    <OptionFieldHeader
                      title={`Kecepatan Ketik (${Number(effectiveStudioOptions.typingSpeedMultiplier).toFixed(2)}x)`}
                      summary="Mempercepat atau memperlambat ketikan (di Mode 2 otomatis mengikuti tempo vokal)."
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
                      summary="Nilai rendah membuat kamera sigap mengikuti beat; nilai tinggi memberi luncuran lambat."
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
                      summary="Mengatur ukuran huruf kode dengan smart token wrap agar aman di tepi layar."
                    />
                    <input
                      type="range"
                      min="0.80"
                      max="1.35"
                      step="0.05"
                      value={effectiveStudioOptions.fontScale}
                      onChange={(e) => setProControls((p) => ({ ...p, fontScale: Number(e.target.value) }))}
                      className="w-full accent-black cursor-pointer"
                    />
                  </div>

                  <div className="p-3 bg-slate-50 border-2 border-black rounded-xl">
                    <OptionFieldHeader
                      title={`Beat Zoom & Glow Kursor (${Math.round(effectiveStudioOptions.beatZoomStrength * 100)}% / ${Math.round(effectiveStudioOptions.cursorGlowIntensity * 100)}%)`}
                      summary="Mengatur denyut skala saat bass masuk dan cahaya lokal di sekitar kursor."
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

        {/* Right Column: Live Stage Preview + Unobstructed Controls + 1080p Exporter */}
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
                  <p className="text-sm font-black">Lepas audio di sini untuk sinkron otomatis</p>
                </div>
              )}
            </div>

            {/* Placed above scrubber & export so floating mobile avatar bottom-left NEVER touches -5d */}
            <div className="space-y-3">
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

              <div className="space-y-1">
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
              </div>

              <p className="text-[11px] font-medium text-slate-600 text-center">
                Pintasan: Spasi (Play/Pause), Panah Kiri/Kanan (+/- 5d), R (Reset), F (Fullscreen)
              </p>
            </div>

            <div className="pt-1 space-y-2">
              {!isExporting ? (
                <button
                  type="button"
                  disabled={isAudioRejected || isSoundOnlyNotReady}
                  onClick={handleGenerateVideo1080p}
                  className={`w-full min-h-[48px] px-4 py-3 border-2 border-black rounded-xl text-sm font-black flex items-center justify-center gap-2 transition-all ${
                    isAudioRejected || isSoundOnlyNotReady
                      ? 'bg-slate-200 text-slate-700 cursor-not-allowed'
                      : 'bg-[#050507] hover:bg-slate-900 text-[#ff7a18] shadow-[4px_4px_0px_#ff7a18] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none'
                  }`}
                >
                  <Film className="w-5 h-5" />
                  <span>
                    {isAudioRejected
                      ? 'Perbaiki Kecocokan Audio & Lirik Dulu'
                      : isSoundOnlyNotReady
                        ? 'Menunggu Deteksi Lirik dari Sound...'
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
