// Pure helpers that turn aviationweather.gov JSON into the views the
// Car Thing renders. No I/O here so it can be unit tested.

import type {
  CloudLayer,
  Derived,
  FlightCategory,
  MetarView,
  RunwayEnd,
  StationReport,
  TafPeriod,
  TafView,
  WindDirection,
} from "../shared/types.ts";

// ---- raw API shapes (only the fields we use) ----

export interface ApiCloud {
  cover?: string | null;
  base?: number | null;
  type?: string | null;
}

export interface ApiMetar {
  icaoId: string;
  name?: string | null;
  obsTime?: number | null; // epoch seconds
  reportTime?: string | null;
  rawOb?: string | null;
  fltCat?: string | null;
  wdir?: number | string | null;
  wspd?: number | null;
  wgst?: number | null;
  visib?: number | string | null;
  vertVis?: number | null;
  clouds?: ApiCloud[] | null;
  temp?: number | null;
  dewp?: number | null;
  altim?: number | null; // hPa
  wxString?: string | null;
  elev?: number | null; // metres
  /** Summary sky cover; clear-sky codes (CLR/SKC/CAVOK) only appear here */
  cover?: string | null;
}

export interface ApiRunway {
  id?: string | null; // "03L/21R"
  dimension?: string | null; // "7619x150"
  alignment?: number | string | null; // true heading of the first end
}

export interface ApiAirport {
  icaoId: string;
  name?: string | null;
  elev?: number | null; // metres
  magdec?: string | null; // "13E"
  runways?: ApiRunway[] | null;
}

export interface ApiTafForecast {
  timeFrom: number; // epoch seconds
  timeTo: number;
  fcstChange?: string | null;
  probability?: number | null;
  wdir?: number | string | null;
  wspd?: number | null;
  wgst?: number | null;
  visib?: number | string | null;
  vertVis?: number | null;
  wxString?: string | null;
  clouds?: ApiCloud[] | null;
}

export interface ApiTaf {
  icaoId: string;
  name?: string | null;
  rawTAF?: string | null;
  issueTime?: string | null;
  validTimeFrom?: number | null; // epoch seconds
  validTimeTo?: number | null;
  fcsts?: ApiTafForecast[] | null;
}

// ---- parsing helpers ----

const CEILING_COVERS = new Set(["BKN", "OVC", "OVX"]);
const FLIGHT_CATS = new Set(["VFR", "MVFR", "IFR", "LIFR"]);

/** "10+" -> 10, "6+" -> 6, "1 1/2" -> 1.5, "1/4" -> 0.25, 3 -> 3, "M1/4" -> 0.25 */
export function parseVisibilityMiles(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = v.trim().replace(/^[PM]/i, "").replace(/\+$/, "").replace(/SM$/i, "").trim();
  if (!s) return null;
  let total = 0;
  for (const part of s.split(/\s+/)) {
    if (part.includes("/")) {
      const [n, d] = part.split("/").map(Number);
      if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) return null;
      total += n / d;
    } else {
      const n = Number(part);
      if (!Number.isFinite(n)) return null;
      total += n;
    }
  }
  return total;
}

export function visibilityText(v: number | string | null | undefined): string | null {
  if (v === null || v === undefined || v === "") return null;
  return String(v);
}

export function normalizeClouds(clouds: ApiCloud[] | null | undefined): CloudLayer[] {
  if (!Array.isArray(clouds)) return [];
  return clouds
    .filter((c) => c && c.cover)
    .map((c) => ({
      cover: String(c.cover).toUpperCase(),
      base: typeof c.base === "number" ? c.base : null,
      type: c.type ?? null,
    }));
}

/** Lowest BKN/OVC/OVX base, or vertical visibility (obscured sky), in feet. */
export function ceilingFeet(clouds: CloudLayer[], vertVis?: number | null): number | null {
  let lowest: number | null = null;
  for (const c of clouds) {
    if (CEILING_COVERS.has(c.cover) && c.base !== null) {
      if (lowest === null || c.base < lowest) lowest = c.base;
    }
  }
  if (typeof vertVis === "number" && Number.isFinite(vertVis)) {
    if (lowest === null || vertVis < lowest) lowest = vertVis;
  }
  return lowest;
}

/**
 * FAA flight categories:
 *  LIFR: ceiling < 500 ft or visibility < 1 SM
 *  IFR:  ceiling 500 to < 1000 ft or visibility 1 to < 3 SM
 *  MVFR: ceiling 1000 to 3000 ft or visibility 3 to 5 SM
 *  VFR:  ceiling > 3000 ft and visibility > 5 SM
 * Unknown pieces are treated as unrestricting; if both are unknown, UNK.
 */
