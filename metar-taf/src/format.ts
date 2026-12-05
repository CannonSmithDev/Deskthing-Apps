import type { CloudLayer, FlightCategory, TempUnit, TimeMode, WindDirection } from "../shared/types.ts";

export const CATEGORY_COLORS: Record<FlightCategory, string> = {
  VFR: "#22c55e",
  MVFR: "#3b82f6",
  IFR: "#ef4444",
  LIFR: "#d946ef",
  UNK: "#6b7280",
};

const pad = (n: number) => String(n).padStart(2, "0");

export interface Clock {
  /** Real "now" in epoch ms (corrected for the Car Thing's wrong clock) */
  now: number;
  /** Minutes east of UTC for local display */
  tzOffsetMin: number;
  mode: TimeMode;
}

/** "0153Z" or "6:53 PM" */
export function formatTime(ms: number, clock: Clock): string {
  if (!ms) return "--";
  if (clock.mode === "zulu") {
    const d = new Date(ms);
    return `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}Z`;
  }
  const d = new Date(ms + clock.tzOffsetMin * 60_000);
  const h = d.getUTCHours();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(d.getUTCMinutes())} ${h < 12 ? "AM" : "PM"}`;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Day prefix when the time isn't today: "Thu 6 PM" / "05/03Z" */
export function formatPeriodTime(ms: number, clock: Clock): string {
  if (clock.mode === "zulu") {
    const d = new Date(ms);
    return `${pad(d.getUTCDate())}/${pad(d.getUTCHours())}Z`;
  }
  const d = new Date(ms + clock.tzOffsetMin * 60_000);
  const today = new Date(clock.now + clock.tzOffsetMin * 60_000);
  const h = d.getUTCHours();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const mins = d.getUTCMinutes() ? `:${pad(d.getUTCMinutes())}` : "";
  const time = `${h12}${mins} ${h < 12 ? "AM" : "PM"}`;
  return d.getUTCDate() === today.getUTCDate() ? time : `${DAYS[d.getUTCDay()]} ${time}`;
}

export function formatAge(ms: number, now: number): string {
  if (!ms) return "";
  const mins = Math.max(0, Math.round((now - ms) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${m} min ago` : `${h} h ago`;
}

export function formatWind(dir: WindDirection, spd: number | null, gust: number | null): string {
  if (spd === null) return "--";
  if (spd === 0) return "Calm";
  const d = dir === "VRB" ? "VRB" : dir === null ? "---" : `${String(dir).padStart(3, "0")}°`;
  return `${d} ${spd}${gust ? `G${gust}` : ""} kt`;
}

export function formatVis(v: string | null): string {
  if (!v) return "--";
  return `${v} SM`;
}

const CLEAR = new Set(["CLR", "SKC", "NCD", "NSC", "CAVOK"]);

export function formatClouds(clouds: CloudLayer[]): string {
  if (clouds.length === 0) return "--";
  if (clouds.every((c) => CLEAR.has(c.cover))) return "Clear";
  return clouds
    .filter((c) => !CLEAR.has(c.cover))
    .map((c) => `${c.cover}${c.base !== null ? ` ${c.base.toLocaleString("en-US")}` : ""}${c.type ? ` ${c.type}` : ""}`)
    .join(", ");
}

export function formatCeiling(ft: number | null): string {
  return ft === null ? "None" : `${ft.toLocaleString("en-US")} ft`;
}

export function formatTemp(c: number | null, unit: TempUnit): string {
  if (c === null) return "--";
  return unit === "F" ? `${Math.round((c * 9) / 5 + 32)}°F` : `${Math.round(c)}°C`;
}

export function formatAltim(inHg: number | null): string {
  return inHg === null ? "--" : `${inHg.toFixed(2)}"`;
}

/** Arrow points the way the wind is blowing TO (reported direction is FROM). */
export function windArrowRotation(dir: WindDirection): number | null {
  return typeof dir === "number" ? (dir + 180) % 360 : null;
}

// ---- METAR remarks (US) ----

const signed = (s: string, digits: string) => (s === "1" ? -1 : 1) * (Number(digits) / 10);
const fmt1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

const FIXED_REMARKS: Record<string, string> = {
  AO1: "Automated station, no precip sensor",
  AO2: "Automated station with precip sensor",
  $: "Station needs maintenance",
  PNO: "Precip gauge not available",
  TSNO: "Lightning sensor not available",
  PWINO: "Precip identifier not available",
  FZRANO: "Freezing rain sensor not available",
  VISNO: "Visibility sensor not available",
  CHINO: "Ceiling sensor not available",
  RVRNO: "RVR not available",
  SLPNO: "Sea-level pressure not available",
  NOSPECI: "No SPECI reports issued",
  PRESRR: "Pressure rising rapidly",
  PRESFR: "Pressure falling rapidly",
};

const TENDENCY: Record<string, string> = {
  "0": "rising then falling", "1": "rising then steady", "2": "rising", "3": "rising after falling/steady",
  "4": "steady", "5": "falling then rising", "6": "falling then steady", "7": "falling", "8": "falling after rising/steady",
};

export interface Remark { code: string; text: string | null }

