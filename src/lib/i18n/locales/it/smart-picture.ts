// Smart picture: Settings, Shaders, the player's shader menu and the stats overlay.
const smartPicture: Record<string, string> = {
  "Waiting for the video's size": "In attesa delle dimensioni del video",
  "8K video: nothing to add": "Video 8K: niente da aggiungere",
  "Shader files are missing. Open Settings, Shaders.":
    "Mancano dei file shader. Apri Impostazioni, Shader.",
  "Film or series": "Film o serie",
  "Full chain": "Catena completa",
  "Lighter upscaler": "Upscaler più leggero",
  "No upscaler": "Nessun upscaler",
  "Sharpen only": "Solo nitidezza",
  "Smart picture": "Immagine intelligente",
  "Switch Smart picture off in Settings, Shaders to choose shaders yourself.":
    "Disattiva Immagine intelligente in Impostazioni, Shader per scegliere tu gli shader.",
  Faithful: "Fedele",
  "Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines.":
    "Mantiene il disegno così com'è: un upscaler neurale, un restauro delicato e linee più sottili.",
  Stylized: "Stilizzato",
  "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.":
    "Affida gli anime ad Anime4K, con la preimpostazione scelta in Shader per anime. Più nitido e più elaborato.",
  "No neural upscaler. For laptops and older graphics cards.":
    "Nessun upscaler neurale. Per portatili e schede grafiche meno recenti.",
  "A lighter neural upscaler. Runs on most graphics cards.":
    "Un upscaler neurale più leggero. Funziona sulla maggior parte delle schede grafiche.",
  "The full chain. Needs a strong graphics card.":
    "La catena completa. Richiede una scheda grafica potente.",
  "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.":
    "Harbor sceglie da solo gli shader per ogni video: un set per gli anime e uno per film e serie, adatti alla risoluzione del video.",
  "Enable Smart picture": "Attiva Immagine intelligente",
  "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.":
    "Scarica una sola volta i file shader necessari. Le tue scelte di Anime4K e degli shader restano in pausa finché è attiva.",
  "Downloading the shader files...": "Download dei file shader in corso...",
  "Resting: the mpv profile is set to Smooth on weak PCs.":
    "In pausa: il profilo mpv è impostato su Fluido sui PC meno potenti.",
  "Resting: videos open in an external player.":
    "In pausa: i video si aprono in un lettore esterno.",
  "Resting: RTX Video Super Resolution is on and upscales the video itself.":
    "In pausa: RTX Video Super Resolution è attivo e ingrandisce il video da sé.",
  "Anime4K, fast": "Anime4K, veloce",
  Upscaler: "Upscaler",
  "Anime look": "Aspetto degli anime",
  Strength: "Intensità",
  "Automatic step-down": "Riduzione automatica",
  "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.":
    "In precedenza la riproduzione andava a scatti, quindi Immagine intelligente ora funziona in modo più leggero per questo tipo di video su questo computer.",
  "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.":
    "Se un video va a scatti, Immagine intelligente funziona in modo più leggero per quel tipo di video e lo ricorda.",
  Finishing: "Finitura",
  "Adaptive sharpening, tuned for each resolution.":
    "Nitidezza adattiva, regolata per ogni risoluzione.",
  "Thinner anime lines": "Linee degli anime più sottili",
  "Makes line art finer after upscaling. Anime only, with the faithful look.":
    "Rende il tratto più fine dopo l'upscaling. Solo anime, con l'aspetto fedele.",
  "The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.":
    "Le scelte seguono mpv-anime-build di Chinna95P e vengono usati i suoi file shader ottimizzati.",
  "Smart picture is on and picks the shaders. The choices here rest until you switch it off.":
    "Immagine intelligente è attiva e sceglie gli shader. Le scelte qui restano in pausa finché non la disattivi.",
  "Running lighter": "Funzionamento più leggero",
  "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.":
    "Con il profilo mpv Qualità massima, Immagine intelligente usa i propri filtri di scalatura e il proprio debanding mentre è in funzione.",
  "shaders.load.light": "Leggero",
  "shaders.load.quality": "Qualità",
  "shaders.load.heavy": "Pesante",
  "shaders.strength.light": "Leggera",
  "shaders.strength.balanced": "Bilanciata",
  "shaders.strength.max": "Massima",
  "shaders.variant.light": "Leggera",
  "High quality HDR to SDR tone and gamut mapping as a shader pipeline, for PQ (HDR10) sources. Use this instead of Harbor's built-in tone-mapping. Turn off the built-in HDR to SDR conversion first, it cannot run alongside this. Needs the gpu-next renderer, so it is reliable on Windows and unverified on macOS.":
    "Mappatura dei toni e del gamut da HDR a SDR di alta qualità come catena di shader, per fonti PQ (HDR10). Usala al posto della mappatura dei toni integrata di Harbor. Disattiva prima la conversione integrata da HDR a SDR: non può funzionare insieme a questa. Richiede il renderer gpu-next, quindi è affidabile su Windows e non verificata su macOS.",
  "Not verified on macOS yet. It needs the gpu-next renderer, which is reliable on Windows.":
    "Non ancora verificato su macOS. Richiede il renderer gpu-next, che è affidabile su Windows.",
  "Shader files": "File dello shader",
  "Downloaded and ready to use. Re-download to pick up a newer version from the author.":
    "Scaricato e pronto all'uso. Scaricalo di nuovo per ottenere una versione più recente dall'autore.",
  "Light on the graphics card.": "Carico leggero per la scheda grafica.",
  "Moderate load on the graphics card.": "Carico moderato per la scheda grafica.",
  "Heavy on the graphics card.": "Carico elevato per la scheda grafica.",
  "Applies to live action when you play it.": "Si applica al live action durante la riproduzione.",
};

export default smartPicture;
