import React, { useState, useEffect } from 'react';
import { SplashScreen } from './features/splash';
import { WelcomeScreen } from './features/dashboard';
import { ConverterScreen } from './features/media-downloader';
import { LinkToDocScreen } from './features/link-to-doc';
import { ImageToLinkScreen } from './features/image-to-link';
import { PhotoStudioScreen } from './features/photo-studio';
import { VideoStudioScreen } from './features/video-studio';
import { VideoTrimmerScreen } from './features/video-trimmer';
import { BgRemoverScreen } from './features/bg-remover';
import { LinkResolverScreen } from './features/link-resolver';
import { JjFinderScreen } from './features/jj-finder';
import { AnimeFinderScreen } from './features/anime-finder';
import { ManhwaFinderScreen } from './features/manhwa-finder';
import { IpCheckerScreen } from './features/ip-checker';
import { TiktokStalkerScreen } from './features/social-stalker';
import { WaViewOnceView } from './features/wa-vault';
import { WaSoundStickerView } from './features/wa-sound-sticker';
import { CodeToVideoView } from './features/code-to-video';
import { AmPremiumView } from './features/am-premium';
import { LyricMotionView } from './features/lyric-motion';
import { PngToPdfScreen } from './features/png-to-pdf';
import { MediaCompressorScreen } from './features/media-compressor';
import { QrStudioScreen } from './features/qr-studio';
import { AudioMergerScreen } from './features/audio-merger';
import { GalleryScreen } from './features/gallery';
import { HistoryScreen } from './features/history';
import { SettingsScreen } from './features/settings';
import { AiKuroWidget } from './features/kurobot';
import FallingLeavesBackground from './shared/components/FallingLeavesBackground';
import CyberGridBackground from './shared/components/CyberGridBackground';
import Navbar from './shared/components/Navbar';
import MobileBottomNav from './shared/components/MobileBottomNav';
import Toast from './shared/components/Toast';
import Footer from './shared/components/Footer';
import ErrorBoundary from './shared/components/ErrorBoundary';
import { TOOL_NAMES_BY_ID } from './shared/config/toolsRegistry';
import { getSettings, saveSettings, logHistoryItem, isToolLocked, isAdminAuthenticated } from './shared/utils/storageService';

// Kamus nama alat untuk logging riwayat aktivitas
const TOOL_NAMES = TOOL_NAMES_BY_ID;

