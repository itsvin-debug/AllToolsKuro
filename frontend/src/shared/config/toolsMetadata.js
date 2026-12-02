// Sumber kebenaran tunggal (Single Source of Truth) untuk seluruh utilitas AllToolsKuro.
// Setiap penambahan item di array ini otomatis memperbarui Dashboard, Tur Fitur, KuroBot Chat, dan Python Engine.
export const TOOLS_CATALOG_DATA = [
  {
    "id": "downloader",
    "category": "downloader",
    "iconKey": "Download",
    "defaultName": "Media Downloader",
    "defaultDesc": "Unduh video HD, foto slide, dan audio tanpa watermark dari 16 platform medsos.",
    "defaultTag": "16 PLATFORM",
    "botSummary": "Unduh video, foto slide album, dan audio jernih tanpa watermark dari TikTok, Instagram, YouTube, X, Spotify, Reddit, Bilibili, Douyin, Facebook, CapCut, SoundCloud, dan lainnya hingga kualitas 4K & Status WA 1080p.",
    "howToUse": "Tempel tautan video/musik di kolom input, pilih platform jika perlu, tekan Download Media, lalu pilih resolusi MP4 atau Audio jernih.",
    "keywords": [
      "download", "downloader", "unduh", "donlod", "tiktok", "instagram", "youtube", "twitter", "spotify",
      "bilibili", "douyin", "rednote", "threads", "pinterest", "apple music", "facebook", "bandcamp",
      "pixiv", "reddit", "terabox", "capcut", "soundcloud", "sw", "status wa", "anti burik", "audio", "musik"
    ]
  },
  {
    "id": "jjFinder",
    "category": "downloader",
    "iconKey": "Flame",
    "defaultName": "Cari Link JJ",
    "defaultDesc": "Template XML dan preset 5MB TikTok jedag-jedug untuk Alight Motion.",
    "defaultTag": "SOSMED",
    "botSummary": "Temukan ribuan sound jedag-jedug viral, template CapCut siap pakai, preset Alight Motion 5MB, dan tautan XML Google Drive untuk konten kreasi.",
    "howToUse": "Ketik kata kunci sound atau pembuat preset di kolom pencarian, dengarkan pratinjau audio, lalu klik Buka Template atau Salin Link.",
    "keywords": [
      "jj", "jedag jedug", "jedag-jedug", "sound jj", "preset am", "alight motion preset",
      "template capcut", "xml google drive", "cari link jj", "sound viral"
    ]
  },
  {
    "id": "pngToPdf",
    "category": "file",
    "iconKey": "Images",
    "defaultName": "PNG to PDF",
    "defaultDesc": "Satukan multi-foto menjadi dokumen PDF dengan kustomisasi teks dan layout tipografi.",
    "defaultTag": "MULTI-IMG",
    "botSummary": "Gabungkan banyak file gambar PNG dan JPG menjadi satu dokumen PDF rapi lengkap dengan pengaturan ukuran kertas, margin, dan teks halaman.",
    "howToUse": "Unggah foto yang ingin disatukan, atur urutan halaman atau tambahkan catatan teks, lalu klik Export Dokumen PDF.",
    "keywords": [
      "png to pdf", "jpg to pdf", "foto ke pdf", "gambar ke pdf", "bikin pdf", "gabung foto jadi pdf", "satukan gambar"
    ]
  },
  {
    "id": "linkToDoc",
    "category": "file",
    "iconKey": "FileText",
    "defaultName": "Link to PDF/PPT",
    "defaultDesc": "Konversi tautan dokumen web menjadi dokumen PDF dan presentasi PPTX terstruktur.",
    "defaultTag": "DOC & PPTX",
    "botSummary": "Ekstrak dokumen presentasi atau bacaan dari tautan Scribd maupun SlideShare menjadi berkas PDF atau PPTX siap unduh.",
    "howToUse": "Tempel tautan dokumen Scribd atau SlideShare, pilih format keluaran PDF atau PPTX, lalu klik Ekstrak Dokumen.",
    "keywords": [
      "link to doc", "link to pdf", "link to ppt", "scribd", "slideshare", "presentasi", "ekstrak dokumen"
    ]
  },
  {
    "id": "imageToLink",
    "category": "file",
    "iconKey": "Link2",
    "defaultName": "File ke Link",
    "defaultDesc": "Unggah foto, video, dan PDF untuk dijadikan tautan URL publik yang dapat diakses langsung.",
    "defaultTag": "UNIVERSAL",
    "botSummary": "Ubah foto, gambar, atau file dari perangkat lokal menjadi URL tautan publik instan yang siap disalin dan dibagikan.",
    "howToUse": "Pilih atau seret file dari perangkatmu, tunggu proses unggah selesai, lalu salin tautan URL publik yang dihasilkan.",
    "keywords": [
      "file ke link", "image to link", "upload gambar", "hosting gambar", "hosting foto", "link gambar", "ubah foto jadi link"
    ]
  },
  {
    "id": "compressor",
    "category": "file",
    "iconKey": "Minimize2",
    "defaultName": "Kompres Media & PDF",
    "defaultDesc": "Optimasi ukuran file gambar, video, dan dokumen PDF tanpa merusak ketajaman visual atau tata letak teks.",
    "defaultTag": "MEDIA & PDF",
    "botSummary": "Perkecil ukuran file video, foto, dan dokumen PDF secara signifikan sambil menjaga ketajaman visual dan keterbacaan teks.",
    "howToUse": "Pilih tab Foto/Video atau PDF, unggah file berukuran besar, tentukan tingkat kompresi, lalu unduh hasilnya.",
    "keywords": [
      "kompres", "compress", "compressor", "kecilkan ukuran", "hemat memori", "kompres pdf", "kompres video", "kompres foto"
    ]
  },
  {
    "id": "qrStudio",
    "category": "creative",
    "iconKey": "QrCode",
    "defaultName": "QR Code Studio",
    "defaultDesc": "Desain kode QR kustom dengan logo dan frame panggilan aksi untuk berbagai kebutuhan.",
    "defaultTag": "CUSTOM QR",
    "botSummary": "Buat kode QR kustom dengan pengaturan warna, pola mata QR, logo tengah, dan teks ajakan pindai beresolusi tinggi.",
    "howToUse": "Masukkan tautan atau teks tujuan, sesuaikan warna & logo di panel desain, lalu unduh gambar QR Code.",
    "keywords": [
      "qr", "qrcode", "barcode", "qr studio", "bikin qr", "kode qr", "buat barcode", "qr custom"
    ]
  },
  {
    "id": "audioMerger",
    "category": "creative",
    "iconKey": "Music",
    "defaultName": "Audio Merger",
    "defaultDesc": "Satukan dan potong menit atau detik beberapa lagu audio dalam satu linimasa.",
    "defaultTag": "TIMELINE",
    "botSummary": "Gabungkan beberapa trek lagu/audio atau padukan video dengan musik baru disertai pengaturan potong menit/detik dan volume per trek.",
    "howToUse": "Tambahkan dua atau lebih file audio/video, atur waktu mulai, akhir, dan volume di timeline, lalu tekan Gabungkan Sekarang.",
    "keywords": [
      "audio merger", "gabung lagu", "gabung audio", "satukan musik", "sambung lagu", "gabung mp3", "mix audio"
    ]
  },
  {
    "id": "photoStudio",
    "category": "creative",
    "iconKey": "Sparkles",
    "defaultName": "Photo Studio",
    "defaultDesc": "Pertajam foto, atur kontras hitam putih, dan sesuaikan resolusi gambar.",
    "defaultTag": "STUDIO HD",
    "botSummary": "Editor foto instan dengan kontrol kecerahan, kontras, filter warna, rotasi, dan pemangkasan gambar langsung di browser.",
    "howToUse": "Unggah foto, pilih filter atau atur slider kecerahan & kontras, periksa pratinjau langsung, lalu simpan foto.",
    "keywords": [
      "photo studio", "edit foto", "filter foto", "rotasi foto", "editor gambar", "percantik foto"
    ]
  },
  {
    "id": "videoStudio",
    "category": "creative",
    "iconKey": "Film",
    "defaultName": "Video Studio",
    "defaultDesc": "Editor filter visual video untuk penyesuaian kecerahan, saturasi, dan efek gerak.",
    "defaultTag": "FX STUDIO",
    "botSummary": "Edit tampilan klip video dengan kontrol rasio layar (9:16, 16:9, 1:1), kecepatan putar, saturasi, serta filter visual.",
    "howToUse": "Pilih file video, sesuaikan kecepatan pemutaran, rasio aspek, atau efek visual yang diinginkan, lalu ekspor hasilnya.",
    "keywords": [
      "video studio", "edit video", "filter video", "kecepatan video", "speed video", "rasio video"
    ]
  },
  {
    "id": "videoTrimmer",
    "category": "creative",
    "iconKey": "Scissors",
    "defaultName": "Video Trimmer",
    "defaultDesc": "Potong durasi video dari titik awal ke akhir tanpa kompresi ulang kualitas.",
    "defaultTag": "LOSSLESS",
    "botSummary": "Pangkas durasi awal dan akhir klip video secara presisi hingga ke hitungan detik tanpa menurunkan ketajaman video.",
    "howToUse": "Unggah klip video, geser penanda waktu awal dan akhir potongan, lalu klik Potong Video untuk mengunduh.",
    "keywords": [
      "trimmer", "video trimmer", "potong video", "cut video", "pangkas video", "pangkas durasi", "potong detik"
    ]
  },
  {
    "id": "bgRemover",
    "category": "utility",
    "iconKey": "Scissors",
    "defaultName": "Hapus Background",
    "defaultDesc": "Ekstraksi subjek foto dan logo untuk menghasilkan gambar transparan format PNG.",
    "defaultTag": "PNG HD",
    "botSummary": "Pisahkan subjek foto dari latar belakangnya secara otomatis menggunakan AI untuk menghasilkan gambar PNG transparan atau berlatar warna kustom.",
    "howToUse": "Unggah gambar dengan subjek yang jelas, tunggu pemrosesan AI memisahkan latar belakang, lalu unduh file PNG.",
    "keywords": [
      "bg remover", "hapus background", "hapus latar", "remove bg", "background transparan", "png transparan"
    ]
  },
  {
    "id": "resolver",
    "category": "utility",
    "iconKey": "Link2",
    "defaultName": "Safelink Resolver",
    "defaultDesc": "Bypass safelink bertingkat dan shortlink secara instan.",
    "defaultTag": "BYPASS",
    "botSummary": "Lewati safelink bertingkat (Sfl.gl, SafelinkU, Ouo, Bitly) dan ekstrak tautan bio Linktree untuk langsung mendapatkan URL unduhan asli tanpa iklan.",
    "howToUse": "Tempel tautan safelink atau profil Linktree di kolom input, tekan Selesaikan Tautan, lalu buka atau salin link tujuan asli.",
    "keywords": [
      "resolver", "safelink", "shortlink", "bypass", "bypasser", "sfl", "safelinku", "ouo", "bitly", "linktree"
    ]
  },
  {
    "id": "animeFinder",
    "category": "utility",
    "iconKey": "Tv",
    "defaultName": "Rekomendasi Anime",
    "defaultDesc": "Jelajahi rekomendasi anime berdasarkan multi-genre dan rating MyAnimeList.",
    "defaultTag": "ANIME HD",
    "botSummary": "Cari ribuan katalog anime lengkap berdasarkan filter multi-genre, skor rating MyAnimeList, poster HD, dan sinopsis episode.",
    "howToUse": "Ketik judul atau pilih satu hingga beberapa genre favorit, atur urutan skor, lalu buka kartu anime untuk membaca sinopsisnya.",
    "keywords": [
      "anime", "rekomendasi anime", "cari anime", "myanimelist", "mal", "sinopsis anime", "genre anime"
    ]
  },
  {
    "id": "manhwaFinder",
    "category": "utility",
    "iconKey": "BookOpen",
    "defaultName": "Rekomendasi Manhwa",
    "defaultDesc": "Koleksi manhwa Korea terpopuler dengan filter genre, cover, dan sinopsis.",
    "defaultTag": "MANHWA",
    "botSummary": "Temukan komik Webtoon dan Manhwa Korea populer berdasarkan filter genre, skor pembaca, cover, dan ringkasan alur cerita.",
    "howToUse": "Pilih genre manhwa atau masukkan kata kunci judul di kolom pencarian, lalu klik item untuk melihat sinopsis lengkapnya.",
    "keywords": [
      "manhwa", "rekomendasi manhwa", "komik korea", "webtoon", "solo leveling", "baca manhwa"
    ]
  },
  {
    "id": "ipChecker",
    "category": "utility",
    "iconKey": "Globe",
    "navIconKey": "ShieldCheck",
    "defaultName": "IP & DNS Checker",
    "defaultDesc": "Analisis telemetri IP publik, operator ISP, routing ASN, dan keamanan VPN.",
    "defaultTag": "NETWORK",
    "botSummary": "Periksa telemetri alamat IP publik, penyedia ISP, nomor ASN, estimasi lokasi jaringan, DNS, serta deteksi VPN/Proxy secara real-time.",
    "howToUse": "Buka menu untuk membaca IP koneksimu secara otomatis, atau ketik alamat IP/domain lain untuk mengecek detail jaringannya.",
    "keywords": [
      "ip", "cek ip", "my ip", "ip checker", "dns", "isp", "asn", "vpn check", "proxy check"
    ]
  },
  {
    "id": "tiktokStalker",
    "category": "utility",
    "iconKey": "Globe2",
    "defaultName": "Social Media Stalker",
    "defaultDesc": "Pantau intelijen akun TikTok, Instagram, X (Twitter), dan GitHub secara 100% anonim.",
    "defaultTag": "4 PLATFORM",
    "botSummary": "Intip profil publik, statistik pengikut, bio, dan unggahan terbaru dari TikTok, Instagram, X (Twitter), dan GitHub 100% anonim tanpa login.",
    "howToUse": "Pilih tab platform (TikTok, Instagram, X, atau GitHub), masukkan username tanpa atau dengan @, lalu klik Lacak Profil.",
    "keywords": [
      "stalk", "stalker", "stalking", "tiktok stalk", "ig stalk", "github stalk", "twitter stalk", "kepoin", "anonim"
    ]
  },
  {
    "id": "waViewOnce",
    "category": "utility",
    "iconKey": "ShieldCheck",
    "defaultName": "WA Stealth & Status Vault",
    "defaultDesc": "Platform 3-in-1: Baca chat pribadi tanpa centang biru (Ghost Reader), cegah pesan ditarik/diedit (Anti-Delete), dan amankan Status WA kontak tanpa terlihat (0 View).",
    "defaultTag": "WA STEALTH",
    "botSummary": "Platform privasi WhatsApp 3-in-1: Ghost Reader (baca pesan tanpa centang biru), Anti-Delete & Edit Recovery, serta Status Vault (simpan Status & View Once 0 View).",
    "howToUse": "Tautkan akun WhatsApp lewat Kode Pairing atau QR, aktifkan mode Stealth yang diinginkan, lalu pantau pesan & status masuk di brankas lokal.",
    "keywords": [
      "wa stealth", "view once", "status vault", "ghost reader", "anti delete", "centang biru", "status wa"
    ]
  },
  {
    "id": "codeToVideo",
    "category": "creative",
    "iconKey": "Clapperboard",
    "defaultName": "Code to Video Studio",
    "defaultDesc": "Ubah kode visual HTML/CSS/JS menjadi video animasi 3D sinematik dengan partikel, awan, dan ekspor MP4/WebM.",
    "defaultTag": "NEW • 3D RENDER",
    "staticTag": true,
    "botSummary": "Render kode HTML/CSS/JS menjadi video animasi 3D dengan efek rotasi kamera, awan atmosferik, dan ekspor MP4/WebM langsung di browser.",
    "howToUse": "Pilih template kode atau tulis kode HTML/CSS/JS milikmu, atur gerakan 3D dan efek partikel di panel kanan, lalu tekan Render Video.",
    "keywords": [
      "code to video", "html to video", "3d render", "render video", "animasi kode"
    ]
  },
  {
    "id": "waSoundSticker",
    "category": "utility",
    "iconKey": "Volume2",
    "defaultName": "Stiker Suara WA",
    "defaultDesc": "Gabungkan foto/video 512×512 dengan potongan sound detik presisi, cek live preview chat WA, lalu kirim ke WA sendiri atau unduh.",
    "defaultTag": "WA SOUND",
    "staticTag": true,
    "botSummary": "Buat stiker WhatsApp berikon speaker (#134 WebP 1:1 + Ogg/Opus) dari foto/video + potongan sound atau Multi Video lokal di browser (Zero-Disk) lengkap dengan Simulasi Live WA.",
    "howToUse": "Tautkan WA via Kode Pairing/QR di tab Koneksi WA, pilih Foto/Video + Sound atau Multi Video, tinjau di Simulasi Live WA, lalu tekan Kirim atau tambah ke Antrean.",
    "keywords": [
      "stiker suara", "stiker audio", "sound sticker", "stiker bersuara", "stiker wa", "#134", "devicesecret"
    ]
  },
  {
    "id": "amPremium",
    "category": "utility",
    "iconKey": "Crown",
    "defaultName": "AM Premium Activator",
    "defaultDesc": "Aktifkan paket 1-Year VIP Pro Alight Motion memakai Magic Link Gmail dengan pantauan kuota harian real-time.",
    "defaultTag": "VIP 1 TAHUN",
    "staticTag": true,
    "botSummary": "Aktifkan langganan 1-Year VIP Pro Alight Motion menggunakan Magic Link ke akun Gmail baru/kosong dengan pantauan sisa kuota global real-time dan jatah perangkat harian.",
    "howToUse": "Pastikan kuota harian tersedia, masukkan akun Gmail baru khusus Alight Motion di Langkah 1, klik Kirim Magic Link, salin URL aktivasi dari email masuk, lalu tempel di Langkah 2 untuk verifikasi VIP.",
    "keywords": [
      "am premium", "ampro", "alight motion vip", "alight motion pro", "1 year vip", "magic link", "activator", "kuota am"
    ]
  },
  {
    "id": "lyricMotion",
    "category": "creative",
    "iconKey": "Code2",
    "defaultName": "Kinetic Lyric Studio",
    "defaultDesc": "Film kode sinematik 1080p 60FPS dari lirik/.LRC + Arahan Teks, Ekstrak Gaya Video Referensi, Verifikasi Vokal, & Kontrol Pro.",
    "defaultTag": "CODE FILM 1080P",
    "staticTag": true,
    "botSummary": "Studio film kode lirik sinematik 1080p 60FPS dengan 6 gaya IDE bebas slop, pembuat gaya otomatis dari arahan teks bebas, ekstraktor palet & tempo dari video referensi (dengan filter anti-video-non-kode), verifikasi kecocokan sound+lirik via metadata ID3 & deteksi vokal 300-3400Hz, serta panel kustomisasi pro lengkap.",
    "howToUse": "Masukkan judul, artis, bahasa kode, dan lirik/.LRC, unggah sound opsional untuk auto-verifikasi & sinkron vokal, atur arahan gerak via Teks atau Video Referensi dan Panel Pro, tinjau Live Stage atau Fullscreen, lalu klik Generate Video HD 1080p.",
    "keywords": [
      "lyric motion", "kinetic typography", "video lirik", "lrc", "motion graphic", "kode lirik", "1080p", "bpm sync", "custom js", "choreography"
    ]
  }
];
