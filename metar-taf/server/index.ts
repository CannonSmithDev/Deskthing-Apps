import { AppSettings, DESKTHING_EVENTS, SETTING_TYPES } from "@deskthing/types";
import { createDeskThing } from "@deskthing/server";
import {
  AviationEvents,
  type AviationPayload,
  type StationReport,
  type TempUnit,
  type TimeMode,
  type ToClientData,
  type ToServerData,
} from "../shared/types.ts";
import { buildReports, parseStationList, type ApiAirport, type ApiMetar, type ApiTaf } from "./aviation.ts";

const DeskThing = createDeskThing<ToServerData, ToClientData>();

const API_BASE = "https://aviationweather.gov/api/data";
// aviationweather.gov asks clients to identify themselves.
const USER_AGENT = "DeskThing-METAR-TAF/0.1 (+https://github.com/CannonSmithDev/Deskthing-Apps)";
const DEFAULT_STATIONS = "KPRC";
const MIN_REFRESH_MIN = 2;
const FETCH_TIMEOUT_MS = 20_000;

const state = {
  stations: parseStationList(DEFAULT_STATIONS),
  refreshMin: 5,
  tempUnit: "C" as TempUnit,
  timeMode: "local" as TimeMode,
  reports: [] as StationReport[],
  fetchedAt: null as number | null,
  error: null as string | null,
  inFlight: null as Promise<void> | null,
  stopLoop: null as (() => void) | null,
  // Airport/runway info barely changes; cache it per station for a day.
  airports: new Map<string, { data: ApiAirport | null; at: number }>(),
};

const AIRPORT_TTL_MS = 24 * 60 * 60 * 1000;

async function getAirports(stations: string[]): Promise<ApiAirport[]> {
  const now = Date.now();
  const missing = stations.filter((s) => {
    const c = state.airports.get(s);
    return !c || now - c.at > AIRPORT_TTL_MS;
  });
  if (missing.length) {
    try {
      const list = await getJson<ApiAirport[]>(
        `${API_BASE}/airport?ids=${encodeURIComponent(missing.join(","))}&format=json`,
      );
      for (const s of missing) {
        const found = Array.isArray(list) ? list.find((a) => a.icaoId?.toUpperCase() === s) : undefined;
        state.airports.set(s, { data: found ?? null, at: now });
      }
    } catch (err) {
      // Runway info is a nice-to-have; never fail the whole update over it.
      console.warn(`Airport info unavailable: ${err instanceof Error ? err.message : err}`);
    }
  }
  return stations
    .map((s) => state.airports.get(s)?.data)
    .filter((a): a is ApiAirport => !!a);
}

function payload(): AviationPayload {
  return {
    stations: state.reports,
    fetchedAt: state.fetchedAt,
    serverNow: Date.now(),
    tzOffsetMin: -new Date().getTimezoneOffset(),
    tempUnit: state.tempUnit,
    timeMode: state.timeMode,
    error: state.error,
  };
}

function sendToClient() {
  DeskThing.send({ type: "aviation_data", payload: payload() });
}

async function getJson<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: controller.signal,
    });
    // 204 = valid request but no reports (e.g. station has no TAF)
    if (res.status === 204) return [] as T;
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).pathname}`);
    const text = await res.text();
    return (text.trim() ? JSON.parse(text) : []) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchReports(): Promise<void> {
  if (state.inFlight) return state.inFlight; // collapse concurrent refreshes
  state.inFlight = (async () => {
    if (state.stations.length === 0) {
      state.reports = [];
      state.error = "No stations set. Add an ICAO code (e.g. KPRC) in the app settings.";
      sendToClient();
      return;
    }
    const ids = encodeURIComponent(state.stations.join(","));
    try {
      const [metars, tafs, airports] = await Promise.all([
        getJson<ApiMetar[]>(`${API_BASE}/metar?ids=${ids}&format=json`),
        getJson<ApiTaf[]>(`${API_BASE}/taf?ids=${ids}&format=json`),
        getAirports(state.stations),
      ]);
      state.reports = buildReports(
        state.stations,
        Array.isArray(metars) ? metars : [],
        Array.isArray(tafs) ? tafs : [],
        airports,
      );
      state.fetchedAt = Date.now();
      state.error = null;
      console.log(
        `Fetched ${state.stations.join(",")}: ${state.reports.filter((r) => r.metar).length} METAR, ${state.reports.filter((r) => r.taf).length} TAF`,
      );
    } catch (err) {
      // Keep showing the last good data; just flag the error.
      const msg = err instanceof Error ? (err.name === "AbortError" ? "request timed out" : err.message) : String(err);
      state.error = `Couldn't reach aviationweather.gov (${msg})`;
      console.warn(state.error);
    }
    sendToClient();
  })().finally(() => {
    state.inFlight = null;
  });
  return state.inFlight;
}

