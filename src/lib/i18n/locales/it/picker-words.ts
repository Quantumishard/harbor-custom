const pickerWords: Record<string, string> = {
  "A source couldn't be reached": "Impossibile raggiungere una fonte",
  "{n} sources couldn't be reached": "Impossibile raggiungere {n} fonti",
  "No source played": "Nessuna fonte è partita",
  "Harbor tried the sources it found for {title}, and none of them played.":
    "Harbor ha provato le fonti trovate per {title}, ma nessuna è partita.",
  "No source starts by itself": "Nessuna fonte parte da sola",
  "Harbor found sources for {title}, but none that it starts without asking. You can pick one yourself.":
    "Harbor ha trovato fonti per {title}, ma nessuna che avvii senza chiedere. Puoi sceglierne una tu.",
  "No addon has a source for {title}.": "Nessun Add-on ha una fonte per {title}.",
  "Often it is one of these:": "Spesso è uno di questi motivi:",
  "A debrid key (TorBox, Real-Debrid and others) is missing or has expired.":
    "Una chiave debrid (TorBox, Real-Debrid e altri) manca o è scaduta.",
  "No stream addon is installed (Torrentio, Comet, MediaFusion).":
    "Non è installato alcun Add-on di streaming (Torrentio, Comet, MediaFusion).",
  "The title is too new, and no source has it yet.":
    "Il titolo è troppo recente e nessuna fonte lo ha ancora.",
  "Open the source list": "Apri l'elenco delle fonti",
  "Searching streams": "Ricerca degli stream",
  "Real-Debrid, TorBox, AllDebrid and Premiumize all have short outages in which they send no links. Wait a few minutes and try again, or look at the status page of your service.":
    "Real-Debrid, TorBox, AllDebrid e Premiumize hanno tutti brevi interruzioni in cui non inviano link. Aspetta qualche minuto e riprova, oppure guarda la pagina di stato del tuo servizio.",
  "Auto-play peer-to-peer sources from now on":
    "D'ora in poi riproduci automaticamente le fonti peer-to-peer",
  "Stream via P2P": "Riproduci tramite P2P",
  "Back to sources": "Torna alle fonti",
  "Your debrid had a problem with this torrent. Pick a different source or try again.":
    "Il tuo servizio debrid ha avuto un problema con questo torrent. Scegli un'altra fonte o riprova.",
  "Your debrid couldn't produce a playable link for this file. Pick a different source or try again.":
    "Il tuo servizio debrid non è riuscito a fornire un link riproducibile per questo file. Scegli un'altra fonte o riprova.",
  "blocked by the network policy": "bloccato dai criteri di rete",
  "timed out": "tempo scaduto",
  "returned an error": "ha restituito un errore",
  "couldn't be reached": "non raggiungibile",
  "Sources unavailable": "Fonti non disponibili",
  "The service refused the request, so there was nothing for the plugin to return.":
    "Il servizio ha rifiutato la richiesta, quindi il plugin non aveva nulla da restituire.",
  "Torrents are disabled in settings. Uncached streams will not play unless they come from a debrid service or a direct link.":
    "I torrent sono disattivati nelle impostazioni. Gli stream non in cache partono solo se arrivano da un servizio debrid o da un link diretto.",
  "Switch quality": "Cambia qualità",
  "Quality labels come from addons": "Le etichette di qualità arrivano dagli Add-on",
  "The resolution is what the addon says it is, and some addons are wrong. 1080p or 4K on a film that is still in cinemas is often a recording from the cinema. Harbor ranks clear mismatches lower. If the first source looks odd, pick another one from the list.":
    "La risoluzione è quella dichiarata dall'Add-on, e alcuni sbagliano. 1080p o 4K per un film ancora al cinema è spesso una registrazione fatta in sala. Harbor mette più in basso quelle chiaramente sbagliate. Se la prima fonte sembra strana, scegline un'altra dall'elenco.",
  "{name} could not be reached": "Impossibile raggiungere {name}",
  "So Harbor cannot tell whether this title has sources. Try again in a moment.":
    "Harbor quindi non può sapere se questo titolo ha fonti. Riprova tra un momento.",
  "Still waiting for {names}": "Ancora in attesa di {names}",
  "wrong title": "titolo sbagliato",
  "Cam Recording": "Registrazione in sala",
  "Standard Def": "Definizione standard",
  "Theater Capture": "Ripresa in sala",
  "Show {language} only": "Mostra solo {language}",
  "{language} only · +{n}": "Solo {language} · +{n}",
};

export default pickerWords;
