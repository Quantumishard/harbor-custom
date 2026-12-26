const pickerWords: Record<string, string> = {
  "A source couldn't be reached": "Nie udało się połączyć ze źródłem",
  "{n} sources couldn't be reached": "Niedostępne źródła: {n}",
  "No source played": "Żadne źródło się nie odtworzyło",
  "Harbor tried the sources it found for {title}, and none of them played.":
    "Harbor wypróbował źródła znalezione dla {title} i żadne się nie odtworzyło.",
  "No source starts by itself": "Żadne źródło nie uruchamia się samo",
  "Harbor found sources for {title}, but none that it starts without asking. You can pick one yourself.":
    "Harbor znalazł źródła dla {title}, ale żadnego nie uruchamia bez pytania. Możesz wybrać je samodzielnie.",
  "No addon has a source for {title}.": "Żaden dodatek nie ma źródła dla {title}.",
  "Often it is one of these:": "Często powodem jest jedna z tych rzeczy:",
  "A debrid key (TorBox, Real-Debrid and others) is missing or has expired.":
    "Brakuje klucza debrid (TorBox, Real-Debrid i inne) albo klucz wygasł.",
  "No stream addon is installed (Torrentio, Comet, MediaFusion).":
    "Nie zainstalowano dodatku do strumieniowania (Torrentio, Comet, MediaFusion).",
  "The title is too new, and no source has it yet.":
    "Tytuł jest zbyt nowy i żadne źródło jeszcze go nie ma.",
  "Open the source list": "Otwórz listę źródeł",
  "Searching streams": "Wyszukiwanie strumieni",
  "Real-Debrid, TorBox, AllDebrid and Premiumize all have short outages in which they send no links. Wait a few minutes and try again, or look at the status page of your service.":
    "Real-Debrid, TorBox, AllDebrid i Premiumize miewają krótkie awarie, podczas których nie wysyłają linków. Odczekaj kilka minut i spróbuj ponownie albo sprawdź stronę stanu swojej usługi.",
  "Auto-play peer-to-peer sources from now on":
    "Od teraz automatycznie odtwarzaj źródła peer-to-peer",
  "Stream via P2P": "Odtwórz przez P2P",
  "Back to sources": "Wróć do źródeł",
  "Your debrid had a problem with this torrent. Pick a different source or try again.":
    "Usługa debrid miała problem z tym torrentem. Wybierz inne źródło albo spróbuj ponownie.",
  "Your debrid couldn't produce a playable link for this file. Pick a different source or try again.":
    "Usługa debrid nie mogła podać działającego linku do tego pliku. Wybierz inne źródło albo spróbuj ponownie.",
  "blocked by the network policy": "zablokowane przez zasady sieci",
  "timed out": "przekroczono czas oczekiwania",
  "returned an error": "zwrócono błąd",
  "couldn't be reached": "brak połączenia",
  "Sources unavailable": "Źródła niedostępne",
  "The service refused the request, so there was nothing for the plugin to return.":
    "Usługa odrzuciła żądanie, więc wtyczka nie miała czego zwrócić.",
  "Torrents are disabled in settings. Uncached streams will not play unless they come from a debrid service or a direct link.":
    "Torrenty są wyłączone w ustawieniach. Strumienie spoza pamięci podręcznej odtworzą się tylko wtedy, gdy pochodzą z usługi debrid lub z bezpośredniego linku.",
  "Switch quality": "Zmień jakość",
  "Quality labels come from addons": "Oznaczenia jakości pochodzą z dodatków",
  "The resolution is what the addon says it is, and some addons are wrong. 1080p or 4K on a film that is still in cinemas is often a recording from the cinema. Harbor ranks clear mismatches lower. If the first source looks odd, pick another one from the list.":
    "Rozdzielczość jest taka, jaką podaje dodatek, a niektóre dodatki się mylą. 1080p lub 4K przy filmie, który jest jeszcze w kinach, to często nagranie z kina. Harbor umieszcza wyraźne niezgodności niżej. Jeśli pierwsze źródło wygląda dziwnie, wybierz z listy inne.",
  "{name} could not be reached": "Nie udało się połączyć z {name}",
  "So Harbor cannot tell whether this title has sources. Try again in a moment.":
    "Harbor nie wie więc, czy ten tytuł ma źródła. Spróbuj ponownie za chwilę.",
  "Still waiting for {names}": "Wciąż czekamy na {names}",
  "wrong title": "niewłaściwy tytuł",
  "Cam Recording": "Nagranie z kina",
  "Standard Def": "Standardowa rozdzielczość",
  "Theater Capture": "Zapis z kina",
  "Show {language} only": "Pokaż tylko {language}",
  "{language} only · +{n}": "Tylko {language} · +{n}",
};

export default pickerWords;
