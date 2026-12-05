// Types shared by the DeskThing server side and the Car Thing client.

export type FlightCategory = "VFR" | "MVFR" | "IFR" | "LIFR" | "UNK";

export interface CloudLayer {
  /** FEW, SCT, BKN, OVC, OVX, CLR, SKC, CAVOK ... */
  cover: string;
  /** Base in feet AGL, null for clear-sky codes */
  base: number | null;
  /** CB / TCU when reported */
  type?: string | null;
}

export type WindDirection = number | "VRB" | null;

export interface MetarView {
  raw: string;
  /** Observation time, epoch ms */
  obsTime: number;
  fltCat: FlightCategory;
  windDir: WindDirection;
  windSpdKt: number | null;
  windGustKt: number | null;
  /** Visibility as reported, e.g. "10+", "3", "1/2" */
  visib: string | null;
  /** Lowest BKN/OVC/OVX layer or vertical visibility, feet AGL */
  ceilingFt: number | null;
  clouds: CloudLayer[];
  tempC: number | null;
  dewpC: number | null;
  /** Altimeter setting in inches of mercury */
  altimInHg: number | null;
  /** Present weather, e.g. "-RA BR" */
  wx: string | null;
}

export interface TafPeriod {
  /** Epoch ms */
  from: number;
  to: number;
  /** FM, BECMG, TEMPO, PROB or null for the initial period */
  change: string | null;
  probability: number | null;
  windDir: WindDirection;
  windSpdKt: number | null;
  windGustKt: number | null;
  visib: string | null;
  ceilingFt: number | null;
  clouds: CloudLayer[];
  wx: string | null;
  fltCat: FlightCategory;
}

export interface TafView {
  raw: string;
  /** Epoch ms */
  issued: number;
  validFrom: number;
  validTo: number;
  periods: TafPeriod[];
}

export interface RunwayEnd {
  /** e.g. "21L" */
  id: string;
  /** True heading of this runway end, degrees */
  headingTrue: number;
  lengthFt: number | null;
  /** Wind components for this end; null when wind is calm/variable/unknown */
  headwindKt: number | null;
  /** Positive = crosswind from the right */
  crosswindKt: number | null;
}

export interface Derived {
  /** Field elevation, feet MSL */
  elevFt: number | null;
  pressureAltFt: number | null;
  densityAltFt: number | null;
  /** Temperature / dew point spread, °C */
  spreadC: number | null;
  /** Relative humidity, % */
  rhPct: number | null;
  /** Altimeter in hPa (QNH) */
  qnhHpa: number | null;
}

export interface StationReport {
  icao: string;
  name: string | null;
  metar: MetarView | null;
  taf: TafView | null;
  /** Both ends of every runway, best-aligned with the wind first */
  runways: RunwayEnd[];
  derived: Derived | null;
}

export type TempUnit = "C" | "F";
export type TimeMode = "local" | "zulu";

export interface AviationPayload {
  stations: StationReport[];
  /** When the server last fetched successfully, epoch ms (server clock) */
  fetchedAt: number | null;
  /** Server clock when this payload was sent, epoch ms. The Car Thing's own
   *  clock is often wrong (it can boot at 2015-01-01), so the client uses this
   *  to work out the real time. */
  serverNow: number;
  /** Minutes to add to UTC for the PC's local time */
  tzOffsetMin: number;
  tempUnit: TempUnit;
  timeMode: TimeMode;
  /** Last fetch error, if the latest attempt failed */
  error: string | null;
}

export enum AviationEvents {
  GET = "get",
  REFRESH = "refresh",
}

/** Server -> Car Thing */
export type ToClientData = {
  type: "aviation_data";
  payload: AviationPayload;
};

/** Car Thing -> Server */
export type ToServerData =
  | { type: AviationEvents.GET; request: "aviation_data"; payload?: string }
  | { type: AviationEvents.REFRESH; request: "aviation_data"; payload?: string };
