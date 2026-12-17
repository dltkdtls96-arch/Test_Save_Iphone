// 사용자 화면 설정 — 글자 크기·글꼴 (설정 › 화면에서 바꿈)
import React from "react";

const KEY = "uiPrefs_v1";
export const FONT_SCALES = [
  { v: 0.9, label: "작게" },
  { v: 1, label: "보통" },
  { v: 1.12, label: "크게" },
  { v: 1.25, label: "더 크게" },
];
export const FONTS = [
  { v: "system", label: "기본", family: "" },
  {
    v: "pretendard",
    label: "프리텐다드",
    family: "'Pretendard Variable', Pretendard, system-ui, sans-serif",
    href: "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css",
  },
  {
    v: "nanum",
    label: "나눔고딕",
    family: "'Nanum Gothic', system-ui, sans-serif",
    href: "https://fonts.googleapis.com/css2?family=Nanum+Gothic:wght@400;700;800&display=swap",
  },
];
export const PALETTES = [
  { v: "blue", label: "토스 블루", light: ["#3182f6", "#e37400", "#1688d6", "#8a3ffc"], dark: ["#4b91f7", "#ffc342", "#5bc0ff", "#c69cff"] },
  { v: "indigo", label: "인디고", light: ["#5b5bf0", "#e8590c", "#0b8fb8", "#c2255c"], dark: ["#8b8bff", "#ffb454", "#4cd3f5", "#ff8cc6"] },
  { v: "green", label: "민트 그린", light: ["#00a878", "#e37400", "#2f6feb", "#8a3ffc"], dark: ["#2ed3a0", "#ffc342", "#6ea8ff", "#c69cff"] },
  { v: "coral", label: "코랄", light: ["#f2613f", "#c98800", "#2b6cb0", "#7b4fd6"], dark: ["#ff8a6b", "#ffd15c", "#63b3ff", "#b794f4"] },
  { v: "pink", label: "로즈 핑크", light: ["#e64980", "#e8590c", "#1c7ed6", "#7048e8"], dark: ["#ff7aae", "#ffb454", "#74c0fc", "#b197fc"] },
  { v: "mono", label: "그래파이트", light: ["#4e5968", "#e37400", "#1688d6", "#8a3ffc"], dark: ["#c9d1db", "#ffc342", "#5bc0ff", "#c69cff"] },
];
const DEF = { fs: 1, font: "system", palette: "blue" };

export function getUiPrefs() {
  try {
    return { ...DEF, ...(JSON.parse(localStorage.getItem(KEY) || "{}") || {}) };
  } catch {
    return { ...DEF };
  }
}
export function applyUiPrefs(p = getUiPrefs()) {
  const root = document.documentElement;
  const fs = Number(p.fs) || 1;
  root.style.setProperty("--ui-fs", String(fs));
  // Tailwind rem 기반 글씨(text-xs 등)도 같이 커지도록 기준 크기 조절
  root.style.fontSize = fs === 1 ? "" : `${16 * fs}px`;
  const f = FONTS.find((x) => x.v === p.font) || FONTS[0];
  if (f.href && !document.querySelector(`link[data-ui-font="${f.v}"]`)) {
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = f.href;
    l.dataset.uiFont = f.v;
    document.head.appendChild(l);
  }
  root.style.setProperty("--ui-font", f.family || "");
  root.dataset.uiPalette = p.palette || "blue";
  if (f.family) root.dataset.uiFont = f.v;
  else delete root.dataset.uiFont;
}
export function setUiPrefs(patch) {
  const next = { ...getUiPrefs(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
  applyUiPrefs(next);
  window.dispatchEvent(new CustomEvent("ui-prefs", { detail: next }));
  return next;
}
export function useUiPrefs() {
  const [p, setP] = React.useState(getUiPrefs);
  React.useEffect(() => {
    const on = (e) => setP(e.detail || getUiPrefs());
    window.addEventListener("ui-prefs", on);
    return () => window.removeEventListener("ui-prefs", on);
  }, []);
  return p;
}
