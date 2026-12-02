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
  Lock
} from 'lucide-react';
import CosmicBackButton from '../../shared/components/CosmicBackButton';
import { copyTextToClipboard, readClipboardText } from '../../shared/utils/clipboard';
import {
  getOrCreateAmDeviceId,
  normalizeGmailInput,
  isValidGmailAddress,
  sanitizeMagicLinkInput,
  validateMagicLinkDetails,
  loadStoredAmActivation,
  saveStoredAmActivation,
  clearStoredAmActivation,
  formatResetCountdown,
  formatResetCountdown as formatCompactCountdown,
  formatValidUntilLabel,
  getAmEmailResetSchedule,
  isAmEmailQuotaError,
  fetchAmLimitStatus,
  requestAmMagicLink,
  verifyAmMagicLink
} from './amPremiumHelper';

export default function AmPremiumView({ onBack, onShowToast }) {
  const [deviceId] = useState(() => getOrCreateAmDeviceId());
  const [limitData, setLimitData] = useState(null);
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
  const [sendCooldownSec, setSendCooldownSec] = useState(0);
  const [step1Status, setStep1Status] = useState({ type: '', message: '' });
  const [emailQuotaNotice, setEmailQuotaNotice] = useState(null);
  const [step2Status, setStep2Status] = useState({ type: '', code: '', message: '' });
  const [copiedOrder, setCopiedOrder] = useState(false);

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
        setServerDeviceLocked(Boolean(res.deviceLocked));
        setServerUnlockAt(res.deviceUnlockAt || res.limit?.reset_at || null);

        const activeLocal = loadStoredAmActivation(syncedNow, res.limit?.reset_at || null);
        setStoredActivation(activeLocal);
      } catch (err) {
        setLimitError(err.message || 'Gagal memuat status kuota server.');
        const errCode = err.data?.code;
        if (errCode === 'MISSING_SERVER_ENV' || errCode === 'INVALID_SERVER_ENV_FORMAT') {
          setLimitErrorMeta({
            code: errCode,
            checkedVars: Array.isArray(err.data.checkedVars)
              ? err.data.checkedVars
              : ['API_KEYAMPRO', 'DSMOTION_API_KEY']
          });
        }
      } finally {
        if (!silent) setLimitLoading(false);
      }
    },
    [deviceId, applyServerTimeOffset]
  );

  // Hitung sisa kuota global dan status kunci perangkat terhadap waktu server tersinkron
  const quotaSummary = useMemo(() => {
    const freeLeft = Number.isFinite(Number(limitData?.free_left)) ? Number(limitData.free_left) : 0;
    const freeTotal = Number.isFinite(Number(limitData?.free_total)) ? Number(limitData.free_total) : 0;
    const paidLeft = Number.isFinite(Number(limitData?.paid_left)) ? Number(limitData.paid_left) : 0;
    const totalLeft = Number.isFinite(Number(limitData?.total)) ? Number(limitData.total) : freeLeft + paidLeft;

    const resetAtIso = limitData?.reset_at || serverUnlockAt || storedActivation?.unlockAtIso || null;
    const resetAtMs = resetAtIso ? Date.parse(resetAtIso) : NaN;
    const adjustedNow = nowMs + serverOffsetRef.current;
    const resetRemainingMs = Number.isFinite(resetAtMs) ? Math.max(0, resetAtMs - adjustedNow) : 0;

    const unlockIso = serverUnlockAt || storedActivation?.unlockAtIso || limitData?.reset_at || null;
    const unlockMs = unlockIso ? Date.parse(unlockIso) : NaN;
    const localLockActive = Boolean(storedActivation) && (!Number.isFinite(unlockMs) || adjustedNow < unlockMs);
    const isDeviceLocked = serverDeviceLocked || localLockActive;
    const deviceUnlockRemainingMs = isDeviceLocked && Number.isFinite(unlockMs)
      ? Math.max(0, unlockMs - adjustedNow)
      : resetRemainingMs;

    return {
      totalLeft,
      freeLeft,
      freeTotal,
      resetAtIso,
      resetAtMs,
      resetRemainingMs,
      isDeviceLocked,
      deviceUnlockRemainingMs
    };
  }, [limitData, serverUnlockAt, storedActivation, serverDeviceLocked, nowMs]);

  useEffect(() => {
    loadQuotaAndLockStatus();
  }, [loadQuotaAndLockStatus]);

  // Sinkronisasi kuota otomatis tiap 30 detik saat tab aktif dan ketika kembali fokus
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

  // Muat ulang otomatis saat hitung mundur reset mencapai 0 agar kuota dan kunci perangkat terbarui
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
  const isGlobalQuotaEmpty = Boolean(limitData) && quotaSummary.totalLeft <= 0;
  const emailResetSchedule = useMemo(
    () => getAmEmailResetSchedule(nowMs + serverOffsetRef.current),
    [nowMs]
  );

  const focusStep2Entry = useCallback(() => {
    step2CardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => {
      if (!isGmailValid) {
        step2GmailInputRef.current?.focus();
      } else {
        linkInputRef.current?.focus();
      }
    }, 150);
  }, [isGmailValid]);

  const canSubmitSend =
    !limitLoading &&
    isGmailValid &&
    !isGlobalQuotaEmpty &&
    !quotaSummary.isDeviceLocked &&
    !isSending &&
    !isVerifying &&
    sendCooldownSec <= 0;

  const canSubmitVerify =
    !limitLoading &&
    isGmailValid &&
    isMagicLinkValid &&
    !isGlobalQuotaEmpty &&
    !quotaSummary.isDeviceLocked &&
    !isSending &&
    !isVerifying;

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
      setStep1Status({ type: '', message: '' });
      setEmailQuotaNotice(null);
      setStep2Status({ type: '', code: '', message: '' });

      try {
        const res = await requestAmMagicLink({ gmail: normalizedGmail, deviceId });
        if (res.limit) setLimitData(res.limit);
        setGmail(res.email || normalizedGmail);
        setSendCooldownSec(Number(res.cooldownSec) || 15);
        setEmailQuotaNotice(null);
        setStep1Status({
          type: 'success',
          message: res.message || `Magic Link dikirim ke ${normalizedGmail}. Cek Kotak Masuk atau Spam Gmail.`
        });
        onShowToast?.({ type: 'success', message: 'Magic Link Alight Motion berhasil dikirim.' });

        setTimeout(() => {
          step2CardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          linkInputRef.current?.focus();
        }, 120);
      } catch (err) {
        if (err.data?.limit) setLimitData(err.data.limit);
        if (err.data?.deviceLocked) {
          setServerDeviceLocked(true);
          if (err.data.deviceUnlockAt) setServerUnlockAt(err.data.deviceUnlockAt);
        }
        if (Number(err.data?.cooldownSec) > 0) {
          setSendCooldownSec(Number(err.data.cooldownSec));
        }

        if (isAmEmailQuotaError(err)) {
          const liveSchedule = getAmEmailResetSchedule(Date.now() + serverOffsetRef.current);
          setEmailQuotaNotice({
            resetHourWib: err.data?.resetHourWib || liveSchedule.resetHourWib,
            recommendedRetryWib: err.data?.recommendedRetryWib || liveSchedule.recommendedRetryWib
          });
          setStep1Status({ type: '', message: '' });
          onShowToast?.({
            type: 'warning',
            message: `Pengiriman email Alight Motion sedang penuh. Coba lagi ${liveSchedule.whenLabel}.`
          });
        } else {
          setEmailQuotaNotice(null);
          setStep1Status({
            type: 'error',
            message: err.message || 'Gagal mengirim Magic Link.'
          });
          onShowToast?.({ type: 'error', message: err.message || 'Gagal mengirim Magic Link.' });
        }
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
      const cleaned = sanitizeMagicLinkInput(res.text);
      setMagicLink(cleaned);
      setStep2Status({ type: '', code: '', message: '' });
      onShowToast?.({ type: 'success', message: 'URL Magic Link ditempel dan dirapikan dari clipboard.' });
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
          code: 'VERIF_INVALID_GMAIL',
          message: 'Isi Gmail Tujuan Aktivasi dengan alamat @gmail.com yang aktif.'
        });
        step2GmailInputRef.current?.focus();
        return;
      }
      if (!isMagicLinkValid) {
        setStep2Status({
          type: 'error',
          code: 'VERIF_INVALID_LINK',
          message: linkValidation.message || 'Magic Link wajib diawali https:// dari domain Alight Motion dan menyertakan parameter oobCode= atau link=.'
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
        const unlockAtIso = res.deviceUnlockAt || res.limit?.reset_at || null;
        setServerDeviceLocked(true);
        setServerUnlockAt(unlockAtIso);

        const saved = saveStoredAmActivation({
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

  const handleCopyOrderId = useCallback(
    async (orderId) => {
      const res = await copyTextToClipboard(orderId);
      if (res.success) {
        setCopiedOrder(true);
        onShowToast?.({ type: 'success', message: 'Order ID disalin ke clipboard.' });
        setTimeout(() => setCopiedOrder(false), 1800);
      } else {
        onShowToast?.({ type: 'error', message: res.message || 'Gagal menyalin Order ID.' });
      }
    },
    [onShowToast]
  );

  const activeUserData = storedActivation?.userData || null;

  return (
    <div className="w-full max-w-3xl mx-auto px-3.5 sm:px-6 py-4 sm:py-8 flex flex-col gap-4 overflow-x-hidden">
      {/* Header navigasi kembali */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CosmicBackButton onBack={onBack} />
        <span className="text-[11px] font-mono font-black px-2.5 py-1 rounded-md border-2 border-black bg-amber-200 text-black shadow-[2px_2px_0px_#000000]">
          1-YEAR VIP PRO
        </span>
      </div>

      {/* Judul halaman */}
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
              Aktivasi status 1-Year VIP Pro akun Alight Motion melalui Magic Link Gmail dengan pantauan kuota harian.
            </p>
          </div>
        </div>
      </header>

      {/* Panel Status Kuota Global & Hitung Mundur Real-Time */}
      <section
        aria-label="Status Kuota Global dan Jatah Perangkat"
        className="rounded-xl border-2 border-black bg-white p-4 sm:p-5 shadow-[3px_3px_0px_#000000] flex flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-2 border-b-2 border-black/10 pb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="w-4 h-4 text-black shrink-0 stroke-[2.4]" />
            <h2 className="text-xs sm:text-sm font-black uppercase tracking-wide text-black">
              Status Kuota Aktivasi Hari Ini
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
          <div className="p-3.5 rounded-lg border-2 border-black bg-red-50 text-red-950 flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs sm:text-sm font-semibold min-w-0">
                <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                <span className="break-words">{limitError}</span>
              </div>
              <button
                type="button"
                onClick={() => loadQuotaAndLockStatus({ fresh: true })}
                className="min-h-[44px] px-4 py-2 rounded-lg border-2 border-black bg-white hover:bg-neutral-100 text-black font-bold text-xs cursor-pointer shrink-0 shadow-[2px_2px_0px_#000000] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
              >
                Coba Muat Ulang
              </button>
            </div>
            {(limitErrorMeta?.code === 'MISSING_SERVER_ENV' || limitErrorMeta?.code === 'INVALID_SERVER_ENV_FORMAT') && (
              <div className="rounded-md border border-black/30 bg-white px-3 py-2 text-[11px] font-mono text-black break-words">
                <span className="font-black">Diagnostik ({limitErrorMeta.code}):</span>{' '}
                Variabel diperiksa: {limitErrorMeta.checkedVars.join(', ')}. Pastikan Environment Variable bersih (tanpa spasi/kutip/baris baru), aktif pada Scope Production di Vercel, lalu jalankan Redeploy.
              </div>
            )}
          </div>
        )}

        {limitData && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Angka kuota global */}
            <div
              className={`rounded-lg border-2 border-black p-3.5 flex flex-col justify-between gap-1.5 ${
                quotaSummary.totalLeft > 0 ? 'bg-emerald-50 text-emerald-950' : 'bg-red-50 text-red-950'
              }`}
            >
              <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-800">
                Sisa Kuota Global Hari Ini
              </span>
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="text-2xl sm:text-3xl font-black font-mono leading-none">
                  {quotaSummary.totalLeft}
                </span>
                <span className="text-sm sm:text-base font-extrabold">
                  / {quotaSummary.freeTotal || quotaSummary.totalLeft} Tersisa
                </span>
              </div>
              <p className="text-xs font-semibold text-neutral-800 mt-0.5">
                {quotaSummary.totalLeft > 0
                  ? 'Kuota tersedia untuk dipakai sekarang.'
                  : 'Kuota global hari ini habis. Tunggu waktu reset.'}
              </p>
            </div>

            {/* Countdown & Jatah Perangkat */}
            <div className="rounded-lg border-2 border-black bg-neutral-50 p-3.5 flex flex-col justify-between gap-2 text-black">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-700 block">
                  Reset Kuota Berikutnya
                </span>
                <p className="text-sm sm:text-base font-black font-mono mt-1 text-black break-words">
                  {quotaSummary.resetAtIso
                    ? formatResetCountdown(quotaSummary.resetRemainingMs)
                    : 'Menunggu jadwal server'}
                </p>
              </div>

              <div className="pt-2 border-t border-black/15 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold text-neutral-700">Jatah Perangkat:</span>
                {quotaSummary.isDeviceLocked ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border-2 border-black bg-amber-200 text-black text-[11px] font-black">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>
                      Sudah Digunakan Hari Ini • Terbuka dalam{' '}
                      {formatCompactCountdown(quotaSummary.deviceUnlockRemainingMs, { compact: true })}
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border-2 border-black bg-emerald-200 text-black text-[11px] font-black">
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                    <span>Tersedia (1x / Hari)</span>
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {limitError && limitData && (
          <p className="text-xs font-semibold text-red-800 bg-red-50 border border-red-400 rounded-md px-3 py-2">
            {limitError}
          </p>
        )}
      </section>

      {/* Banner Peringatan Keamanan (Selalu Terlihat) */}
      <aside
        aria-label="Peringatan Keamanan Akun Gmail"
        className="rounded-xl border-2 border-black bg-amber-100 p-3.5 sm:p-4 shadow-[3px_3px_0px_#000000] flex items-start gap-3 text-amber-950"
      >
        <ShieldAlert className="w-5 h-5 text-black shrink-0 mt-0.5 stroke-[2.2]" />
        <div className="text-xs sm:text-sm font-semibold leading-relaxed">
          <p className="font-black text-black mb-0.5">Peringatan Keamanan Penting</p>
          <p>
            Demi keamanan, WAJIB gunakan akun Gmail baru/khusus (jangan pakai Gmail utama/pribadi). Magic Link hanya untuk aktivasi akun Alight Motion baru atau kosong.
          </p>
        </div>
      </aside>

      {/* Accordion Panduan Lengkap & Persiapan */}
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
              Syarat dan 4 langkah aktivasi akun AM Premium
            </span>
          </div>
          <ChevronDown
            className={`w-5 h-5 text-black shrink-0 transition-transform duration-200 ${
              guideOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {guideOpen && (
          <div className="px-4 pb-4 pt-3 border-t-2 border-black flex flex-col gap-3.5 text-xs sm:text-sm text-neutral-900">
            <div className="rounded-lg border-2 border-black bg-neutral-50 p-3">
              <p className="font-black text-black mb-1.5">Apa yang Dibutuhkan:</p>
              <ul className="list-disc pl-5 space-y-1 text-neutral-800">
                <li>Aplikasi Alight Motion versi terbaru di HP Anda.</li>
                <li>1 alamat Gmail baru/khusus yang aktif serta bisa membuka Kotak Masuk atau Spam.</li>
                <li>Koneksi internet stabil hingga proses verifikasi selesai.</li>
              </ul>
            </div>

            <div>
              <p className="font-black text-black mb-2">
                Langkah Mengubah Akun Biasa Menjadi Premium:
              </p>
              <ol className="space-y-2">
                <li className="rounded-lg border border-black/25 bg-white p-2.5">
                  <span className="font-black text-black">1.</span> Masukkan alamat Gmail di <strong>Langkah 1</strong> lalu tekan <strong>Kirim Magic Link</strong>. Jika pengiriman via web sedang penuh, Anda tetap bisa langsung meminta email login dari aplikasi <strong>Alight Motion di HP</strong> (pilih <em>Masuk dengan Email</em>) lalu langsung menuju <strong>Langkah 2</strong>.
                </li>
                <li className="rounded-lg border border-black/25 bg-white p-2.5">
                  <span className="font-black text-black">2.</span> Buka aplikasi Gmail (cek Kotak Masuk atau folder Spam) dan cari email masuk dari <strong>Alight Motion</strong> / <strong>Alight Creative</strong>.
                </li>
                <li className="rounded-lg border-2 border-black bg-amber-50 p-2.5">
                  <span className="font-black text-black">3. PENTING:</span> Jangan langsung mengklik tombol login di email! <strong>Tekan & tahan</strong> tombol/link autentikasi tersebut lalu pilih <strong>Salin URL (Copy Link)</strong>.
                </li>
                <li className="rounded-lg border border-black/25 bg-white p-2.5">
                  <span className="font-black text-black">4.</span> Kembali ke halaman ini, isi/pastikan Gmail Tujuan Aktivasi serta tempel link di <strong>Langkah 2</strong>, lalu tekan <strong>Aktifkan AM Premium (Pakai 1 Limit)</strong>. Setelah status <strong>ACTIVE (1-Year VIP Pro)</strong> muncul, login ke aplikasi Alight Motion memakai Gmail tersebut.
                </li>
              </ol>
            </div>
          </div>
        )}
      </section>

      {/* Kartu Hasil Aktivasi Sukses (atau Banner Kunci Perangkat Siklus Ini) */}
      {activeUserData && (
        <section
          aria-label="Hasil Aktivasi AM Premium"
          className="rounded-xl border-2 border-black bg-emerald-100 p-4 sm:p-5 shadow-[3px_3px_0px_#000000] flex flex-col gap-3 text-black"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-black/20 pb-2.5">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-800 shrink-0 stroke-[2.4]" />
              <h2 className="text-sm sm:text-base font-black text-black">
                Status Aktivasi: ACTIVE • PREMIUM
              </h2>
            </div>
            <span className="text-[11px] font-mono font-black px-2 py-0.5 rounded border-2 border-black bg-emerald-300 text-black">
              1-YEAR VIP PRO
            </span>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs sm:text-sm">
            <div className="rounded-lg border-2 border-black bg-white p-3 min-w-0">
              <dt className="text-[11px] font-bold uppercase text-neutral-600">Paket</dt>
              <dd className="font-black text-black mt-0.5 break-words">
                {activeUserData.planName || '1-Year VIP Pro'}
              </dd>
            </div>

            <div className="rounded-lg border-2 border-black bg-white p-3 min-w-0">
              <dt className="text-[11px] font-bold uppercase text-neutral-600">Email</dt>
              <dd className="font-bold text-black mt-0.5 break-all">
                {activeUserData.email || '-'}
              </dd>
            </div>

            <div className="rounded-lg border-2 border-black bg-white p-3 min-w-0 flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <dt className="text-[11px] font-bold uppercase text-neutral-600">Order ID</dt>
                <dd className="font-mono font-black text-black mt-0.5 break-all">
                  {activeUserData.orderId || '-'}
                </dd>
              </div>
              {activeUserData.orderId && (
                <button
                  type="button"
                  onClick={() => handleCopyOrderId(activeUserData.orderId)}
                  className="min-h-[44px] px-3 py-2 rounded-lg border-2 border-black bg-neutral-100 hover:bg-neutral-200 text-black font-bold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer shadow-[1.5px_1.5px_0px_#000000] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedOrder ? 'Tersalin' : 'Salin'}</span>
                </button>
              )}
            </div>

            <div className="rounded-lg border-2 border-black bg-white p-3 min-w-0">
              <dt className="text-[11px] font-bold uppercase text-neutral-600">Berlaku Sampai</dt>
              <dd className="font-bold text-black mt-0.5 break-words">
                {formatValidUntilLabel(activeUserData.validUntil)}
              </dd>
            </div>
          </dl>

          <p className="text-xs font-semibold text-emerald-950 bg-white/80 rounded-lg border border-black/20 p-3 leading-relaxed">
            Buka aplikasi Alight Motion di HP Anda, masuk menggunakan akun Gmail <strong>{activeUserData.email || 'yang baru diaktivasi'}</strong>, lalu cek menu Profil / Langganan untuk memastikan lencana VIP Pro sudah aktif.
          </p>
        </section>
      )}

      {!activeUserData && quotaSummary.isDeviceLocked && (
        <div className="rounded-xl border-2 border-black bg-amber-50 p-4 shadow-[3px_3px_0px_#000000] flex items-start gap-3 text-black">
          <Lock className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="text-xs sm:text-sm font-semibold leading-relaxed">
            <p className="font-black">Jatah Perangkat Hari Ini Sudah Terpakai</p>
            <p className="mt-0.5 text-neutral-800">
              Setiap perangkat dibatasi 1x aktivasi sukses per siklus harian. Tombol akan terbuka otomatis dalam{' '}
              <span className="font-mono font-black">
                {formatResetCountdown(quotaSummary.deviceUnlockRemainingMs)}
              </span>.
            </p>
          </div>
        </div>
      )}

      {/* Langkah 1: Form Kirim Magic Link */}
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
              if (step1Status.message) setStep1Status({ type: '', message: '' });
              if (emailQuotaNotice) setEmailQuotaNotice(null);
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

        {emailQuotaNotice && (
          <div
            role="status"
            className="rounded-xl border-2 border-black bg-amber-50 p-3.5 sm:p-4 shadow-[3px_3px_0px_#000000] flex flex-col gap-3 text-black min-w-0"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-900 shrink-0 mt-0.5 stroke-[2.3]" />
              <div className="min-w-0 flex-1">
                <h3 className="text-xs sm:text-sm font-black text-black leading-snug">
                  Pengiriman Email Login Alight Motion Sedang Penuh
                </h3>
                <p className="text-xs text-amber-950 mt-1 leading-relaxed font-medium">
                  Bukan kesalahan email Anda. Server resmi Alight Motion membatasi jumlah pengiriman email Magic Link per hari, dan kuota pengiriman mereka hari ini sudah penuh.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-lg border-2 border-black bg-white p-2.5 min-w-0">
                <span className="text-[11px] font-bold uppercase text-neutral-700 block">
                  Biasanya Kembali Bisa
                </span>
                <p className="font-black text-black mt-0.5 break-words">
                  Setiap hari setelah reset pukul {emailQuotaNotice.resetHourWib || '15.00 WIB'}
                </p>
              </div>

              <div className="rounded-lg border-2 border-black bg-amber-200 p-2.5 min-w-0">
                <span className="text-[11px] font-bold uppercase text-amber-950 block">
                  Disarankan Coba Lagi
                </span>
                <p className="font-black text-black mt-0.5 break-words">
                  {emailResetSchedule.shortTarget}{' '}
                  <span className="font-semibold italic">({emailResetSchedule.remainingLabel})</span>
                </p>
              </div>
            </div>

            <div className="rounded-lg border-2 border-black bg-white p-3 flex flex-col gap-2.5">
              <p className="text-xs font-semibold text-neutral-900 leading-relaxed">
                <strong>Alternatif Cepat:</strong> Buka aplikasi Alight Motion di HP → pilih Masuk dengan Email → buka email dari Alight Creative di Gmail → tekan & tahan tombol &apos;Login ke Alight Creative&apos; lalu pilih Salin URL (JANGAN dibuka di aplikasi AM), kemudian tempel langsung di Langkah 2 di bawah.
              </p>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={focusStep2Entry}
                  className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 rounded-lg border-2 border-black bg-black text-white font-bold text-xs shrink-0 cursor-pointer hover:bg-neutral-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                >
                  Langsung ke Langkah 2
                </button>
              </div>
            </div>
          </div>
        )}

        {step1Status.message && !emailQuotaNotice && (
          <div
            role="status"
            className={`rounded-lg border-2 border-black p-3 text-xs sm:text-sm font-semibold flex items-start gap-2 ${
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
            <span className="break-words">{step1Status.message}</span>
          </div>
        )}
      </form>

      {/* Langkah 2: Tempel Magic Link & Verifikasi Aktivasi (Mandiri tanpa tergantung Langkah 1) */}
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
                Tempel Magic Link & Aktivasi
              </h2>
            </div>
            <p className="text-xs text-neutral-700 mt-1 font-medium leading-relaxed">
              Dapat langsung dipakai mandiri menggunakan Gmail serta Magic Link dari aplikasi Alight Motion di HP tanpa harus sukses di Langkah 1.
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
                isGmailValid
                  ? 'bg-emerald-200 text-black'
                  : 'bg-amber-200 text-black'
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
              if (step1Status.message) setStep1Status({ type: '', message: '' });
              if (step2Status.message) setStep2Status({ type: '', code: '', message: '' });
            }}
            placeholder="contoh@gmail.com (sinkron otomatis dengan Langkah 1)"
            className="w-full min-h-[44px] px-3 py-2 rounded-lg border-2 border-black bg-white text-black text-base sm:text-sm font-semibold placeholder:text-neutral-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
          />
          {gmailHasValue && !isGmailValid && (
            <p className="text-xs font-bold text-red-800">
              Gunakan alamat @gmail.com yang valid sesuai akun penerima Magic Link.
            </p>
          )}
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
            placeholder="https://alight-creative.firebaseapp.com/__/auth/links?link=..."
            className="w-full min-h-[96px] p-3 rounded-lg border-2 border-black bg-white text-black text-base sm:text-sm font-mono break-all placeholder:text-neutral-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
          />

          {linkHasValue && !isMagicLinkValid && (
            <p className="text-xs font-bold text-red-800 break-words">
              {linkValidation.message ||
                'Link harus diawali https:// dari domain Alight Motion / Firebase serta memuat token autentikasi (oobCode= atau link=).'}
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
            <span>Aktifkan AM Premium (Pakai 1 Limit)</span>
          )}
        </button>

        {step2Status.message && (
          <div
            role={step2Status.type === 'error' ? 'alert' : 'status'}
            className={`rounded-lg border-2 border-black p-3 text-xs sm:text-sm font-semibold flex flex-col gap-2 min-w-0 ${
              step2Status.type === 'success'
                ? 'bg-emerald-50 text-emerald-950'
                : 'bg-red-50 text-red-950'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {step2Status.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-800" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
              )}
              <span className="break-words min-w-0 flex-1">{step2Status.message}</span>
            </div>

            {step2Status.code === 'VERIF_UPSTREAM_UNAVAILABLE' && (
              <p className="text-xs font-medium text-red-950 bg-white/80 rounded-md border border-black/20 px-2.5 py-2 leading-relaxed">
                Catatan: Jika Anda menyalin link dari aplikasi Alight Motion Android dan terus ditolak server DSMOTION, kemungkinan server verifikasi hanya menerima link dari sesi Web Auth saat /api/send kembali normal setelah reset pukul {emailResetSchedule.recommendedRetryWib}.
              </p>
            )}

            {step2Status.code === 'VERIF_INVALID_LINK' && (
              <p className="text-xs font-medium text-red-950 bg-white/80 rounded-md border border-black/20 px-2.5 py-2 leading-relaxed">
                Tips: Pastikan Anda meminta link baru, menyalin URL dari Gmail tanpa membuka link tersebut ke aplikasi Alight Motion, serta menggunakan Gmail Tujuan Aktivasi yang sama dengan email penerima.
              </p>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
