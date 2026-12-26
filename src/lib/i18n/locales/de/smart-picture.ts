// Smart picture: Settings, Shaders, the player's shader menu and the stats overlay.
const smartPicture: Record<string, string> = {
  "Waiting for the video's size": "Warte auf die Größe des Videos",
  "8K video: nothing to add": "8K-Video: nichts hinzuzufügen",
  "Shader files are missing. Open Settings, Shaders.":
    "Shader-Dateien fehlen. Öffne Einstellungen, Shader.",
  "Film or series": "Film oder Serie",
  "Full chain": "Volle Kette",
  "Lighter upscaler": "Leichterer Upscaler",
  "No upscaler": "Kein Upscaler",
  "Sharpen only": "Nur Schärfen",
  "Smart picture": "Smartes Bild",
  "Switch Smart picture off in Settings, Shaders to choose shaders yourself.":
    "Schalte Smartes Bild unter Einstellungen, Shader aus, um Shader selbst zu wählen.",
  Faithful: "Originalgetreu",
  "Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines.":
    "Lässt die Zeichnung, wie sie ist: ein neuronaler Upscaler, eine sanfte Restaurierung und dünnere Linien.",
  Stylized: "Stilisiert",
  "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.":
    "Übergibt Anime an Anime4K, mit der unter Anime-Shader gewählten Voreinstellung. Schärfer und stärker bearbeitet.",
  "No neural upscaler. For laptops and older graphics cards.":
    "Kein neuronaler Upscaler. Für Laptops und ältere Grafikkarten.",
  "A lighter neural upscaler. Runs on most graphics cards.":
    "Ein leichterer neuronaler Upscaler. Läuft auf den meisten Grafikkarten.",
  "The full chain. Needs a strong graphics card.":
    "Die volle Kette. Braucht eine starke Grafikkarte.",
  "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.":
    "Harbor wählt die Shader für jedes Video selbst: ein Satz für Anime, einer für Filme und Serien, passend zur Auflösung des Videos.",
  "Enable Smart picture": "Smartes Bild aktivieren",
  "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.":
    "Lädt die benötigten Shader-Dateien einmalig herunter. Deine eigene Anime4K- und Shader-Auswahl ruht, solange dies an ist.",
  "Downloading the shader files...": "Shader-Dateien werden heruntergeladen...",
  "Resting: the mpv profile is set to Smooth on weak PCs.":
    "Ruht: Das mpv-Profil steht auf Flüssig auf leistungsschwachen PCs.",
  "Resting: videos open in an external player.":
    "Ruht: Videos öffnen sich in einem externen Player.",
  "Resting: RTX Video Super Resolution is on and upscales the video itself.":
    "Ruht: RTX Video Super Resolution ist an und skaliert das Video selbst hoch.",
  "Anime4K, fast": "Anime4K, schnell",
  Upscaler: "Upscaler",
  "Anime look": "Anime-Look",
  Strength: "Stärke",
  "Automatic step-down": "Automatisches Herunterstufen",
  "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.":
    "Die Wiedergabe hat zuvor geruckelt, daher läuft Smartes Bild für diese Art von Video auf diesem Computer jetzt leichter.",
  "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.":
    "Wenn ein Video ruckelt, läuft Smartes Bild für diese Art von Video leichter und merkt sich das.",
  Finishing: "Feinschliff",
  "Adaptive sharpening, tuned for each resolution.":
    "Adaptives Schärfen, abgestimmt auf jede Auflösung.",
  "Thinner anime lines": "Dünnere Anime-Linien",
  "Makes line art finer after upscaling. Anime only, with the faithful look.":
    "Macht Linien nach dem Hochskalieren feiner. Nur Anime, mit dem originalgetreuen Look.",
  "The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.":
    "Die Auswahl folgt mpv-anime-build von Chinna95P, und dessen abgestimmte Shader-Dateien werden verwendet.",
  "Smart picture is on and picks the shaders. The choices here rest until you switch it off.":
    "Smartes Bild ist an und wählt die Shader. Die Auswahl hier ruht, bis du es ausschaltest.",
  "Running lighter": "Läuft leichter",
  "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.":
    "Mit dem mpv-Profil Maximale Qualität nutzt Smartes Bild, solange es läuft, seine eigenen Skalierer und sein eigenes Debanding.",
  "shaders.load.light": "Leicht",
  "shaders.load.quality": "Qualität",
  "shaders.load.heavy": "Schwer",
  "shaders.strength.light": "Leicht",
  "shaders.strength.balanced": "Ausgewogen",
  "shaders.strength.max": "Maximum",
  "shaders.variant.light": "Leicht",
  "High quality HDR to SDR tone and gamut mapping as a shader pipeline, for PQ (HDR10) sources. Use this instead of Harbor's built-in tone-mapping. Turn off the built-in HDR to SDR conversion first, it cannot run alongside this. Needs the gpu-next renderer, so it is reliable on Windows and unverified on macOS.":
    "Hochwertiges Tone- und Gamut-Mapping von HDR zu SDR als Shader-Pipeline, für PQ-Quellen (HDR10). Verwende es anstelle von Harbors integriertem Tone-Mapping. Deaktiviere zuerst die integrierte HDR-zu-SDR-Konvertierung, sie kann nicht gleichzeitig laufen. Benötigt den Renderer gpu-next, ist daher unter Windows zuverlässig und unter macOS ungeprüft.",
  "Not verified on macOS yet. It needs the gpu-next renderer, which is reliable on Windows.":
    "Unter macOS noch nicht geprüft. Benötigt den Renderer gpu-next, der unter Windows zuverlässig ist.",
  "Shader files": "Shader-Dateien",
  "Downloaded and ready to use. Re-download to pick up a newer version from the author.":
    "Heruntergeladen und einsatzbereit. Lade erneut herunter, um eine neuere Version des Autors zu erhalten.",
  "Light on the graphics card.": "Geringe Last für die Grafikkarte.",
  "Moderate load on the graphics card.": "Mittlere Last für die Grafikkarte.",
  "Heavy on the graphics card.": "Hohe Last für die Grafikkarte.",
  "Applies to live action when you play it.": "Gilt beim Abspielen von Realfilmen.",
};

export default smartPicture;
