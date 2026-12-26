// Smart picture: Settings, Shaders, the player's shader menu and the stats overlay.
const smartPicture: Record<string, string> = {
  "Waiting for the video's size": "Esperando el tamaño del video",
  "8K video: nothing to add": "Video 8K: nada que añadir",
  "Shader files are missing. Open Settings, Shaders.":
    "Faltan archivos de shaders. Abre Configuración, Shaders.",
  "Film or series": "Película o serie",
  "Full chain": "Cadena completa",
  "Lighter upscaler": "Escalador más ligero",
  "No upscaler": "Sin escalador",
  "Sharpen only": "Solo enfoque",
  "Smart picture": "Imagen inteligente",
  "Switch Smart picture off in Settings, Shaders to choose shaders yourself.":
    "Desactiva Imagen inteligente en Configuración, Shaders para elegir los shaders tú mismo.",
  Faithful: "Fiel",
  "Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines.":
    "Mantiene el dibujo tal como es: un escalador neuronal, una restauración suave y líneas más finas.",
  Stylized: "Estilizado",
  "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.":
    "Entrega el anime a Anime4K, con el preajuste elegido en Shaders de anime. Más nítido y más procesado.",
  "No neural upscaler. For laptops and older graphics cards.":
    "Sin escalador neuronal. Para portátiles y tarjetas gráficas antiguas.",
  "A lighter neural upscaler. Runs on most graphics cards.":
    "Un escalador neuronal más ligero. Funciona en la mayoría de las tarjetas gráficas.",
  "The full chain. Needs a strong graphics card.":
    "La cadena completa. Necesita una tarjeta gráfica potente.",
  "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.":
    "Harbor elige por sí solo los shaders para cada video: un conjunto para anime y otro para películas y series, ajustados a la resolución del video.",
  "Enable Smart picture": "Activar Imagen inteligente",
  "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.":
    "Descarga una sola vez los archivos de shaders que necesita. Tus propias opciones de Anime4K y de shaders quedan en pausa mientras esté activada.",
  "Downloading the shader files...": "Descargando los archivos de shaders...",
  "Resting: the mpv profile is set to Smooth on weak PCs.":
    "En pausa: el perfil de mpv está en Fluido en computadoras poco potentes.",
  "Resting: videos open in an external player.":
    "En pausa: los videos se abren en un reproductor externo.",
  "Resting: RTX Video Super Resolution is on and upscales the video itself.":
    "En pausa: RTX Video Super Resolution está activado y escala el video por su cuenta.",
  "Anime4K, fast": "Anime4K, rápido",
  Upscaler: "Escalador",
  "Anime look": "Aspecto del anime",
  Strength: "Intensidad",
  "Automatic step-down": "Reducción automática",
  "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.":
    "La reproducción se entrecortó antes, así que Imagen inteligente ahora funciona de forma más ligera para ese tipo de video en esta computadora.",
  "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.":
    "Si un video se entrecorta, Imagen inteligente funciona de forma más ligera para ese tipo de video y lo recuerda.",
  Finishing: "Acabado",
  "Adaptive sharpening, tuned for each resolution.":
    "Enfoque adaptativo, ajustado para cada resolución.",
  "Thinner anime lines": "Líneas de anime más finas",
  "Makes line art finer after upscaling. Anime only, with the faithful look.":
    "Afina el trazo después del escalado. Solo anime, con el aspecto fiel.",
  "The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.":
    "Las opciones siguen mpv-anime-build de Chinna95P y se usan sus archivos de shaders ajustados.",
  "Smart picture is on and picks the shaders. The choices here rest until you switch it off.":
    "Imagen inteligente está activada y elige los shaders. Las opciones de aquí quedan en pausa hasta que la desactives.",
  "Running lighter": "Funcionando más ligero",
  "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.":
    "Con el perfil de mpv Calidad máxima, Imagen inteligente usa sus propios escaladores y su propio debanding mientras funciona.",
  "shaders.load.light": "Ligero",
  "shaders.load.quality": "Calidad",
  "shaders.load.heavy": "Intenso",
  "shaders.strength.light": "Ligera",
  "shaders.strength.balanced": "Equilibrada",
  "shaders.strength.max": "Máxima",
  "shaders.variant.light": "Ligera",
  "High quality HDR to SDR tone and gamut mapping as a shader pipeline, for PQ (HDR10) sources. Use this instead of Harbor's built-in tone-mapping. Turn off the built-in HDR to SDR conversion first, it cannot run alongside this. Needs the gpu-next renderer, so it is reliable on Windows and unverified on macOS.":
    "Mapeo de tonos y de gama de colores de HDR a SDR de alta calidad como cadena de shaders, para fuentes PQ (HDR10). Úsalo en lugar del mapeo de tonos integrado de Harbor. Desactiva primero la conversión integrada de HDR a SDR, no puede funcionar a la vez. Necesita el renderizador gpu-next, por lo que es fiable en Windows y no está verificado en macOS.",
  "Not verified on macOS yet. It needs the gpu-next renderer, which is reliable on Windows.":
    "Aún no verificado en macOS. Necesita el renderizador gpu-next, que es fiable en Windows.",
  "Shader files": "Archivos del shader",
  "Downloaded and ready to use. Re-download to pick up a newer version from the author.":
    "Descargado y listo para usar. Vuelve a descargarlo para obtener una versión más reciente del autor.",
  "Light on the graphics card.": "Poca carga para la tarjeta gráfica.",
  "Moderate load on the graphics card.": "Carga moderada para la tarjeta gráfica.",
  "Heavy on the graphics card.": "Mucha carga para la tarjeta gráfica.",
  "Applies to live action when you play it.": "Se aplica a la acción real cuando la reproduces.",
};

export default smartPicture;
