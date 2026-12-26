// Smart picture: Settings, Shaders, the player's shader menu and the stats overlay.
const smartPicture: Record<string, string> = {
  "Waiting for the video's size": "Aguardando o tamanho do vídeo",
  "8K video: nothing to add": "Vídeo 8K: nada a acrescentar",
  "Shader files are missing. Open Settings, Shaders.":
    "Faltam arquivos de shader. Abra Configurações, Shaders.",
  "Film or series": "Filme ou série",
  "Full chain": "Cadeia completa",
  "Lighter upscaler": "Upscaler mais leve",
  "No upscaler": "Sem upscaler",
  "Sharpen only": "Somente nitidez",
  "Smart picture": "Imagem inteligente",
  "Switch Smart picture off in Settings, Shaders to choose shaders yourself.":
    "Desative a Imagem inteligente em Configurações, Shaders para escolher os shaders por conta própria.",
  Faithful: "Fiel",
  "Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines.":
    "Mantém o desenho como ele é: um upscaler neural, uma restauração suave e linhas mais finas.",
  Stylized: "Estilizado",
  "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.":
    "Entrega os animes ao Anime4K, com a predefinição escolhida em Shaders de anime. Mais nítido e mais processado.",
  "No neural upscaler. For laptops and older graphics cards.":
    "Sem upscaler neural. Para notebooks e placas de vídeo mais antigas.",
  "A lighter neural upscaler. Runs on most graphics cards.":
    "Um upscaler neural mais leve. Funciona na maioria das placas de vídeo.",
  "The full chain. Needs a strong graphics card.":
    "A cadeia completa. Precisa de uma placa de vídeo potente.",
  "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.":
    "O Harbor escolhe sozinho os shaders para cada vídeo: um conjunto para anime e outro para filmes e séries, de acordo com a resolução do vídeo.",
  "Enable Smart picture": "Ativar Imagem inteligente",
  "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.":
    "Baixa uma única vez os arquivos de shader necessários. Suas escolhas de Anime4K e de shaders ficam em pausa enquanto isto estiver ativado.",
  "Downloading the shader files...": "Baixando os arquivos de shader...",
  "Resting: the mpv profile is set to Smooth on weak PCs.":
    "Em pausa: o perfil do mpv está definido como Suave em PCs fracos.",
  "Resting: videos open in an external player.": "Em pausa: os vídeos abrem em um player externo.",
  "Resting: RTX Video Super Resolution is on and upscales the video itself.":
    "Em pausa: o RTX Video Super Resolution está ativado e amplia o vídeo por conta própria.",
  "Anime4K, fast": "Anime4K, rápido",
  Upscaler: "Upscaler",
  "Anime look": "Visual do anime",
  Strength: "Intensidade",
  "Automatic step-down": "Redução automática",
  "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.":
    "A reprodução travou antes, então a Imagem inteligente agora funciona de forma mais leve para esse tipo de vídeo neste computador.",
  "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.":
    "Se um vídeo travar, a Imagem inteligente funciona de forma mais leve para esse tipo de vídeo e se lembra disso.",
  Finishing: "Acabamento",
  "Adaptive sharpening, tuned for each resolution.":
    "Nitidez adaptativa, ajustada para cada resolução.",
  "Thinner anime lines": "Linhas de anime mais finas",
  "Makes line art finer after upscaling. Anime only, with the faithful look.":
    "Deixa o traço mais fino depois do upscaling. Somente anime, com o visual fiel.",
  "The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.":
    "As escolhas seguem o mpv-anime-build de Chinna95P, e os arquivos de shader ajustados dele são usados.",
  "Smart picture is on and picks the shaders. The choices here rest until you switch it off.":
    "A Imagem inteligente está ativada e escolhe os shaders. As escolhas daqui ficam em pausa até você desativá-la.",
  "Running lighter": "Funcionando mais leve",
  "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.":
    "Com o perfil do mpv Qualidade máxima, a Imagem inteligente usa seus próprios escaladores e seu próprio debanding enquanto está em uso.",
  "shaders.load.light": "Leve",
  "shaders.load.quality": "Qualidade",
  "shaders.load.heavy": "Pesado",
  "shaders.strength.light": "Leve",
  "shaders.strength.balanced": "Equilibrada",
  "shaders.strength.max": "Máxima",
  "shaders.variant.light": "Leve",
  "High quality HDR to SDR tone and gamut mapping as a shader pipeline, for PQ (HDR10) sources. Use this instead of Harbor's built-in tone-mapping. Turn off the built-in HDR to SDR conversion first, it cannot run alongside this. Needs the gpu-next renderer, so it is reliable on Windows and unverified on macOS.":
    "Mapeamento de tons e de gama de cores de HDR para SDR de alta qualidade como cadeia de shaders, para fontes PQ (HDR10). Use no lugar do mapeamento de tons embutido do Harbor. Desative primeiro a conversão de HDR para SDR embutida, ela não pode funcionar junto com este. Precisa do renderizador gpu-next, por isso é confiável no Windows e não foi verificado no macOS.",
  "Not verified on macOS yet. It needs the gpu-next renderer, which is reliable on Windows.":
    "Ainda não verificado no macOS. Precisa do renderizador gpu-next, que é confiável no Windows.",
  "Shader files": "Arquivos do shader",
  "Downloaded and ready to use. Re-download to pick up a newer version from the author.":
    "Baixado e pronto para usar. Baixe de novo para obter uma versão mais recente do autor.",
  "Light on the graphics card.": "Carga leve para a placa de vídeo.",
  "Moderate load on the graphics card.": "Carga moderada para a placa de vídeo.",
  "Heavy on the graphics card.": "Carga alta para a placa de vídeo.",
  "Applies to live action when you play it.": "Só se aplica a live-action durante a reprodução.",
};

export default smartPicture;