export default function App() {
  const [currentScreen, setCurrentScreen] = useState('welcome');
  const [qrInitialUrl, setQrInitialUrl] = useState('');
  const [activePlatform, setActivePlatform] = useState('tiktok');
  
  // Pengaturan dinamis aplikasi
  const [settings, setSettings] = useState(() => getSettings());
  const [toast, setToast] = useState({ message: null, type: 'info' });

  // Menerapkan tema dinamis ke elemen root (HTML)
  useEffect(() => {
    const root = document.documentElement;

    // Dark Mode / Light Mode
    if (settings.darkMode) {
      root.classList.add('dark');
      root.classList.remove('light');
      localStorage.setItem('kuro_theme', 'dark');
    } else {
      root.classList.remove('dark');
      root.classList.add('light');
      localStorage.setItem('kuro_theme', 'light');
    }

    // Atribut kustom untuk Font, Text Size, Corner Style, Compact Mode, Border, Shadow, dan Accent
    root.setAttribute('data-font', settings.fontFamily || 'Inter');
    root.setAttribute('data-text-size', settings.textSize || 'normal');
    root.setAttribute('data-corner', settings.cornerStyle || 'rounded');
    root.setAttribute('data-compact', settings.compactMode ? 'true' : 'false');
    root.setAttribute('data-border', settings.borderThickness || 'normal');
    root.setAttribute('data-shadow', settings.shadowOffset || 'hard');
    root.setAttribute('data-accent', settings.accentColor || 'monochrome');
    root.setAttribute('data-anim-speed', settings.animationSpeed || 'normal');
  }, [settings]);

  // Fungsi pembaruan pengaturan
  const handleUpdateSettings = (partial) => {
    setSettings(prev => {
      const updated = saveSettings({ ...prev, ...partial });
      return updated;
    });
  };

  const handleShowToast = (msg, type = 'info') => {
    if (typeof msg === 'object' && msg !== null) {
      setToast({
        message: msg.message ? String(msg.message) : JSON.stringify(msg),
        type: msg.type || type
      });
    } else {
      setToast({ message: msg ? String(msg) : null, type });
    }
  };

  // Navigasi layar & pencatatan riwayat alat
  const handleNavigate = (screenId) => {
    // Validasi apakah fitur sedang dikunci oleh Admin untuk perbaikan
    const isAdminUser = isAdminAuthenticated();
    if (!isAdminUser && isToolLocked(screenId)) {
      handleShowToast(
        settings.language === 'en'
          ? 'This feature is currently locked by Admin for maintenance.'
          : 'Fitur ini sedang dikunci oleh Admin untuk tahap perbaikan dan tidak dapat diakses.'
      );
      setCurrentScreen('welcome');
      return;
    }

    setCurrentScreen(screenId);

    // Jika masuk ke salah satu alat, catat ke riwayat
    if (TOOL_NAMES[screenId]) {
      logHistoryItem({
        toolId: screenId,
        toolName: TOOL_NAMES[screenId],
        action: settings.language === 'en' ? 'Opened utility studio' : 'Membuka studio utilitas'
      });
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (currentScreen === 'splash') {
    return <SplashScreen onEnter={() => handleNavigate('welcome')} />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#fafafa] text-black font-sans selection:bg-black selection:text-white relative overflow-x-hidden">
      
      {/* Toast Notifikasi Feedback Instan */}
      <Toast 
        message={toast.message} 
        type={toast.type}
        onClose={() => setToast({ message: null, type: 'info' })} 
      />

      {/* Background Visual FX: Sakura Falling, Cyber Grid, atau Off (juga dihormati oleh opsi hideAnimations) */}
      {!settings.hideAnimations && settings.backgroundFx !== 'off' && (
        (settings.backgroundFx === 'grid') ? (
          <CyberGridBackground />
        ) : (
          <FallingLeavesBackground />
        )
      )}

      {/* Konten Halaman (Lapisan Depan z-10 agar menutup animasi latar) */}
      <div className="relative z-10 flex flex-col flex-1 pb-20 md:pb-6">
        
        {/* Top Header Navigation (Berisi navigasi desktop di dekat tombol cari) */}
        <Navbar
          currentScreen={currentScreen}
          onSelectTool={(toolId) => handleNavigate(toolId)}
          onGoHome={() => handleNavigate('welcome')}
          onNavigate={(target) => handleNavigate(target)}
          settings={settings}
        />

        {/* Screen Routing */}
        <div className="flex-1 flex flex-col">
          <ErrorBoundary lang={settings.language || 'id'} onReset={() => handleNavigate('welcome')}>
            {/* 1. Halaman Utama (Welcome) */}
          {currentScreen === 'welcome' && (
            <WelcomeScreen
              theme={settings.darkMode ? 'dark' : 'light'}
              lang={settings.language || 'id'}
              onSelectPlatform={(platformId) => {
                setActivePlatform(platformId);
                handleNavigate('downloader');
              }}
              onOpenTool={(toolId) => handleNavigate(toolId)}
              onShowToast={handleShowToast}
            />
          )}

          {/* 2. Galeri Hasil Karya (Gallery) */}
          {currentScreen === 'gallery' && (
            <GalleryScreen
              onBack={() => handleNavigate('welcome')}
              onOpenTool={(toolId) => handleNavigate(toolId)}
              lang={settings.language || 'id'}
              onShowToast={handleShowToast}
            />
          )}

          {/* 3. Riwayat Penggunaan (History) */}
          {currentScreen === 'history' && (
            <HistoryScreen
              onBack={() => handleNavigate('welcome')}
              onOpenTool={(toolId) => handleNavigate(toolId)}
              lang={settings.language || 'id'}
              onShowToast={handleShowToast}
            />
          )}

          {/* 4. Pengaturan Studio (Settings) */}
          {currentScreen === 'settings' && (
            <SettingsScreen
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
            />
          )}

          {/* ─── 12 ALAT UTILITAS STUDIO ─── */}
          {currentScreen === 'downloader' && (
            <ConverterScreen
              activePlatform={activePlatform}
              onSelectPlatform={(p) => setActivePlatform(p)}
              onBack={() => handleNavigate('welcome')}
              lang={settings.language || 'id'}
              onShowToast={handleShowToast}
            />
          )}

          {currentScreen === 'pngToPdf' && (
            <PngToPdfScreen
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'linkToDoc' && (
            <LinkToDocScreen
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'imageToLink' && (
            <ImageToLinkScreen
              onBack={() => handleNavigate('welcome')}
              onOpenQrStudio={(url) => {
                setQrInitialUrl(url);
                handleNavigate('qrStudio');
              }}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'compressor' && (
            <MediaCompressorScreen
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'qrStudio' && (
            <QrStudioScreen
              initialUrl={qrInitialUrl}
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'audioMerger' && (
            <AudioMergerScreen
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'photoStudio' && (
            <PhotoStudioScreen
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'videoStudio' && (
            <VideoStudioScreen
              onBack={() => handleNavigate('welcome')}
              onOpenTrimmer={() => handleNavigate('videoTrimmer')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'videoTrimmer' && (
            <VideoTrimmerScreen
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'bgRemover' && (
            <BgRemoverScreen
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'jjFinder' && (
            <JjFinderScreen
              theme={settings.darkMode ? 'dark' : 'light'}
              onBack={() => handleNavigate('welcome')}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'resolver' && (
            <LinkResolverScreen
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
            />
          )}

          {currentScreen === 'animeFinder' && (
            <AnimeFinderScreen
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'manhwaFinder' && (
            <ManhwaFinderScreen
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'ipChecker' && (
            <IpCheckerScreen
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'tiktokStalker' && (
            <TiktokStalkerScreen
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'waViewOnce' && (
            <WaViewOnceView
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'waSoundSticker' && (
            <WaSoundStickerView
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'codeToVideo' && (
            <CodeToVideoView
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}

          {currentScreen === 'amPremium' && (
            <AmPremiumView
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
              lang={settings.language || 'id'}
            />
          )}
          {currentScreen === 'lyricMotion' && (
            <LyricMotionView
              onBack={() => handleNavigate('welcome')}
              onShowToast={handleShowToast}
            />
          )}
          </ErrorBoundary>
        </div>

        {/* Footer */}
        <Footer lang={settings.language || 'id'} />
      </div>

      {/* Navigasi Bilah Bawah Khusus Tampilan Layar HP / Mobile */}
      <MobileBottomNav
        currentScreen={currentScreen}
        onNavigate={(target) => handleNavigate(target)}
        settings={settings}
      />

      {/* Asisten Virtual Cerdas AI Kuro (Persona Elaina) */}
      <AiKuroWidget
        currentScreen={currentScreen}
        onNavigateScreen={handleNavigate}
        onOpenTool={handleNavigate}
      />

    </div>
  );
}
