// 지금 위치 (GPS 없이 교번 + 시각표 + 셔틀로 추정)
import React from "react";
import { Star, Clock, TrainFront, ChevronRight } from "lucide-react";
import BottomSheet from "./ui/BottomSheet";
import {
  buildTimeline,
  segAt,
  nextSeg,
  placeKey,
  placeLabel,
  PLACE_TYPES,
  trainSpot,
  hm,
  opsTeams,
  guideOpen,
  dayTypeOf,
} from "../crew/engine";

const TRACK_KEY = "crewTrack_v1";
const LIVE_DEPOTS = ["안심", "월배"];
const nowMin = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
};
const diaLabel = (row) => {
  if (!row) return "";
  const d = row.dia;
  if (typeof d === "number") return `${d}D`;
  return String(d ?? "").replace(/\s/g, "");
};
const until = (m) => {
  const x = Math.max(0, Math.round(m));
  if (x < 60) return `${x}분 후`;
  return `${Math.floor(x / 60)}시간 ${x % 60 ? `${x % 60}분 ` : ""}후`;
};
const CONF = ["", "추정", "높음", "확실"];

export default function CrewLive({ selectedDepot, myName, parsedByDepot, rowAtDateFor, computeInOut, holidaySet }) {
  const today = React.useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const tomorrowType = React.useMemo(() => {
    const d = new Date(today);
    d.setDate(d.getDate() + 1);
    return dayTypeOf(d, holidaySet);
  }, [today, holidaySet]);

  const [live, setLive] = React.useState(true);
  const [t, setT] = React.useState(nowMin);
  React.useEffect(() => {
    if (!live) return;
    setT(nowMin());
    const id = setInterval(() => setT(nowMin()), 20000);
    return () => clearInterval(id);
  }, [live]);

  const [site, setSite] = React.useState(LIVE_DEPOTS.includes(selectedDepot) ? selectedDepot : "안심");
  const [track, setTrack] = React.useState(() => {
    try {
      return JSON.parse(localStorage.getItem(TRACK_KEY) || "[]");
    } catch {
      return [];
    }
  });
  React.useEffect(() => {
    try {
      localStorage.setItem(TRACK_KEY, JSON.stringify(track));
    } catch {}
  }, [track]);
  const [open, setOpen] = React.useState(null); // person id

  // 오늘 모든 사람 동선 (안심 + 월배)
  const people = React.useMemo(() => {
    const list = [];
    for (const depot of LIVE_DEPOTS) {
      const names = parsedByDepot?.[depot]?.names || [];
      for (const name of names) {
        const row = rowAtDateFor(name, depot, today);
        if (!row) continue;
        const io = computeInOut(row, today, holidaySet);
        let tl;
        try {
          tl = buildTimeline({ depot, row, inOut: io, date: today, holidaySet, nextDayType: tomorrowType });
        } catch {
          tl = { segs: [] };
        }
        if (!tl.segs.length) continue;
        list.push({ id: `${depot}::${name}`, name, depot, dia: diaLabel(row), segs: tl.segs, key: tl.key });
      }
    }
    return list;
  }, [parsedByDepot, rowAtDateFor, computeInOut, holidaySet, today, tomorrowType]);

  const now = React.useMemo(
    () =>
      people.map((p) => {
        const cur = segAt(p.segs, t);
        return { ...p, cur, next: nextSeg(p.segs, t) };
      }),
    [people, t]
  );
  const byId = React.useMemo(() => new Map(now.map((p) => [p.id, p])), [now]);
  const me = byId.get(`${selectedDepot}::${myName}`);

  // 장소별로 묶기
  const groups = React.useMemo(() => {
    const m = new Map();
    for (const p of now) {
      if (!p.cur) continue;
      const k = placeKey(p.cur);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(p);
    }
    for (const v of m.values()) v.sort((a, b) => (a.depot === b.depot ? 0 : a.depot === site ? -1 : 1) || String(a.dia).localeCompare(String(b.dia), "ko", { numeric: true }));
    return m;
  }, [now, site]);

  const driving = React.useMemo(
    () =>
      now
        .filter((p) => p.cur?.type === "DRIVE")
        .map((p) => ({ ...p, spot: trainSpot(p.cur.leg, t) }))
        .sort((a, b) => a.cur.leg.no.localeCompare(b.cur.leg.no, "en", { numeric: true })),
    [now, t]
  );
  const elsewhere = React.useMemo(() => {
    const out = [];
    for (const [k, v] of groups) if (k.startsWith("X|")) out.push({ k, label: placeLabel(v[0].cur), list: v });
    return out.sort((a, b) => a.label.localeCompare(b.label, "ko"));
  }, [groups]);

  const ops = opsTeams(today);
  const toggleTrack = (id) => setTrack((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const Chip = ({ p }) => (
    <button
      type="button"
      className={"cl-chip c" + (p.cur?.conf || 1) + (p.name === myName && p.depot === selectedDepot ? " me" : "") + (track.includes(p.id) ? " tr" : "")}
      onClick={() => setOpen(p.id)}
    >
      <i className={p.depot === "안심" ? "an" : "wol"}>{p.depot === "안심" ? "안" : "월"}</i>
      <b>{p.dia}</b>
      <span>{p.name}</span>
    </button>
  );

  const nextText = (p) => {
    if (!p?.next) return "오늘 남은 이동 없음";
    return `${hm(p.next.s)} ${placeLabel(p.next)} · ${until(p.next.s - t)}`;
  };

  const placeCards = PLACE_TYPES.filter((pt) => pt.k !== "OPS" && pt.k !== "GUIDE").map((pt) => {
    const list = groups.get(`${site}|${pt.k}`) || [];
    return { k: pt.k, label: pt.label(site), list };
  });

  const sel = open ? byId.get(open) : null;
  React.useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => {
      try {
        document.querySelector(".cl-tli.now")?.scrollIntoView({ block: "center", behavior: "smooth" });
      } catch {}
    }, 350);
    return () => clearTimeout(id);
  }, [open]);
  const tVal = Math.round(t);

  return (
    <div className="cl">
      {/* 시각 */}
      <div className="cl-time">
        <div className="ui-between">
          <div className="cl-clock">
            <Clock size={18} />
            {hm(t)}
            {live ? <span className="ui-badge">지금</span> : <span className="ui-badge go" onClick={() => setLive(true)}>지금으로</span>}
          </div>
          <div className="ui-row" style={{ gap: 6 }}>
            <button className="ui-pill" style={{ height: 32 }} onClick={() => (setLive(false), setT((x) => Math.max(0, x - 10)))}>
              −10분
            </button>
            <button className="ui-pill" style={{ height: 32 }} onClick={() => (setLive(false), setT((x) => Math.min(1439, x + 10)))}>
              +10분
            </button>
          </div>
        </div>
        <input
          type="range"
          min={0}
          max={1439}
          step={1}
          value={tVal}
          className="cl-range"
          onChange={(e) => {
            setLive(false);
            setT(Number(e.target.value));
          }}
          data-no-gesture
        />
      </div>

      {/* 나 */}
      {me && (
        <button type="button" className="cl-me" onClick={() => setOpen(me.id)}>
          <div className="cl-me-top">
            <span className="ui-sub">나 · {me.dia}</span>
            <ChevronRight size={16} />
          </div>
          <div className="cl-me-now">{me.cur ? (me.cur.type === "DRIVE" ? `${me.cur.leg.no} · ${trainSpot(me.cur.leg, t)}` : placeLabel(me.cur)) : "근무 시간 아님"}</div>
          {me.cur && me.cur.type !== "DRIVE" && <div className="cl-me-sub">{me.cur.text}</div>}
          <div className="cl-next">다음 → {nextText(me)}</div>
        </button>
      )}

      {/* 추적 */}
      {track.length > 0 && (
        <div className="cl-card">
          <div className="cl-card-h">
            <Star size={15} /> 추적 중 <small>{track.length}</small>
          </div>
          {track.map((id) => {
            const p = byId.get(id);
            const [dep, nm] = id.split("::");
            return (
              <button key={id} type="button" className="cl-trow" onClick={() => p && setOpen(id)}>
                <div className="l">
                  <b>{nm}</b>
                  <small>
                    {dep} {p?.dia || ""}
                  </small>
                </div>
                <div className="r">
                  <span>{p?.cur ? (p.cur.type === "DRIVE" ? `${p.cur.leg.no} · ${trainSpot(p.cur.leg, t)}` : placeLabel(p.cur)) : "근무 아님"}</span>
                  {p?.next && <small>{nextText(p)}</small>}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* 쪽 고르기 */}
      <div className="ui-seg cl-sites" style={{ "--i": site === "안심" ? 0 : site === "월배" ? 1 : 2, "--n": 3 }} data-no-gesture>
        <button type="button" aria-selected={site === "안심"} onClick={() => setSite("안심")}>
          안심 쪽
        </button>
        <button type="button" aria-selected={site === "월배"} onClick={() => setSite("월배")}>
          월배·대곡 쪽
        </button>
        <button type="button" aria-selected={site === "line"} onClick={() => setSite("line")}>
          본선 {driving.length}
        </button>
      </div>

      {site === "line" ? (
        <>
          <div className="cl-card">
            <div className="cl-card-h">
              <TrainFront size={15} /> 운전 중 <small>{driving.length}</small>
            </div>
            {driving.length === 0 && <div className="cl-empty">지금 운전 중인 사람이 없어요</div>}
            {driving.map((p) => (
              <button key={p.id} type="button" className="cl-drow" onClick={() => setOpen(p.id)}>
                <div className="no">{p.cur.leg.no}</div>
                <div className="mid">
                  <b>{p.spot}</b>
                  <small>
                    {p.cur.leg.from} → {p.cur.leg.to} · {hm(p.cur.leg.arr)} 도착
                  </small>
                </div>
                <Chip p={p} />
              </button>
            ))}
          </div>
          {elsewhere.map((g) => (
            <div key={g.k} className="cl-card">
              <div className="cl-card-h">
                {g.label} <small>{g.list.length}</small>
              </div>
              <div className="cl-chips">
                {g.list.map((p) => (
                  <Chip key={p.id} p={p} />
                ))}
              </div>
            </div>
          ))}
        </>
      ) : (
        <>
          {placeCards
            .filter((c) => c.list.length)
            .map((c) => (
              <div key={c.k} className="cl-card">
                <div className="cl-card-h">
                  {c.label} <small>{c.list.length}</small>
                </div>
                <div className="cl-chips">
                  {c.list.map((p) => (
                    <Chip key={p.id} p={p} />
                  ))}
                </div>
              </div>
            ))}
          {placeCards.some((c) => !c.list.length) && (
            <div className="cl-card empty">
              <div className="cl-note" style={{ marginTop: 0 }}>
                비어 있음 · {placeCards.filter((c) => !c.list.length).map((c) => c.label).join(" · ")}
              </div>
            </div>
          )}
          <div className="cl-card">
            <div className="cl-card-h">{site} 운용실</div>
            <div className="cl-note">
              오늘 주간 <b>{ops.day}반</b> · 야간 <b>{ops.night}반</b> — 명단을 넣으면 이름이 나와요
            </div>
          </div>
          {site === "안심" && (
            <div className="cl-card">
              <div className="cl-card-h">
                안심 지도실 <small>{guideOpen(today, holidaySet, t) ? "근무 중" : "근무 시간 아님"}</small>
              </div>
              <div className="cl-note">평일 08:20 ~ 18:00 — 명단을 넣으면 이름이 나와요</div>
            </div>
          )}
        </>
      )}
      <div className="cl-foot">GPS 없이 교번·시각표·셔틀 시간으로 추정한 위치예요. 진한 칩 = 확실(운전·승계), 옅은 칩 = 추정(식사·대기 등)</div>

      <BottomSheet
        open={!!sel}
        onClose={() => setOpen(null)}
        tall
        label="동선"
        head={
          sel && (
            <div className="ui-between">
              <div>
                <div className="ui-sub">
                  {sel.depot} · {sel.dia}
                  {sel.key ? ` (${sel.key})` : ""}
                </div>
                <div style={{ fontSize: "calc(20px * var(--ui-fs, 1))", fontWeight: 800 }}>{sel.name}</div>
              </div>
              <button type="button" className={"ui-pill" + (track.includes(sel.id) ? " warn" : "")} onClick={() => toggleTrack(sel.id)}>
                <Star size={15} fill={track.includes(sel.id) ? "currentColor" : "none"} />
                {track.includes(sel.id) ? "추적 중" : "추적"}
              </button>
            </div>
          )
        }
      >
        {sel && (
          <div className="cl-tl">
            {sel.segs.map((s, i) => {
              const nowSeg = t >= s.s && t < s.e;
              const past = s.e <= t;
              return (
                <div key={i} className={"cl-tli" + (nowSeg ? " now" : "") + (past ? " past" : "") + (s.type === "DRIVE" ? " drive" : "")}>
                  <div className="tm">{hm(s.s)}</div>
                  <div className="dot" />
                  <div className="tx">
                    <b>{s.type === "DRIVE" ? s.text : placeLabel(s)}</b>
                    <small>
                      {s.type === "DRIVE" ? (nowSeg ? trainSpot(s.leg, t) : `${hm(s.s)} ~ ${hm(s.e)}`) : s.text}
                      {nowSeg ? ` · ${CONF[s.conf]}` : ""}
                    </small>
                  </div>
                </div>
              );
            })}
            <div style={{ height: 20 }} />
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
