---
name: kinetic-lyric-motion
description: Studio motion graphics rules for Kinetic Lyric Studio: Cinematic Code-as-Lyrics IDE Film, deterministic 120Hz spring camera rig, zero-slop palettes, and native 1080p 60fps video export.
---

# Kinetic Lyric Studio - Cinematic Code-Lyrics Motion Rules

Rulebook ini menjadi otak langsung bagi runtime web `Kinetic Lyric Studio` (`skillBridge.js`, `lyricToCodeCompiler.js`, `cameraRig.js`, `sceneRenderers.js`, `videoExporter.js`) serta panduan pembuatan JSON koreografi oleh AI eksternal.

## 1. Blacklist Visual AI Slop (Larangan Keras)
Seluruh renderer di kanvas 2D WAJIB bebas dari artefak visual AI slop:
1. DILARANG menggambar lingkaran atau orb gradasi buram di tengah layar.
2. DILARANG memakai latar gradasi ungu-gelap cyberpunk klise (`#1e1429`, `#2e1065`) atau efek neon pink/cyan murahan.
3. DILARANG menggambar bar equalizer kuning/pelangi generik atau garis gelombang zigzag di tepi bawah layar.
4. DILARANG memasang kotak stabilo kuning di belakang kata lirik.
5. DILARANG merender teks lirik polos statis di tengah layar tanpa struktur kode dan kamera bergerak.

## 2. Estetika & 6 Variasi Gaya Film Kode
Kanvas memakai latar gelap OLED / editorial ultra-bersih (`#050507`, `#090b10`, `#0c0c0d`) atau kertas hangat (`#f3efe6` untuk *Editorial Paper Code*).
Tipografi wajib memakai tumpukan font monospace presisi: `'JetBrains Mono', 'Fira Code', 'Cascadia Code', 'SF Mono', Consolas, monospace` dengan kerning rapat dan anti-aliasing tinggi (`imageSmoothingQuality = 'high'`).

Enam variasi gaya resmi (`theme`):
1. `oled-vscode-amber` (Default - persis film kode `heart.js`): latar `#050507`, keyword crimson `#f43f5e`, ident ice-blue `#7dd3fc`, string/cream `#f5f5f4`, blok kursor amber menyala lembut `#ff7a18` dengan bloom lokal sempit radius `18px` hanya di sekitar kursor.
2. `tokyo-midnight-ide`: latar `#070a0f`, aksen biru pucat `#93c5fd`, perak `#cbd5e1`, lavender `#c4b5fd`, kursor cyan tajam `#38bdf8`, panduan indentasi vertikal tipis, dan highlight baris aktif super halus.
3. `crimson-terminal-noir`: latar `#040405`, kode monokrom `#e2e8f0` / `#94a3b8`, string merah darah `#ef4444`, garis scan CRT tipis opacity `0.04`, dan kursor crimson `#e11d48`.
4. `matrix-phosphor-clean`: latar karbon `#060907`, shell Unix bersih hijau-mint fosfor `#4ade80` dan putih gading `#f0fdf4`, prompt baris nyata tanpa hujan angka klise.
5. `editorial-paper-code`: mode terang kertas editorial `#f3efe6`, tinta arang `#141413`, aksen terracotta `#c2410c`, komentar slate `#475569`, kursor blok hitam tegas `#141413`.
6. `split-diff-cinema`: estetika Git Diff di atas slate `#080b10`, baris kenangan lama meredup dengan penanda `-` merah lembut, baris aktif saat ini tampil tajam dengan penanda `+` hijau mint `#4ade80` dan putih terang.

