const pickerWords: Record<string, string> = {
  "A source couldn't be reached": "No se pudo acceder a una fuente",
  "{n} sources couldn't be reached": "No se pudo acceder a {n} fuentes",
  "No source played": "Ninguna fuente se reprodujo",
  "Harbor tried the sources it found for {title}, and none of them played.":
    "Harbor probó las fuentes que encontró para {title} y ninguna se reprodujo.",
  "No source starts by itself": "Ninguna fuente se inicia sola",
  "Harbor found sources for {title}, but none that it starts without asking. You can pick one yourself.":
    "Harbor encontró fuentes para {title}, pero ninguna que inicie sin preguntar. Puedes elegir una tú mismo.",
  "No addon has a source for {title}.": "Ningún complemento tiene una fuente para {title}.",
  "Often it is one of these:": "A menudo se debe a algo de esto:",
  "A debrid key (TorBox, Real-Debrid and others) is missing or has expired.":
    "Falta una clave debrid (TorBox, Real-Debrid y otros) o ha caducado.",
  "No stream addon is installed (Torrentio, Comet, MediaFusion).":
    "No hay ningún complemento de fuentes instalado (Torrentio, Comet, MediaFusion).",
  "The title is too new, and no source has it yet.":
    "El título es demasiado nuevo y ninguna fuente lo tiene todavía.",
  "Open the source list": "Abrir la lista de fuentes",
  "Searching streams": "Buscando fuentes",
  "Real-Debrid, TorBox, AllDebrid and Premiumize all have short outages in which they send no links. Wait a few minutes and try again, or look at the status page of your service.":
    "Real-Debrid, TorBox, AllDebrid y Premiumize tienen a veces cortes breves en los que no envían enlaces. Espera unos minutos y vuelve a intentarlo, o consulta la página de estado de tu servicio.",
  "Auto-play peer-to-peer sources from now on":
    "Reproducir automáticamente las fuentes P2P a partir de ahora",
  "Stream via P2P": "Reproducir por P2P",
  "Back to sources": "Volver a las fuentes",
  "Your debrid had a problem with this torrent. Pick a different source or try again.":
    "Tu servicio debrid tuvo un problema con este torrent. Elige otra fuente o vuelve a intentarlo.",
  "Your debrid couldn't produce a playable link for this file. Pick a different source or try again.":
    "Tu servicio debrid no pudo generar un enlace reproducible para este archivo. Elige otra fuente o vuelve a intentarlo.",
  "blocked by the network policy": "bloqueado por la política de red",
  "timed out": "tiempo de espera agotado",
  "returned an error": "devolvió un error",
  "couldn't be reached": "no se pudo acceder",
  "Sources unavailable": "Fuentes no disponibles",
  "The service refused the request, so there was nothing for the plugin to return.":
    "El servicio rechazó la solicitud, así que el plugin no tenía nada que devolver.",
  "Torrents are disabled in settings. Uncached streams will not play unless they come from a debrid service or a direct link.":
    "Los torrents están desactivados en los ajustes. Las fuentes que no estén en caché solo se reproducirán si vienen de un servicio debrid o de un enlace directo.",
  "Switch quality": "Cambiar la calidad",
  "Quality labels come from addons": "Las etiquetas de calidad vienen de los complementos",
  "The resolution is what the addon says it is, and some addons are wrong. 1080p or 4K on a film that is still in cinemas is often a recording from the cinema. Harbor ranks clear mismatches lower. If the first source looks odd, pick another one from the list.":
    "La resolución es la que indica el complemento, y algunos se equivocan. 1080p o 4K en una película que sigue en cines suele ser una grabación hecha en el cine. Harbor coloca más abajo las que claramente no encajan. Si la primera fuente parece rara, elige otra de la lista.",
  "{name} could not be reached": "No se pudo acceder a {name}",
  "So Harbor cannot tell whether this title has sources. Try again in a moment.":
    "Por eso Harbor no puede saber si este título tiene fuentes. Vuelve a intentarlo en un momento.",
  "Still waiting for {names}": "Todavía esperando a {names}",
  "wrong title": "título equivocado",
  "Cam Recording": "Grabación en cine",
  "Standard Def": "Definición estándar",
  "Theater Capture": "Captura de cine",
  "Show {language} only": "Mostrar solo {language}",
  "{language} only · +{n}": "Solo {language} · +{n}",
};

export default pickerWords;
