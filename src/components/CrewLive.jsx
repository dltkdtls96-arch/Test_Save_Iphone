// 지금 위치 (GPS 없이 교번 + 시각표 + 셔틀로 추정)
// 구성: 고정 머리(시각·탭·검색) → 나 카드(지금·다음·승계 상대) → 탭별 지도
import React from "react";
import { Star, Search, X, Bus, TrainFront, Users, Utensils, ArrowLeftRight, ArrowUpDown, SlidersHorizontal, Heart, Feather } from "lucide-react";
import BottomSheet from "./ui/BottomSheet";
import { LineMap } from "./CrewMap";
import {
  buildTimeline,
  stateAt,
  shortName,
  nextSeg,
  placeKey,
  placeLabel,
  trainSpot,
  trainPos,
  hm,
  opsTeams,
  guideOpen,
  dayTypeOf,
  passTime,
  dirOf,
  STATIONS,
  RULES,
  setRules,
} from "../crew/engine";

// 위치 추정 기준 (사용자가 바꿀 수 있음)
const RULE_KEY = "crewRules_v1";
const RULE_DEF = [
  ["preWork", "출근 몇 분 전부터 기지 대기실", 0, 60],
  ["enter", "내린 뒤 대기실 입력까지", 0, 30],
  ["mealMin", "틈이 이보다 짧으면 식사 안 감", 5, 60],
  ["mealMax", "식사 최대 길이", 20, 90],
  ["backBefore", "다음 승계 몇 분 전 대기실 복귀", 10, 60],
  ["platBefore", "몇 분 전 승강장으로", 1, 10],
  ["inputBefore", "출고 몇 분 전 입력", 40, 90],
  ["yardBefore", "출고 몇 분 전 출고선으로", 30, 80],
  ["wakeBefore", "주박 후 첫 열차 몇 분 전 기상", 30, 120],
  ["offSure", "내린 뒤 셔틀까지 이만큼 남으면 대기실 들렀다 감", 5, 20],
  ["offDirect", "이보다 빠듯하면 바로 셔틀 (사이는 반반)", 0, 10],
];
const RULE_DEFAULT = { ...RULES };
try {
  const saved = JSON.parse(localStorage.getItem(RULE_KEY) || "null");
  if (saved && typeof saved === "object") setRules(saved);
} catch {}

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
  return `${Math.floor(x / 60)}시간${x % 60 ? ` ${x % 60}분` : ""} 후`;
};
const CONF = ["", "추정", "높음", "확실"];

