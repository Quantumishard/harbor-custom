// Smart picture: Settings, Shaders, the player's shader menu and the stats overlay.
const smartPicture: Record<string, string> = {
  "Waiting for the video's size": "En attente de la taille de la vidéo",
  "8K video: nothing to add": "Vidéo 8K : rien à ajouter",
  "Shader files are missing. Open Settings, Shaders.":
    "Des fichiers de shaders sont manquants. Ouvrez Paramètres, Nuanceurs.",
  "Film or series": "Film ou série",
  "Full chain": "Chaîne complète",
  "Lighter upscaler": "Upscaler plus léger",
  "No upscaler": "Aucun upscaler",
  "Sharpen only": "Netteté seule",
  "Smart picture": "Image intelligente",
  "Switch Smart picture off in Settings, Shaders to choose shaders yourself.":
    "Désactivez Image intelligente dans Paramètres, Nuanceurs pour choisir vous-même les shaders.",
  Faithful: "Fidèle",
  "Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines.":
    "Garde le dessin tel qu’il est : un upscaler neuronal, une restauration douce et des lignes plus fines.",
  Stylized: "Stylisé",
  "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.":
    "Confie les anime à Anime4K, avec le préréglage choisi dans Shaders pour anime. Plus net et plus traité.",
  "No neural upscaler. For laptops and older graphics cards.":
    "Pas d’upscaler neuronal. Pour les ordinateurs portables et les cartes graphiques anciennes.",
  "A lighter neural upscaler. Runs on most graphics cards.":
    "Un upscaler neuronal plus léger. Fonctionne sur la plupart des cartes graphiques.",
  "The full chain. Needs a strong graphics card.":
    "La chaîne complète. Nécessite une carte graphique puissante.",
  "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.":
    "Harbor choisit lui-même les shaders pour chaque vidéo : un ensemble pour les anime, un pour les films et séries, adaptés à la résolution de la vidéo.",
  "Enable Smart picture": "Activer Image intelligente",
  "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.":
    "Télécharge une seule fois les fichiers de shaders nécessaires. Vos propres choix d’Anime4K et de shaders sont mis en veille tant que cette option est activée.",
  "Downloading the shader files...": "Téléchargement des fichiers de shaders...",
  "Resting: the mpv profile is set to Smooth on weak PCs.":
    "En veille : le profil mpv est réglé sur Fluide sur les PC peu puissants.",
  "Resting: videos open in an external player.":
    "En veille : les vidéos s’ouvrent dans un lecteur externe.",
  "Resting: RTX Video Super Resolution is on and upscales the video itself.":
    "En veille : RTX Video Super Resolution est activé et met lui-même la vidéo à l’échelle.",
  "Anime4K, fast": "Anime4K, rapide",
  Upscaler: "Upscaler",
  "Anime look": "Rendu des anime",
  Strength: "Intensité",
  "Automatic step-down": "Réduction automatique",
  "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.":
    "La lecture a saccadé auparavant, Image intelligente fonctionne donc en plus léger pour ce type de vidéo sur cet ordinateur.",
  "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.":
    "Si une vidéo saccade, Image intelligente fonctionne en plus léger pour ce type de vidéo et s’en souvient.",
  Finishing: "Finition",
  "Adaptive sharpening, tuned for each resolution.":
    "Netteté adaptative, réglée pour chaque résolution.",
  "Thinner anime lines": "Lignes d’anime plus fines",
  "Makes line art finer after upscaling. Anime only, with the faithful look.":
    "Affine le trait après la mise à l’échelle. Anime uniquement, avec le rendu fidèle.",
  "The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.":
    "Les choix suivent mpv-anime-build de Chinna95P, et ses fichiers de shaders ajustés sont utilisés.",
  "Smart picture is on and picks the shaders. The choices here rest until you switch it off.":
    "Image intelligente est activée et choisit les shaders. Les choix faits ici sont en veille jusqu’à ce que vous la désactiviez.",
  "Running lighter": "Fonctionnement allégé",
  "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.":
    "Avec le profil mpv Qualité maximale, Image intelligente utilise ses propres filtres de mise à l’échelle et son propre debanding tant qu’elle fonctionne.",
  "shaders.load.light": "Léger",
  "shaders.load.quality": "Qualité",
  "shaders.load.heavy": "Lourd",
  "shaders.strength.light": "Légère",
  "shaders.strength.balanced": "Équilibrée",
  "shaders.strength.max": "Maximale",
  "shaders.variant.light": "Légère",
  "High quality HDR to SDR tone and gamut mapping as a shader pipeline, for PQ (HDR10) sources. Use this instead of Harbor's built-in tone-mapping. Turn off the built-in HDR to SDR conversion first, it cannot run alongside this. Needs the gpu-next renderer, so it is reliable on Windows and unverified on macOS.":
    "Mappage tonal et de gamut HDR vers SDR de haute qualité, sous forme de chaîne de shaders, pour les sources PQ (HDR10). Utilisez-le à la place du mappage tonal intégré à Harbor. Désactivez d’abord la conversion HDR vers SDR intégrée, elle ne peut pas fonctionner en même temps. Nécessite le moteur de rendu gpu-next : il est donc fiable sous Windows et non vérifié sous macOS.",
  "Not verified on macOS yet. It needs the gpu-next renderer, which is reliable on Windows.":
    "Pas encore vérifié sous macOS. Nécessite le moteur de rendu gpu-next, qui est fiable sous Windows.",
  "Shader files": "Fichiers du shader",
  "Downloaded and ready to use. Re-download to pick up a newer version from the author.":
    "Téléchargé et prêt à l’emploi. Téléchargez-le à nouveau pour obtenir une version plus récente de l’auteur.",
  "Light on the graphics card.": "Charge légère pour la carte graphique.",
  "Moderate load on the graphics card.": "Charge modérée pour la carte graphique.",
  "Heavy on the graphics card.": "Charge élevée pour la carte graphique.",
  "Applies to live action when you play it.":
    "S’applique aux prises de vues réelles lorsque vous les regardez.",
};

export default smartPicture;
