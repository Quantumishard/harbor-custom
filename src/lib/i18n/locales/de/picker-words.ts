const pickerWords: Record<string, string> = {
  "A source couldn't be reached": "Eine Quelle war nicht erreichbar",
  "{n} sources couldn't be reached": "{n} Quellen waren nicht erreichbar",
  "No source played": "Keine Quelle ließ sich abspielen",
  "Harbor tried the sources it found for {title}, and none of them played.":
    "Harbor hat die gefundenen Quellen für {title} ausprobiert, aber keine ließ sich abspielen.",
  "No source starts by itself": "Keine Quelle startet von selbst",
  "Harbor found sources for {title}, but none that it starts without asking. You can pick one yourself.":
    "Harbor hat Quellen für {title} gefunden, aber keine, die es ohne Nachfrage startet. Du kannst selbst eine auswählen.",
  "No addon has a source for {title}.": "Kein Add-on hat eine Quelle für {title}.",
  "Often it is one of these:": "Oft liegt es an einem dieser Punkte:",
  "A debrid key (TorBox, Real-Debrid and others) is missing or has expired.":
    "Ein Debrid-Schlüssel (TorBox, Real-Debrid und andere) fehlt oder ist abgelaufen.",
  "No stream addon is installed (Torrentio, Comet, MediaFusion).":
    "Es ist kein Stream-Add-on installiert (Torrentio, Comet, MediaFusion).",
  "The title is too new, and no source has it yet.":
    "Der Titel ist zu neu, und noch keine Quelle hat ihn.",
  "Open the source list": "Quellenliste öffnen",
  "Searching streams": "Streams werden gesucht",
  "Real-Debrid, TorBox, AllDebrid and Premiumize all have short outages in which they send no links. Wait a few minutes and try again, or look at the status page of your service.":
    "Real-Debrid, TorBox, AllDebrid und Premiumize haben alle manchmal kurze Ausfälle, in denen sie keine Links liefern. Warte ein paar Minuten und versuche es erneut, oder sieh auf der Statusseite deines Dienstes nach.",
  "Auto-play peer-to-peer sources from now on": "P2P-Quellen ab jetzt automatisch abspielen",
  "Stream via P2P": "Über P2P streamen",
  "Back to sources": "Zurück zu den Quellen",
  "Your debrid had a problem with this torrent. Pick a different source or try again.":
    "Dein Debrid-Dienst hatte ein Problem mit diesem Torrent. Wähle eine andere Quelle oder versuche es erneut.",
  "Your debrid couldn't produce a playable link for this file. Pick a different source or try again.":
    "Dein Debrid-Dienst konnte für diese Datei keinen abspielbaren Link liefern. Wähle eine andere Quelle oder versuche es erneut.",
  "blocked by the network policy": "durch die Netzwerkrichtlinie blockiert",
  "timed out": "Zeitüberschreitung",
  "returned an error": "hat einen Fehler gemeldet",
  "couldn't be reached": "nicht erreichbar",
  "Sources unavailable": "Quellen nicht verfügbar",
  "The service refused the request, so there was nothing for the plugin to return.":
    "Der Dienst hat die Anfrage abgelehnt, daher konnte das Plugin nichts liefern.",
  "Torrents are disabled in settings. Uncached streams will not play unless they come from a debrid service or a direct link.":
    "Torrents sind in den Einstellungen deaktiviert. Streams, die nicht im Cache liegen, werden nur abgespielt, wenn sie von einem Debrid-Dienst oder einem direkten Link kommen.",
  "Switch quality": "Qualität wechseln",
  "Quality labels come from addons": "Die Qualitätsangaben kommen von den Add-ons",
  "The resolution is what the addon says it is, and some addons are wrong. 1080p or 4K on a film that is still in cinemas is often a recording from the cinema. Harbor ranks clear mismatches lower. If the first source looks odd, pick another one from the list.":
    "Die Auflösung ist das, was das Add-on angibt, und manche Add-ons liegen falsch. 1080p oder 4K bei einem Film, der noch im Kino läuft, ist oft eine Aufnahme aus dem Kino. Harbor stuft klare Abweichungen niedriger ein. Wenn die erste Quelle seltsam aussieht, wähle eine andere aus der Liste.",
  "{name} could not be reached": "{name} war nicht erreichbar",
  "So Harbor cannot tell whether this title has sources. Try again in a moment.":
    "Harbor kann daher nicht sagen, ob es Quellen für diesen Titel gibt. Versuche es gleich noch einmal.",
  "Still waiting for {names}": "Warte noch auf {names}",
  "wrong title": "falscher Titel",
  "Cam Recording": "Kinoaufnahme",
  "Standard Def": "Standardauflösung",
  "Theater Capture": "Kinomitschnitt",
  "Show {language} only": "Nur {language} zeigen",
  "{language} only · +{n}": "Nur {language} · +{n}",
};

export default pickerWords;
