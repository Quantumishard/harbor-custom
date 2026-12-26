const androidConnect: Record<string, string> = {
  "tvSetup.encrypted": "A conexão é criptografada. O celular precisa de internet.",
  "tvSetup.enter": "Digite o código exibido na TV",
  "tvSetup.offline": "Não foi possível acessar o Harbor. Tentando de novo…",
  "devices.external": "Servidores de streaming externos",
  "devices.processingIntro":
    "Um computador pareado pode ajustar a imagem e aplicar shaders antes de enviar o vídeo para a TV.",
  "devices.processingPair": "Nenhum computador pareado. Pareie um em “{devices}”.",
  "devices.processingSharing": "No computador {name}, ative “{setting}” no Harbor.",
  "devices.processingOffline":
    "{name} está offline. Abra o Harbor nesse computador e verifique se os dois dispositivos estão na mesma rede.",
  "devices.useProcessing": "Usar para processamento",
  "devices.useP2p": "Usar para P2P",
  "devices.prefer": "Preferir servidores selecionados",
  "devices.streamScope": "Apenas streaming. Sem controle remoto ou acesso às configurações.",
  "devices.fullScope":
    "O pareamento permite o controle remoto. Compartilhe o código apenas com dispositivos confiáveis.",
  "devices.allowRemote": "Permitir controle por dispositivos pareados",
  "devices.shareEngine": "Compartilhar o mecanismo P2P com dispositivos pareados",
  "devices.engine": "Reprodução P2P",
  "devices.autoEngine": "Automático quando necessário",
  "Connect with other devices": "Conectar a outros dispositivos",
  "Pairing, remote control and playing through another device.":
    "Pareamento, controle remoto e reprodução por outro dispositivo.",
  "Lets any device on your Wi-Fi open this Harbor as a web page.":
    "Permite que qualquer dispositivo no seu Wi-Fi abra este Harbor como página da web.",
  "Connect this Harbor with your phone, TV and other computers on the same Wi-Fi.":
    "Conecte este Harbor ao seu celular, TV e outros computadores no mesmo Wi-Fi.",
  "nav.devices": "Seus dispositivos",
  "devices.pairOutward":
    "Para controlar o Harbor à distância, inicie aqui o pareamento com seu celular ou computador.",
  "devices.codeShownOn": "Digite o código exibido em {name}.",
  "devices.typeCodeOn": "Digite este código em {name}.",
  "devices.pairTvHint": "Para parear uma TV, abra primeiro Seus dispositivos nela.",
  "devices.pairFromComputer":
    "Para não digitar na TV, abra Seus dispositivos no computador, escolha Parear dispositivo e selecione esta TV.",
  "devices.needConnect":
    "Ative “Conectar a outros dispositivos” nas configurações e tente novamente.",
  "devices.local": "Este dispositivo",
  "Changing settings on {device}": "Alterando configurações em {device}",
  "Return to this device": "Voltar a este dispositivo",
  "Enable network sharing on your processor. Keep both devices on the same trusted network.":
    "Ative o compartilhamento de rede no processador. Conecte os dois dispositivos à mesma rede confiável.",
  "Pairing code": "Código de pareamento",
  "IP address": "Endereço IP",
  "Pair device": "Parear dispositivo",
  "Devices and video processing": "Dispositivos e processamento de vídeo",
  "Burn in ASS subtitles": "Gravar legendas ASS no vídeo",
  "Auto-sync on processor": "Sincronizar no processador",
  Hue: "Matiz",
  "Processor offline": "Processador offline",
  "No reliable subtitle match": "Nenhuma sincronização confiável",
  "Video processing failed": "Falha no processamento de vídeo",
  "Process video for paired devices": "Processar vídeo para dispositivos pareados",
  "Let paired devices edit settings": "Permitir que dispositivos pareados alterem as configurações",
  "Process HTML5 video": "Processar vídeo HTML5",
  "Boost SDR to HDR": "Converter SDR em HDR",
  "CPU encoding": "Codificação por CPU",
  "Processing converts Dolby Vision to HDR10 for this video.":
    "O processamento converte Dolby Vision em HDR10 neste vídeo.",
  "Keep Dolby Vision": "Manter Dolby Vision",
  "Video processing": "Processamento de vídeo",
  "No compatible webOS package available": "Nenhum pacote compatível com webOS disponível",
  "Desktop Only": "Apenas computador",
  "Run in the background": "Executar em segundo plano",
  "Remote access, recording and alerts": "Acesso remoto, gravação e alertas",
  "Allow notifications": "Permitir notificações",
  "Open in another player": "Abrir em outro reprodutor",
  "No compatible APK available": "Nenhum APK compatível disponível",
  "No logs available": "Nenhum registro disponível",
  Recording: "Gravando",
  "Check Wi-Fi. Retrying…": "Verifique o Wi-Fi. Tentando novamente…",
  "Connect to Harbor": "Conectar ao Harbor",
  "Use the same trusted Wi-Fi. On your TV or computer, open Settings → Remotes and enable sharing.":
    "Use a mesma rede Wi-Fi confiável. Na TV ou no computador, abra Configurações → Controles remotos e ative o compartilhamento.",
  "Sent to remote device": "Enviado ao dispositivo remoto",
  "Scan QR code": "Escanear código QR",
  "Camera unavailable. Allow camera access or paste the link.":
    "Câmera indisponível. Permita o acesso ou cole o link.",
  "Switch to Standard?": "Mudar para a visualização padrão?",
  "Pairing link": "Link de pareamento",
  "Paste pairing link": "Cole o link de pareamento",
  "Invalid Harbor link or QR code.": "Link do Harbor ou código QR inválido.",
  "Link your Discord account to share activity.":
    "Vincule sua conta do Discord para compartilhar atividades.",
  "Link Discord": "Vincular Discord",
  Linked: "Vinculado",
  "Connection failed": "Falha na conexão",
  Unlink: "Desvincular",
  "That code did not match. Check it and try again.":
    "O código não corresponde. Confira e tente novamente.",
  "That code has expired. Start again for a new one.":
    "O código expirou. Comece de novo para obter outro.",
  "That Harbor already trusts this device. Forget it there, then pair again.":
    "Esse Harbor já confia neste dispositivo. Remova-o lá e emparelhe novamente.",
  "That Harbor is already pairing with something else. Try again in a few minutes.":
    "Esse Harbor já está emparelhando com outro dispositivo. Tente novamente em alguns minutos.",
  "The connection to that Harbor was lost. Keep both awake and on the same network.":
    "A conexão com esse Harbor foi perdida. Mantenha os dois ligados e na mesma rede.",
  "That Harbor did not answer.": "Esse Harbor não respondeu.",
  "Could not reach that Harbor. Check the address and that both are on the same network.":
    "Não foi possível alcançar esse Harbor. Confira o endereço e se os dois estão na mesma rede.",
  "Update Harbor on the other device first.": "Atualize primeiro o Harbor no outro dispositivo.",
  "A different Harbor answered. Scan again before pairing.":
    "Outro Harbor respondeu. Procure novamente antes de emparelhar.",
  "Pairing is switched off on that Harbor.": "O emparelhamento está desativado nesse Harbor.",
  "That Harbor refused to pair.": "Esse Harbor recusou o emparelhamento.",
};

export default androidConnect;