export default function CrewLive({ selectedDepot, myName, parsedByDepot, rowAtDateFor, computeInOut, holidaySet, date, rulesVer: rulesVerProp = 0, extraTop }) {
  const [ruleTick, setRuleTick] = React.useState(0);
  const [rulesOpen, setRulesOpen] = React.useState(false);
  const rulesVer = rulesVerProp * 1000 + ruleTick;
  const changeRule = (patch) => {
    setRules(patch);
    try {
      const diff = {};
      for (const k of Object.keys(RULE_DEFAULT)) if (RULES[k] !== RULE_DEFAULT[k]) diff[k] = RULES[k];
      localStorage.setItem(RULE_KEY, JSON.stringify(diff));
    } catch {}
    setRuleTick((x) => x + 1);
  };
  const today = React.useMemo(() => {
    const d = date ? new Date(date) : new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, [date ? new Date(date).toDateString() : ""]);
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

  const [tab, setTab] = React.useState(() => {
    try {
      return localStorage.getItem("crewTab_v2") || "with";
    } catch {
      return "안심";
    }
  });
  React.useEffect(() => {
    try {
      localStorage.setItem("crewTab_v2", tab);
    } catch {}
  }, [tab]);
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
  const [open, setOpen] = React.useState(null);
  const [q, setQ] = React.useState("");
  // 사람 표시: close = 가까운 동료, space = 적당한 거리 (이 폰에만 저장)
  const [tags, setTags] = React.useState(() => {
    try {
      return JSON.parse(localStorage.getItem("crewTags_v1") || "{}") || {};
    } catch {
      return {};
    }
  });
  React.useEffect(() => {
    try {
      localStorage.setItem("crewTags_v1", JSON.stringify(tags));
    } catch {}
  }, [tags]);
  const setTag = (id, v) =>
    setTags((prev) => {
      const n = { ...prev };
      if (!v || n[id] === v) delete n[id];
      else n[id] = v;
      return n;
    });
  const [lineDetail, setLineDetail] = React.useState(false);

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
        list.push({ id: `${depot}::${name}`, name, depot, dia: diaLabel(row), segs: tl.segs, key: tl.key });
      }
    }
    return list;
  }, [parsedByDepot, rowAtDateFor, computeInOut, holidaySet, today, tomorrowType, rulesVer]);

  // 열차번호 → 운전한 사람들 (승계 상대 찾기)
  const byTrain = React.useMemo(() => {
    const m = new Map();
    for (const p of people)
      for (const s of p.segs)
        if (s.type === "DRIVE") {
          if (!m.has(s.leg.no)) m.set(s.leg.no, []);
          m.get(s.leg.no).push({ p, leg: s.leg });
        }
    return m;
  }, [people]);

  const now = React.useMemo(
    () =>
      people.map((p) => {
        const st = stateAt(p.segs, t);
        return { ...p, cur: st.cur, alt: st.alt, fuzzy: st.fuzzy, next: nextSeg(p.segs, t) };
      }),
    [people, t]
  );
  const byId = React.useMemo(() => new Map(now.map((p) => [p.id, p])), [now]);
  const me = byId.get(`${selectedDepot}::${myName}`);

  const groups = React.useMemo(() => {
    const m = new Map();
    const add = (k, p) => {
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(p);
    };
    for (const p of now) {
      if (!p.cur) continue;
      add(placeKey(p.cur), p);
      // 경계에 걸친 사람은 다른 쪽 칸에도 (점선)
      if (p.fuzzy && p.alt && p.alt.type !== "DRIVE") {
        const k2 = placeKey(p.alt);
        if (k2 !== placeKey(p.cur)) add(k2, { ...p, mirror: true });
      }
    }
    for (const v of m.values()) v.sort((a, b) => (a.mirror ? 1 : 0) - (b.mirror ? 1 : 0) || String(a.dia).localeCompare(String(b.dia), "ko", { numeric: true }));
    return m;
  }, [now]);
  const driving = now.filter((p) => p.cur?.type === "DRIVE");
  const onDuty = now.filter((p) => p.cur).length;

  const whereText = (p) => {
    if (!p?.cur) return "근무 시간 아님";
    if (p.cur.type === "DRIVE") return `${p.cur.leg.no} 운전 · ${trainSpot(p.cur.leg, t)}`;
    if (p.fuzzy === "or") return `${shortName(p.cur)} 또는 ${shortName(p.alt)} (반반)`;
    if (p.fuzzy) {
      const a = p.fuzzy === "to" ? p.cur : p.alt,
        b = p.fuzzy === "to" ? p.alt : p.cur;
      return `${shortName(a)} → ${shortName(b)} (추정)`;
    }
    return placeLabel(p.cur);
  };

  // 승계: 다음에 탈 열차를 넘겨줄 사람 / 지금(또는 방금) 열차를 받을 사람
  const handover = (p) => {
    if (!p) return {};
    const nextDrive = p.segs.find((s) => s.type === "DRIVE" && s.e > t && s.leg.k !== "F" && !(p.cur?.type === "DRIVE" && p.cur === s));
    let giver = null;
    if (nextDrive) {
      const L = nextDrive.leg;
      const cand = (byTrain.get(L.no) || []).filter((x) => x.p.id !== p.id && x.leg.to === L.from && x.leg.arr <= L.dep + 1 && x.leg.arr >= L.dep - 30);
      cand.sort((a, b) => b.leg.arr - a.leg.arr);
      if (cand[0]) giver = { ...cand[0], at: L.dep, where: L.from, mine: L };
    }
    let taker = null;
    const curDrive = p.cur?.type === "DRIVE" ? p.cur : null;
    if (curDrive && curDrive.leg.k !== "G") {
      const L = curDrive.leg;
      const cand = (byTrain.get(L.no) || []).filter((x) => x.p.id !== p.id && x.leg.from === L.to && x.leg.dep >= L.arr - 1 && x.leg.dep <= L.arr + 30);
      cand.sort((a, b) => a.leg.dep - b.leg.dep);
      if (cand[0]) taker = { ...cand[0], at: L.arr, where: L.to };
    }
    return { giver, taker };
  };

  const toggleTrack = (id) => setTrack((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const chipCls = (p) =>
    "cm-dot " + (p.depot === "안심" ? "an" : "wol") + " c" + (p.fuzzy ? 1 : p.cur?.conf || 1) + (p.fuzzy ? " fz" : "") + (me && p.id === me.id ? " me" : "") + (track.includes(p.id) ? " tr" : "") + (tags[p.id] ? " tg-" + tags[p.id] : "");
  const Chip = ({ p }) => (
    <button type="button" className={chipCls(p)} onClick={() => setOpen(p.id)}>
      {tags[p.id] === "close" && <Heart size={11} className="tgi" fill="currentColor" />}
      {tags[p.id] === "space" && <Feather size={11} className="tgi" />}
      <b>{p.dia}</b>
      <span>{p.name}</span>
      {p.fuzzy && !p.mirror && <em>{p.fuzzy === "to" ? "→" : p.fuzzy === "or" ? "/" : "←"}{shortName(p.alt)}?</em>}
      {p.mirror && <em>{p.fuzzy === "to" ? "←" : p.fuzzy === "or" ? "/" : "→"}{shortName(p.cur)}?</em>}
    </button>
  );
  const Room = ({ title, list, tone }) => (
    <div className={"cm-room" + (list.length ? "" : " empty") + (tone ? " " + tone : "")}>
      <div className="cm-room-h">
        <span>{title}</span>
        <small>
          {list.filter((x) => !x.mirror).length || ""}
          {list.some((x) => x.mirror) ? <i className="cm-plus">+{list.filter((x) => x.mirror).length}?</i> : null}
        </small>
      </div>
      {list.length > 0 && (
        <div className="cm-room-b">
          {list.map((p) => (
            <Chip key={p.id + (p.mirror ? "~" : "")} p={p} />
          ))}
        </div>
      )}
    </div>
  );

  // 이 쪽 역으로 곧 들어오는 열차 (30분 안)
  const incoming = (site) => {
    const st = site === "안심" ? "안심" : "대곡";
    const out = [];
    for (const p of driving) {
      const L = p.cur.leg;
      if (L.to === st || (site === "월배" && L.to === "월배기지") || (site === "안심" && L.to === "안심기지")) {
        if (L.arr - t <= 30) out.push({ p, L });
      }
    }
    return out.sort((a, b) => a.L.arr - b.L.arr);
  };

  const Site = ({ site }) => {
    const g = (type) => groups.get(`${site}|${type}`) || [];
    const st = site === "안심" ? "안심역" : "대곡역";
    const bus = g("BUS");
    const inc = incoming(site);
    const ops = opsTeams(today);
    return (
      <>
        {inc.length > 0 && (
          <div className="cl-card">
            <div className="cl-card-h">
              <TrainFront size={15} /> {st}로 들어오는 열차 <small>30분 안</small>
            </div>
            {inc.map(({ p, L }) => (
              <button key={p.id} type="button" className="cl-inc" onClick={() => setOpen(p.id)}>
                <span className="eta">{Math.max(0, Math.round(L.arr - t))}분</span>
                <span className="no">{L.no}</span>
                <span className="mid">{trainSpot(L, t)}</span>
                <Chip p={p} />
              </button>
            ))}
          </div>
        )}
        <div className="cm-site">
          <div className="cm-grid">
            <div className="cm-col">
              <div className="cm-col-h">{st}</div>
              <Room title="승강장 (승계)" list={g("S_PLAT")} tone="hot" />
              <Room title="대기실" list={g("S_WAIT")} />
              <Room title="셔틀 승강장" list={g("S_BUS")} />
            </div>
            <div className="cm-lane">
              <div className="cm-lane-line" />
              <div className="cm-lane-ic">
                <Bus size={15} />
              </div>
              {bus.map((p) => (
                <button key={p.id} type="button" className={"cm-busdot " + (p.depot === "안심" ? "an" : "wol")} onClick={() => setOpen(p.id)}>
                  {p.name.slice(-2)}
                </button>
              ))}
            </div>
            <div className="cm-col">
              <div className="cm-col-h">{site}기지</div>
              <Room title="대기실" list={g("B_WAIT")} />
              <Room title="출고선 (입환)" list={g("B_YARD")} tone="hot" />
              <Room title="셔틀 승강장" list={g("B_BUS")} />
            </div>
          </div>
          <div className="cm-grid2">
            <Room title={site === "안심" ? "식사" : "식사 (대곡·월배)"} list={g("MEAL")} tone="meal" />
            <Room title="기지 주박" list={g("B_SLEEP")} tone="dim" />
          </div>
          <div className="cm-ops">
            <span>
              운용실 · 주간 <b>{ops.day}반</b> 야간 <b>{ops.night}반</b>
            </span>
            {site === "안심" && <span>지도실 · {guideOpen(today, holidaySet, t) ? "근무 중" : "근무 아님"} (평일 08:20~18:00)</span>}
            <small>명단을 넣으면 이름이 나와요</small>
          </div>
        </div>
      </>
    );
  };

  const trainHits = React.useMemo(() => {
    const s = q.trim().toUpperCase().replace(/\s/g, "");
    if (!/^[FG]?\d{3,4}$/.test(s)) return [];
    const out = [];
    for (const [no, arr] of byTrain) if (no === s || no.endsWith(s)) for (const x of arr) out.push(x);
    // 지금 그 열차를 몰고 있는 사람 먼저, 다음은 곧 탈 사람, 지난 구간은 뒤로
    const rank = (x) => (t >= x.leg.dep && t < x.leg.arr ? 0 : x.leg.dep >= t ? 1 : 2);
    return out.sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? b.leg.dep - a.leg.dep : a.leg.dep - b.leg.dep));
  }, [q, byTrain, Math.floor(t)]);
  const results = React.useMemo(() => {
    const s = q.trim().replace(/\s/g, "");
    if (!s) return [];
    return now
      .filter((p) => p.name.includes(s) || p.dia.replace(/\s/g, "").toLowerCase() === s.toLowerCase() || p.dia.toLowerCase().startsWith(s.toLowerCase()))
      .slice(0, 12);
  }, [q, now]);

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

  // 내 기준점: 출근 · 셔틀 · 승계 · 하차 · 식사 · 출고선 · 퇴근
  const keyPoints = React.useMemo(() => {
    if (!me?.segs?.length) return [];
    const pts = [];
    const segs = me.segs;
    pts.push({ t: segs[0].s, label: "출근 전" });
    for (const s of segs) {
      if (s.type === "DRIVE") {
        const L = s.leg;
        pts.push({ t: s.s, label: L.k === "F" ? `${L.no} 출고` : `${L.from} ${L.no} 승계` });
        pts.push({ t: s.e, label: L.k === "G" ? "입고 끝" : `${L.to} 하차` });
      } else if (s.type === "BUS") pts.push({ t: s.s, label: s.text.includes("기지") ? "셔틀 → 기지" : "셔틀 → 역" });
      else if (s.type === "MEAL") pts.push({ t: s.s, label: "식사" });
      else if (s.type === "B_YARD") pts.push({ t: s.s, label: "출고선" });
    }
    const last = segs[segs.length - 1];
    if (last.e < 1440) pts.push({ t: last.e, label: "퇴근" });
    // 같은 곳 연달아(회차 하차→곧 승계)는 승계만
    const out = [];
    for (const p of pts.sort((a, b) => a.t - b.t)) {
      const prev = out[out.length - 1];
      if (prev && Math.abs(prev.t - p.t) < 0.6) {
        prev.label = p.label;
        continue;
      }
      out.push({ ...p });
    }
    return out.filter((p) => p.t >= 0 && p.t < 1440);
  }, [me?.id, people]);
  const jump = (m) => {
    setLive(false);
    setT(Math.max(0, Math.min(1439, m + 0.5)));
  };
  const stepKey = (dir) => {
    if (!keyPoints.length) return;
    const tt = t;
    const target = dir > 0 ? keyPoints.find((p) => p.t + 0.5 > tt + 0.6) : [...keyPoints].reverse().find((p) => p.t + 0.5 < tt - 0.6);
    if (target) jump(target.t);
  };
  React.useEffect(() => {
    // 지금 기준점이 보이게
    const el = document.querySelector(".cl-kp.on");
    try {
      el?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    } catch {}
  }, [Math.round(t), keyPoints.length]);

  // ── 오늘 나와 함께 ──
  const together = React.useMemo(() => {
    if (!me?.segs?.length) return null;
    const mine = me.segs;
    // 승계 (오늘 전체)
    const hands = [];
    for (const s of mine) {
      if (s.type !== "DRIVE") continue;
      const L = s.leg;
      const g = (byTrain.get(L.no) || []).filter((x) => x.p.id !== me.id && x.leg.to === L.from && x.leg.arr <= L.dep + 1 && x.leg.arr >= L.dep - 30).sort((a, b) => b.leg.arr - a.leg.arr)[0];
      if (g && L.k !== "F") hands.push({ t: L.dep, where: L.from, no: L.no, dir: "in", p: g.p });
      const k = (byTrain.get(L.no) || []).filter((x) => x.p.id !== me.id && x.leg.from === L.to && x.leg.dep >= L.arr - 1 && x.leg.dep <= L.arr + 30).sort((a, b) => a.leg.dep - b.leg.dep)[0];
      if (k && L.k !== "G") hands.push({ t: L.arr, where: L.to, no: L.no, dir: "out", p: k.p });
    }
    hands.sort((a, b) => a.t - b.t);
    // 겹치는 시간 계산
    const meal = new Map(),
      bus = new Map(),
      same = new Map();
    for (const p of people) {
      if (p.id === me.id || !p.segs.length) continue;
      for (const a of mine) {
        if (a.type === "DRIVE") continue;
        for (const b of p.segs) {
          if (b.type === "DRIVE") continue;
          if (placeKey(a) !== placeKey(b)) continue;
          const ov = Math.min(a.e, b.e) - Math.max(a.s, b.s);
          if (ov <= 0) continue;
          if (a.type === "MEAL") {
            const cur = meal.get(p.id) || { m: 0, at: Math.max(a.s, b.s) };
            cur.m += ov;
            meal.set(p.id, cur);
          }
          if (a.type === "BUS" && Math.abs(a.s - b.s) < 0.5) bus.set(p.id, { at: a.s, text: a.text });
          same.set(p.id, (same.get(p.id) || 0) + ov);
        }
      }
    }
    const pick = (m, f) => [...m.entries()].map(([id, v]) => ({ p: byId.get(id), v })).filter((x) => x.p && f(x.v));
    // 때마다(출근 · 중간대기 · 퇴근) 같은 곳에 있는 사람
    const eps = [];
    let curEp = null;
    for (const s of mine) {
      if (s.type === "DRIVE") {
        if (curEp) eps.push(curEp), (curEp = null);
        continue;
      }
      if (!curEp) curEp = { segs: [], s: s.s, e: s.e };
      curEp.segs.push(s);
      curEp.e = s.e;
    }
    if (curEp) eps.push(curEp);
    const episodes = [];
    eps.forEach((ep, i) => {
      const len = ep.e - ep.s;
      const onlyTurn = ep.segs.every((x) => x.type === "TURN" || x.type === "S_PLAT");
      if (onlyTurn || len < 20) return;
      const label = i === 0 ? "출근" : i === eps.length - 1 ? "퇴근" : ep.segs.some((x) => x.type === "MEAL") ? "중간대기" : "대기";
      const places = [];
      for (const x of ep.segs) {
        if (x.type === "TURN" || x.type === "SLEEP") continue;
        const nm = placeLabel(x);
        if (places[places.length - 1] !== nm) places.push(nm);
      }
      const acc = new Map();
      for (const p of people) {
        if (p.id === me.id) continue;
        for (const a of ep.segs) {
          if (a.type === "TURN") continue;
          for (const b of p.segs) {
            if (b.type === "DRIVE" || placeKey(a) !== placeKey(b)) continue;
            const ov = Math.min(a.e, b.e) - Math.max(a.s, b.s);
            if (ov <= 0) continue;
            const r = acc.get(p.id) || { m: 0, parts: new Map() };
            r.m += ov;
            const k = shortName(a);
            r.parts.set(k, (r.parts.get(k) || 0) + ov);
            acc.set(p.id, r);
          }
        }
      }
      const list = [...acc.entries()]
        .map(([id, v]) => ({ p: byId.get(id), v }))
        .filter((x) => x.p && x.v.m >= 5)
        .sort((a, b) => b.v.m - a.v.m);
      episodes.push({ label, s: ep.s, e: ep.e, places, list });
    });
    // 표시한 사람과 오늘 겹치는 때
    const tagged = [];
    for (const [id, kind] of Object.entries(tags)) {
      const p = people.find((x) => x.id === id);
      if (!p) continue;
      const meets = [];
      for (const a of mine) {
        if (a.type === "DRIVE" || a.type === "TURN") continue;
        for (const b of p.segs) {
          if (b.type === "DRIVE" || placeKey(a) !== placeKey(b)) continue;
          const s = Math.max(a.s, b.s),
            e = Math.min(a.e, b.e);
          if (e - s < 2) continue;
          const last = meets[meets.length - 1];
          if (last && last.where === shortName(a) && s - last.e < 3) last.e = e;
          else meets.push({ s, e, where: shortName(a) });
        }
      }
      const h = hands.find((x) => x.p.id === id);
      tagged.push({ id, kind, meets, hand: h });
    }
    return {
      tagged,
      episodes,
      hands,
      meal: pick(meal, (v) => v.m >= 10).sort((a, b) => b.v.m - a.v.m).slice(0, 10),
      bus: pick(bus, () => true).sort((a, b) => a.v.at - b.v.at),
      same: pick(same, (v) => v >= 15).sort((a, b) => b.v - a.v).slice(0, 8),
    };
  }, [me?.id, people, byTrain, byId, tags]);

  // 내 앞뒤 열차 (지금 운전 중이면 그 열차, 아니면 다음 운전 기준)
  const neighbors = React.useMemo(() => {
    if (!me) return null;
    const cur = me.cur?.type === "DRIVE" ? me.cur : me.segs.find((s) => s.type === "DRIVE" && s.s > t && dirOf(s.leg));
    if (!cur || !dirOf(cur.leg)) return null;
    const L = cur.leg,
      d = dirOf(L);
    let ref = L.from;
    if (me.cur?.type === "DRIVE") {
      const tp = trainPos(L, t);
      if (tp) {
        const i = Math.max(0, Math.min(STATIONS.length - 1, tp.dir > 0 ? Math.ceil(tp.pos) : Math.floor(tp.pos)));
        if (passTime(L, STATIONS[i]) != null) ref = STATIONS[i];
      }
    }
    const myT = passTime(L, ref);
    let ahead = null,
      behind = null;
    for (const [no, arr] of byTrain) {
      if (no === L.no) continue;
      for (const x of arr) {
        if (dirOf(x.leg) !== d) continue;
        const pt = passTime(x.leg, ref);
        if (pt == null) continue;
        const gap = pt - myT;
        if (gap < 0 && gap > -40 && (!ahead || gap > ahead.gap)) ahead = { ...x, gap };
        if (gap > 0 && gap < 40 && (!behind || gap < behind.gap)) behind = { ...x, gap };
      }
    }
    return { L, ref, ahead, behind, isNow: me.cur?.type === "DRIVE" };
  }, [me?.id, me?.cur, byTrain, Math.floor(t)]);

  const EpisodeCard = ({ ep }) => {
    const [more, setMore] = React.useState(false);
    const nowIn = t >= ep.s && t < ep.e;
    const shown = more ? ep.list : ep.list.slice(0, 6);
    return (
      <div className={"cl-card cl-ep" + (nowIn ? " now" : "") + (ep.e <= t ? " past" : "")}>
        <div className="cl-card-h">
          <Users size={15} /> {ep.label} <small>{hm(ep.s)} ~ {hm(ep.e)}{nowIn ? " · 지금" : ""}</small>
        </div>
        <div className="cl-ep-pl">{ep.places.join(" → ")}</div>
        {ep.list.length === 0 && <div className="cl-empty">같이 있는 사람이 없어요</div>}
        {shown.map(({ p, v }) => (
          <button key={p.id} type="button" className="cl-inc" onClick={() => setOpen(p.id)}>
            <span className="eta">{Math.round(v.m)}분</span>
            <span className="mid">
              {[...v.parts.entries()]
                .sort((a, b) => b[1] - a[1])
                .map(([k, m]) => `${k} ${Math.round(m)}분`)
                .join(" · ")}
            </span>
            <Chip p={p} />
          </button>
        ))}
        {ep.list.length > 6 && (
          <button type="button" className="cl-more sm" onClick={() => setMore((x) => !x)}>
            {more ? "접기" : `${ep.list.length - 6}명 더 보기`}
          </button>
        )}
      </div>
    );
  };

  // 지금 나와 같은 곳에 있을 사람
  const withMe = React.useMemo(() => {
    if (!me?.cur || me.cur.type === "DRIVE") return [];
    const myKeys = new Set([placeKey(me.cur)]);
    if (me.fuzzy && me.alt) myKeys.add(placeKey(me.alt));
    const out = [];
    for (const p of now) {
      if (p.id === me.id || !p.cur || p.cur.type === "DRIVE") continue;
      const k1 = placeKey(p.cur),
        k2 = p.fuzzy && p.alt ? placeKey(p.alt) : null;
      const main = k1 === placeKey(me.cur);
      if (!myKeys.has(k1) && !(k2 && myKeys.has(k2))) continue;
      const sure = main && !p.fuzzy && !me.fuzzy;
      out.push({ p, sure, stay: Math.max(0, Math.min(p.cur.e, me.cur.e) - t) });
    }
    const tw = (p) => (tags[p.id] === "close" ? 0 : tags[p.id] === "space" ? 2 : 1);
    return out.sort((a, b) => (b.sure ? 1 : 0) - (a.sure ? 1 : 0) || tw(a.p) - tw(b.p) || b.stay - a.stay);
  }, [me, now, t, tags]);

  const meHand = handover(me);
  const selHand = handover(sel);
  const PersonRow = ({ p, label }) => (
    <button type="button" className="cl-prow" onClick={() => setOpen(p.id)}>
      {label && <span className="lb">{label}</span>}
      <span className={"tag " + (p.depot === "안심" ? "an" : "wol")}>{p.depot === "안심" ? "안" : "월"}</span>
      <b>{p.dia}</b>
      <span className="nm">{p.name}</span>
      <span className="wh">{whereText(p)}</span>
    </button>
  );

  return (
    <div className="cl">
      {extraTop}
      {/* 고정 머리: 시각 · 탭 · 검색 */}
      <div className="cl-sticky">
        <div className="cl-tbar">
          <button type="button" className="cl-clock" onClick={() => setLive(true)}>
            {hm(t)}
            <span className={"ui-badge" + (live ? "" : " go")}>{live ? "지금" : "지금으로"}</span>
          </button>
          <input
            type="range"
            min={0}
            max={1439}
            step={1}
            value={Math.round(t)}
            className="cl-range"
            aria-label="시각"
            onChange={(e) => {
              setLive(false);
              setT(Number(e.target.value));
            }}
            data-no-gesture
          />
          <button type="button" className="cl-rbtn" aria-label="추정 기준 바꾸기" onClick={() => setRulesOpen(true)}>
            <SlidersHorizontal size={17} />
          </button>
        </div>
        <div className="cl-tbar2" data-no-gesture>
          {[-10, -1, 1, 10].map((d) => (
            <button key={d} type="button" className="cl-step" onClick={() => (setLive(false), setT((x) => Math.max(0, Math.min(1439, x + d))))}>
              {d > 0 ? `+${d}` : `−${-d}`}
            </button>
          ))}
          {keyPoints.length > 0 && (
            <>
              <span className="cl-sep" />
              <button type="button" className="cl-step" aria-label="이전 기준점" onClick={() => stepKey(-1)}>
                ‹
              </button>
              {keyPoints.map((p, i) => {
                const on = t >= p.t && (i === keyPoints.length - 1 || t < keyPoints[i + 1].t);
                return (
                  <button key={i} type="button" className={"cl-kp" + (on ? " on" : "") + (p.t < t && !on ? " past" : "")} onClick={() => jump(p.t)}>
                    <b>{hm(p.t)}</b>
                    <span>{p.label}</span>
                  </button>
                );
              })}
              <button type="button" className="cl-step" aria-label="다음 기준점" onClick={() => stepKey(1)}>
                ›
              </button>
            </>
          )}
        </div>
        <div className="ui-seg" style={{ "--i": tab === "with" ? 0 : tab === "안심" ? 1 : tab === "월배" ? 2 : 3, "--n": 4 }} data-no-gesture>
          <button type="button" aria-selected={tab === "with"} onClick={() => setTab("with")}>
            함께
          </button>
          <button type="button" aria-selected={tab === "안심"} onClick={() => setTab("안심")}>
            안심
          </button>
          <button type="button" aria-selected={tab === "월배"} onClick={() => setTab("월배")}>
            월배
          </button>
          <button type="button" aria-selected={tab === "line"} onClick={() => setTab("line")}>
            본선 {driving.length}
          </button>
        </div>
      </div>

      {/* 나 */}
      {me && (
        <div className="cl-me">
          <div role="button" tabIndex={0} className="cl-me-main" onClick={() => setOpen(me.id)}>
            <span className="ui-sub">나 · {me.dia}</span>
            <div className="cl-me-now">{whereText(me)}</div>
            {me.cur && me.cur.type !== "DRIVE" && (
              <div className="cl-with">
                <div className="cl-with-h">
                  지금 같이 있을 사람 <small>{withMe.length}명</small>
                </div>
                {withMe.length === 0 ? (
                  <span className="cl-with-none">혼자일 확률이 높아요</span>
                ) : (
                  <div className="cm-room-b" onClick={(e) => e.stopPropagation()}>
                    {withMe.slice(0, 12).map(({ p, sure }) => (
                      <span key={p.id} className={sure ? "" : "maybe"}>
                        <Chip p={p} />
                      </span>
                    ))}
                    {withMe.length > 12 && <span className="cl-with-more">+{withMe.length - 12}</span>}
                  </div>
                )}
              </div>
            )}
            <div className="cl-next">
              {me.next ? (
                <>
                  다음 {hm(me.next.s)} {shortName(me.next)}
                  <b>{until(me.next.s - t)}</b>
                </>
              ) : (
                "오늘 남은 이동 없음"
              )}
            </div>
          </div>
          {meHand.giver && (
            <div className="cl-hand">
              <span className="lb">
                {hm(meHand.giver.at)} {meHand.giver.where} {meHand.giver.mine.no} 넘겨줄 사람
              </span>
              <PersonRow p={byId.get(meHand.giver.p.id)} />
            </div>
          )}
          {meHand.taker && (
            <div className="cl-hand">
              <span className="lb">
                {hm(meHand.taker.at)} {meHand.taker.where}에서 받을 사람
              </span>
              <PersonRow p={byId.get(meHand.taker.p.id)} />
            </div>
          )}
        </div>
      )}

      {/* 검색 */}
      <label className="cl-search">
        <Search size={16} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 · 다이아 · 열차번호 (예: 김, 22D, 1186)" />
        {q && (
          <button type="button" aria-label="지우기" onClick={() => setQ("")}>
            <X size={16} />
          </button>
        )}
      </label>
      {q.trim() && (
        <div className="cl-card">
          {trainHits.length > 0 && (
            <div className="cl-lgrp-h" style={{ marginTop: 2 }}>
              열차 {trainHits[0].leg.no}
            </div>
          )}
          {trainHits.map((x, i) => (
            <button key={i} type="button" className={"cl-inc" + (t >= x.leg.dep && t < x.leg.arr ? " hit" : x.leg.arr <= t ? " past" : "")} onClick={() => setOpen(x.p.id)}>
              <span className="eta">{t >= x.leg.dep && t < x.leg.arr ? "지금" : hm(x.leg.dep)}</span>
              <span className="mid">
                {x.leg.from} → {x.leg.to} {hm(x.leg.arr)}
                {t >= x.leg.dep && t < x.leg.arr ? ` · 지금 ${trainSpot(x.leg, t)}` : ""}
              </span>
              <Chip p={byId.get(x.p.id)} />
            </button>
          ))}
          {results.length === 0 && trainHits.length === 0 && <div className="cl-empty">없어요</div>}
          {results.map((p) => (
            <PersonRow key={p.id} p={p} />
          ))}
        </div>
      )}

      {/* 추적 */}
      {track.length > 0 && (
        <div className="cl-card">
          <div className="cl-card-h">
            <Star size={15} /> 추적 중
          </div>
          {track.map((id) => {
            const p = byId.get(id);
            return p ? <PersonRow key={id} p={p} /> : null;
          })}
        </div>
      )}

      {tab === "with" ? (
        <>
          {!together && <div className="cl-card"><div className="cl-empty">"나"를 정하면 오늘 함께하는 사람이 나와요</div></div>}
          {neighbors && (
            <div className="cl-card">
              <div className="cl-card-h">
                <ArrowUpDown size={15} /> 앞뒤 열차 <small>{neighbors.isNow ? "지금" : "다음"} {neighbors.L.no} · {neighbors.ref} 기준</small>
              </div>
              {neighbors.ahead ? (
                <button type="button" className="cl-inc" onClick={() => setOpen(neighbors.ahead.p.id)}>
                  <span className="eta">앞 {Math.round(-neighbors.ahead.gap)}분</span>
                  <span className="mid">
                    {neighbors.ahead.leg.no}
                    {t >= neighbors.ahead.leg.dep && t < neighbors.ahead.leg.arr ? ` · ${trainSpot(neighbors.ahead.leg, t)}` : ""}
                  </span>
                  <Chip p={byId.get(neighbors.ahead.p.id)} />
                </button>
              ) : (
                <div className="cl-empty">앞차 없음</div>
              )}
              {neighbors.behind ? (
                <button type="button" className="cl-inc" onClick={() => setOpen(neighbors.behind.p.id)}>
                  <span className="eta">뒤 {Math.round(neighbors.behind.gap)}분</span>
                  <span className="mid">
                    {neighbors.behind.leg.no}
                    {t >= neighbors.behind.leg.dep && t < neighbors.behind.leg.arr ? ` · ${trainSpot(neighbors.behind.leg, t)}` : ""}
                  </span>
                  <Chip p={byId.get(neighbors.behind.p.id)} />
                </button>
              ) : (
                <div className="cl-empty">뒤차 없음</div>
              )}
            </div>
          )}
          {together && (
            <>
              {["close", "space"].map((kind) => {
                const list = together.tagged.filter((x) => x.kind === kind);
                const title = kind === "close" ? "가까운 동료" : "적당한 거리";
                const Icon = kind === "close" ? Heart : Feather;
                return (
                  <div key={kind} className={"cl-card cl-tag " + kind}>
                    <div className="cl-card-h">
                      <Icon size={15} fill={kind === "close" ? "currentColor" : "none"} /> {title} <small>{list.length}명</small>
                    </div>
                    {list.length === 0 && (
                      <div className="cl-empty">
                        {kind === "close" ? "자주 보고 싶은 동료를 사람 창에서 표시해 두세요" : "편하게 지내고 싶은 동료를 표시해 두면 오늘 마주칠 때를 미리 알려줘요"}
                      </div>
                    )}
                    {list.map((x) => {
                      const p = byId.get(x.id);
                      if (!p) return null;
                      const up = x.meets.filter((m) => m.e > t);
                      return (
                        <button key={x.id} type="button" className="cl-tagrow" onClick={() => setOpen(x.id)}>
                          <div className="top">
                            <Chip p={p} />
                            <span className="wh">{whereText(p)}</span>
                          </div>
                          <div className="mt">
                            {x.hand && (
                              <span className="m hand">
                                {hm(x.hand.t)} {x.hand.where} 승계 {x.hand.dir === "in" ? "받음" : "넘김"}
                              </span>
                            )}
                            {up.length === 0 && !x.hand && <span className="m none">{kind === "close" ? "오늘은 같은 곳에 있을 때가 없어요" : "오늘은 마주칠 일이 거의 없어요"}</span>}
                            {up.slice(0, 4).map((m, i) => (
                              <span key={i} className={"m" + (t >= m.s && t < m.e ? " now" : "")}>
                                {hm(m.s)}~{hm(m.e)} {m.where}
                              </span>
                            ))}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
              <div className="cl-card">
                <div className="cl-card-h">
                  <ArrowLeftRight size={15} /> 오늘 승계 <small>{together.hands.length}번</small>
                </div>
                {together.hands.length === 0 && <div className="cl-empty">기지 출고·입고만 있어요</div>}
                {together.hands.map((h, i) => (
                  <button key={i} type="button" className={"cl-inc" + (h.t < t ? " past" : "")} onClick={() => setOpen(h.p.id)}>
                    <span className="eta">{hm(h.t)}</span>
                    <span className="mid">
                      {h.where} {h.no} {h.dir === "in" ? "받음 ←" : "넘김 →"}
                    </span>
                    <Chip p={byId.get(h.p.id)} />
                  </button>
                ))}
              </div>
              <div className="cl-card">
                <div className="cl-card-h">
                  <Utensils size={15} /> 같이 밥 먹을 확률 높은 사람
                </div>
                {together.meal.length === 0 && <div className="cl-empty">오늘 식사 시간이 겹치는 사람이 없어요</div>}
                {together.meal.map(({ p, v }) => (
                  <button key={p.id} type="button" className="cl-inc" onClick={() => setOpen(p.id)}>
                    <span className="eta">{hm(v.at)}</span>
                    <span className="mid">겹침 {Math.round(v.m)}분 · {whereText(p)}</span>
                    <Chip p={p} />
                  </button>
                ))}
              </div>
              <div className="cl-card">
                <div className="cl-card-h">
                  <Bus size={15} /> 같은 셔틀 타는 사람
                </div>
                {together.bus.length === 0 && <div className="cl-empty">같은 셔틀 타는 사람이 없어요</div>}
                {together.bus.map(({ p, v }) => (
                  <button key={p.id} type="button" className="cl-inc" onClick={() => setOpen(p.id)}>
                    <span className="eta">{hm(v.at)}</span>
                    <span className="mid">{v.text}</span>
                    <Chip p={p} />
                  </button>
                ))}
              </div>
              {together.episodes.map((ep, i) => (
                <EpisodeCard key={i} ep={ep} />
              ))}
              <div className="cl-card">
                <div className="cl-card-h">
                  <Users size={15} /> 하루 합계 · 같은 곳에 오래 있는 사람
                </div>
                {together.same.length === 0 && <div className="cl-empty">없어요</div>}
                {together.same.map(({ p, v }) => (
                  <button key={p.id} type="button" className="cl-inc" onClick={() => setOpen(p.id)}>
                    <span className="eta">{Math.round(v)}분</span>
                    <span className="mid">{whereText(p)}</span>
                    <Chip p={p} />
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      ) : tab === "line" ? (
        <>
          <div className="cl-card">
            <div className="cl-card-h">
              <TrainFront size={15} /> 본선 운전 중 <small>{driving.length}명</small>
            </div>
            {["안심", "월배"].map((dep) => {
              const list = driving.filter((p) => p.depot === dep).sort((a, b) => String(a.dia).localeCompare(String(b.dia), "ko", { numeric: true }));
              return (
                <div key={dep} className="cl-lgrp">
                  <div className="cl-lgrp-h">
                    {dep} <small>{list.length}</small>
                  </div>
                  <div className="cm-room-b">
                    {list.length ? list.map((p) => <Chip key={p.id} p={p} />) : <span className="cl-empty">없음</span>}
                  </div>
                </div>
              );
            })}
            {(() => {
              const idle = now.filter((p) => p.cur && (p.cur.type === "TURN" || p.cur.type === "SLEEP"));
              return idle.length ? (
                <div className="cl-lgrp">
                  <div className="cl-lgrp-h">
                    회차·주박 <small>{idle.length}</small>
                  </div>
                  <div className="cm-room-b">
                    {idle.map((p) => (
                      <Chip key={p.id} p={p} />
                    ))}
                  </div>
                </div>
              ) : null;
            })()}
            <button type="button" className="cl-more" onClick={() => setLineDetail((x) => !x)}>
              {lineDetail ? "노선도 접기" : "노선도로 어느 역인지 자세히 보기"}
            </button>
          </div>
          {lineDetail && <LineMap now={now} t={t} onOpen={setOpen} myId={me?.id} track={track} />}
        </>
      ) : (
        <Site site={tab} />
      )}

      <div className="cl-foot">
        가까운 동료 · 적당한 거리 표시는 이 폰에만 저장되고 다른 사람에게 보이지 않아요.
        <br />
        근무 중 {onDuty}명 · GPS 없이 교번·시각표·셔틀로 추정한 위치예요. 진한 칩 = 확실(운전·승계) · 옅은 칩 = 추정(식사·대기) · 점선 = 이동 경계라 애매
      </div>

      <BottomSheet
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
        tall
        label="추정 기준"
        head={
          <div className="ui-between">
            <div>
              <div className="ui-sub">위치 추정</div>
              <div style={{ fontSize: "calc(20px * var(--ui-fs, 1))", fontWeight: 800 }}>기준 바꾸기</div>
            </div>
            <button type="button" className="ui-pill" onClick={() => changeRule({ ...RULE_DEFAULT })}>
              기본값으로
            </button>
          </div>
        }
      >
        <div className="cl-rules">
          {RULE_DEF.map(([k, label, mn, mx]) => (
            <label key={k} className="cl-rule">
              <span>
                {label}
                <b className={RULES[k] !== RULE_DEFAULT[k] ? "chg" : ""}>{RULES[k]}분</b>
              </span>
              <input type="range" min={mn} max={mx} value={RULES[k]} onChange={(e) => changeRule({ [k]: Number(e.target.value) })} />
            </label>
          ))}
          <div className="cl-note">바꾸면 바로 다시 계산되고 이 폰에 저장돼요. 경계 근처(승강장 ±1.5분, 출고선 ±5분, 식사 시작 ±5분·끝 ±10분, 셔틀 승강장 ±2분)는 점선 칩으로 "추정" 표시돼요.</div>
          <div style={{ height: 16 }} />
        </div>
      </BottomSheet>

      <BottomSheet
        open={!!sel}
        onClose={() => setOpen(null)}
        tall
        label="동선"
        head={
          sel && (
            <div>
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
              <div className="cl-tagbtns">
                <button type="button" className={"cl-tagbtn close" + (tags[sel.id] === "close" ? " on" : "")} onClick={() => setTag(sel.id, "close")}>
                  <Heart size={14} fill={tags[sel.id] === "close" ? "currentColor" : "none"} /> 가까운 동료
                </button>
                <button type="button" className={"cl-tagbtn space" + (tags[sel.id] === "space" ? " on" : "")} onClick={() => setTag(sel.id, "space")}>
                  <Feather size={14} /> 적당한 거리
                </button>
              </div>
              <div className="cl-sel-now">{whereText(sel)}</div>
              {selHand.giver && (
                <div className="cl-sel-hand">
                  {hm(selHand.giver.at)} {selHand.giver.where} 승계 ← {selHand.giver.p.dia} {selHand.giver.p.name}
                </div>
              )}
              {selHand.taker && (
                <div className="cl-sel-hand">
                  {hm(selHand.taker.at)} {selHand.taker.where} 승계 → {selHand.taker.p.dia} {selHand.taker.p.name}
                </div>
              )}
            </div>
          )
        }
      >
        {sel && (
          <div className="cl-tl">
            {sel.segs.length === 0 && <div className="cl-empty">오늘 근무가 없어요</div>}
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
                      {nowSeg ? ` · ${sel.fuzzy ? "추정 (경계)" : CONF[s.conf]}` : ""}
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
