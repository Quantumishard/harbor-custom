const pickerWords: Record<string, string> = {
  "A source couldn't be reached": "Satu sumber tidak dapat dijangkau",
  "{n} sources couldn't be reached": "{n} sumber tidak dapat dijangkau",
  "No source played": "Tidak ada sumber yang berhasil diputar",
  "Harbor tried the sources it found for {title}, and none of them played.":
    "Harbor sudah mencoba sumber yang ditemukan untuk {title}, tetapi tidak ada yang bisa diputar.",
  "No source starts by itself": "Tidak ada sumber yang mulai sendiri",
  "Harbor found sources for {title}, but none that it starts without asking. You can pick one yourself.":
    "Harbor menemukan sumber untuk {title}, tetapi tidak ada yang dimulai tanpa bertanya. Anda bisa memilih sendiri.",
  "No addon has a source for {title}.": "Tidak ada addon yang punya sumber untuk {title}.",
  "Often it is one of these:": "Sering kali penyebabnya salah satu dari ini:",
  "A debrid key (TorBox, Real-Debrid and others) is missing or has expired.":
    "Kunci debrid (TorBox, Real-Debrid, dan lainnya) belum ada atau sudah kedaluwarsa.",
  "No stream addon is installed (Torrentio, Comet, MediaFusion).":
    "Belum ada addon stream yang terpasang (Torrentio, Comet, MediaFusion).",
  "The title is too new, and no source has it yet.":
    "Judul ini terlalu baru, dan belum ada sumber yang memilikinya.",
  "Open the source list": "Buka daftar sumber",
  "Searching streams": "Mencari stream",
  "Real-Debrid, TorBox, AllDebrid and Premiumize all have short outages in which they send no links. Wait a few minutes and try again, or look at the status page of your service.":
    "Real-Debrid, TorBox, AllDebrid, dan Premiumize kadang mengalami gangguan singkat saat tidak mengirim tautan. Tunggu beberapa menit lalu coba lagi, atau lihat halaman status layanan Anda.",
  "Auto-play peer-to-peer sources from now on":
    "Mulai sekarang putar sumber peer-to-peer secara otomatis",
  "Stream via P2P": "Streaming lewat P2P",
  "Back to sources": "Kembali ke sumber",
  "Your debrid had a problem with this torrent. Pick a different source or try again.":
    "Layanan debrid Anda bermasalah dengan torrent ini. Pilih sumber lain atau coba lagi.",
  "Your debrid couldn't produce a playable link for this file. Pick a different source or try again.":
    "Layanan debrid Anda tidak dapat memberi tautan yang bisa diputar untuk file ini. Pilih sumber lain atau coba lagi.",
  "blocked by the network policy": "diblokir oleh kebijakan jaringan",
  "timed out": "waktu habis",
  "returned an error": "mengembalikan kesalahan",
  "couldn't be reached": "tidak dapat dijangkau",
  "Sources unavailable": "Sumber tidak tersedia",
  "The service refused the request, so there was nothing for the plugin to return.":
    "Layanan menolak permintaan, jadi plugin tidak punya apa pun untuk dikembalikan.",
  "Torrents are disabled in settings. Uncached streams will not play unless they come from a debrid service or a direct link.":
    "Torrent dinonaktifkan di pengaturan. Stream yang tidak ada di cache hanya diputar jika berasal dari layanan debrid atau tautan langsung.",
  "Switch quality": "Ganti kualitas",
  "Quality labels come from addons": "Label kualitas berasal dari addon",
  "The resolution is what the addon says it is, and some addons are wrong. 1080p or 4K on a film that is still in cinemas is often a recording from the cinema. Harbor ranks clear mismatches lower. If the first source looks odd, pick another one from the list.":
    "Resolusi adalah yang disebutkan addon, dan sebagian addon keliru. 1080p atau 4K pada film yang masih tayang di bioskop sering kali rekaman dari bioskop. Harbor menempatkan yang jelas tidak cocok lebih rendah. Jika sumber pertama tampak aneh, pilih yang lain dari daftar.",
  "{name} could not be reached": "{name} tidak dapat dijangkau",
  "So Harbor cannot tell whether this title has sources. Try again in a moment.":
    "Jadi Harbor tidak tahu apakah judul ini punya sumber. Coba lagi sebentar lagi.",
  "Still waiting for {names}": "Masih menunggu {names}",
  "wrong title": "judul salah",
  "Cam Recording": "Rekaman bioskop",
  "Standard Def": "Definisi standar",
  "Theater Capture": "Tangkapan bioskop",
  "Show {language} only": "Tampilkan {language} saja",
  "{language} only · +{n}": "{language} saja · +{n}",
};

export default pickerWords;