export function flightCategory(visMiles: number | null, ceilFt: number | null): FlightCategory {
  if (visMiles === null && ceilFt === null) return "UNK";
  const ceil = ceilFt ?? Infinity;
  const vis = visMiles ?? Infinity;
  if (ceil < 500 || vis < 1) return "LIFR";
  if (ceil < 1000 || vis < 3) return "IFR";
  if (ceil <= 3000 || vis <= 5) return "MVFR";
  return "VFR";
}

export function windDirection(v: number | string | null | undefined): WindDirection {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v.toUpperCase() === "VRB") return "VRB";
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function hPaToInHg(hPa: number | null | undefined): number | null {
  if (typeof hPa !== "number" || !Number.isFinite(hPa)) return null;
  return Math.round(hPa * 0.0295299830714 * 100) / 100;
}

// ---- converters ----

const CLEAR_SKY = new Set(["CLR", "SKC", "CAVOK", "NCD", "NSC"]);

export function toMetarView(m: ApiMetar): MetarView {
  let clouds = normalizeClouds(m.clouds);
  // Clear-sky reports come back with an empty layer list and cover: "CLR".
  const summary = (m.cover ?? "").toUpperCase();
  if (clouds.length === 0 && CLEAR_SKY.has(summary)) clouds = [{ cover: summary, base: null, type: null }];
  const ceil = ceilingFeet(clouds, m.vertVis);
  const computed = flightCategory(parseVisibilityMiles(m.visib), ceil);
  const reported = (m.fltCat ?? "").toUpperCase();
  const obsTime =
    typeof m.obsTime === "number"
      ? m.obsTime * 1000
      : m.reportTime
        ? Date.parse(m.reportTime)
        : 0;
  return {
    raw: m.rawOb ?? "",
    obsTime,
    fltCat: FLIGHT_CATS.has(reported) ? (reported as FlightCategory) : computed,
    windDir: windDirection(m.wdir),
    windSpdKt: num(m.wspd),
    windGustKt: num(m.wgst),
    visib: visibilityText(m.visib),
    ceilingFt: ceil,
    clouds,
    tempC: num(m.temp),
    dewpC: num(m.dewp),
    altimInHg: hPaToInHg(m.altim),
    wx: m.wxString || null,
  };
}

export function toTafPeriod(f: ApiTafForecast): TafPeriod {
  const clouds = normalizeClouds(f.clouds);
  const ceil = ceilingFeet(clouds, f.vertVis);
  return {
    from: f.timeFrom * 1000,
    to: f.timeTo * 1000,
    change: f.fcstChange || null,
    probability: num(f.probability),
    windDir: windDirection(f.wdir),
    windSpdKt: num(f.wspd),
    windGustKt: num(f.wgst),
    visib: visibilityText(f.visib),
    ceilingFt: ceil,
    clouds,
    wx: f.wxString || null,
    fltCat: flightCategory(parseVisibilityMiles(f.visib), ceil),
  };
}

export function toTafView(t: ApiTaf): TafView {
  return {
    raw: t.rawTAF ?? "",
    issued: t.issueTime ? Date.parse(t.issueTime) : 0,
    validFrom: (t.validTimeFrom ?? 0) * 1000,
    validTo: (t.validTimeTo ?? 0) * 1000,
    periods: (t.fcsts ?? []).map(toTafPeriod),
  };
}