function startLoop() {
  state.stopLoop?.();
  state.stopLoop = DeskThing.addBackgroundTaskLoop(async () => {
    await fetchReports();
    await new Promise((r) => setTimeout(r, Math.max(MIN_REFRESH_MIN, state.refreshMin) * 60_000));
  });
}

function applySettings(settings: AppSettings | null | undefined) {
  if (!settings) return;
  const get = (id: string) => (settings[id] as { value?: unknown } | undefined)?.value;

  const stations = parseStationList(String(get("stations") ?? DEFAULT_STATIONS));
  const refresh = Number(get("refresh_minutes"));
  const tempUnit = get("temp_unit") === "F" ? "F" : "C";
  const timeMode = get("time_mode") === "zulu" ? "zulu" : "local";

  const stationsChanged = stations.join(",") !== state.stations.join(",");
  const refreshChanged = Number.isFinite(refresh) && refresh !== state.refreshMin;

  state.stations = stations;
  if (Number.isFinite(refresh)) state.refreshMin = Math.max(MIN_REFRESH_MIN, refresh);
  state.tempUnit = tempUnit;
  state.timeMode = timeMode;

  if (refreshChanged) startLoop(); // loop fetches immediately on restart
  else if (stationsChanged) void fetchReports();
  else sendToClient(); // display-only change (units / time)
}

async function setupSettings() {
  const settings: AppSettings = {
    stations: {
      id: "stations",
      label: "Stations (ICAO)",
      description: "One or more ICAO codes separated by commas, e.g. KPRC or KPRC,KSEZ,KFLG. Tap the station name on the Car Thing to switch.",
      type: SETTING_TYPES.STRING,
      value: DEFAULT_STATIONS,
      maxLength: 120,
    },
    refresh_minutes: {
      id: "refresh_minutes",
      label: "Refresh every (minutes)",
      description: "How often to fetch new reports. METARs usually update hourly; specials can come any time.",
      type: SETTING_TYPES.NUMBER,
      value: 5,
      min: MIN_REFRESH_MIN,
      max: 60,
      step: 1,
    },
    temp_unit: {
      id: "temp_unit",
      label: "Temperature",
      type: SETTING_TYPES.SELECT,
      value: "C",
      options: [
        { label: "Celsius (as reported)", value: "C" },
        { label: "Fahrenheit", value: "F" },
      ],
    },
    time_mode: {
      id: "time_mode",
      label: "Times",
      type: SETTING_TYPES.SELECT,
      value: "local",
      options: [
        { label: "Local time", value: "local" },
        { label: "Zulu (UTC)", value: "zulu" },
      ],
    },
  };
  await DeskThing.initSettings(settings);
}

DeskThing.on(AviationEvents.GET, async () => {
  if (!state.fetchedAt && !state.inFlight) await fetchReports();
  else sendToClient();
});

DeskThing.on(AviationEvents.REFRESH, async () => {
  await fetchReports();
});

DeskThing.on(DESKTHING_EVENTS.SETTINGS, (data) => {
  applySettings(data?.payload as AppSettings | undefined);
});

DeskThing.on(DESKTHING_EVENTS.START, async () => {
  await setupSettings();
  applySettings(await DeskThing.getSettings());
  startLoop();
});

DeskThing.on(DESKTHING_EVENTS.STOP, async () => {
  state.stopLoop?.();
  state.stopLoop = null;
});
