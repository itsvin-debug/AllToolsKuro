# Kuro Studio - Technical Utility Suite

[![Node.js](https://img.shields.io/badge/Node.js-20.x-000000?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-18.x-000000?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-6.x-000000?style=flat-square&logo=vite&logoColor=white)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3.4-000000?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Python](https://img.shields.io/badge/Python-3.11+-000000?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![Vercel](https://img.shields.io/badge/Deployment-Vercel_Serverless-000000?style=flat-square&logo=vercel&logoColor=white)](https://vercel.com/)
[![License](https://img.shields.io/badge/License-MIT-000000?style=flat-square&logo=opensourceinitiative&logoColor=white)](LICENSE)

Kuro Studio adalah suite utilitas digital multi-mesin yang dirancang dengan arsitektur hybrid modern: antarmuka web reaktif berbasis React dan Vite, lapisan serverless API berbasis Node.js pada Vercel, worker Python, serta layanan E2EE WhatsApp real-time (`wa-backend/`). Sistem ini menggabungkan 20 modul produktivitas media (termasuk **Stiker Suara WA** native `#134`, **WA View Once Vault**, dan **Code to Video Studio**), bypass proteksi tautan perantara, konversi dokumen kecerdasan buatan, asisten **KuroBot** dengan Tur 20 Fitur, dan CLI terintegrasi bernama `opkuro`.

---

## 1. Arsitektur Sistem

Arsitektur aplikasi terbagi menjadi tiga komponen utama yang terisolasi dan modular:

```text
+-----------------------------------------------------------------------------------+
|                                  Kuro Client UI                                   |
|             (React 18, Vite, Tailwind CSS, Neobrutalist Design System)            |
+-----------------------------------------------------------------------------------+
                                   |          |
                  HTTP / JSON API  |          |  Web Intent / Deep Links
                                   v          v
+----------------------------------------+  +---------------------------------------+
|          Edge & Serverless API         |  |         Platform Applications         |
|   (Vercel Functions / Node.js Engine)  |  |    (CapCut App, Alight Motion, dll)   |
+----------------------------------------+  +---------------------------------------+
        |                        |
        v                        v
+----------------------+  +---------------------------------------------------------+
| Dedicated Extractors |  |                 Python Backend Workers                  |
| (16 Social Scrapers) |  |   (Safelink Deobfuscation, Kasada Bypass, Deep Scrape)  |
+----------------------+  +---------------------------------------------------------+
```

### Karakteristik Arsitektur
1. **Desain Antarmuka Neobrutalist**: Border tegas 2px hitam, bayangan kontras tanpa blur (`shadow-[3px_3px_0px_#000000]`), layout fluid mobile-first, dan aksesibilitas keyboard lengkap.
2. **Kepatuhan Vercel Serverless (Hobby Plan)**: Seluruh endpoint terdistribusi dalam 11 serverless function mandiri (di bawah ambang batas 12 fungsi Hobby Plan) dengan durasi eksekusi maksimum 15 detik.
3. **Pemisahan Logika Proteksi**: Fitur administratif dilindungi oleh `EnvGuard` di tingkat middleware untuk memastikan repositori publik yang di-fork atau di-clone berjalan aman tanpa membocorkan credential internal.

---

## 2. Katalog Lengkap Modul Utilitas

Berikut adalah daftar modul yang tersedia pada Kuro Studio:

<!-- AUTO-FEATURES-START -->
| ID Fitur | Nama Alat | Kategori | Ringkasan Fungsi Teknis | Status Mesin |
|:---|:---|:---|:---|:---:|
| `downloader` | **Media Downloader** | All-in-One HD | Pengunduh serbaguna untuk mengunduh video, foto slide album, dan audio MP3 tanpa watermark dari TikTok, Instagram, YouTube, dan medsos lainnya dengan kualitas jernih hingga 4K serta opsi 1080p Status WA Anti-Burik agar tidak pecah saat di-upload. | Aktif |
| `jjFinder` | **Cari Link JJ** | Jedag-Jedug Viral | Temukan ribuan sound jedag-jedug viral, preset Alight Motion, dan backsound tren terbaru dengan tautan langsung siap pakai untuk konten kreatifmu. | Aktif |
| `pngToPdf` | **PNG to PDF** | Konversi Dokumen | Satukan banyak file gambar atau foto PNG dan JPG menjadi satu berkas PDF rapi dengan tata letak proporsional dan kualitas visual tajam. | Aktif |
| `linkToDoc` | **Link to PDF/PPT** | Ekstraktor Materi | Ekstrak dokumen kuliah dan materi presentasi dari Scribd atau SlideShare menjadi berkas PDF atau PPT utuh langsung dari tautan web. | Aktif |
| `imageToLink` | **File ke Link** | Hosting Instan | Unggah foto dari perangkatmu dan dapatkan tautan URL publik instan berkecepatan tinggi untuk dibagikan ke mana saja. | Aktif |
| `compressor` | **Kompres Media & PDF** | Hemat Memori | Kecilkan ukuran video, foto, dan dokumen PDF secara signifikan tanpa merusak isi, teks hilang, atau tata letak bergeser. | Aktif |
| `qrStudio` | **QR Code Studio** | Desain Kustom | Studio pembuat kode QR estetik dengan logo kustom, pewarnaan neobrutalist fleksibel, dan resolusi tinggi yang siap dipindai. | Aktif |
| `audioMerger` | **Audio Merger** | Kombinasi Suara | Gabungkan beberapa trek audio atau musik menjadi satu kesatuan alunan utuh dengan perpindahan lagu yang mulus dan jernih. | Aktif |
| `photoStudio` | **Photo Studio** | Filter & Efek | Editor foto instan dengan ragam filter neobrutalist, rotasi, penyesuaian kontras, serta efek grafis artistik untuk mempercantik gambarmu. | Aktif |
| `videoStudio` | **Video Studio** | Studio Kreatif | Editor video praktis untuk mengatur kecepatan pemutaran, mengubah rasio layar 9:16 untuk story dan 16:9 untuk layar lebar, serta filter visual. | Aktif |
| `videoTrimmer` | **Video Trimmer** | Pemotong Presisi | Pangkas detik awal atau akhir klip videomu secara akurat tanpa menurunkan bitrate asli atau merusak kualitas audionya. | Aktif |
| `bgRemover` | **Hapus Background** | AI Background Remover | Hapus latar belakang foto dalam satu kali klik menggunakan kecerdasan AI untuk menghasilkan file PNG transparan yang rapi dan presisi. | Aktif |
| `resolver` | **Safelink & Link Resolver** | Bypass Link & Iklan | Lewati tautan safelink bertingkat (seperti Sfl.gl, SafelinkU, Ouo, Bitly, dll), lewati hitungan detik dan halaman iklan membingungkan untuk langsung mengambil link unduhan asli (Mediafire, Google Drive, Mega, dll) serta mengekstrak seluruh isi bio Linktree secara instan dan 100% aman. | Aktif |
| `animeFinder` | **Rekomendasi Anime** | Database Anime HD | Jelajahi ribuan anime terbaik berdasarkan genre favorit, skor rating MyAnimeList, poster visual resolusi tinggi, dan sinopsis lengkap. | Aktif |
| `manhwaFinder` | **Rekomendasi Manhwa** | Komik Webtoon Korea | Temukan komik Korea (Manhwa) terpopuler dengan filter genre, rating pembaca, cover jernih, dan rangkuman jalan cerita seru. | Aktif |
| `ipChecker` | **IP & DNS Checker** | Analisis Jaringan | Pantau telemetri alamat IP publik, ISP, ASN, koordinat lokasi, dan deteksi VPN/Proxy secara real-time. | Aktif |
| `tiktokStalker` | **Social Media Stalker** | Multi-Platform OSINT | Rekognisi intelijen profil anonim untuk TikTok, Instagram, X (Twitter), dan GitHub tanpa login dan tanpa jejak tayangan. | Aktif |
| `waViewOnce` | **WA View Once Vault** | WA Media Vault | Simpan media sekali lihat (foto & video View Once) WhatsApp secara real-time melalui perangkat tertaut lokal di browser. | Aktif |
| `codeToVideo` | **Code to Video Studio** | 3D Render & MP4 Video | Ubah kode HTML/CSS/JS menjadi video animasi 3D sinematik dengan partikel, awan, dan ekspor MP4/WebM lokal. | Aktif |
| `waSoundSticker` | **Stiker Suara WA** | Native WA Sound Sticker | Studio pembuat stiker suara asli WhatsApp (`#134`) berikon speaker dari foto/video 1:1 (Animated WebP + Ogg/Opus client-side, Zero-Disk) lengkap dengan Multi Video & Antrean campuran. | Aktif |
<!-- AUTO-FEATURES-END -->

### Detail Spesifikasi Modul Inti

#### A. Media Downloader (16 Platform)
Mendukung ekstraksi video resolusi tinggi (hingga 4K Ultra HD), audio MP3 320kbps, dan album carousel multi-slide dari 16 penyedia konten:
- **Platform yang Didukung**: TikTok, Instagram, YouTube, X (Twitter), Spotify, Bilibili, Douyin, Rednote (Xiaohongshu), Threads, Pinterest, Facebook, CapCut, SoundCloud, SnackVideo, Likee, dan Dailymotion.
- **Preset Khusus**: Opsi unduhan 1080p Status WA Anti-Burik dengan optimalisasi kompresi agar tidak mengalami degradasi kualitas saat diunggah ke status WhatsApp.

#### B. Safelink & Shortlink Resolver
Menembus rantai pengalihan berlapis dan timer penundaan iklan:
- **Mekanisme Ekstraksi**: Evaluasi HTTP redirect header (301, 302, 307), parsing DOM HTML untuk script pengalihan (meta refresh, window.location, countdown redirect), dan dekoder payload Base64 otomatis.
- **Dukungan Agregator Bio**: Mendeteksi halaman bio seperti Linktree (`linktr.ee`), mengumpulkan seluruh tautan anak secara agregat, dan menyajikan opsi batch download atau penyalinan sekaligus.

#### C. Cari Link JJ (Jedag-Jedug & CapCut Deep Linking)
Pencari template dan audio pengiring untuk kreator video pendek:
- **Deep Linking Native**: Mengintegrasikan skema URL `capcut://template/detail?template_id={id}&enter_from=template` untuk langsung meluncurkan aplikasi CapCut di perangkat pengguna.
- **Fallback Otomatis**: Jika aplikasi tidak terpasang atau pengguna menggunakan desktop, sistem melakukan fallback otomatis dalam 1.2 detik ke antarmuka web browser.

#### D. Link to Document & Slides
Ekstraktor dokumen materi kuliah dan presentasi:
- **Bypass Proteksi Baca**: Mengunduh dan merekonstruksi dokumen utuh dari Scribd, Canva, dan SlideShare tanpa terhalang paywall login.
- **Pilihan Ekspor**: Mendukung konversi langsung ke format PDF standar penerbitan atau berkas presentasi PPTX yang dapat diedit langsung.

#### E. Kompres Media HD & Dokumen PDF (Multi-Engine)
Optimalisasi berkas media dan dokumen dengan preservasi integritas 100%:
- **Kompres Dokumen PDF**: Menggunakan mesin pemadatan object stream non-destruktif (`pdf-lib`) dengan deduplikasi tabel *cross-reference* (xref) dan pembersihan *redundant dictionary streams*. Dokumen teks, formula, dan vektor font tetap 100% tajam tanpa pergeseran letak halaman.
- **3 Tingkat Kompresi Dokumen**:
  - *Seimbang (Rekomendasi)*: Pemadatan object stream FlateDecode, ukuran hemat tanpa kompromi kualitas teks.
  - *Ekstrem (Ukuran Minimal)*: Optimasi kamus objek mendalam untuk dokumen tebal / arsip hasil scan.
  - *Kualitas Arsip / Legal*: Format bersih bebas bloated revisions untuk skripsi dan berkas hukum.
- **Pratinjau Langsung (Live Preview)**: *Embedded viewer* PDF interaktif di dalam browser sebelum berkas disimpan atau diunduh, lengkap dengan perbandingan ukuran awal vs terkompresi dan badge persentase penghematan.

#### F. Social Media Stalker (Multi-Platform OSINT 4 Platform)
Rekognisi dan intelijen profil media sosial 100% anonim tanpa login dan tanpa jejak tayangan profil (*zero footprint*):
- **TikTok Stalker**: Ekstraksi username murni dari tautan `vt.tiktok.com` / `vm.tiktok.com`, foto profil resolusi penuh, status privat, verified badge, region, tanggal akun dibuat, followers, following, total suka, video, dan bio.
- **Instagram Stalker**: Ekstraksi foto avatar HD asli, nama lengkap, status privat / publik, pengikut, mengikuti, total postingan, serta tautan bio aktif.
- **X / Twitter Stalker**: Penelusuran profil akun X, followers, total tweet, tanggal bergabung, lokasi tertera, badge verifikasi, foto avatar, dan banner sampul resolusi tinggi.
- **GitHub Developer Stalker**: Analisis profil developer open-source, jumlah total stars repositori publik, repositori aktif, followers, following, organisasi perusahaan, website, dan bio portofolio.
- **Animasi Concentric Radar Sweep**: Visualisasi pemindaian interaktif bertema warna masing-masing brand resmi platform.

#### G. IP & DNS Telemetry Checker
Pusat pemantauan jaringan real-time:
- **Analisis Jaringan**: Mendeteksi alamat IP publik (IPv4 / IPv6), nama penyedia layanan internet (ISP), Autonomous System Number (ASN), serta koordinat lokasi geografis.
- **Deteksi Keamanan**: Mengidentifikasi apakah koneksi menggunakan VPN, proxy publik, atau node Tor.

#### H. Stiker Suara WA (Native WhatsApp Audio Sticker Studio)
Studio stiker audio asli WhatsApp (`#134`) yang memproses seluruh media 100% di sisi browser (*client-side*):
- **Protokol Native `#134`**: Mengemas pasangan `StickerMessage` (WebP `1:1` 512×512) + `AudioMessage` (`audio/ogg; codecs=opus` RFC 7845 melalui Web Audio API & remux pure JS) agar muncul sebagai stiker bersuara asli berikon speaker (`🔇`/`🔊`) di WhatsApp.
- **2 Mode Pembuatan Fleksibel**:
  - **Foto/Video + Sound**: Menggabungkan 1 visual foto/video dengan file audio eksternal atau trek suara asli video, dilengkapi validasi file otomatis & preset efek gerak foto.
  - **Multi Video (Batch)**: Memproses hingga 10 video bersuara sekaligus dengan penyuntingan durasi video/audio terpadu, framing, latar belakang, teks meme, dan metadata **Nama Pack WA & Pembuat**.
- **Simulasi Stiker WA Interaktif**: Pratinjau chat 1:1 *real-time* (video *auto-loop* + teks meme + toggle speaker) untuk memeriksa gerak dan potongan audio (hingga **6 detik**) sebelum dikirim.
- **Kompresi WebP Adaptif & Antrean Campuran**: Ekstraksi frame mulus via `requestVideoFrameCallback` dengan batas ukuran aman WhatsApp `<= 470 KB` serta antrean sequential hingga 15 item campuran langsung ke chat WA pribadi via Kode Pairing atau QR.

#### I. KuroBot (Asisten AI & Tur Interaktif 20 Fitur)
Asisten maskot interaktif berbasis SVG + CSS keyframes yang menyatu di seluruh halaman:
- **Tur Fitur 20 Langkah (`1/20` – `20/20`)**: Sorotan spotlight interaktif ke setiap kartu alat utama di Beranda termasuk **Stiker Suara WA**, lengkap dengan deskripsi, tata cara penggunaan, dan pintasan `Buka Fitur`.
- **Animasi Ketikan & Karakter Berbicara Tersinkron**: Teks jawaban dan panduan tur diketik cepat menggunakan hook `useTypewriter` sambil mengaktifkan animasi karakter berbicara secara sinkron di jendela Tur Fitur maupun Chat Bot.
- **Proteksi Etika & Ergonomi**: Validasi nama panggilan pengguna, sistem peringatan 3x dengan cooldown 30 menit (*3-Strike Anger System*), serta docking menempel tepi kiri/kanan di PC & Mobile.

---

## 3. Kuro Command Line Interface (opkuro)

Kuro Studio menyediakan perkakas CLI global `opkuro` untuk meluncurkan antarmuka web, mengelola konfigurasi, dan memicu server lokal secara otomatis langsung dari terminal.

### Panduan Instalasi Cepat (Ramah Pemula)

#### A. Pengguna Windows (PowerShell)
Buka PowerShell dan jalankan perintah satu baris (one-liner) berikut:
```powershell
irm https://raw.githubusercontent.com/itsvin-debug/AllToolsKuro/main/install.ps1 | iex
```
*Atau gunakan npm global:*
```powershell
npm install -g github:itsvin-debug/AllToolsKuro
```

#### B. Pengguna Linux & macOS (Terminal)
Buka Terminal dan jalankan perintah bash berikut:
```bash
curl -fsSL https://raw.githubusercontent.com/itsvin-debug/AllToolsKuro/main/install.sh | bash
```
*Atau gunakan npm global:*
```bash
npm install -g github:itsvin-debug/AllToolsKuro
```

#### C. Pengembang (Dari Clone Repositori Lokal)
Jika Anda mengkloning kode sumber di komputer Anda:
```bash
cd AllToolsKuro
npm install
npm link
```

---

### Penggunaan Perintah CLI
Setelah terpasang, perintah `opkuro` dapat dipanggil dari folder mana saja di terminal:

```bash
# 1. Jalankan Kuro Studio di browser (otomatis mendeteksi port Vite 5173 / backend 5001)
opkuro

# 2. Buka langsung Kuro Studio versi cloud production (tanpa beban server lokal)
opkuro --cloud

# 3. Menampilkan versi CLI yang sedang terpasang
opkuro --version

# 4. Menampilkan panduan parameter dan bantuan
opkuro --help
```

Setiap pemanggilan `opkuro` akan memeriksa rilis pembaruan terbaru secara asinkron di latar belakang tanpa menghambat alur kerja utama pengguna. Jika dijalankan di luar folder repositori, `opkuro` secara cerdas mengarahkan ke antarmuka cloud produksi yang siap pakai.

---

## 4. Panduan Menjalankan Repositori Lokal

### Prasyarat
- Node.js versi 20.x atau lebih baru
- Python versi 3.11 atau lebih baru (opsional untuk worker deep-scraping)
- Git

### Langkah Instalasi
```bash
# 1. Kloning repositori
git clone https://github.com/itsvin-debug/AllToolsKuro.git
cd AllToolsKuro

# 2. Pasang dependensi pada root dan frontend
npm install
npm --prefix frontend install
npm --prefix backend install

# 3. Konfigurasi Environment Variables
cp .env.example .env
cp .env.example frontend/.env

# 4. Jalankan aplikasi dalam mode pengembangan
npm run dev
```

Aplikasi frontend akan aktif di `http://localhost:5173` dan server backend lokal akan berjalan di `http://localhost:5001`.

### Mengatasi Kendala Umum (Troubleshooting)

1. **Kendala `MODULE_NOT_FOUND` atau dependensi belum lengkap:**
   Jalankan perintah instalasi terpadu berikut pada root direktori:
   ```bash
   npm run install:all
   ```
   Perintah ini secara otomatis memasang seluruh paket di root, subdirektori backend, dan frontend sekaligus.

2. **Kendala Port Digunakan (EADDRINUSE 5173 atau 5001):**
   Jika port sedang terpakai proses lain, buka langsung instans cloud tanpa menyalakan server lokal:
   ```bash
   opkuro --cloud
   ```

3. **Kebijakan Eksekusi Skrip PowerShell (Windows):**
   Jika PowerShell memblokir eksekusi skrip unduhan, berikan izin sementara untuk sesi terminal aktif:
   ```powershell
   Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
   irm https://raw.githubusercontent.com/itsvin-debug/AllToolsKuro/main/install.ps1 | iex
   ```

---

## 5. Sistem Proteksi Repositori Publik (Env Guard) & Hardening Keamanan

Repositori ini menerapkan sistem keamanan `EnvGuard` (`backend/src/middlewares/envGuard.js` dan `api/_envGuard.js`) serta pengerasan arsitektur pada layanan WhatsApp (`wa-backend/`) dan frontend:
- Saat dijalankan pada mode kloning publik (tanpa `ADMIN_PASSWORD` atau `KURO_ADMIN_SECRET`), seluruh endpoint mutasi administratif (`/api/admin/*`, `/api/locked-tools`) otomatis terkunci dengan respons `403 Forbidden` terstandarisasi.
- Seluruh verifikasi kredensial divalidasi secara kriptografis di sisi server; tidak ada password, secret token, atau kunci enkripsi yang tertanam pada bundle JavaScript sisi klien.

### Arsitektur Keamanan & Privasi (`wa-backend/` Security Hardening)
- **Keaslian Pustaka Protokol**: Menggunakan `@whiskeysockets/baileys@6.7.24` langsung dari registry npm resmi tanpa dependensi tercemar.
- **Isolasi Multi-Perangkat 2-Lapis**: Setiap browser/perangkat memakai pasangan `deviceId` dan `deviceSecret` yang diverifikasi konstan waktu melalui `crypto.timingSafeEqual`, sehingga sesi WhatsApp antar perangkat tidak pernah saling tertukar atau dibajak.
- **Pemrosesan Media Zero-Disk**: Seluruh pengiriman stiker WebP & audio Ogg/Opus diproses 100% di RAM tanpa pernah menulis atau menyimpan file media pengguna ke disk server Render.
- **Zero-PII Log Masking**: Nomor WhatsApp, alamat LID, dan `deviceId` otomatis disamarkan di seluruh output log server.
- **Strict CORS & Header Keamanan**: Pembatasan origin ketat via environment variable `ALLOWED_ORIGINS` (domain Vercel, runtime APK Capacitor, dan localhost pengembangan), HTTP Security Headers pada `vercel.json` & Express, serta `sourcemap: false` pada build produksi (`frontend/vite.config.js`).
- **Anti-Abuse Rate Limiting & Batas Payload**: Rate limit khusus permintaan Kode Pairing dan pengiriman stiker serta batas maksimum payload Socket.IO `2 MB`.

### Konfigurasi Environment Variable Tambahan (`wa-backend/`)
| Variabel | Fungsi | Contoh Nilai |
|:---|:---|:---|
| `ALLOWED_ORIGINS` | Daftar origin CORS yang diizinkan mengakses `wa-backend/` (dipisah koma) | `https://alltoolskuro.vercel.app,http://localhost:5173,capacitor://localhost` |

---

## 6. Pohon Direktori Repositori

Struktur organisasi berkas utama proyek:

<!-- AUTO-TREE-START -->
```text
AllToolsKuro/
├── .kilo/
│   ├── .gitignore
│   └── agent-manager.json
├── android/
│   ├── .gradle/
│   │   ├── 8.14.3/
│   │   ├── buildOutputCleanup/
│   │   ├── vcs-1/
│   │   └── file-system.probe
│   ├── .idea/
│   │   ├── caches/
│   │   ├── .gitignore
│   │   ├── android.iml
│   │   ├── AndroidProjectSystem.xml
│   │   ├── gradle.xml
│   │   ├── misc.xml
│   │   ├── modules.xml
│   │   ├── runConfigurations.xml
│   │   └── workspace.xml
│   ├── app/
│   │   ├── src/
│   │   ├── .gitignore
│   │   ├── build.gradle
│   │   ├── capacitor.build.gradle
│   │   └── proguard-rules.pro
│   ├── capacitor-cordova-android-plugins/
│   │   ├── src/
│   │   ├── build.gradle
│   │   └── cordova.variables.gradle
│   ├── gradle/
│   │   └── wrapper/
│   ├── .gitignore
│   ├── build.gradle
│   ├── capacitor.settings.gradle
│   ├── gradle.properties
│   ├── gradlew
│   ├── gradlew.bat
│   ├── local.properties
│   ├── settings.gradle
│   └── variables.gradle
├── api/
│   ├── _envGuard.js
│   ├── _security.js
│   ├── chat.js
│   ├── compress-pdf.js
│   ├── download.js
│   ├── jj-finder.js
│   ├── link-to-doc.js
│   ├── locked-tools.js
│   ├── media.js
│   ├── proxy-doc-image.js
│   ├── proxy-download.js
│   ├── resolve.js
│   ├── system-battery.js
│   └── version.js
├── assets/
│   ├── icon-background.png
│   ├── icon-foreground.png
│   ├── icon-only.png
│   ├── logo.png
│   └── splash.png
├── backend/
│   ├── bin/
│   │   └── yt-dlp.exe
│   ├── src/
│   │   ├── controllers/
│   │   ├── middlewares/
│   │   ├── routes/
│   │   ├── services/
│   │   └── server.js
│   ├── uploads/
│   │   ├── temp/
│   │   └── .gitkeep
│   ├── package-lock.json
│   └── package.json
├── backend-python/
│   ├── __pycache__/
│   │   └── app.cpython-314.pyc
│   ├── services/
│   │   ├── __pycache__/
│   │   ├── jj_service.py
│   │   └── resolver_service.py
│   ├── static/
│   │   ├── index.html
│   │   ├── script.js
│   │   └── style.css
│   ├── app.py
│   ├── requirements.txt
│   ├── script_jj.py
│   └── script_resolver.py
├── bin/
│   └── opkuro.js
├── frontend/
│   ├── public/
│   │   ├── photos/
│   │   ├── videos/
│   │   ├── AllToolsKuro.apk
│   │   ├── favicon.svg
│   │   ├── icons.svg
│   │   └── version.json
│   ├── src/
│   │   ├── assets/
│   │   ├── components/
│   │   ├── config/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── utils/
│   │   ├── App.css
│   │   ├── App.jsx
│   │   ├── index.css
│   │   └── main.jsx
│   ├── .gitignore
│   ├── .oxlintrc.json
│   ├── index.html
│   ├── package-lock.json
│   ├── package.json
│   ├── README.md
│   └── vite.config.js
├── icons/
│   ├── icon-128.webp
│   ├── icon-192.webp
│   ├── icon-256.webp
│   ├── icon-48.webp
│   ├── icon-512.webp
│   ├── icon-72.webp
│   └── icon-96.webp
├── photos/
│   └── apkicon.jpeg
├── scripts/
│   ├── audit-secrets.js
│   └── generate-readme.js
├── .gitignore
├── .vercelignore
├── AGENTS.md
├── AllToolsKuro.apk
├── capacitor.config.json
├── GEMINI.md
├── install.ps1
├── install.sh
├── package-lock.json
├── package.json
├── README.md
├── start-dev.js
└── vercel.json
```
<!-- AUTO-TREE-END -->

---

## 7. Catatan Pembaruan (Changelog)

5 riwayat pembaruan commit terakhir pada repositori:

<!-- AUTO-CHANGELOG-START -->
- [4ec64ed] fix(ota): complete separation of Kondisi 1 (changelog) and Kondisi 2 (clean 'Tidak ada update tersedia' dialog with no changelog) (2026-11-08)
- [d581746] feat(ota): anti-looping state persistence, in-app toast for no-update state, and /api/app/version endpoint (2026-11-08)
- [9120add] feat(ota): refine in-app update modal with exact status texts, changelog notes, and auto-close (2026-11-08)
- [74aa3b5] feat(web-android): strictly separate web unduh apk button and android in-app ota update auto-close (2026-11-08)
- [d97814a] feat(ota): in-app ota update engine with accumulated changelog badge and kurobot 4-quadrant docking (2026-11-08)
<!-- AUTO-CHANGELOG-END -->

---

## 8. Lisensi

Proyek ini didistribusikan di bawah lisensi terbuka [MIT License](LICENSE). Seluruh hak cipta modul, desain neobrutalist, dan implementasi kode dilindungi.
