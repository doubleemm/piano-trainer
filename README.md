# Piano-Trainer 🎹

Ein Klavier-Übungs-App im Guitar-Hero-Stil: Farbige Balken fallen über eine Klaviatur
am unteren Bildschirmrand. Triff den richtigen Ton zur richtigen Zeit – bei einem
Fehler pausiert das Lied, bis der richtige Ton gespielt wird.

## Features (M1)

- **Hochformat-Layout** für Handy/Tablet, Klaviatur (max. 2 Oktaven) unten
- **Tipp-Eingabe**: Berühre die Taste, wenn der Balken die Trefferlinie erreicht
- **Falscher Ton** → das Lied pausiert und wartet auf den richtigen Ton
- **Akkorde** (2–3 Töne) werden als gestapelte Balken angezeigt und müssen vollständig gespielt werden
- **Statistiken** am Ende: Trefferquote, "beim ersten Versuch", falsche Töne
- **Einstellungen**: Fallzeit, Toleranz, Metronom und Feedback-Töne (beide standardmäßig aus)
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
npm test        # Vitest (Engine + Layout, ohne DOM)
npm run dev     # lokaler Dev-Server
npm run build   # tsc + vite build → dist/
```

## Roadmap

- **M2**: Mikrofon-Erkennung (Monophonie) statt/zusätzlich zum Antippen
- **M3**: Akkord-Erkennung über Mikrofon ("Closed-Set": die App kennt die erwarteten Töne)
- **M4**: Polish, Statistik-Historie, PWA
