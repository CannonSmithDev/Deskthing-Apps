import { useEffect, useRef, useState } from "react";
import { createDeskThing } from "@deskthing/client";
import { DEVICE_CLIENT, type SongData } from "@deskthing/types";
import {
  AviationEvents,
  type AviationPayload,
  type CloudLayer,
  type FlightCategory,
  type StationReport,
  type TafPeriod,
  type TafView,
  type TempUnit,
  type ToClientData,
  type ToServerData,
} from "../shared/types.ts";
import {
  CATEGORY_COLORS,
  type Clock,
  decodeRemarks,
  describeWx,
  formatAge,
  formatPeriodTime,
  formatTemp,
  formatTime,
  formatWind,
} from "./format";
import Rose from "./Rose";

const DeskThing = createDeskThing<ToClientData, ToServerData>();

type Page = "METAR" | "TAF" | "RAW";
const PAGES: Page[] = ["METAR", "TAF", "RAW"];

export default function App() {
  const [data, setData] = useState<AviationPayload | null>(null);
  const [song, setSong] = useState<SongData | null>(null);
  const [stationIdx, setStationIdx] = useState(0);
  const [page, setPage] = useState<Page>("METAR");
  const [, setTick] = useState(0);
  // The Car Thing's clock is unreliable; keep the offset to the PC's clock.
  const skewRef = useRef(0);
  const lastWheel = useRef(0);

  useEffect(() => {
    let alive = true;
    const accept = (p: AviationPayload | undefined) => {
      if (!alive || !p) return;
      skewRef.current = p.serverNow - Date.now();
      setData(p);
    };
    // Dev preview only (demo.html sets this); never present on the Car Thing.
    const demo = (window as unknown as { __DEMO__?: { payload: AviationPayload; song?: SongData } }).__DEMO__;
    if (demo) {
      accept(demo.payload);
      if (demo.song) setSong(demo.song);
      return () => {
        alive = false;
      };
    }
    const offData = DeskThing.on("aviation_data", (msg) => accept(msg.payload));
    DeskThing.fetch({ type: AviationEvents.GET, request: "aviation_data" }, { type: "aviation_data" }).then((msg) =>
      accept(msg?.payload),
    );
    const offMusic = DeskThing.on(DEVICE_CLIENT.MUSIC, (msg) => {
      if (alive && msg?.payload) setSong(msg.payload as SongData);
    });
    DeskThing.getMusic().then((s) => alive && s && setSong(s));
    const timer = setInterval(() => setTick((t) => t + 1), 30_000);
    return () => {
      alive = false;
      offData();
      offMusic();
      clearInterval(timer);
    };
  }, []);

  const stations = data?.stations ?? [];
  const idx = stations.length ? stationIdx % stations.length : 0;
  const report = stations[idx];
  const clock: Clock = {
    now: Date.now() + skewRef.current,
    tzOffsetMin: data?.tzOffsetMin ?? 0,
    mode: data?.timeMode ?? "local",
  };

  const stepStation = (d: number) =>
    stations.length > 1 && setStationIdx((i) => (i + d + stations.length) % stations.length);
  const stepPage = (d: number) => setPage((p) => PAGES[(PAGES.indexOf(p) + d + PAGES.length) % PAGES.length]);
  const refresh = () => DeskThing.send({ type: AviationEvents.REFRESH, request: "aviation_data" });

  // Car Thing dial (wheel) flips pages; arrow keys switch stations.
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      // Let scrollable lists scroll normally.
      if ((e.target as HTMLElement)?.closest?.(".scroll")) return;
      const now = Date.now();
      if (now - lastWheel.current < 350 || Math.abs(e.deltaY) < 1) return;
      lastWheel.current = now;
      stepPage(e.deltaY > 0 ? 1 : -1);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") stepStation(1);
      else if (e.key === "ArrowLeft") stepStation(-1);
      else if (e.key === "ArrowDown") stepPage(1);
      else if (e.key === "ArrowUp") stepPage(-1);
    };
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
    };
  });

  return (
    <div className="efis">
      {!data ? (
        <div className="msg">
          <span className="cyan">AWAITING DATA</span>
          <span className="blink">_</span>
        </div>
      ) : !report ? (
        <div className="msg amber">{data.error ?? "NO STATION DATA"}</div>
      ) : (
        <>
          <TopBar report={report} clock={clock} data={data} idx={idx} count={stations.length} onStation={() => stepStation(1)} onRefresh={refresh} />
          <div className="page">
            {page === "METAR" ? (
              <MetarPage report={report} unit={data.tempUnit} />
            ) : page === "TAF" ? (
              <TafPage taf={report.taf} clock={clock} />
            ) : (
              <RawPage report={report} />
            )}
          </div>
          <BottomBar page={page} setPage={setPage} song={song} />
        </>
      )}
    </div>
  );
}

