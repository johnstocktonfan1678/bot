# NL25 preflop drills

An offline web app for drilling the NL25 100bb preflop charts on an iPhone.
Pick the spots, then answer each dealt hand with fold / call / raise. Hands on
the edge of a range (borders, suit splits, solver mixes) come up most, and
hands you miss come back more often.

Seven apps share one offline cache:

- `docs/` is the drills app, `docs/table/` plays hands against bots, `docs/painter/` paints charts from memory, `docs/mdf/` (TrainMDF) quizzes river MDF on your calling range, `docs/reverse/` (Say It Backwards) deals a random category and hidden word and plays a voice clip in reverse, `docs/bike/` (Bike Map) scores Chicago streets for biking and finds routes above a minimum score, `docs/notes/` (Note Sprint) drills reading piano notes on the staff.
- `tools/bike_streets.py` refreshes the Bike Map's streets. A GitHub job (`.github/workflows/bike-streets.yml`) runs it monthly.
- `docs/sw.js` caches all seven so they run with no connection.
- `tools/extract.py` rebuilds `docs/data.js` from the slide deck's files.

## Install on iPhone

For each app (`/bot/`, `/bot/table/`, `/bot/painter/`, `/bot/mdf/`, `/bot/reverse/`, `/bot/bike/`, `/bot/notes/`):

1. Open its GitHub Pages URL in Safari.
2. Share → Add to Home Screen.
3. Open it once from the home screen while online. After that it works in airplane mode.