## 3. Hukum Virtual Spring Camera Rig (`cameraRig.js`)
Kamera virtual `(camX, camY, camZoom)` digerakkan oleh integrasi pegas teredam deterministik pada `120 Hz` internal sub-stepping agar preview `60 FPS` dan render `1080p` selalu presisi tanpa jitter:
- Parameter pegas inti: `stiffness: 42 - 65` (default `54`), `damping: 11 - 14` (default `12.5`), `mass: 1`.
- **Typing Follow Horizontal:** Kamera mengejar koordinat ujung kursor ketik aktif disertai `lookAhead` ke kanan agar teks panjang tidak pernah menabrak tepi layar.
- **Line Shift & Depth Fade:** Saat berpindah baris (`Enter`), kamera meluncur vertikal mulus dan baris lama turun opasitasnya dari `1.0` menuju `0.22` (*depth fade*), sedangkan tepi atas dan bawah memudar lembut (*editorial vignette*).
- **Organik & Audio Breathing:** Kecepatan ketikan karakter memberi jeda alami pada tanda baca (`,`, `.`, `(`, `{`, `"`, `;`), memperhitungkan `tempoMultiplier` dari BPM audio, dan merespons puncak bass dengan pernapasan skala kamera halus (`+0.8%` hingga `+2.2%`).
- **Cinematic Finale Zoom-Out:** Pada `10% - 15%` durasi penutup (`outroRatio: 0.14`), kamera melakukan smooth pull-back (`zoom: 1.45 -> 0.88`) memperlihatkan bingkai jendela IDE utuh, nomor baris gutter, minimap kanan samar, status bar mikro, dan panel **Integrated Terminal** yang meluncur naik dari bawah.

## 4. Aturan Transformasi Lirik -> Kode Puitis (`lyricToCodeCompiler.js`)
1. Baris pembuka otomatis:
   - Header: `/** <slug>.js - <judul> · <artis> */` (atau `#` untuk Python, `//` untuk Rust/C++).
   - Import: `import { <keyword> } from "./<theme>";` (atau `from <theme> import <keyword>` / `use <theme>::<keyword>;` / `#include "<theme>.hpp"`).
2. Pola baris lirik bergantian (tidak boleh mengulang pola identik berturut-turut):
   - Kondisional: `if ( <awal> === "<tengah>" ) return <akhir>;`
   - Deklarasi async: `const <subjek> = await <aksi>( "<sisa>" );`
   - Pemanggilan method: `<obj>.<aksi>( "<sisa>" );`
   - Blok / fungsi: `<kata1>_<kata2>( "<frasa>" ) { <akhir> }`
   - Error / try-catch emosi: `throw new Error( "<baris>" );` atau `try { <awal>(); } catch ( <kata> ) { return "<sisa>"; }`
3. Jeda instrumental (> `1.8` detik antar baris atau baris kosong) otomatis menyisipkan komentar ritmis `// ......` yang diketik per karakter.
4. **Integrated Terminal Outro** otomatis menyusun eksekusi puitis dari judul/kata kunci lagu:
   - Contoh command: `$ node <slug>.js` -> error/output puitis `ReferenceError: <kataKunci> is not defined`, baris stack `at <barisTerakhir> (<fileName>:24:2)`, lalu prompt komentar akhir `$ // maybe`.

## 5. Kontrak Schema JSON Koreografi & Custom JS
Format Schema JSON lengkap yang didukung langsung oleh Editor Kode `Kinetic Lyric Studio`:
```json
{
  "fileName": "heart.js",
  "language": "javascript",
  "theme": "oled-vscode-amber",
  "lines": [
    {
      "start": 0.0,
      "end": 1.6,
      "rawLyric": "Header import",
      "zoomBias": 1.0,
      "pauseAfter": 0.1,
      "tokens": [
        { "text": "import", "type": "keyword" },
        { "text": " { ", "type": "punct" },
        { "text": "pulse", "type": "ident" },
        { "text": " } ", "type": "punct" },
        { "text": "from", "type": "keyword" },
        { "text": " \"./midnight\"", "type": "string" },
        { "text": ";", "type": "punct" }
      ]
    }
  ],
  "terminalOutro": {
    "command": "node heart.js",
    "errorType": "ReferenceError",
    "message": "forever is not defined",
    "stackLines": ["at Object.<anonymous> (heart.js:18:4)"],
    "finalComment": "// maybe"
  }
}
```
Format Custom JS juga didukung melalui fungsi ter-sandbox:
`function renderFrame({ ctx, width, height, scale, unitScale, time, duration, audio, camera, helpers, accentColor })`

## 6. Spesifikasi Render Native 1080p (`videoExporter.js`)
- Skala koordinat proporsional `scale = width / 1080` sehingga preview dan export selalu identik.
- Dimensi Offscreen Canvas: `1080x1920` (9:16), `1080x1080` (1:1), `1920x1080` (16:9).
- Framerate & Bitrate: `60 FPS`, `videoBitsPerSecond: 14_000_000` (`14 Mbps`), `audioBitsPerSecond: 256_000` (`256 kbps`), disinkronkan langsung ke jam `AudioContext` sejak `startOffsetSec`.