// ---------------- top bar ----------------

function CatBox({ cat, small }: { cat: FlightCategory; small?: boolean }) {
  return (
    <span className={small ? "cat small" : "cat"} style={{ color: CATEGORY_COLORS[cat], borderColor: CATEGORY_COLORS[cat] }}>
      {cat}
    </span>
  );
}

function TopBar(props: {
  report: StationReport;
  clock: Clock;
  data: AviationPayload;
  idx: number;
  count: number;
  onStation: () => void;
  onRefresh: () => void;
}) {
  const { report, clock, data } = props;
  const m = report.metar;
  const ageMin = m ? (clock.now - m.obsTime) / 60_000 : 0;
  return (
    <div className="topbar">
      <div className="ident" onClick={props.onStation}>
        <span className="icao">{report.icao}</span>
        {props.count > 1 ? <span className="pager">{props.idx + 1}/{props.count} ▸</span> : null}
        <div className="apt">{(report.name ?? "").toUpperCase()}</div>
      </div>
      <div className="obs" onClick={props.onRefresh}>
        <div>
          <span className="lbl">OBS </span>
          <span className="val">{m ? formatTime(m.obsTime, clock) : "----"}</span>
        </div>
        <div className={ageMin > 75 ? "amber" : "white"}>{m ? formatAge(m.obsTime, clock.now).toUpperCase() : "NO METAR"}</div>
        {data.error ? <div className="amber tiny">⚠ {data.error.toUpperCase()}</div> : null}
      </div>
      <CatBox cat={m?.fltCat ?? "UNK"} />
    </div>
  );
}

// ---------------- METAR page ----------------

function Line({ label, value, cls }: { label: string; value: React.ReactNode; cls?: string }) {
  return (
    <div className="line">
      <span className="lbl">{label}</span>
      <span className={cls ?? "val"}>{value}</span>
    </div>
  );
}

const num = (n: number | null | undefined, suffix = "") => (n === null || n === undefined ? "---" : `${n.toLocaleString("en-US")}${suffix}`);

function MetarPage({ report, unit }: { report: StationReport; unit: TempUnit }) {
  const m = report.metar;
  const d = report.derived;
  if (!m) return <div className="msg amber">NO CURRENT METAR FOR {report.icao}</div>;
  const best = report.runways[0];
  const hasComp = best && best.headwindKt !== null;
  const daHigh = d?.densityAltFt != null && d.elevFt != null && d.densityAltFt - d.elevFt > 2000;
  return (
    <div className="metar-page">
      <div className="rose-wrap">
        <Rose windDir={m.windDir} windSpd={m.windSpdKt} windGust={m.windGustKt} runways={report.runways} />
      </div>

      <div className="lines">
        <Line label="WIND" value={formatWind(m.windDir, m.windSpdKt, m.windGustKt).toUpperCase()} />
        <Line
          label="RWY"
          cls="magenta"
          value={
            !best ? (
              <span className="dim">NO DATA</span>
            ) : hasComp ? (
              <>
                {best.id}{" "}
                <span className={best.headwindKt! < 0 ? "amber" : "val"}>
                  {best.headwindKt! < 0 ? "TW" : "HW"} {Math.abs(Math.round(best.headwindKt!))}
                </span>{" "}
                <span className={Math.abs(best.crosswindKt!) >= 15 ? "amber" : "val"}>
                  XW {Math.abs(Math.round(best.crosswindKt!))}
                  {best.crosswindKt! > 0.5 ? "R" : best.crosswindKt! < -0.5 ? "L" : ""}
                </span>
              </>
            ) : (
              <span className="dim">ANY (CALM/VRB)</span>
            )
          }
        />
        <Line label="VIS" value={m.visib ? `${m.visib} SM` : "---"} />
        <Line label="CEIL" value={m.ceilingFt === null ? "NONE" : `${m.ceilingFt.toLocaleString("en-US")} FT`} />
        <Line label="WX" value={m.wx ? `${m.wx}` : "NIL"} />
        {m.wx ? <div className="hint">{describeWx(m.wx).toUpperCase()}</div> : null}
        <Line label="T/DP" value={`${formatTemp(m.tempC, unit)} / ${formatTemp(m.dewpC, unit)}`} />
        <Line label="SPRD" value={<>{d?.spreadC ?? "---"}°C <span className="lbl"> RH </span>{num(d?.rhPct, "%")}</>} />
        <Line label="ALTM" value={<>{m.altimInHg?.toFixed(2) ?? "---"}<span className="lbl"> QNH </span>{d?.qnhHpa ?? "---"}</>} />
        <Line label="PA" value={num(d?.pressureAltFt, " FT")} />
        <Line label="DA" cls={daHigh ? "amber" : "val"} value={num(d?.densityAltFt, " FT")} />
        <Line label="ELEV" cls="white" value={num(d?.elevFt, " FT")} />
      </div>

      <CloudTape clouds={m.clouds} ceiling={m.ceilingFt} vis={m.visib} />
    </div>
  );
}

