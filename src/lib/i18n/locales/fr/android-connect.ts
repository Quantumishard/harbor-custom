const androidConnect: Record<string, string> = {
  "tvSetup.encrypted": "La connexion est chiffrée. Votre téléphone doit avoir accès à Internet.",
  "tvSetup.enter": "Saisissez le code affiché sur le téléviseur",
  "tvSetup.offline": "Harbor est inaccessible. Nouvelle tentative…",
  "devices.external": "Serveurs de streaming externes",
  "devices.processingIntro":
    "Un ordinateur associé peut ajuster l’image et appliquer des shaders avant d’envoyer la vidéo au téléviseur.",
  "devices.processingPair": "Aucun ordinateur associé. Associez-en un dans « {devices} ».",
  "devices.processingSharing": "Sur {name}, activez « {setting} » dans Harbor.",
  "devices.processingOffline":
    "{name} est hors ligne. Ouvrez Harbor sur cet ordinateur et vérifiez que les deux appareils sont sur le même réseau.",
  "devices.useProcessing": "Utiliser pour le traitement",
  "devices.useP2p": "Utiliser pour le P2P",
  "devices.prefer": "Privilégier les serveurs sélectionnés",
  "devices.streamScope": "Streaming uniquement. Aucun contrôle à distance ni accès aux paramètres.",
  "devices.fullScope":
    "L’association permet le contrôle à distance. Ne communiquez ce code qu’à un appareil de confiance.",
  "devices.allowRemote": "Autoriser le contrôle par les appareils associés",
  "devices.shareEngine": "Partager le moteur P2P avec les appareils associés",
  "devices.engine": "Lecture P2P",
  "devices.autoEngine": "Automatique si nécessaire",
  "Connect with other devices": "Se connecter à d'autres appareils",
  "Pairing, remote control and playing through another device.":
    "Association, contrôle à distance et lecture via un autre appareil.",
  "Lets any device on your Wi-Fi open this Harbor as a web page.":
    "Permet à tout appareil de votre Wi-Fi d'ouvrir ce Harbor comme une page web.",
  "Connect this Harbor with your phone, TV and other computers on the same Wi-Fi.":
    "Connectez ce Harbor à votre téléphone, votre TV et d'autres ordinateurs sur le même Wi-Fi.",
  "nav.devices": "Vos appareils",
  "devices.pairOutward":
    "Pour contrôler Harbor à distance, lancez ici l’appairage avec votre téléphone ou ordinateur.",
  "devices.codeShownOn": "Saisissez le code affiché sur {name}.",
  "devices.typeCodeOn": "Saisissez ce code sur {name}.",
  "devices.pairTvHint": "Pour associer un téléviseur, ouvrez d’abord Vos appareils sur celui-ci.",
  "devices.pairFromComputer":
    "Pour éviter de saisir du texte sur le téléviseur, ouvrez Vos appareils sur votre ordinateur, choisissez Associer un appareil, puis ce téléviseur.",
  "devices.needConnect":
    "Activez « Se connecter à d'autres appareils » dans les paramètres, puis réessayez.",
  "devices.local": "Cet appareil",
  "Changing settings on {device}": "Modification des paramètres de {device}",
  "Return to this device": "Revenir à cet appareil",
  "Enable network sharing on your processor. Keep both devices on the same trusted network.":
    "Activez le partage réseau sur le processeur. Utilisez le même réseau de confiance pour les deux appareils.",
  "Pairing code": "Code d’association",
  "IP address": "Adresse IP",
  "Pair device": "Associer un appareil",
  "Devices and video processing": "Appareils et traitement vidéo",
  "Burn in ASS subtitles": "Incruster les sous-titres ASS",
  "Auto-sync on processor": "Synchroniser sur le processeur",
  Hue: "Teinte",
  "Processor offline": "Processeur hors ligne",
  "No reliable subtitle match": "Aucune synchronisation fiable",
  "Video processing failed": "Échec du traitement vidéo",
  "Process video for paired devices": "Traiter les vidéos des appareils associés",
  "Let paired devices edit settings": "Autoriser les appareils associés à modifier les réglages",
  "Process HTML5 video": "Traiter la vidéo HTML5",
  "Boost SDR to HDR": "Convertir le SDR en HDR",
  "CPU encoding": "Encodage par le processeur CPU",
  "Processing converts Dolby Vision to HDR10 for this video.":
    "Le traitement convertira le Dolby Vision en HDR10 pour cette vidéo.",
  "Keep Dolby Vision": "Conserver le Dolby Vision",
  "Video processing": "Traitement vidéo",
  "No compatible webOS package available": "Aucun paquet webOS compatible disponible",
  "Desktop Only": "Ordinateur uniquement",
  "Run in the background": "Exécution en arrière-plan",
  "Remote access, recording and alerts": "Accès à distance, enregistrement et alertes",
  "Allow notifications": "Autoriser les notifications",
  "Open in another player": "Ouvrir dans un autre lecteur",
  "No compatible APK available": "Aucun APK compatible",
  "No logs available": "Aucun journal disponible",
  Recording: "Enregistrement",
  "Check Wi-Fi. Retrying…": "Vérifiez le Wi-Fi. Nouvel essai…",
  "Connect to Harbor": "Se connecter à Harbor",
  "Use the same trusted Wi-Fi. On your TV or computer, open Settings → Remotes and enable sharing.":
    "Utilisez le même Wi-Fi de confiance. Sur la TV ou l’ordinateur, ouvrez Réglages → Télécommandes et activez le partage.",
  "Sent to remote device": "Envoyé à l’autre appareil",
  "Scan QR code": "Scanner le QR code",
  "Camera unavailable. Allow camera access or paste the link.":
    "Caméra indisponible. Autorisez son accès ou collez le lien.",
  "Switch to Standard?": "Passer en mode standard ?",
  "Pairing link": "Lien d’association",
  "Paste pairing link": "Collez le lien d’association",
  "Invalid Harbor link or QR code.": "Lien Harbor ou QR code invalide.",
  "Link your Discord account to share activity.":
    "Associez votre compte Discord pour partager votre activité.",
  "Link Discord": "Associer Discord",
  Linked: "Associé",
  "Connection failed": "Échec de connexion",
  Unlink: "Dissocier",
  "That code did not match. Check it and try again.":
    "Ce code ne correspond pas. Vérifiez-le et réessayez.",
  "That code has expired. Start again for a new one.":
    "Ce code a expiré. Recommencez pour en obtenir un nouveau.",
  "That Harbor already trusts this device. Forget it there, then pair again.":
    "Ce Harbor fait déjà confiance à cet appareil. Oubliez-le là-bas, puis associez-le de nouveau.",
  "That Harbor is already pairing with something else. Try again in a few minutes.":
    "Ce Harbor est déjà en train de s'associer à un autre appareil. Réessayez dans quelques minutes.",
  "The connection to that Harbor was lost. Keep both awake and on the same network.":
    "La connexion à ce Harbor a été perdue. Gardez les deux appareils allumés et sur le même réseau.",
  "That Harbor did not answer.": "Ce Harbor n'a pas répondu.",
  "Could not reach that Harbor. Check the address and that both are on the same network.":
    "Impossible de joindre ce Harbor. Vérifiez l'adresse et que les deux sont sur le même réseau.",
  "Update Harbor on the other device first.": "Mettez d'abord Harbor à jour sur l'autre appareil.",
  "A different Harbor answered. Scan again before pairing.":
    "Un autre Harbor a répondu. Relancez la recherche avant l'association.",
  "Pairing is switched off on that Harbor.": "L'association est désactivée sur ce Harbor.",
  "That Harbor refused to pair.": "Ce Harbor a refusé l'association.",
};

export default androidConnect;