/** "kprc, KSEZ ;kflg" -> ["KPRC","KSEZ","KFLG"] (deduped, 3-4 char codes only) */
export function parseStationList(input: string | null | undefined): string[] {
  if (!input) return [];
  const out: string[] = [];
  for (const raw of input.split(/[\s,;]+/)) {
    const id = raw.trim().toUpperCase();
    if (/^[A-Z0-9]{3,4}$/.test(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

// ---- performance / runway math ----

const M_TO_FT = 3.28084;

/** Pressure altitude = elevation + (29.92 - altimeter) x 1000 */
export function pressureAltitude(elevFt: number | null, altimInHg: number | null): number | null {
  if (elevFt === null || altimInHg === null) return null;
  return Math.round(elevFt + (29.92 - altimInHg) * 1000);
}

/** Density altitude ~= PA + 120 x (OAT - ISA temp at that altitude) */
export function densityAltitude(pressureAltFt: number | null, tempC: number | null): number | null {
  if (pressureAltFt === null || tempC === null) return null;
  const isa = 15 - (2 * pressureAltFt) / 1000;
  return Math.round(pressureAltFt + 120 * (tempC - isa));
}

/** Relative humidity from temperature and dew point (Magnus formula). */
export function relativeHumidity(tempC: number | null, dewpC: number | null): number | null {
  if (tempC === null || dewpC === null) return null;
  const a = 17.625;
  const b = 243.04;
  const rh = 100 * Math.exp((a * dewpC) / (b + dewpC) - (a * tempC) / (b + tempC));
  return Math.round(Math.min(100, Math.max(0, rh)));
}

export function deriveConditions(m: MetarView | null, elevM: number | null | undefined): Derived | null {
  if (!m) return null;
  const elevFt = typeof elevM === "number" ? Math.round(elevM * M_TO_FT) : null;
  const pa = pressureAltitude(elevFt, m.altimInHg);
  return {
    elevFt,
    pressureAltFt: pa,
    densityAltFt: densityAltitude(pa, m.tempC),
    spreadC: m.tempC !== null && m.dewpC !== null ? Math.round((m.tempC - m.dewpC) * 10) / 10 : null,
    rhPct: relativeHumidity(m.tempC, m.dewpC),
    qnhHpa: m.altimInHg !== null ? Math.round(m.altimInHg / 0.0295299830714) : null,
  };
}

/** Wind components for a runway. Wind direction is FROM, runway heading is the
 *  direction of travel; both in degrees true. */
export function windComponents(
  runwayHeading: number,
  windDir: number,
  windSpd: number,
): { headwind: number; crosswind: number } {
  const rad = ((windDir - runwayHeading) * Math.PI) / 180;
  const round1 = (n: number) => Math.round(n * 10) / 10 || 0; // avoid -0
  return { headwind: round1(windSpd * Math.cos(rad)), crosswind: round1(windSpd * Math.sin(rad)) };
}

/** "03L/21R" + alignment 41 -> two runway ends with true headings. Falls back
 *  to runway number x 10 when the API has no alignment. */
export function runwayEnds(runways: ApiRunway[] | null | undefined): Omit<RunwayEnd, "headwindKt" | "crosswindKt">[] {
  if (!Array.isArray(runways)) return [];
  const out: Omit<RunwayEnd, "headwindKt" | "crosswindKt">[] = [];
  for (const r of runways) {
    if (!r?.id) continue;
    const [a, b] = r.id.split("/").map((s) => s.trim().toUpperCase());
    // Skip helipads and water lanes (no numeric designator).
    const numA = parseInt(a, 10);
    if (!Number.isFinite(numA)) continue;
    const align = Number(r.alignment);
    const hdgA = Number.isFinite(align) && align > 0 ? align : numA * 10;
    const len = r.dimension ? parseInt(r.dimension.split("x")[0], 10) : NaN;
    const lengthFt = Number.isFinite(len) ? len : null;
    out.push({ id: a, headingTrue: ((hdgA % 360) + 360) % 360, lengthFt });
    if (b) out.push({ id: b, headingTrue: (hdgA + 180) % 360, lengthFt });
  }
  return out;
}

/** Attach wind components and sort: most headwind first, then least crosswind. */
export function rankRunways(
  ends: Omit<RunwayEnd, "headwindKt" | "crosswindKt">[],
  windDir: WindDirection,
  windSpd: number | null,
): RunwayEnd[] {
  const usable = typeof windDir === "number" && windSpd !== null && windSpd > 0;
  const withWind: RunwayEnd[] = ends.map((e) => {
    if (!usable) return { ...e, headwindKt: null, crosswindKt: null };
    const c = windComponents(e.headingTrue, windDir as number, windSpd as number);
    return { ...e, headwindKt: c.headwind, crosswindKt: c.crosswind };
  });
  if (!usable) return withWind;
  return withWind.sort(
    (x, y) =>
      (y.headwindKt ?? 0) - (x.headwindKt ?? 0) ||
      Math.abs(x.crosswindKt ?? 0) - Math.abs(y.crosswindKt ?? 0) ||
      (y.lengthFt ?? 0) - (x.lengthFt ?? 0),
  );
}

/** Combine METAR, TAF and airport lists into one report per requested station, in order. */
export function buildReports(
  stations: string[],
  metars: ApiMetar[],
  tafs: ApiTaf[],
  airports: ApiAirport[] = [],
): StationReport[] {
  return stations.map((icao) => {
    // The API can return several reports per station; take the newest.
    const m = metars
      .filter((x) => x.icaoId?.toUpperCase() === icao)
      .sort((a, b) => (b.obsTime ?? 0) - (a.obsTime ?? 0))[0];
    const t = tafs
      .filter((x) => x.icaoId?.toUpperCase() === icao)
      .sort((a, b) => Date.parse(b.issueTime ?? "0") - Date.parse(a.issueTime ?? "0"))[0];
    const apt = airports.find((x) => x.icaoId?.toUpperCase() === icao);
    const metar = m ? toMetarView(m) : null;
    return {
      icao,
      name: m?.name ?? t?.name ?? apt?.name ?? null,
      metar,
      taf: t ? toTafView(t) : null,
      runways: rankRunways(runwayEnds(apt?.runways), metar?.windDir ?? null, metar?.windSpdKt ?? null),
      derived: deriveConditions(metar, m?.elev ?? apt?.elev),
    };
  });
}
