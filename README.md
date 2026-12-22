# Piano-Trainer 🎹

Ein Klavier-Übungs-App im Guitar-Hero-Stil: Farbige Balken fallen über eine Klaviatur
am unteren Bildschirmrand. Triff den richtigen Ton zur richtigen Zeit – bei einem
Fehler pausiert das Lied, bis der richtige Ton gespielt wird.

## Features (M1 + M2)

- **Hochformat-Layout** für Handy/Tablet, Klaviatur (max. 2 Oktaven) unten
- **Tipp-Eingabe**: Berühre die Taste, wenn der Balken die Trefferlinie erreicht
- **Mikrofon-Erkennung (M2)**: spiel einen echten Ton – die App hört über das
  Mikrofon mit (Autokorrelations-Pitch-Detection) und nimmt den erkannten Ton
  wie eine Tipp-Eingabe entgegen. In den Einstellungen aktivierbar, aus
  standardmäßig. Die erkannte Note erscheint als 🎙 Anzeige in der Kopfzeile.
- **Akkord-Erkennung (M3)**: bei Akkorden misst die App die exakte Amplitude
  jedes erwarteten Tons im Spektrum ("Closed-Set") – alle 2–3 Töne müssen
  gespielt werden (auch nacheinander/arpreggiert), bevor der Akkord zählt.
  Lauter Nachbarhalbton oder Oktave drüber wird nicht fehl-erkannt.
- **Tonlänge beachten (halten)**: Der Balken zeigt die erwartete Spieldauer —
  der Ton gilt erst als fertig, wenn der Balken die Linie komplett passiert
  hat. Loslassen (länger als eine kurze Gnadenfrist) pausiert wie ein
  Fehlton, bis der Ton wieder erklingt. Falscher Ton pausiert ebenfalls.
  Funktioniert beim Tippen (Finger auf der Taste lassen) genauso wie beim
  Mikrofon. In den Einstellungen abschaltbar.
- **Falscher Ton** → das Lied pausiert und wartet auf den richtigen Ton
- **Akkorde** (2–3 Töne) werden als gestapelte Balken angezeigt und müssen vollständig gespielt werden
- **Statistiken** am Ende: Trefferquote, "beim ersten Versuch", falsche Töne
- **Einstellungen**: Fallzeit, Toleranz, Metronom, Feedback-Töne, Mikrofon
- **Lieder als JSON** – neue Stücke einfach in `src/songs/` ablegen und in `index.ts` registrieren

## Lieder

| Lied | Inhalt |
| --- | --- |
| Alle meine Entchen / Twinkle (Übungsversion) | melodisch, C-Dur |
| Hänschen klein (Übungsversion) | melodisch, C-Dur |
| Akkord-Übung | C/G/Am-Dreiklänge zum Akkord-Training |

## Song-Format

```json
{
  "id": "mein-lied",
  "title": "Mein Lied",
  "subtitle": "C-Dur · 4/4",
  "bpm": 100,
  "beatsPerBar": 4,
  "notes": [
    { "midi": [60], "start": 0, "dur": 1 },
    { "midi": [60, 64, 67], "start": 4, "dur": 2 }
  ]
}
```

- `midi`: 1–3 MIDI-Nummern, aufsteigend (Akkord = mehrere)
- `start` / `dur`: Position und Länge in Schlägen
- Validierung über `validateSong()` (`src/engine/song.ts`)

## Entwicklung

```bash
npm install
npm test        # Vitest (Engine + Layout + Pitch-Detektor, ohne DOM)
npm run dev     # lokaler Dev-Server
npm run deploy  # tsc + cf build + cf deploy nach Cloudflare
```

## Roadmap

- **M2** ✅: Mikrofon-Erkennung (Monophonie) zusätzlich zum Antippen
- **M3** ✅: Akkord-Erkennung über Mikrofon ("Closed-Set": die App misst die erwarteten Töne)
- **M4**: Polish, Statistik-Historie, PWA

### Bekannte Grenzen der Akkord-Erkennung

- Spielst du eine **Oktave unterhalb** eines erwarteten Tons (z. B. C3 statt C4),
  liegt deren 2. Oberton auf der erwarteten Frequenz – das kann als Treffer
  zählen. Innerhalb der liegenden Dreiklänge der Übungstücke tritt das nicht auf.
- Sehr leises Spiel an der Wahrheitsschwelle (Amplitude < 0.01) wird ignoriert.

## Fehlerbehebung: Mikrofon

**Notennamen:** Die App zeigt deutsche Namen — `H` statt englischem `B`, und
`B` für die schwarze Taste zwischen A und H (englisch `A#`/`B♭`).

1. **Level-Meter prüfen** (Kopfzeile 🎙 mit Balken): Bewegt sich der Balken beim
   Spielen nicht, erreicht die App gar kein Signal →
   - Mikrofon-Berechtigung im Browser erlauben (Schloss-Symbol neben der URL),
   - bei iOS zusätzlich: Einstellungen → Safari → Mikrofon,
   - Gerät nicht stummgeschaltet, Mikrofon nicht verdeckt (Hülle!),
   - näher ans Klavier heran.
2. **Balken bewegt sich, aber keine Note wird erkannt** → lauter spielen oder
   Bescheid geben: die Erkennungsschwellen (Amplitude/Clarity) sind
   Einzelkonstanten in `src/engine/detector.ts` und schnell justiert.
3. Nach dem Aktivieren kurz auf **🎙** in der Kopfzeile achten: fehlt es ganz,
   lief `getUserMedia` nicht (Berechtigung verweigert).

### Fehl-Erkennungen eingrenzen (Debug-Anzeige)

Aktiviere in den Einstellungen **Debug-Anzeige (Erkennung)**. Im Spielfeld
erscheint dann live:

- Monophon: `A4 · 442.3 Hz · K 0.92 · lvl 34%` (Note, Frequenz, Clarity, Pegel)
- Akkorde: pro erwartetem Ton die Amplitude in ‰ plus `✓`/`·`

Testprotokoll:

1. Ein Lied starten, Mikrofon + Debug einschalten, das Lied ignorieren.
2. Jede weiße Taste von C4 bis B5 einmal anschlagen (ca. 1 Note/Sekunde).
3. Notieren, wo die Anzeige nicht der gespielten Taste entspricht —
   insbesondere **Oktavfehler** (C5 statt C4) und `lvl`-Werte.
4. Bei Akkorden die drei Amplituden-Werte pro Akkord notieren.

Diese Werte zeigen direkt die Ursache: Oktavfehler (Frequenz doppelt/halb),
zu leises Signal (`lvl` konstant klein), niedrige Clarity (`K < 0.5`,
unsauber/noisy) oder bei Akkorden unsymmetrische Amplituden.

**Erkennungsbereich:** Zwei-Band-Autokorrelation über den ganzen Klavierumfang,
ca. 27–4190 Hz (A0 bis C8). Bass über ein dezimiertes Langzeitfenster
(170 ms), Mittel-/Hochton über volle Abtastrate.
