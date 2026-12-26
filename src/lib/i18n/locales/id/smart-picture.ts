// Smart picture: Settings, Shaders, the player's shader menu and the stats overlay.
const smartPicture: Record<string, string> = {
  "Waiting for the video's size": "Menunggu ukuran video",
  "8K video: nothing to add": "Video 8K: tidak ada yang perlu ditambahkan",
  "Shader files are missing. Open Settings, Shaders.":
    "File shader tidak ditemukan. Buka Pengaturan, Shader.",
  "Film or series": "Film atau serial",
  "Full chain": "Rantai lengkap",
  "Lighter upscaler": "Upscaler lebih ringan",
  "No upscaler": "Tanpa upscaler",
  "Sharpen only": "Hanya penajaman",
  "Smart picture": "Gambar pintar",
  "Switch Smart picture off in Settings, Shaders to choose shaders yourself.":
    "Matikan Gambar pintar di Pengaturan, Shader untuk memilih shader sendiri.",
  Faithful: "Sesuai aslinya",
  "Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines.":
    "Menjaga gambar apa adanya: upscaler neural, restorasi lembut, dan garis yang lebih tipis.",
  Stylized: "Bergaya",
  "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.":
    "Menyerahkan anime ke Anime4K, dengan prasetel yang dipilih di Shader anime. Lebih tajam dan lebih banyak diproses.",
  "No neural upscaler. For laptops and older graphics cards.":
    "Tanpa upscaler neural. Untuk laptop dan kartu grafis lama.",
  "A lighter neural upscaler. Runs on most graphics cards.":
    "Upscaler neural yang lebih ringan. Berjalan di sebagian besar kartu grafis.",
  "The full chain. Needs a strong graphics card.":
    "Rantai lengkap. Membutuhkan kartu grafis yang kuat.",
  "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.":
    "Harbor memilih sendiri shader untuk setiap video: satu set untuk anime, satu untuk film dan serial, disesuaikan dengan resolusi video.",
  "Enable Smart picture": "Aktifkan Gambar pintar",
  "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.":
    "Mengunduh file shader yang dibutuhkan satu kali. Pilihan Anime4K dan shader Anda sendiri dijeda selama fitur ini aktif.",
  "Downloading the shader files...": "Mengunduh file shader...",
  "Resting: the mpv profile is set to Smooth on weak PCs.":
    "Dijeda: profil mpv diatur ke Mulus di PC berspesifikasi rendah.",
  "Resting: videos open in an external player.": "Dijeda: video dibuka di pemutar eksternal.",
  "Resting: RTX Video Super Resolution is on and upscales the video itself.":
    "Dijeda: RTX Video Super Resolution aktif dan meningkatkan resolusi video sendiri.",
  "Anime4K, fast": "Anime4K, cepat",
  Upscaler: "Upscaler",
  "Anime look": "Tampilan anime",
  Strength: "Kekuatan",
  "Automatic step-down": "Penurunan otomatis",
  "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.":
    "Pemutaran sebelumnya tersendat, jadi Gambar pintar kini berjalan lebih ringan untuk jenis video itu di komputer ini.",
  "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.":
    "Jika video tersendat, Gambar pintar berjalan lebih ringan untuk jenis video itu dan mengingatnya.",
  Finishing: "Penyelesaian",
  "Adaptive sharpening, tuned for each resolution.":
    "Penajaman adaptif, disetel untuk setiap resolusi.",
  "Thinner anime lines": "Garis anime lebih tipis",
  "Makes line art finer after upscaling. Anime only, with the faithful look.":
    "Membuat garis gambar lebih halus setelah upscaling. Hanya anime, dengan tampilan sesuai aslinya.",
  "The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.":
    "Pilihannya mengikuti mpv-anime-build karya Chinna95P, dan file shader hasil penyetelannya digunakan.",
  "Smart picture is on and picks the shaders. The choices here rest until you switch it off.":
    "Gambar pintar aktif dan memilih shader. Pilihan di sini dijeda sampai Anda mematikannya.",
  "Running lighter": "Berjalan lebih ringan",
  "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.":
    "Dengan profil mpv Kualitas maksimum, Gambar pintar memakai scaler dan deband miliknya sendiri selama berjalan.",
  "shaders.load.light": "Ringan",
  "shaders.load.quality": "Kualitas",
  "shaders.load.heavy": "Berat",
  "shaders.strength.light": "Ringan",
  "shaders.strength.balanced": "Seimbang",
  "shaders.strength.max": "Maksimum",
  "shaders.variant.light": "Ringan",
  "High quality HDR to SDR tone and gamut mapping as a shader pipeline, for PQ (HDR10) sources. Use this instead of Harbor's built-in tone-mapping. Turn off the built-in HDR to SDR conversion first, it cannot run alongside this. Needs the gpu-next renderer, so it is reliable on Windows and unverified on macOS.":
    "Tone mapping dan pemetaan gamut HDR ke SDR berkualitas tinggi sebagai rangkaian shader, untuk sumber PQ (HDR10). Gunakan ini sebagai pengganti tone mapping bawaan Harbor. Nonaktifkan dulu konversi HDR ke SDR bawaan, karena tidak bisa berjalan bersamaan. Memerlukan perender gpu-next, sehingga andal di Windows dan belum diverifikasi di macOS.",
  "Not verified on macOS yet. It needs the gpu-next renderer, which is reliable on Windows.":
    "Belum diverifikasi di macOS. Memerlukan perender gpu-next, yang andal di Windows.",
  "Shader files": "File shader",
  "Downloaded and ready to use. Re-download to pick up a newer version from the author.":
    "Sudah diunduh dan siap digunakan. Unduh ulang untuk mendapatkan versi yang lebih baru dari pembuatnya.",
  "Light on the graphics card.": "Ringan bagi kartu grafis.",
  "Moderate load on the graphics card.": "Beban sedang bagi kartu grafis.",
  "Heavy on the graphics card.": "Berat bagi kartu grafis.",
  "Applies to live action when you play it.": "Berlaku untuk aksi langsung saat diputar.",
};

export default smartPicture;