const COVER_FRACTION: Record<string, number> = { FEW: 0.25, SCT: 0.5, BKN: 0.75, OVC: 1, OVX: 1 };

function CloudTape({ clouds, ceiling, vis }: { clouds: CloudLayer[]; ceiling: number | null; vis: string | null }) {
  const layers = clouds.filter((c) => c.base !== null && COVER_FRACTION[c.cover] !== undefined);
  const top = Math.max(12_000, ...layers.map((c) => (c.base as number) + 2_000));
  const step = top > 20_000 ? 5_000 : 2_000;
  const pct = (ft: number) => 100 - (ft / top) * 100;
  const marks = [];
  for (let f = 0; f <= top; f += step) marks.push(f);
  return (
    <div className="tape">
      <div className="tape-title">CLOUDS AGL</div>
      <div className="tape-body">
        {marks.map((f) => (
          <div key={f} className="tape-mark" style={{ top: `${pct(f)}%` }}>
            <span>{f === 0 ? "SFC" : f >= 10_000 ? `${f / 1000}K` : f.toLocaleString("en-US")}</span>
          </div>
        ))}
        {layers.map((c, i) => {
          const isCeil = c.base === ceiling;
          return (
            <div key={i} className={isCeil ? "layer ceil" : "layer"} style={{ top: `${pct(c.base as number)}%` }}>
              <div className="layer-bar">
                <div className="layer-fill" style={{ width: `${COVER_FRACTION[c.cover] * 100}%` }} />
              </div>
              <div className="layer-lbl">
                {c.cover}
                {String(Math.round((c.base as number) / 100)).padStart(3, "0")}
                {c.type ?? ""}
              </div>
            </div>
          );
        })}
        {layers.length === 0 ? <div className="tape-clear">{clouds.some((c) => c.cover === "CLR" || c.cover === "SKC") ? "CLR" : "NIL"}</div> : null}
      </div>
      <div className="tape-foot">
        <span className="lbl">VIS </span>
        <span className="val">{vis ?? "---"}</span>
      </div>
    </div>
  );
}

// ---------------- TAF page ----------------

