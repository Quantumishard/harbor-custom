// Smart picture: Settings, Shaders, the player's shader menu and the stats overlay.
const smartPicture: Record<string, string> = {
  "Waiting for the video's size": "Oczekiwanie na rozmiar wideo",
  "8K video: nothing to add": "Wideo 8K: nie ma nic do dodania",
  "Shader files are missing. Open Settings, Shaders.":
    "Brakuje plików shaderów. Otwórz Ustawienia, Shadery.",
  "Film or series": "Film lub serial",
  "Full chain": "Pełny łańcuch",
  "Lighter upscaler": "Lżejszy skaler",
  "No upscaler": "Bez skalera",
  "Sharpen only": "Tylko wyostrzenie",
  "Smart picture": "Inteligentny obraz",
  "Switch Smart picture off in Settings, Shaders to choose shaders yourself.":
    "Wyłącz Inteligentny obraz w Ustawieniach, Shadery, aby samodzielnie wybierać shadery.",
  Faithful: "Wierny",
  "Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines.":
    "Zachowuje rysunek taki, jaki jest: skaler neuronowy, delikatna rekonstrukcja i cieńsze linie.",
  Stylized: "Stylizowany",
  "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.":
    "Przekazuje anime do Anime4K z ustawieniem wstępnym wybranym w sekcji Shadery anime. Ostrzejszy i mocniej przetworzony obraz.",
  "No neural upscaler. For laptops and older graphics cards.":
    "Bez skalera neuronowego. Dla laptopów i starszych kart graficznych.",
  "A lighter neural upscaler. Runs on most graphics cards.":
    "Lżejszy skaler neuronowy. Działa na większości kart graficznych.",
  "The full chain. Needs a strong graphics card.":
    "Pełny łańcuch. Wymaga wydajnej karty graficznej.",
  "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.":
    "Harbor sam dobiera shadery do każdego wideo: jeden zestaw dla anime, drugi dla filmów i seriali, dopasowane do rozdzielczości wideo.",
  "Enable Smart picture": "Włącz Inteligentny obraz",
  "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.":
    "Jednorazowo pobiera potrzebne pliki shaderów. Twoje własne ustawienia Anime4K i shaderów są wstrzymane, gdy ta opcja jest włączona.",
  "Downloading the shader files...": "Pobieranie plików shaderów...",
  "Resting: the mpv profile is set to Smooth on weak PCs.":
    "Wstrzymano: profil mpv jest ustawiony na Płynne odtwarzanie na słabszych komputerach.",
  "Resting: videos open in an external player.":
    "Wstrzymano: wideo otwiera się w zewnętrznym odtwarzaczu.",
  "Resting: RTX Video Super Resolution is on and upscales the video itself.":
    "Wstrzymano: RTX Video Super Resolution jest włączone i samo skaluje wideo.",
  "Anime4K, fast": "Anime4K, szybki",
  Upscaler: "Skaler",
  "Anime look": "Wygląd anime",
  Strength: "Siła",
  "Automatic step-down": "Automatyczne obniżanie",
  "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.":
    "Odtwarzanie wcześniej się zacinało, więc Inteligentny obraz działa teraz lżej dla tego rodzaju wideo na tym komputerze.",
  "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.":
    "Jeśli wideo się zacina, Inteligentny obraz działa lżej dla tego rodzaju wideo i to zapamiętuje.",
  Finishing: "Wykończenie",
  "Adaptive sharpening, tuned for each resolution.":
    "Adaptacyjne wyostrzanie, dostrojone do każdej rozdzielczości.",
  "Thinner anime lines": "Cieńsze linie w anime",
  "Makes line art finer after upscaling. Anime only, with the faithful look.":
    "Wysubtelnia kreskę po skalowaniu. Tylko anime, z wiernym wyglądem.",
  "The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.":
    "Wybory są zgodne z mpv-anime-build autorstwa Chinna95P i używane są jego dostrojone pliki shaderów.",
  "Smart picture is on and picks the shaders. The choices here rest until you switch it off.":
    "Inteligentny obraz jest włączony i dobiera shadery. Tutejsze ustawienia są wstrzymane, dopóki go nie wyłączysz.",
  "Running lighter": "Działa lżej",
  "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.":
    "Przy profilu mpv Najwyższa jakość Inteligentny obraz używa podczas działania własnych skalerów i własnego debandingu.",
  "shaders.load.light": "Małe obciążenie",
  "shaders.load.quality": "Jakość",
  "shaders.load.heavy": "Duże obciążenie",
  "shaders.strength.light": "Lekka",
  "shaders.strength.balanced": "Zrównoważona",
  "shaders.strength.max": "Maksymalna",
  "shaders.variant.light": "Lekki",
  "High quality HDR to SDR tone and gamut mapping as a shader pipeline, for PQ (HDR10) sources. Use this instead of Harbor's built-in tone-mapping. Turn off the built-in HDR to SDR conversion first, it cannot run alongside this. Needs the gpu-next renderer, so it is reliable on Windows and unverified on macOS.":
    "Wysokiej jakości mapowanie tonów i gamutu z HDR na SDR w postaci łańcucha shaderów, dla źródeł PQ (HDR10). Użyj go zamiast wbudowanego w Harbor mapowania tonów. Najpierw wyłącz wbudowaną konwersję HDR na SDR, nie może działać jednocześnie. Wymaga renderera gpu-next, więc działa niezawodnie w systemie Windows, a w macOS nie zostało sprawdzone.",
  "Not verified on macOS yet. It needs the gpu-next renderer, which is reliable on Windows.":
    "Jeszcze niesprawdzone w macOS. Wymaga renderera gpu-next, który działa niezawodnie w systemie Windows.",
  "Shader files": "Pliki shadera",
  "Downloaded and ready to use. Re-download to pick up a newer version from the author.":
    "Pobrano i gotowe do użycia. Pobierz ponownie, aby uzyskać nowszą wersję od autora.",
  "Light on the graphics card.": "Małe obciążenie karty graficznej.",
  "Moderate load on the graphics card.": "Umiarkowane obciążenie karty graficznej.",
  "Heavy on the graphics card.": "Duże obciążenie karty graficznej.",
  "Applies to live action when you play it.": "Dotyczy produkcji aktorskich podczas odtwarzania.",
};

export default smartPicture;
