const pickerWords: Record<string, string> = {
  "A source couldn't be reached": "Une source n'a pas pu être jointe",
  "{n} sources couldn't be reached": "{n} sources n'ont pas pu être jointes",
  "No source played": "Aucune source n'a pu être lue",
  "Harbor tried the sources it found for {title}, and none of them played.":
    "Harbor a essayé les sources trouvées pour {title}, et aucune n'a pu être lue.",
  "No source starts by itself": "Aucune source ne démarre seule",
  "Harbor found sources for {title}, but none that it starts without asking. You can pick one yourself.":
    "Harbor a trouvé des sources pour {title}, mais aucune qu'il lance sans demander. Vous pouvez en choisir une vous-même.",
  "No addon has a source for {title}.": "Aucune extension n'a de source pour {title}.",
  "Often it is one of these:": "C'est souvent l'une de ces raisons :",
  "A debrid key (TorBox, Real-Debrid and others) is missing or has expired.":
    "Une clé de débridage (TorBox, Real-Debrid et autres) manque ou a expiré.",
  "No stream addon is installed (Torrentio, Comet, MediaFusion).":
    "Aucune extension de streaming n'est installée (Torrentio, Comet, MediaFusion).",
  "The title is too new, and no source has it yet.":
    "Le titre est trop récent, et aucune source ne l'a encore.",
  "Open the source list": "Ouvrir la liste des sources",
  "Searching streams": "Recherche de flux",
  "Real-Debrid, TorBox, AllDebrid and Premiumize all have short outages in which they send no links. Wait a few minutes and try again, or look at the status page of your service.":
    "Real-Debrid, TorBox, AllDebrid et Premiumize ont tous parfois de courtes pannes pendant lesquelles ils n'envoient aucun lien. Attendez quelques minutes et réessayez, ou consultez la page d'état de votre service.",
  "Auto-play peer-to-peer sources from now on":
    "Lire désormais automatiquement les sources pair à pair",
  "Stream via P2P": "Diffuser en P2P",
  "Back to sources": "Retour aux sources",
  "Your debrid had a problem with this torrent. Pick a different source or try again.":
    "Votre service de débridage a rencontré un problème avec ce torrent. Choisissez une autre source ou réessayez.",
  "Your debrid couldn't produce a playable link for this file. Pick a different source or try again.":
    "Votre service de débridage n'a pas pu fournir de lien lisible pour ce fichier. Choisissez une autre source ou réessayez.",
  "blocked by the network policy": "bloquée par la politique réseau",
  "timed out": "délai dépassé",
  "returned an error": "a renvoyé une erreur",
  "couldn't be reached": "injoignable",
  "Sources unavailable": "Sources indisponibles",
  "The service refused the request, so there was nothing for the plugin to return.":
    "Le service a refusé la demande, le plugin n'avait donc rien à renvoyer.",
  "Torrents are disabled in settings. Uncached streams will not play unless they come from a debrid service or a direct link.":
    "Les torrents sont désactivés dans les paramètres. Les flux hors cache ne seront lus que s'ils viennent d'un service de débridage ou d'un lien direct.",
  "Switch quality": "Changer de qualité",
  "Quality labels come from addons": "Les indications de qualité viennent des extensions",
  "The resolution is what the addon says it is, and some addons are wrong. 1080p or 4K on a film that is still in cinemas is often a recording from the cinema. Harbor ranks clear mismatches lower. If the first source looks odd, pick another one from the list.":
    "La résolution est celle qu'annonce l'extension, et certaines se trompent. Du 1080p ou de la 4K pour un film encore au cinéma est souvent un enregistrement fait en salle. Harbor classe plus bas les écarts évidents. Si la première source paraît étrange, choisissez-en une autre dans la liste.",
  "{name} could not be reached": "{name} n'a pas pu être joint",
  "So Harbor cannot tell whether this title has sources. Try again in a moment.":
    "Harbor ne peut donc pas savoir si ce titre a des sources. Réessayez dans un instant.",
  "Still waiting for {names}": "Encore en attente de {names}",
  "wrong title": "mauvais titre",
  "Cam Recording": "Enregistrement en salle",
  "Standard Def": "Définition standard",
  "Theater Capture": "Capture en salle",
  "Show {language} only": "Afficher seulement {language}",
  "{language} only · +{n}": "{language} seulement · +{n}",
};

export default pickerWords;