/** Decode the common US METAR remarks after "RMK". Unknown groups pass through. */
export function decodeRemarks(raw: string): Remark[] {
  const i = raw.indexOf(" RMK ");
  if (i < 0) return [];
  const toks = raw.slice(i + 5).trim().split(/\s+/);
  const out: Remark[] = [];
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    let m: RegExpMatchArray | null;
    if (FIXED_REMARKS[t]) out.push({ code: t, text: FIXED_REMARKS[t] });
    else if ((m = t.match(/^SLP(\d{3})$/))) {
      const v = Number(m[1]) / 10;
      out.push({ code: t, text: `Sea-level pressure ${fmt1(v < 50 ? 1000 + v : 900 + v)} hPa` });
    } else if ((m = t.match(/^T([01])(\d{3})([01])(\d{3})$/))) {
      out.push({ code: t, text: `Temp ${fmt1(signed(m[1], m[2]))}°C, dew point ${fmt1(signed(m[3], m[4]))}°C` });
    } else if ((m = t.match(/^T([01])(\d{3})$/))) {
      out.push({ code: t, text: `Temp ${fmt1(signed(m[1], m[2]))}°C` });
    } else if ((m = t.match(/^1([01])(\d{3})$/))) {
      out.push({ code: t, text: `6-hour max temp ${fmt1(signed(m[1], m[2]))}°C` });
    } else if ((m = t.match(/^2([01])(\d{3})$/))) {
      out.push({ code: t, text: `6-hour min temp ${fmt1(signed(m[1], m[2]))}°C` });
    } else if ((m = t.match(/^4([01])(\d{3})([01])(\d{3})$/))) {
      out.push({ code: t, text: `24-hour max ${fmt1(signed(m[1], m[2]))}°C / min ${fmt1(signed(m[3], m[4]))}°C` });
    } else if ((m = t.match(/^5([0-8])(\d{3})$/))) {
      out.push({ code: t, text: `3-hour pressure ${TENDENCY[m[1]]}, ${fmt1(Number(m[2]) / 10)} hPa` });
    } else if ((m = t.match(/^P(\d{4})$/))) {
      out.push({ code: t, text: `Precip last hour ${(Number(m[1]) / 100).toFixed(2)} in` });
    } else if ((m = t.match(/^6(\d{4}|\/{4})$/))) {
      out.push({ code: t, text: m[1].startsWith("/") ? "3/6-hour precip: trace/indeterminate" : `3/6-hour precip ${(Number(m[1]) / 100).toFixed(2)} in` });
    } else if ((m = t.match(/^7(\d{4})$/))) {
      out.push({ code: t, text: `24-hour precip ${(Number(m[1]) / 100).toFixed(2)} in` });
    } else if (t === "PK" && toks[k + 1] === "WND" && (m = (toks[k + 2] ?? "").match(/^(\d{3})(\d{2,3})\/(\d{2})?(\d{2})$/))) {
      out.push({ code: `PK WND ${toks[k + 2]}`, text: `Peak wind ${m[1]}° ${Number(m[2])} kt at ${m[3] ? m[3] + ":" : ":"}${m[4]}` });
      k += 2;
    } else if (t === "WSHFT" && (m = (toks[k + 1] ?? "").match(/^(\d{2})?(\d{2})$/))) {
      out.push({ code: `WSHFT ${toks[k + 1]}`, text: `Wind shift at ${m[1] ? m[1] + ":" : ":"}${m[2]}` });
      k += 1;
    } else if ((m = t.match(/^([A-Z]{2,6})([BE]\d{2,4})+$/)) && /^(RA|SN|DZ|TS|FZRA|SHRA|SHSN|GR|PL|UP|BR|FG)$/.test(m[1])) {
      const events = t.slice(m[1].length).match(/[BE]\d{2,4}/g) ?? [];
      out.push({
        code: t,
        text: `${describeWx(m[1]) || m[1]} ${events.map((e) => `${e[0] === "B" ? "began" : "ended"} :${e.slice(-2)}`).join(", ")}`,
      });
    } else out.push({ code: t, text: null });
  }
  return out;
}

/** Common present-weather codes, for a short readable hint under the raw code. */
const WX_WORDS: Record<string, string> = {
  RA: "rain", SN: "snow", DZ: "drizzle", TS: "thunderstorm", SH: "showers",
  BR: "mist", FG: "fog", HZ: "haze", FU: "smoke", DU: "dust", SA: "sand",
  GR: "hail", GS: "small hail", PL: "ice pellets", FZ: "freezing", SQ: "squalls",
  VC: "nearby", BL: "blowing", UP: "unknown precip", FC: "funnel cloud",
};

export function describeWx(wx: string | null): string {
  if (!wx) return "";
  return wx
    .split(/\s+/)
    .map((tok) => {
      let t = tok;
      let intensity = "";
      if (t.startsWith("+")) { intensity = "heavy "; t = t.slice(1); }
      else if (t.startsWith("-")) { intensity = "light "; t = t.slice(1); }
      const words: string[] = [];
      for (let i = 0; i < t.length; i += 2) {
        const w = WX_WORDS[t.slice(i, i + 2)];
        if (w) words.push(w);
      }
      return words.length ? intensity + words.join(" ") : tok;
    })
    .join(", ");
}
