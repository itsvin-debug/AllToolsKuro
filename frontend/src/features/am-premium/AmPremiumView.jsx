import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Crown,
  RefreshCw,
  ShieldAlert,
  ChevronDown,
  Mail,
  Link2,
  ClipboardPaste,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Copy,
  Loader2,
  Lock,
  UserPlus,
  ExternalLink
} from 'lucide-react';
import CosmicBackButton from '../../shared/components/CosmicBackButton';
import { copyTextToClipboard, readClipboardText } from '../../shared/utils/clipboard';
import {
  getOrCreateAmDeviceId,
  normalizeGmailInput,
  isValidGmailAddress,
  sanitizeMagicLinkInput,
  validateMagicLinkDetails,
  computeJakartaMidnightResetMs,
  formatDigitalCountdownParts,
  formatValidUntilLabel,
  loadStoredAmActivation,
  saveStoredAmActivation,
  clearStoredAmActivation,
  fetchAmLimitStatus,
  requestAmMagicLink,
  verifyAmMagicLink,
  generateInstantAmAccount
} from './amPremiumHelper';

export default function AmPremiumView({ onBack, onShowToast }) {
  const [deviceId] = useState(() => getOrCreateAmDeviceId());
  const [activeMode, setActiveMode] = useState('gmail'); // 'gmail' | 'instant'
  const [limitData, setLimitData] = useState(null);
  const [authMode, setAuthMode] = useState('API_KEY_ACTIVE');
  const [limitLoading, setLimitLoading] = useState(true);
  const [limitError, setLimitError] = useState('');
  const [limitErrorMeta, setLimitErrorMeta] = useState(null);
  const [serverDeviceLocked, setServerDeviceLocked] = useState(false);
  const [serverUnlockAt, setServerUnlockAt] = useState(null);
  const [storedActivation, setStoredActivation] = useState(() => loadStoredAmActivation());

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [guideOpen, setGuideOpen] = useState(() => {
    if (typeof window !== 'undefined') return window.innerWidth >= 768;
    return true;
  });

  const [gmail, setGmail] = useState('');
  const [magicLink, setMagicLink] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isGeneratingBulk, setIsGeneratingBulk] = useState(false);
  const [sendCooldownSec, setSendCooldownSec] = useState(0);
  const [step1Status, setStep1Status] = useState({ type: '', code: '', message: '' });
  const [step2Status, setStep2Status] = useState({ type: '', code: '', message: '' });
  const [bulkStatus, setBulkStatus] = useState({ type: '', message: '' });
  const [copiedField, setCopiedField] = useState('');

  const serverOffsetRef = useRef(0);
  const autoRefreshedCycleRef = useRef('');
  const step2GmailInputRef = useRef(null);
  const linkInputRef = useRef(null);
  const step2CardRef = useRef(null);

  const applyServerTimeOffset = useCallback((serverNowIso) => {
    if (!serverNowIso) return;
    const parsed = Date.parse(serverNowIso);
    if (Number.isFinite(parsed)) {
      serverOffsetRef.current = parsed - Date.now();
    }
  }, []);

  const loadQuotaAndLockStatus = useCallback(
    async ({ silent = false, fresh = false } = {}) => {
      if (!silent) setLimitLoading(true);
      setLimitError('');
      setLimitErrorMeta(null);
      try {
        const res = await fetchAmLimitStatus(deviceId, { fresh });
        applyServerTimeOffset(res.serverNow);
        const syncedNow = Date.now() + serverOffsetRef.current;

        setLimitData(res.limit || null);
        if (res.authMode) setAuthMode(res.authMode);
        setServerDeviceLocked(Boolean(res.deviceLocked));
        setServerUnlockAt(res.deviceUnlockAt || res.limit?.resetAt || null);

        const activeLocal = loadStoredAmActivation(syncedNow, res.limit?.resetAt || null);
        setStoredActivation(activeLocal);
      } catch (err) {
        setLimitError(err.message || 'Gagal memuat status kuota server.');
        if (err.data?.code === 'MISSING_SERVER_ENV') {
          setLimitErrorMeta({
            code: 'MISSING_SERVER_ENV',
            checkedVars: Array.isArray(err.data.checkedVars)
              ? err.data.checkedVars
              : ['JAKY_API_KEY', 'API_KEY_JAKY', 'JAKY_KEY']
          });
        }
      } finally {
        if (!silent) setLimitLoading(false);
      }
    },
    [deviceId, applyServerTimeOffset]
  );

  const quotaSummary = useMemo(() => {
    const total = Number.isFinite(Number(limitData?.total)) ? Number(limitData.total) : 100;
    const remaining = Number.isFinite(Number(limitData?.remaining))
      ? Math.max(0, Number(limitData.remaining))
      : total;
    const used = Number.isFinite(Number(limitData?.used))
      ? Math.max(0, Number(limitData.used))
      : Math.max(0, total - remaining);
    const usagePercent = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;

    const adjustedNow = nowMs + serverOffsetRef.current;
    const resetAtMs = computeJakartaMidnightResetMs(adjustedNow, limitData?.resetAt || null);
    const resetAtIso = limitData?.resetAt || new Date(resetAtMs).toISOString();
    const resetRemainingMs = Math.max(0, resetAtMs - adjustedNow);

    const unlockIso = serverUnlockAt || storedActivation?.unlockAtIso || resetAtIso;
    const unlockMs = Date.parse(unlockIso);
    const localLockActive =
      Boolean(storedActivation) && (!Number.isFinite(unlockMs) || adjustedNow < unlockMs);
    const isDeviceLocked = serverDeviceLocked || localLockActive;

    return {
      total,
      remaining,
      used,
      usagePercent,
      resetAtIso,
      resetAtMs,
      resetRemainingMs,
      isDeviceLocked
    };
  }, [limitData, serverUnlockAt, storedActivation, serverDeviceLocked, nowMs]);

  const countdownParts = useMemo(
    () => formatDigitalCountdownParts(quotaSummary.resetRemainingMs),
    [quotaSummary.resetRemainingMs]
  );

  useEffect(() => {
    loadQuotaAndLockStatus();
  }, [loadQuotaAndLockStatus]);

  useEffect(() => {
    const syncTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      loadQuotaAndLockStatus({ silent: true });
    }, 30000);

    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        loadQuotaAndLockStatus({ silent: true });
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }
    return () => {
      clearInterval(syncTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, [loadQuotaAndLockStatus]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
      setSendCooldownSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Auto-refresh quota and unlock device once daily countdown hits 00:00 WIB.
  useEffect(() => {
    if (!quotaSummary.resetAtIso || !Number.isFinite(quotaSummary.resetAtMs)) return;
    if (quotaSummary.resetRemainingMs > 0) return;
    if (autoRefreshedCycleRef.current === quotaSummary.resetAtIso) return;

    autoRefreshedCycleRef.current = quotaSummary.resetAtIso;
    clearStoredAmActivation();
    setStoredActivation(null);
    setServerDeviceLocked(false);
    loadQuotaAndLockStatus({ silent: true, fresh: true });
  }, [quotaSummary.resetAtIso, quotaSummary.resetAtMs, quotaSummary.resetRemainingMs, loadQuotaAndLockStatus]);

  const normalizedGmail = normalizeGmailInput(gmail);
  const gmailHasValue = normalizedGmail.length > 0;
  const isGmailValid = isValidGmailAddress(normalizedGmail);
  const cleanedLink = sanitizeMagicLinkInput(magicLink);
  const linkValidation = useMemo(() => validateMagicLinkDetails(cleanedLink), [cleanedLink]);
  const linkHasValue = cleanedLink.length > 0;
  const isMagicLinkValid = linkValidation.valid;
  const isGlobalQuotaEmpty = Boolean(limitData) && quotaSummary.remaining <= 0;
  const isMissingServerEnv = limitErrorMeta?.code === 'MISSING_SERVER_ENV';
  const anyActionBusy = isSending || isVerifying || isGeneratingBulk;

  const canSubmitSend =
    !limitLoading &&
    !isMissingServerEnv &&
    isGmailValid &&
    !isGlobalQuotaEmpty &&
    !quotaSummary.isDeviceLocked &&
    !anyActionBusy &&
    sendCooldownSec <= 0;

  const canSubmitVerify =
    !limitLoading &&
    !isMissingServerEnv &&
    isGmailValid &&
    isMagicLinkValid &&
    !isGlobalQuotaEmpty &&
    !quotaSummary.isDeviceLocked &&
    !anyActionBusy;

  const canSubmitBulk =
    !limitLoading &&
    !isMissingServerEnv &&
    !isGlobalQuotaEmpty &&
    !quotaSummary.isDeviceLocked &&
    !anyActionBusy;

  const handleCopyField = useCallback(
    async (fieldName, value, label) => {
      if (!value) return;
      const res = await copyTextToClipboard(value);
      if (res.success) {
        setCopiedField(fieldName);
        onShowToast?.({ type: 'success', message: `${label} disalin ke clipboard.` });
        setTimeout(() => setCopiedField(''), 1800);
      } else {
        onShowToast?.({ type: 'error', message: res.message || `Gagal menyalin ${label}.` });
      }
    },
    [onShowToast]
  );

  const handleSendMagicLink = useCallback(
    async (e) => {
      e.preventDefault();
      if (!isGmailValid) {
        setStep1Status({
          type: 'error',
          message: 'Gunakan alamat @gmail.com yang valid dan aktif.'
        });
        return;
      }
      if (quotaSummary.isDeviceLocked || isGlobalQuotaEmpty || sendCooldownSec > 0) return;

      setIsSending(true);
      setStep1Status({ type: '', code: '', message: '' });
      setStep2Status({ type: '', code: '', message: '' });

      try {
        const res = await requestAmMagicLink({ gmail: normalizedGmail, deviceId });
        if (res.limit) setLimitData(res.limit);
        if (res.authMode) setAuthMode(res.authMode);
        setGmail(res.email || normalizedGmail);
        setSendCooldownSec(Number(res.cooldownSec) || 15);
        setStep1Status({
          type: 'success',
          code: '',
          message: res.message || `Magic Link dikirim ke ${normalizedGmail}. Cek Kotak Masuk atau Spam Gmail.`
        });
        onShowToast?.({ type: 'success', message: 'Magic Link Alight Motion berhasil dikirim.' });

        setTimeout(() => {
          step2CardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          linkInputRef.current?.focus();
        }, 120);
      } catch (err) {
        if (err.data?.limit) setLimitData(err.data.limit);
        if (err.data?.authMode) setAuthMode(err.data.authMode);
        if (err.data?.deviceLocked) {
          setServerDeviceLocked(true);
          if (err.data.deviceUnlockAt) setServerUnlockAt(err.data.deviceUnlockAt);
        }
        if (Number(err.data?.cooldownSec) > 0) {
          setSendCooldownSec(Number(err.data.cooldownSec));
        }
        const errCode = String(err.data?.code || '');
        const msgText = err.message || 'Gagal mengirim Magic Link.';
        setStep1Status({
          type: 'error',
          code: errCode,
          message: msgText
        });
        onShowToast?.({
          type: errCode === 'FIREBASE_EMAIL_QUOTA_EXCEEDED' ? 'warning' : 'error',
          message:
            errCode === 'FIREBASE_EMAIL_QUOTA_EXCEEDED'
              ? 'Kuota email Web AM penuh. Gunakan link app HP ke Langkah 2 atau Mode 2 Instan.'
              : msgText.slice(0, 140)
        });
      } finally {
        setIsSending(false);
      }
    },
    [
      isGmailValid,
      quotaSummary.isDeviceLocked,
      isGlobalQuotaEmpty,
      sendCooldownSec,
      normalizedGmail,
      deviceId,
      onShowToast
    ]
  );

  const handlePasteMagicLink = useCallback(async () => {
    const res = await readClipboardText();
    if (res.success && res.text) {
      setMagicLink(sanitizeMagicLinkInput(res.text));
      setStep2Status({ type: '', code: '', message: '' });
      onShowToast?.({ type: 'success', message: 'URL Magic Link ditempel dan dirapikan.' });
      linkInputRef.current?.focus();
      return;
    }
    onShowToast?.({
      type: 'info',
      message: res.message || 'Tempel URL secara manual ke kolom di bawah.'
    });
    linkInputRef.current?.focus();
  }, [onShowToast]);

  const handleClearMagicLink = useCallback(() => {
    setMagicLink('');
    setStep2Status({ type: '', code: '', message: '' });
    linkInputRef.current?.focus();
  }, []);

  const handleVerifyMagicLink = useCallback(
    async (e) => {
      e.preventDefault();
      if (!isGmailValid) {
        setStep2Status({
          type: 'error',
          code: 'VERIFY_INVALID_GMAIL',
          message: 'Isi Gmail Tujuan Aktivasi dengan alamat @gmail.com yang aktif.'
        });
        step2GmailInputRef.current?.focus();
        return;
      }
      if (!isMagicLinkValid) {
        setStep2Status({
          type: 'error',
          code: 'VERIFY_INVALID_LINK',
          message:
            linkValidation.message ||
            'Magic Link wajib diawali https:// dari domain Alight Motion dan menyertakan parameter oobCode= atau link=.'
        });
        linkInputRef.current?.focus();
        return;
      }
      if (quotaSummary.isDeviceLocked || isGlobalQuotaEmpty) return;

      setIsVerifying(true);
      setStep2Status({ type: '', code: '', message: '' });

      try {
        const res = await verifyAmMagicLink({
          gmail: normalizedGmail,
          link: cleanedLink,
          deviceId
        });

        if (res.limit) setLimitData(res.limit);
        if (res.authMode) setAuthMode(res.authMode);
        const unlockAtIso = res.deviceUnlockAt || res.limit?.resetAt || null;
        setServerDeviceLocked(true);
        setServerUnlockAt(unlockAtIso);

        const saved = saveStoredAmActivation({
          mode: 'verify',
          unlockAtIso,
          userData: res.userData
        });
        setStoredActivation(saved);
        setMagicLink('');
        setStep2Status({
          type: 'success',
          code: '',
          message: res.message || 'Status Alight Motion 1-Year VIP Pro berhasil diaktifkan.'
        });
        onShowToast?.({ type: 'success', message: 'Aktivasi 1-Year VIP Pro berhasil!' });
      } catch (err) {
        if (err.data?.limit) setLimitData(err.data.limit);
        if (err.data?.authMode) setAuthMode(err.data.authMode);
        if (err.data?.deviceLocked) {
          setServerDeviceLocked(true);
          if (err.data.deviceUnlockAt) setServerUnlockAt(err.data.deviceUnlockAt);
        }
        setStep2Status({
          type: 'error',
          code: String(err.data?.code || ''),
          message: err.message || 'Verifikasi Magic Link gagal.'
        });
        onShowToast?.({ type: 'error', message: err.message || 'Verifikasi Magic Link gagal.' });
      } finally {
        setIsVerifying(false);
      }
    },
    [
      isGmailValid,
      isMagicLinkValid,
      linkValidation.message,
      quotaSummary.isDeviceLocked,
      isGlobalQuotaEmpty,
      normalizedGmail,
      cleanedLink,
      deviceId,
      onShowToast
    ]
  );

  const handleGenerateInstantVip = useCallback(async () => {
    if (!canSubmitBulk) return;
    setIsGeneratingBulk(true);
    setBulkStatus({ type: '', message: '' });

    try {
      const res = await generateInstantAmAccount({ deviceId });
      if (res.limit) setLimitData(res.limit);
      if (res.authMode) setAuthMode(res.authMode);
      const unlockAtIso = res.deviceUnlockAt || res.limit?.resetAt || null;
      setServerDeviceLocked(true);
      setServerUnlockAt(unlockAtIso);

      const saved = saveStoredAmActivation({
        mode: 'bulk',
        unlockAtIso,
        userData: res.userData
      });
      setStoredActivation(saved);
      setBulkStatus({
        type: 'success',
        message: res.message || 'Akun Alight Motion 1-Year VIP Pro baru berhasil dibuat.'
      });
      onShowToast?.({ type: 'success', message: 'Akun AM 1-Year VIP baru berhasil dibuat!' });
    } catch (err) {
      if (err.data?.limit) setLimitData(err.data.limit);
      if (err.data?.authMode) setAuthMode(err.data.authMode);
      if (err.data?.deviceLocked) {
        setServerDeviceLocked(true);
        if (err.data.deviceUnlockAt) setServerUnlockAt(err.data.deviceUnlockAt);
      }
      setBulkStatus({
        type: 'error',
        message: err.message || 'Gagal membuat akun AM 1-Year VIP Pro baru.'
      });
      onShowToast?.({ type: 'error', message: err.message || 'Gagal membuat akun VIP instan.' });
    } finally {
      setIsGeneratingBulk(false);
    }
  }, [canSubmitBulk, deviceId, onShowToast]);

  const activeUserData = storedActivation?.userData || null;

  const authModeBadge = useMemo(() => {
    if (authMode === 'QUERY_KEY_FALLBACK') {
      return {
        label: 'Mode Query Key Fallback Aktif',
        cls: 'bg-amber-200 text-black'
      };
    }
    return {
      label: 'Jalur Dual Auth Aktif',
      cls: 'bg-emerald-200 text-black'
    };
  }, [authMode]);

  return (
    <div className="w-full max-w-3xl mx-auto px-3.5 sm:px-6 pt-4 pb-24 sm:pt-8 sm:pb-24 flex flex-col gap-4 overflow-x-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CosmicBackButton onBack={onBack} />
        <span className="text-[11px] font-mono font-black px-2.5 py-1 rounded-md border-2 border-black bg-amber-200 text-black shadow-[2px_2px_0px_#000000]">
          1-YEAR VIP PRO
        </span>
      </div>

      <header className="rounded-xl border-2 border-black bg-white p-4 sm:p-5 shadow-[3px_3px_0px_#000000]">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-lg border-2 border-black bg-black text-white flex items-center justify-center shrink-0">
            <Crown className="w-5 h-5 stroke-[2.2]" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg sm:text-2xl font-black tracking-tight text-black font-display leading-snug">
              AM Premium Activator
            </h1>
            <p className="text-xs sm:text-sm text-neutral-700 mt-1 leading-relaxed">
              Aktivasi status 1-Year VIP Pro akun Alight Motion via Gmail Magic Link atau buat akun VIP baru secara instan.
            </p>
          </div>
        </div>
      </header>

      {/* Panel Kuota Global (100 Limit) & Timer Reset 00:00 WIB Real-Time */}
      <section
        aria-label="Status Kuota Global dan Timer Reset Harian"
        className="rounded-xl border-2 border-black bg-white p-4 sm:p-5 shadow-[3px_3px_0px_#000000] flex flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-2 border-b-2 border-black/10 pb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="w-4 h-4 text-black shrink-0 stroke-[2.4]" />
            <h2 className="text-xs sm:text-sm font-black uppercase tracking-wide text-black">
              Status Kuota & Reset Harian
            </h2>
          </div>

          <button
            type="button"
            onClick={() => loadQuotaAndLockStatus({ fresh: true })}
            disabled={limitLoading}
            aria-label="Perbarui status kuota"
            className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-lg border-2 border-black bg-neutral-100 hover:bg-neutral-200 text-black font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:translate-x-[1px] active:translate-y-[1px] active:shadow-none shadow-[2px_2px_0px_#000000] disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${limitLoading ? 'animate-spin' : ''}`} />
            <span className="hidden xs:inline">Refresh</span>
          </button>
        </div>

        {limitLoading && !limitData && (
          <div className="py-5 px-3 rounded-lg border-2 border-dashed border-black/30 bg-neutral-50 flex items-center justify-center gap-2.5 text-xs sm:text-sm font-bold text-neutral-800">
            <Loader2 className="w-4 h-4 animate-spin text-black" />
            <span>Memuat status kuota server...</span>
          </div>
        )}

        {!limitLoading && limitError && !limitData && (
          <div
            role="alert"
            className={`p-3.5 rounded-lg border-2 border-black flex flex-col gap-3 overflow-hidden min-w-0 ${
              limitErrorMeta?.code === 'MISSING_SERVER_ENV'
                ? 'bg-amber-50 text-amber-950'
                : 'bg-red-50 text-red-950'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
              <div className="flex items-start gap-2.5 text-xs sm:text-sm font-semibold leading-relaxed min-w-0 flex-1">
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    limitErrorMeta?.code === 'MISSING_SERVER_ENV' ? 'text-amber-900' : 'text-red-700'
                  }`}
                />
                <span className="break-words overflow-hidden [overflow-wrap:anywhere] min-w-0 flex-1">
                  {limitError}
                </span>
              </div>
              <button
                type="button"
                onClick={() => loadQuotaAndLockStatus({ fresh: true })}
                className="min-h-[44px] px-4 py-2 rounded-lg border-2 border-black bg-white hover:bg-neutral-100 text-black font-bold text-xs cursor-pointer shrink-0 shadow-[2px_2px_0px_#000000] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
              >
                Coba Muat Ulang
              </button>
            </div>
            {limitErrorMeta?.code === 'MISSING_SERVER_ENV' && (
              <div className="rounded-md border border-black/30 bg-white px-3 py-2 text-[11px] font-mono text-black break-words overflow-hidden [overflow-wrap:anywhere]">
                <span className="font-black">Status Env ({limitErrorMeta.code}):</span>{' '}
                Variabel diperiksa: {limitErrorMeta.checkedVars.join(', ')}. Pastikan salah satu terisi pada Environment Variables Vercel (Production) dan backend lokal, lalu lakukan Redeploy.
              </div>
            )}
          </div>
        )}

        {limitData && (
          <div className="flex flex-col gap-3">
            {/* Bar Status Jalur & Jatah Perangkat */}
            <div className="rounded-lg border-2 border-black bg-neutral-50 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border-2 border-black text-[11px] font-mono font-black ${authModeBadge.cls}`}>
                <span>{authModeBadge.label}</span>
              </span>

              {quotaSummary.isDeviceLocked ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border-2 border-black bg-amber-200 text-black text-[11px] font-black">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>Sudah Digunakan • Terbuka pada 00.00 WIB</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border-2 border-black bg-emerald-200 text-black text-[11px] font-black">
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  <span>Jatah Perangkat: Tersedia (1x / Hari)</span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Sisa Kuota Global 100 Limit */}
              <div
                className={`rounded-lg border-2 border-black p-3.5 flex flex-col justify-between gap-2.5 ${
                  quotaSummary.remaining > 0 ? 'bg-emerald-50 text-emerald-950' : 'bg-red-50 text-red-950'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-black">
                    Sisa Kuota Global Hari Ini
                  </span>
                  <span className="text-[10px] font-mono font-black px-2 py-0.5 rounded border border-black bg-white text-black shrink-0">
                    1 req / cost
                  </span>
                </div>

                <div>
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-2xl sm:text-3xl font-black font-mono leading-none text-black">
                      {quotaSummary.remaining}
                    </span>
                    <span className="text-sm sm:text-base font-extrabold text-neutral-900">
                      / {quotaSummary.total} Tersisa
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold text-neutral-800 mt-1">
                    Terpakai hari ini: {quotaSummary.used} limit
                  </p>
                </div>

                <div className="w-full h-3 rounded-md border-2 border-black bg-white overflow-hidden p-0.5">
                  <div
                    className={`h-full rounded-sm transition-all duration-500 ${
                      quotaSummary.remaining > 0 ? 'bg-emerald-400' : 'bg-red-500'
                    }`}
                    style={{ width: `${Math.max(4, Math.min(100, 100 - quotaSummary.usagePercent))}%` }}
                  />
                </div>
              </div>

              {/* Timer Hitung Mundur Digital 00:00 WIB */}
              <div className="rounded-lg border-2 border-black bg-neutral-50 p-3.5 flex flex-col justify-between gap-2.5 text-black">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-black">
                    Reset Kuota (00:00 WIB)
                  </span>
                  <span className="text-[10px] font-mono font-bold text-neutral-700">
                    Asia/Jakarta
                  </span>
                </div>

                <div className="rounded-lg border-2 border-black bg-black px-3 py-2.5 text-center shadow-[2px_2px_0px_#000000]">
                  <p className="font-mono text-xl sm:text-2xl font-black tracking-widest text-emerald-300 leading-none">
                    {countdownParts.digital}
                  </p>
                  <p className="font-mono text-[10px] uppercase tracking-widest text-neutral-300 mt-1">
                    Jam : Menit : Detik
                  </p>
                </div>

                <p className="text-xs font-bold text-neutral-800 break-words">
                  {countdownParts.prose}
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Peringatan Keamanan Akun */}
      <aside
        aria-label="Peringatan Keamanan Akun Gmail"
        className="rounded-xl border-2 border-black bg-amber-100 p-3.5 sm:p-4 shadow-[3px_3px_0px_#000000] flex items-start gap-3 text-amber-950"
      >
        <ShieldAlert className="w-5 h-5 text-black shrink-0 mt-0.5 stroke-[2.2]" />
        <div className="text-xs sm:text-sm font-semibold leading-relaxed">
          <p className="font-black text-black mb-0.5">Peringatan Keamanan Penting</p>
          <p>
            Untuk Mode Gmail Sendiri, WAJIB gunakan akun Gmail baru atau khusus (jangan pakai Gmail utama). Atau gunakan Mode Akun VIP Instan untuk langsung mendapatkan akun baru terpisah.
          </p>
        </div>
      </aside>

      {/* Kartu Hasil Aktivasi VIP Persisten */}
      {activeUserData && (
        <section
          aria-label="Hasil Aktivasi AM Premium"
          className="rounded-xl border-2 border-black bg-emerald-100 p-4 sm:p-5 shadow-[3px_3px_0px_#000000] flex flex-col gap-3 text-black"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-black/20 pb-2.5">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-900 shrink-0 stroke-[2.4]" />
              <h2 className="text-sm sm:text-base font-black text-black">
                Status Aktivasi: ACTIVE • 1-Year VIP Pro
              </h2>
            </div>
            <span className="text-[11px] font-mono font-black px-2 py-0.5 rounded border-2 border-black bg-emerald-300 text-black">
              ACTIVE
            </span>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs sm:text-sm">
            <div className="rounded-lg border-2 border-black bg-white p-3 min-w-0">
              <dt className="text-[11px] font-bold uppercase text-neutral-700">Paket</dt>
              <dd className="font-black text-black mt-0.5 break-words">
                {activeUserData.planName || '1-Year VIP Pro'}
              </dd>
            </div>

            <div className="rounded-lg border-2 border-black bg-white p-3 min-w-0 flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <dt className="text-[11px] font-bold uppercase text-neutral-700">Email Akun</dt>
                <dd className="font-bold text-black mt-0.5 break-all">
                  {activeUserData.email || '-'}
                </dd>
              </div>
              {activeUserData.email && (
                <button
                  type="button"
                  onClick={() => handleCopyField('email', activeUserData.email, 'Email')}
                  className="min-h-[44px] px-3 py-2 rounded-lg border-2 border-black bg-neutral-100 hover:bg-neutral-200 text-black font-bold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer shadow-[1.5px_1.5px_0px_#000000] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedField === 'email' ? 'Tersalin' : 'Salin'}</span>
                </button>
              )}
            </div>

            {activeUserData.password && (
              <div className="rounded-lg border-2 border-black bg-white p-3 min-w-0 flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <dt className="text-[11px] font-bold uppercase text-neutral-700">Password Akun</dt>
                  <dd className="font-mono font-black text-black mt-0.5 break-all">
                    {activeUserData.password}
                  </dd>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyField('password', activeUserData.password, 'Password')}
                  className="min-h-[44px] px-3 py-2 rounded-lg border-2 border-black bg-neutral-100 hover:bg-neutral-200 text-black font-bold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer shadow-[1.5px_1.5px_0px_#000000] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedField === 'password' ? 'Tersalin' : 'Salin'}</span>
                </button>
              </div>
            )}

            <div className="rounded-lg border-2 border-black bg-white p-3 min-w-0 flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <dt className="text-[11px] font-bold uppercase text-neutral-700">Order / User ID</dt>
                <dd className="font-mono font-black text-black mt-0.5 break-all">
                  {activeUserData.orderId || '-'}
                </dd>
              </div>
              {activeUserData.orderId && (
                <button
                  type="button"
                  onClick={() => handleCopyField('orderId', activeUserData.orderId, 'ID Akun')}
                  className="min-h-[44px] px-3 py-2 rounded-lg border-2 border-black bg-neutral-100 hover:bg-neutral-200 text-black font-bold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer shadow-[1.5px_1.5px_0px_#000000] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedField === 'orderId' ? 'Tersalin' : 'Salin'}</span>
                </button>
              )}
            </div>

            <div className="rounded-lg border-2 border-black bg-white p-3 min-w-0">
              <dt className="text-[11px] font-bold uppercase text-neutral-700">Berlaku Sampai</dt>
              <dd className="font-bold text-black mt-0.5 break-words">
                {formatValidUntilLabel(activeUserData.validUntil)}
              </dd>
            </div>

            {activeUserData.mailAccessUrl && (
              <div className="rounded-lg border-2 border-black bg-white p-3 min-w-0 flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <dt className="text-[11px] font-bold uppercase text-neutral-700">Inbox Login</dt>
                  <dd className="font-bold text-black mt-0.5 break-all">
                    {activeUserData.mailAccessUrl}
                  </dd>
                </div>
                <a
                  href={activeUserData.mailAccessUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-3 py-2 rounded-lg border-2 border-black bg-amber-200 hover:bg-amber-300 text-black font-bold text-xs flex items-center gap-1.5 shrink-0 shadow-[1.5px_1.5px_0px_#000000] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                >
                  <span>Buka Inbox</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
          </dl>

          <p className="text-xs font-semibold text-emerald-950 bg-white rounded-lg border-2 border-black/20 p-3 leading-relaxed">
            {activeUserData.password ? (
              <>
                Masuk ke aplikasi Alight Motion dengan email dan password di atas (atau melalui tautan login dari inbox{' '}
                <strong>{activeUserData.mailAccessUrl || 'https://mail.tm'}</strong> memakai kredensial yang sama).
              </>
            ) : (
              <>
                Buka aplikasi Alight Motion di HP Anda, masuk memakai akun Gmail{' '}
                <strong>{activeUserData.email || 'yang baru diaktivasi'}</strong>, lalu cek menu Profil / Langganan.
              </>
            )}
          </p>
        </section>
      )}

      {!activeUserData && quotaSummary.isDeviceLocked && (
        <div className="rounded-xl border-2 border-black bg-amber-50 p-4 shadow-[3px_3px_0px_#000000] flex items-start gap-3 text-black">
          <Lock className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="text-xs sm:text-sm font-semibold leading-relaxed">
            <p className="font-black">Jatah Perangkat Hari Ini Sudah Terpakai</p>
            <p className="mt-0.5 text-neutral-800">
              Setiap perangkat dibatasi 1x aktivasi sukses per hari. Tombol aktivasi otomatis terbuka pada{' '}
              <span className="font-mono font-black">00.00 WIB</span> ({countdownParts.prose}).
            </p>
          </div>
        </div>
      )}

      {/* Switcher Mode Aktivasi */}
      <div
        role="tablist"
        aria-label="Pilih Metode Aktivasi AM Premium"
        className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeMode === 'gmail'}
          onClick={() => setActiveMode('gmail')}
          className={`min-h-[44px] px-4 py-3 rounded-xl border-2 border-black font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black ${
            activeMode === 'gmail'
              ? 'bg-black text-white shadow-[3px_3px_0px_#000000]'
              : 'bg-white text-black hover:bg-neutral-100'
          }`}
        >
          <Mail className="w-4 h-4 shrink-0" />
          <span>Mode 1: Aktivasi Gmail Sendiri</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeMode === 'instant'}
          onClick={() => setActiveMode('instant')}
          className={`min-h-[44px] px-4 py-3 rounded-xl border-2 border-black font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black ${
            activeMode === 'instant'
              ? 'bg-black text-white shadow-[3px_3px_0px_#000000]'
              : 'bg-white text-black hover:bg-neutral-100'
          }`}
        >
          <UserPlus className="w-4 h-4 shrink-0" />
          <span>Mode 2: Akun VIP Instan (1x Klik)</span>
        </button>
      </div>

      {/* Mode 1: Aktivasi Gmail Sendiri (2 Langkah) */}
      {activeMode === 'gmail' && (
        <div className="flex flex-col gap-4">
          <form
            onSubmit={handleSendMagicLink}
            className="rounded-xl border-2 border-black bg-white p-4 sm:p-5 shadow-[3px_3px_0px_#000000] flex flex-col gap-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="px-2 py-0.5 rounded border-2 border-black bg-black text-white text-[11px] font-mono font-black shrink-0">
                  LANGKAH 1
                </span>
                <h2 className="text-sm sm:text-base font-black text-black">
                  Kirim Magic Link ke Gmail
                </h2>
              </div>
              <Mail className="w-4 h-4 text-black shrink-0" />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="am-gmail-input" className="text-xs font-bold text-black">
                Alamat Gmail Khusus Alight Motion
              </label>
              <input
                id="am-gmail-input"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={gmail}
                onChange={(e) => {
                  setGmail(e.target.value);
                  if (step1Status.message) setStep1Status({ type: '', code: '', message: '' });
                }}
                placeholder="contoh@gmail.com"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border-2 border-black bg-white text-black text-base sm:text-sm font-semibold placeholder:text-neutral-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
              />
              {gmailHasValue && !isGmailValid && (
                <p className="text-xs font-bold text-red-800">
                  Wajib format email @gmail.com yang valid (contoh: akunkhusus@gmail.com).
                </p>
              )}
              {isGmailValid && (
                <p className="text-xs font-bold text-emerald-900">
                  Format Gmail valid: siap untuk pengiriman Magic Link.
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={!canSubmitSend}
              className="w-full min-h-[44px] px-4 py-3 rounded-lg border-2 border-black bg-black text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-all hover:bg-neutral-800 active:translate-x-[1.5px] active:translate-y-[1.5px] active:shadow-none shadow-[2.5px_2.5px_0px_#000000] disabled:bg-neutral-300 disabled:text-neutral-800 disabled:border-neutral-500 disabled:shadow-none disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
            >
              {isSending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Mengirim Magic Link...</span>
                </>
              ) : sendCooldownSec > 0 ? (
                <span>Kirim Ulang Tersedia dalam {sendCooldownSec} Detik</span>
              ) : (
                <span>Kirim Magic Link</span>
              )}
            </button>

            {step1Status.message && (
              step1Status.code === 'FIREBASE_EMAIL_QUOTA_EXCEEDED' ? (
                <div
                  role="alert"
                  className="rounded-xl border-2 border-black bg-amber-50 p-3.5 text-amber-950 flex flex-col gap-3 overflow-hidden min-w-0 shadow-[2px_2px_0px_#000000]"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-900 stroke-[2.3]" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-black text-black leading-snug">
                        Kuota Kirim Email Web Alight Motion Penuh
                      </p>
                      <p className="text-xs sm:text-sm font-semibold text-amber-950 mt-1 leading-relaxed break-words overflow-hidden [overflow-wrap:anywhere]">
                        {step1Status.message}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 text-xs leading-relaxed">
                    <div className="rounded-lg border border-black/25 bg-white p-2.5 text-neutral-900 break-words overflow-hidden">
                      <p className="font-black text-black">Cara 1 (Pakai Gmail Sendiri):</p>
                      <p className="mt-0.5">
                        Minta link login baru lewat aplikasi Alight Motion di HP, salin URL di Gmail tanpa membukanya, lalu langsung tempel ke Langkah 2 di bawah.
                      </p>
                    </div>

                    <div className="rounded-lg border border-black/25 bg-white p-2.5 flex flex-col gap-2 text-neutral-900 break-words overflow-hidden">
                      <div>
                        <p className="font-black text-black">Cara 2 (1x Klik Tanpa Gmail):</p>
                        <p className="mt-0.5">
                          Langsung buat akun Alight Motion 1-Year VIP baru tanpa menunggu email.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveMode('instant');
                            setBulkStatus({ type: '', message: '' });
                            if (typeof window !== 'undefined') {
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }
                          }}
                          className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 rounded-lg border-2 border-black bg-emerald-400 hover:bg-emerald-500 text-black font-black text-xs cursor-pointer shadow-[2px_2px_0px_#000000] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                        >
                          Pindah ke Mode 2: Akun VIP Instan
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            step2CardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            linkInputRef.current?.focus();
                          }}
                          className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 rounded-lg border-2 border-black bg-white hover:bg-neutral-100 text-black font-bold text-xs cursor-pointer shadow-[2px_2px_0px_#000000] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                        >
                          Langsung ke Langkah 2
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  role={step1Status.type === 'error' ? 'alert' : 'status'}
                  className={`rounded-lg border-2 border-black p-3 text-xs sm:text-sm font-semibold leading-relaxed flex items-start gap-2 overflow-hidden min-w-0 ${
                    step1Status.type === 'success'
                      ? 'bg-emerald-50 text-emerald-950'
                      : 'bg-red-50 text-red-950'
                  }`}
                >
                  {step1Status.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-800" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                  )}
                  <span className="break-words overflow-hidden [overflow-wrap:anywhere] min-w-0 flex-1">
                    {step1Status.message}
                  </span>
                </div>
              )
            )}
          </form>

          <form
            ref={step2CardRef}
            onSubmit={handleVerifyMagicLink}
            className="rounded-xl border-2 border-black bg-white p-4 sm:p-5 shadow-[3px_3px_0px_#000000] flex flex-col gap-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded border-2 border-black bg-amber-300 text-black text-[11px] font-mono font-black shrink-0">
                    LANGKAH 2
                  </span>
                  <h2 className="text-sm sm:text-base font-black text-black">
                    Tempel Magic Link & Verifikasi VIP
                  </h2>
                </div>
                <p className="text-xs text-neutral-700 mt-1 font-medium leading-relaxed">
                  Dapat langsung diisi memakai tautan dari email Gmail atau aplikasi Alight Motion HP tanpa terkunci Langkah 1.
                </p>
              </div>
              <Link2 className="w-4 h-4 text-black shrink-0 mt-1" />
            </div>

            <div className="flex flex-col gap-1.5 rounded-lg border-2 border-black/20 bg-neutral-50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="am-step2-gmail-input" className="text-xs font-bold text-black">
                  Gmail Tujuan Aktivasi
                </label>
                <span
                  className={`text-[11px] font-mono font-black px-2 py-0.5 rounded border border-black ${
                    isGmailValid ? 'bg-emerald-200 text-black' : 'bg-amber-200 text-black'
                  }`}
                >
                  {isGmailValid ? 'Tersinkron & Valid' : 'Wajib Diisi'}
                </span>
              </div>
              <input
                ref={step2GmailInputRef}
                id="am-step2-gmail-input"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={gmail}
                onChange={(e) => {
                  setGmail(e.target.value);
                  if (step1Status.message) setStep1Status({ type: '', code: '', message: '' });
                  if (step2Status.message) setStep2Status({ type: '', code: '', message: '' });
                }}
                placeholder="contoh@gmail.com (sinkron 2 arah dengan Langkah 1)"
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border-2 border-black bg-white text-black text-base sm:text-sm font-semibold placeholder:text-neutral-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="am-magic-link-input" className="text-xs font-bold text-black">
                  URL Magic Link dari Email Alight Motion
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePasteMagicLink}
                    className="min-h-[44px] px-3 py-2 rounded-lg border-2 border-black bg-white hover:bg-neutral-100 text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-[1.5px_1.5px_0px_#000000] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    <span>Tempel (Paste)</span>
                  </button>

                  {linkHasValue && (
                    <button
                      type="button"
                      onClick={handleClearMagicLink}
                      className="min-h-[44px] px-3 py-2 rounded-lg border-2 border-black bg-neutral-100 hover:bg-neutral-200 text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-[1.5px_1.5px_0px_#000000] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Bersihkan</span>
                    </button>
                  )}
                </div>
              </div>

              <textarea
                ref={linkInputRef}
                id="am-magic-link-input"
                rows={3}
                value={magicLink}
                onPaste={(e) => {
                  const pasted = e.clipboardData?.getData('text');
                  if (pasted !== undefined) {
                    e.preventDefault();
                    setMagicLink(sanitizeMagicLinkInput(pasted));
                    if (step2Status.message) setStep2Status({ type: '', code: '', message: '' });
                  }
                }}
                onChange={(e) => {
                  setMagicLink(sanitizeMagicLinkInput(e.target.value));
                  if (step2Status.message) setStep2Status({ type: '', code: '', message: '' });
                }}
                placeholder="https://alightcreative.com?ui_sid=...&oobCode=..."
                className="w-full min-h-[96px] p-3 rounded-lg border-2 border-black bg-white text-black text-base sm:text-sm font-mono break-all placeholder:text-neutral-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
              />

              {linkHasValue && !isMagicLinkValid && (
                <p className="text-xs font-bold text-red-800 break-words">
                  {linkValidation.message ||
                    'Link harus diawali https:// dari domain Alight Motion / Firebase serta memuat token (oobCode= atau link=).'}
                </p>
              )}
              {isMagicLinkValid && (
                <p className="text-xs font-bold text-emerald-900">
                  URL Magic Link valid: siap diverifikasi untuk aktivasi VIP.
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={!canSubmitVerify}
              className="w-full min-h-[44px] px-4 py-3 rounded-lg border-2 border-black bg-emerald-400 hover:bg-emerald-500 text-black font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-all active:translate-x-[1.5px] active:translate-y-[1.5px] active:shadow-none shadow-[3px_3px_0px_#000000] disabled:bg-neutral-200 disabled:text-neutral-800 disabled:border-neutral-500 disabled:shadow-none disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
            >
              {isVerifying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Memverifikasi & Mengaktifkan VIP...</span>
                </>
              ) : (
                <span>Verifikasi & Aktifkan 1-Year VIP</span>
              )}
            </button>

            {step2Status.message && (
              <div
                role={step2Status.type === 'error' ? 'alert' : 'status'}
                className={`rounded-lg border-2 border-black p-3 text-xs sm:text-sm font-semibold leading-relaxed flex items-start gap-2 overflow-hidden min-w-0 ${
                  step2Status.type === 'success'
                    ? 'bg-emerald-50 text-emerald-950'
                    : 'bg-red-50 text-red-950'
                }`}
              >
                {step2Status.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-800" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                )}
                <span className="break-words overflow-hidden [overflow-wrap:anywhere] min-w-0 flex-1">
                  {step2Status.message}
                </span>
              </div>
            )}
          </form>
        </div>
      )}

      {/* Mode 2: Generate Akun VIP Instan (1x Klik) */}
      {activeMode === 'instant' && (
        <section
          aria-label="Generate Akun VIP Instan"
          className="rounded-xl border-2 border-black bg-white p-4 sm:p-5 shadow-[3px_3px_0px_#000000] flex flex-col gap-3.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded border-2 border-black bg-emerald-300 text-black text-[11px] font-mono font-black shrink-0">
                  INSTAN 1X KLIK
                </span>
                <h2 className="text-sm sm:text-base font-black text-black">
                  Generate Akun AM 1-Year VIP Baru
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-neutral-700 mt-1.5 leading-relaxed">
                Sistem otomatis membuatkan 1 akun baru Alight Motion berstatus <strong>1-Year VIP Pro</strong> lengkap dengan email, password, serta tautan inbox <span className="font-mono font-bold">mail.tm</span> memakai jatah 1x harian perangkat Anda.
              </p>
            </div>
            <UserPlus className="w-5 h-5 text-black shrink-0 mt-0.5" />
          </div>

          <button
            type="button"
            onClick={handleGenerateInstantVip}
            disabled={!canSubmitBulk}
            className="w-full min-h-[44px] px-4 py-3.5 rounded-lg border-2 border-black bg-emerald-400 hover:bg-emerald-500 text-black font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-all active:translate-x-[1.5px] active:translate-y-[1.5px] active:shadow-none shadow-[3px_3px_0px_#000000] disabled:bg-neutral-200 disabled:text-neutral-800 disabled:border-neutral-500 disabled:shadow-none disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
          >
            {isGeneratingBulk ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Membuat Akun AM 1-Year VIP...</span>
              </>
            ) : (
              <span>Buat Akun AM 1-Year VIP Sekarang</span>
            )}
          </button>

          {bulkStatus.message && (
            <div
              role={bulkStatus.type === 'error' ? 'alert' : 'status'}
              className={`rounded-lg border-2 border-black p-3 text-xs sm:text-sm font-semibold leading-relaxed flex items-start gap-2 overflow-hidden min-w-0 ${
                bulkStatus.type === 'success'
                  ? 'bg-emerald-50 text-emerald-950'
                  : 'bg-red-50 text-red-950'
              }`}
            >
              {bulkStatus.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-800" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
              )}
              <span className="break-words overflow-hidden [overflow-wrap:anywhere] min-w-0 flex-1">
                {bulkStatus.message}
              </span>
            </div>
          )}
        </section>
      )}

      {/* Panduan Lengkap & Persiapan */}
      <section className="rounded-xl border-2 border-black bg-white shadow-[3px_3px_0px_#000000] overflow-hidden">
        <button
          type="button"
          onClick={() => setGuideOpen((prev) => !prev)}
          aria-expanded={guideOpen}
          className="w-full min-h-[44px] px-4 py-3 flex items-center justify-between gap-3 text-left bg-white hover:bg-neutral-50 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-black"
        >
          <div className="min-w-0">
            <span className="text-sm sm:text-base font-black text-black block">
              Panduan Lengkap & Persiapan
            </span>
            <span className="text-xs text-neutral-700">
              Cara pakai Mode Gmail Sendiri maupun Mode Akun VIP Instan
            </span>
          </div>
          <ChevronDown
            className={`w-5 h-5 text-black shrink-0 transition-transform duration-200 ${
              guideOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {guideOpen && (
          <div className="px-4 pb-4 pt-3 border-t-2 border-black flex flex-col gap-3 text-xs sm:text-sm text-neutral-900">
            <div className="rounded-lg border-2 border-black bg-neutral-50 p-3">
              <p className="font-black text-black mb-1.5">Mode 1 (Pakai Gmail Sendiri):</p>
              <ol className="space-y-1.5 text-neutral-800 list-decimal pl-4">
                <li>Masukkan Gmail baru atau khusus di <strong>Langkah 1</strong> lalu tekan <strong>Kirim Magic Link</strong>.</li>
                <li>Buka Kotak Masuk/Spam di Gmail dan cari email masuk dari <strong>Alight Creative / Alight Motion</strong>.</li>
                <li><strong>Jangan diklik:</strong> tekan &amp; tahan tombol/link login lalu pilih <strong>Salin URL</strong>.</li>
                <li>Tempel ke <strong>Langkah 2</strong> dan tekan <strong>Verifikasi &amp; Aktifkan 1-Year VIP</strong>.</li>
              </ol>
            </div>

            <div className="rounded-lg border-2 border-black bg-neutral-50 p-3">
              <p className="font-black text-black mb-1.5">Mode 2 (Buat Akun VIP Instan):</p>
              <p className="text-neutral-800 leading-relaxed">
                Pilih tab <strong>Akun VIP Instan</strong> lalu tekan <strong>Buat Akun AM 1-Year VIP Sekarang</strong>. Simpan email dan password yang muncul, lalu masuk di aplikasi Alight Motion (gunakan tombol <strong>Buka Inbox</strong> ke <span className="font-mono font-bold">mail.tm</span> jika butuh melihat email verifikasi).
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
