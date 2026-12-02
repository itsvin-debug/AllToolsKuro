---
name: kinetic-lyric-motion
description: Studio motion graphics rules for Kinetic Lyric Studio: Cinematic Code-as-Lyrics IDE Film, deterministic 120Hz spring camera rig, Text Direction engine, Video Reference CV gatekeeper, Audio-Lyric Vocal Alignment, and native 1080p 60fps video export.
---

# Kinetic Lyric Studio - Cinematic Code-Lyrics Motion Rules

Rulebook ini menjadi otak langsung bagi runtime web `Kinetic Lyric Studio` (`skillConfig.js`, `skillBridge.js`, `lyricToCodeCompiler.js`, `textDirectionEngine.js`, `videoRefAnalyzer.js`, `audioLyricVerifier.js`, `cameraRig.js`, `sceneRenderers.js`, `videoExporter.js`) serta panduan pembuatan JSON koreografi oleh AI eksternal.

## 1. Blacklist Visual AI Slop (Larangan Keras)
Seluruh renderer di kanvas 2D WAJIB bebas dari artefak visual AI slop:
1. DILARANG menggambar lingkaran atau orb gradasi buram di tengah layar.
2. DILARANG memakai latar gradasi ungu-gelap cyberpunk klise (`#1e1429`, `#2e1065`) atau efek neon pink/cyan murahan.
3. DILARANG menggambar bar equalizer kuning/pelangi generik atau garis gelombang zigzag di tepi bawah layar.
4. DILARANG memasang kotak stabilo kuning di belakang kata lirik.
5. DILARANG merender teks lirik polos statis di tengah layar tanpa struktur kode dan kamera bergerak.

## 2. Estetika & 6 Variasi Gaya Film Kode
Kanvas memakai latar gelap OLED / editorial ultra-bersih (`#050507`, `#090b10`, `#0c0c0d`) atau kertas hangat (`#f3efe6` untuk *Editorial Paper Code*).
Tipografi wajib memakai tumpukan font monospace presisi: `'JetBrains Mono', 'Fira Code', 'Cascadia Code', 'SF Mono', Consolas, monospace`.

Enam variasi gaya resmi (`theme`):
1. `oled-vscode-amber`: latar `#050507`, keyword crimson `#f43f5e`, ident ice-blue `#7dd3fc`, string/cream `#f5f5f4`, kursor amber `#ff7a18`.
2. `tokyo-midnight-ide`: latar `#070a0f`, aksen biru pucat `#93c5fd`, perak `#cbd5e1`, lavender `#c4b5fd`, kursor cyan `#38bdf8`, panduan indentasi tipis.
3. `crimson-terminal-noir`: latar `#040405`, kode monokrom `#e2e8f0`, string merah darah `#ef4444`, garis scan CRT tipis opacity `0.04`, kursor merah `#ef4444`.
4. `matrix-phosphor-clean`: latar karbon `#060907`, shell Unix fosfor hijau-mint `#4ade80` bersih tanpa hujan angka klise.
5. `editorial-paper-code`: mode terang kertas editorial `#f3efe6`, tinta arang `#141413`, aksen terracotta `#c2410c`.
6. `split-diff-cinema`: estetika Git Diff di atas slate `#080b10`, baris lama redup `-`, baris aktif menyala `+` hijau mint `#4ade80`.

## 3. Hukum Virtual Spring Camera Rig (`cameraRig.js`)
Kamera virtual `(camX, camY, camZoom)` disimulasikan deterministik pada `120 Hz` sub-stepping:
- Parameter dasar: `stiffness` (`36 - 86`), `damping` (`11.2 - 16`), menyesuaikan slider **Kehalusan Kamera** dan **Gaya Transisi** (`camera-glide`, `snap-cut`, `zoom-focus`, `glitch-shift`, `vertical-mask`).
- Mengikuti kursor ketik horizontal dengan look-ahead ke kanan, meluncur mulus saat ganti baris dengan *depth fade* baris lama (`1.0 -> 0.12..0.38`), dan melakukan smooth zoom-out `1.45 -> 0.88` pada penutup Integrated Terminal.

## 4. Text Direction & Video Reference DNA
- **Text Direction (`textDirectionEngine.js`):** Parser kata kunci bebas (Indonesia & Inggris) + tag inline per baris (`[zoom:1.5, glitch, color:#38bdf8]`) memetakan maksud pengguna ke parameter kamera, ketikan, kursor, transisi, font, dan outro tanpa menyentuh backend.
- **Video Reference Gatekeeper (`videoRefAnalyzer.js`):** Menilai 18-24 frame via 4 metrik CV (`backgroundUniformity >= 0.45`, `horizontalTextBandScore >= 0.30`, `paletteDisciplineScore`, `motionCoherenceScore`, skor akhir `>= 62%`). Video vlog/alam/non-kode ditolak tegas sebelum ekstraksi palet & ritme DNA.

## 5. Audio Metadata, Vocal Bandpass VAD & Auto-Lirik AI (`audioLyricVerifier.js` & `audioTranscriber.js`)
- Membaca header biner `ID3v2` (`TIT2`, `TPE1`) / atom `MP4` (`©nam`, `©ART`) untuk mencegah salah lagu pada Mode 1.
- Analisis Voice Activity Detection pada pita suara manusia `300 - 3400 Hz` mengekstrak `vocalSegments` nyata, menolak audio bisu/tanpa vokal (`coverage < 12%`) atau kepadatan suku kata mustahil (`< 0.45` atau `> 11.5` suku kata/detik), dan memetakan jadwal pengetikan baris kode tepat di momen masuknya vokal (`alignCuesWithVocalSegments`).
- **Mode 2 (Sound Saja - Unlimited Zero-API-Key):** Mengisolasi & meresample audio secara deterministik di pure-JS linear 16kHz Mono (`extractRaw16kMonoFloat32` + Pass-2 `buildVocalBoosted16kFloat32`, tanpa `OfflineAudioContext` dan tanpa pemblokir VAD sebelum Whisper) di `vocalPreprocessor.js`. Mengeksekusi **Local Browser Whisper (`onnx-community/whisper-base` default / `whisper-tiny`)** via Module Web Worker (`whisperWorker.js`) dengan `device: 'wasm'`, encoder `fp32` (`{ encoder_model: 'fp32', decoder_model_merged: 'q8' }`), `return_timestamps: true` + 2-Pass fallback, serta pembersihan tag inline `♪`/`[Music]` & perbaikan `[start, null]` di `whisperPostProcessor.js`. Mendukung pencarian multi-kandidat `LRCLIB` (`searchMultipleLrcLibCandidates`, max 5 hasil) serta multi-key cloud fallback (`/api/chat` `GROQ_API_KEYS`/`GEMINI_API_KEYS`) tanpa pernah terhenti di `AI_KEY_MISSING`.
- **Anti-Clipping Kanvas (`sceneRenderers.js`):** Membungkus token baris kode di dalam `safePaddingX = width * 0.065` via `wrapTokensToVisualRows()` dan mengunci posisi kiri viewport kode agar aman di rasio portrait 9:16 mobile maupun export 1080p.

## 6. Stopword-Free Poetic Code & 1080p Export
- Pembangkit identifier `lyricToCodeCompiler.js` menyaring seluruh keyword bahasa kode serta stopword Inggris & Indonesia agar modul `import` dan fungsi selalu puitis (nol `if_val`).
- Export berjalan pada Offscreen Canvas native (`1080x1920`, `1080x1080`, `1920x1080`) di `60 FPS`, `14 Mbps` video, dan `256 kbps` audio.
