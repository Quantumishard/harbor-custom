const androidConnect: Record<string, string> = {
  "tvSetup.encrypted": "La connessione è cifrata. Il telefono deve avere accesso a Internet.",
  "tvSetup.enter": "Inserisci il codice mostrato sulla TV",
  "tvSetup.offline": "Harbor non è raggiungibile. Nuovo tentativo…",
  "devices.external": "Server di streaming esterni",
  "devices.processingIntro":
    "Un computer abbinato può regolare l’immagine e applicare gli shader prima di inviare il video alla TV.",
  "devices.processingPair": "Nessun computer abbinato. Abbinane uno in «{devices}».",
  "devices.processingSharing": "Su {name}, attiva «{setting}» in Harbor.",
  "devices.processingOffline":
    "{name} è offline. Apri Harbor su quel computer e verifica che entrambi i dispositivi siano sulla stessa rete.",
  "devices.useProcessing": "Usa per elaborazione",
  "devices.useP2p": "Usa per P2P",
  "devices.prefer": "Preferisci i server selezionati",
  "devices.streamScope": "Solo streaming. Nessun controllo remoto o accesso alle impostazioni.",
  "devices.fullScope":
    "L’abbinamento consente il controllo remoto. Condividi il codice solo con dispositivi fidati.",
  "devices.allowRemote": "Consenti il controllo dai dispositivi associati",
  "devices.shareEngine": "Condividi il motore P2P con i dispositivi associati",
  "devices.engine": "Riproduzione P2P",
  "devices.autoEngine": "Automatico se necessario",
  "Connect with other devices": "Connetti ad altri dispositivi",
  "Pairing, remote control and playing through another device.":
    "Associazione, controllo remoto e riproduzione tramite un altro dispositivo.",
  "Lets any device on your Wi-Fi open this Harbor as a web page.":
    "Consente a qualsiasi dispositivo sul tuo Wi-Fi di aprire questo Harbor come pagina web.",
  "Connect this Harbor with your phone, TV and other computers on the same Wi-Fi.":
    "Connetti questo Harbor al telefono, alla TV e ad altri computer sulla stessa rete Wi-Fi.",
  "nav.devices": "I tuoi dispositivi",
  "devices.pairOutward":
    "Per controllare Harbor a distanza, avvia qui l’abbinamento con il telefono o il computer.",
  "devices.codeShownOn": "Digita il codice mostrato su {name}.",
  "devices.typeCodeOn": "Digita questo codice su {name}.",
  "devices.pairTvHint": "Per abbinare una TV, apri prima I tuoi dispositivi sulla TV.",
  "devices.pairFromComputer":
    "Per non digitare sulla TV, apri I tuoi dispositivi sul computer, scegli Abbina dispositivo e seleziona questa TV.",
  "devices.needConnect": "Attiva “Connetti ad altri dispositivi” nelle impostazioni, poi riprova.",
  "devices.local": "Questo dispositivo",
  "Changing settings on {device}": "Modifica impostazioni su {device}",
  "Return to this device": "Torna a questo dispositivo",
  "Enable network sharing on your processor. Keep both devices on the same trusted network.":
    "Attiva la condivisione in rete sul dispositivo di elaborazione. Usa la stessa rete affidabile per entrambi i dispositivi.",
  "Pairing code": "Codice di abbinamento",
  "IP address": "Indirizzo IP",
  "Pair device": "Abbina dispositivo",
  "Devices and video processing": "Dispositivi ed elaborazione video",
  "Burn in ASS subtitles": "Imprimi i sottotitoli ASS",
  "Auto-sync on processor": "Sincronizza sul dispositivo di elaborazione",
  Hue: "Tonalità",
  "Processor offline": "Dispositivo di elaborazione offline",
  "No reliable subtitle match": "Nessuna sincronizzazione affidabile",
  "Video processing failed": "Elaborazione video non riuscita",
  "Process video for paired devices": "Elabora video per i dispositivi abbinati",
  "Let paired devices edit settings":
    "Consenti ai dispositivi abbinati di modificare le impostazioni",
  "Process HTML5 video": "Elabora video HTML5",
  "Boost SDR to HDR": "Converti SDR in HDR",
  "CPU encoding": "Codifica con CPU",
  "Processing converts Dolby Vision to HDR10 for this video.":
    "L’elaborazione converte Dolby Vision in HDR10 per questo video.",
  "Keep Dolby Vision": "Mantieni Dolby Vision",
  "Video processing": "Elaborazione video",
  "No compatible webOS package available": "Nessun pacchetto webOS compatibile disponibile",
  "Desktop Only": "Solo desktop",
  "Run in the background": "Esegui in background",
  "Remote access, recording and alerts": "Accesso remoto, registrazione e avvisi",
  "Allow notifications": "Consenti notifiche",
  "Open in another player": "Apri in un altro lettore",
  "No compatible APK available": "Nessun APK compatibile",
  "No logs available": "Nessun registro disponibile",
  Recording: "Registrazione",
  "Check Wi-Fi. Retrying…": "Controlla il Wi-Fi. Nuovo tentativo…",
  "Connect to Harbor": "Connetti a Harbor",
  "Use the same trusted Wi-Fi. On your TV or computer, open Settings → Remotes and enable sharing.":
    "Usa la stessa rete Wi-Fi fidata. Sulla TV o sul computer apri Impostazioni → Telecomandi e attiva la condivisione.",
  "Sent to remote device": "Inviato al dispositivo remoto",
  "Scan QR code": "Scansiona codice QR",
  "Camera unavailable. Allow camera access or paste the link.":
    "Fotocamera non disponibile. Consenti l’accesso o incolla il link.",
  "Switch to Standard?": "Passare alla vista standard?",
  "Pairing link": "Link di abbinamento",
  "Paste pairing link": "Incolla il link di abbinamento",
  "Invalid Harbor link or QR code.": "Link Harbor o codice QR non valido.",
  "Link your Discord account to share activity.":
    "Collega il tuo account Discord per condividere le attività.",
  Linked: "Collegato",
  "Connection failed": "Connessione non riuscita",
  "That code did not match. Check it and try again.":
    "Il codice non corrisponde. Controllalo e riprova.",
  "That code has expired. Start again for a new one.":
    "Il codice è scaduto. Ricomincia per ottenerne uno nuovo.",
  "That Harbor already trusts this device. Forget it there, then pair again.":
    "Quell'Harbor considera già attendibile questo dispositivo. Dimenticalo lì, poi abbinalo di nuovo.",
  "That Harbor is already pairing with something else. Try again in a few minutes.":
    "Quell'Harbor si sta già abbinando a un altro dispositivo. Riprova tra qualche minuto.",
  "The connection to that Harbor was lost. Keep both awake and on the same network.":
    "La connessione a quell'Harbor è caduta. Tieni entrambi accesi e sulla stessa rete.",
  "That Harbor did not answer.": "Quell'Harbor non ha risposto.",
  "Could not reach that Harbor. Check the address and that both are on the same network.":
    "Impossibile raggiungere quell'Harbor. Controlla l'indirizzo e che entrambi siano sulla stessa rete.",
  "Update Harbor on the other device first.": "Aggiorna prima Harbor sull'altro dispositivo.",
  "A different Harbor answered. Scan again before pairing.":
    "Ha risposto un Harbor diverso. Ripeti la ricerca prima di abbinare.",
  "Pairing is switched off on that Harbor.": "L'abbinamento è disattivato su quell'Harbor.",
  "That Harbor refused to pair.": "Quell'Harbor ha rifiutato l'abbinamento.",
};

export default androidConnect;