function TafPage({ taf, clock }: { taf: TafView | null; clock: Clock }) {
  if (!taf) return <div className="msg amber">NO TAF ISSUED FOR THIS STATION</div>;
  const span = Math.max(1, taf.validTo - taf.validFrom);
  const x = (t: number) => `${Math.min(100, Math.max(0, ((t - taf.validFrom) / span) * 100))}%`;
  const w = (a: number, b: number) => `${Math.max(0.5, ((Math.min(b, taf.validTo) - Math.max(a, taf.validFrom)) / span) * 100)}%`;
  const base = taf.periods.filter((p) => !p.change || p.change === "FM" || p.change === "BECMG");
  const temp = taf.periods.filter((p) => p.change === "TEMPO" || p.change === "PROB" || (p.probability ?? 0) > 0);
  const ticks: number[] = [];
  const firstTick = Math.ceil(taf.validFrom / (6 * 3600_000)) * 6 * 3600_000;
  for (let t = firstTick; t <= taf.validTo; t += 6 * 3600_000) ticks.push(t);
  const nowIn = clock.now >= taf.validFrom && clock.now <= taf.validTo;
  return (
    <div className="taf-page">
      <div className="taf-hdr">
        <span className="lbl">ISSUED </span>
        <span className="val">{formatTime(taf.issued, clock)}</span>
        <span className="lbl">  VALID </span>
        <span className="val">
          {formatPeriodTime(taf.validFrom, clock)} – {formatPeriodTime(taf.validTo, clock)}
        </span>
      </div>
      <div className="timeline">
        <div className="tl-row">
          {base.map((p, i) => (
            <div key={i} className="tl-seg" style={{ left: x(p.from), width: w(p.from, p.to), background: CATEGORY_COLORS[p.fltCat] }} />
          ))}
        </div>
        <div className="tl-row thin">
          {temp.map((p, i) => (
            <div key={i} className="tl-seg hatch" style={{ left: x(p.from), width: w(p.from, p.to), borderColor: CATEGORY_COLORS[p.fltCat], color: CATEGORY_COLORS[p.fltCat] }} />
          ))}
          {temp.length === 0 ? <span className="tl-none">NO TEMPO / PROB</span> : null}
        </div>
        <div className="tl-axis">
          {ticks.map((t) => (
            <span key={t} className="tl-tick" style={{ left: x(t) }}>
              {formatPeriodTime(t, clock).replace(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) /, "")}
            </span>
          ))}
        </div>
        {nowIn ? <div className="tl-now" style={{ left: x(clock.now) }} /> : null}
      </div>
      <div className="periods scroll">
        {taf.periods.map((p, i) => (
          <PeriodRow key={i} p={p} clock={clock} current={clock.now >= p.from && clock.now < p.to} />
        ))}
      </div>
    </div>
  );
}

function PeriodRow({ p, clock, current }: { p: TafPeriod; clock: Clock; current: boolean }) {
  const kind = p.probability ? `PROB${p.probability}` : p.change ?? "BASE";
  return (
    <div className={current ? "prow now" : "prow"}>
      <span className="pk">{kind}</span>
      <span className="pt">
        {formatPeriodTime(p.from, clock)}–{formatPeriodTime(p.to, clock)}
      </span>
      <span className="pw">{formatWind(p.windDir, p.windSpdKt, p.windGustKt).toUpperCase()}</span>
      <span className="pv">{p.visib ? `${p.visib}SM` : ""}</span>
      <span className="pc">
        {p.clouds.map((c) => `${c.cover}${c.base !== null ? String(Math.round(c.base / 100)).padStart(3, "0") : ""}`).join(" ")}
        {p.wx ? ` ${p.wx}` : ""}
      </span>
      <CatBox cat={p.fltCat} small />
    </div>
  );
}

// ---------------- RAW page ----------------

function RawPage({ report }: { report: StationReport }) {
  const raw = report.metar?.raw ?? "";
  const remarks = decodeRemarks(raw);
  const tafRaw = (report.taf?.raw ?? "").replace(/\s+(FM\d{6}|BECMG|TEMPO|PROB\d{2})/g, "\n    $1");
  return (
    <div className="raw-page scroll">
      <div className="raw-sec">
        <div className="sec-title">METAR</div>
        <div className="mono green">{raw || "NO METAR"}</div>
      </div>
      {remarks.length ? (
        <div className="raw-sec">
          <div className="sec-title">REMARKS</div>
          {remarks.map((r, i) => (
            <div key={i} className="rmk">
              <span className="mono cyan">{r.code}</span>
              <span className="white">{r.text ?? ""}</span>
            </div>
          ))}
        </div>
      ) : null}
      <div className="raw-sec">
        <div className="sec-title">TAF</div>
        <div className="mono green pre">{tafRaw || "NO TAF"}</div>
      </div>
    </div>
  );
}

// ---------------- bottom bar ----------------

function BottomBar({ page, setPage, song }: { page: Page; setPage: (p: Page) => void; song: SongData | null }) {
  return (
    <div className="bottombar">
      <div className="keys">
        {PAGES.map((p) => (
          <div key={p} className={p === page ? "key on" : "key"} onClick={() => setPage(p)}>
            {p}
          </div>
        ))}
      </div>
      <div className="np">
        {song?.track_name ? (
          <>
            {song.thumbnail ? <img className="np-art" src={song.thumbnail} alt="" /> : null}
            <div className="np-text">
              <div className="np-track">{song.track_name}</div>
              <div className="np-artist">{song.artist ?? ""}</div>
            </div>
            <span className="np-state">{song.is_playing ? "▶" : "❚❚"}</span>
          </>
        ) : (
          <span className="dim">NO AUDIO</span>
        )}
      </div>
    </div>
  );
}
