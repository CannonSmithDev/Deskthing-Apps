# METAR / TAF for DeskThing

Aviation weather on the Car Thing, styled like an EFIS/MFD display. Data comes
from the free [aviationweather.gov Data API](https://aviationweather.gov/data/api/)
(no key needed).

## Pages

Switch with the soft keys at the bottom or by turning the Car Thing dial.
Tap the station identifier to cycle stations; tap the observation time to refresh.

- **METAR**: flight category, wind rose with the airport's runways (best runway
  for the current wind in magenta, with headwind/crosswind), visibility, ceiling,
  weather, temperature/dew point/spread/humidity, altimeter (inHg + hPa),
  pressure and density altitude, and a cloud-layer altitude tape.
- **TAF**: flight-category timeline across the forecast period, plus each
  forecast group decoded.
- **RAW**: raw METAR with US remarks decoded, and the raw TAF.

Page tabs (METAR / TAF / RAW) sit in the top bar, clear of DeskThing's audio controls at the bottom. The layout tightens automatically when that audio bar is open.

## Settings (DeskThing → Apps → METAR / TAF)

| Setting | Default | |
|---|---|---|
| Stations (ICAO) | `KPRC` | One or more, comma separated |
| Refresh every (minutes) | 5 | Minimum 2 |
| Temperature | Celsius | Or Fahrenheit |
| Times | Local | Or Zulu |

## Develop

```sh
npm install
npm test            # unit tests for decoding, flight category, runway and DA math
npm run typecheck
npm run build       # writes dist/metartaf-v<version>.zip for DeskThing
```

Preview without a Car Thing:

```sh
node --experimental-strip-types scripts/make-demo-payload.ts KPRC
npx vite
# open http://localhost:5173/demo/frame.html (800x480 frame)
```

Not for flight planning. Always get an official briefing.
