// Dev helper: fetch live data for the given stations through the same
// conversion code the app uses, and write it to demo/payload.json so the
// screen can be previewed in a normal browser.
//   node --experimental-strip-types scripts/make-demo-payload.ts KPRC
import { writeFileSync, mkdirSync } from "node:fs";
import { buildReports, parseStationList, type ApiAirport, type ApiMetar, type ApiTaf } from "../server/aviation.ts";
import type { AviationPayload } from "../shared/types.ts";

const stations = parseStationList(process.argv.slice(2).join(",") || "KPRC");
const ids = encodeURIComponent(stations.join(","));
const get = async <T>(path: string): Promise<T> => {
  const res = await fetch(`https://aviationweather.gov/api/data/${path}`, {
    headers: { "User-Agent": "DeskThing-METAR-TAF/0.1 dev-preview" },
  });
  if (res.status === 204) return [] as T;
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return (await res.json()) as T;
};

const [metars, tafs, airports] = await Promise.all([
  get<ApiMetar[]>(`metar?ids=${ids}&format=json`),
  get<ApiTaf[]>(`taf?ids=${ids}&format=json`),
  get<ApiAirport[]>(`airport?ids=${ids}&format=json`),
]);

const payload: AviationPayload = {
  stations: buildReports(stations, metars, tafs, airports),
  fetchedAt: Date.now(),
  serverNow: Date.now(),
  tzOffsetMin: -new Date().getTimezoneOffset(),
  tempUnit: "C",
  timeMode: "local",
  error: null,
};
mkdirSync("demo", { recursive: true });
writeFileSync("demo/payload.json", JSON.stringify(payload, null, 2));
console.log(`wrote demo/payload.json for ${stations.join(", ")}`);
