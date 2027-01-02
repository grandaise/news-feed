// 내 대시보드: 뉴스(공개 저장소) + 일정·할 일·투자(비공개 저장소)
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const store = {
  get(k, d = null) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ---------- 설정 ----------
function defaultRepo() {
  const h = location.hostname;
  if (h.endsWith(".github.io")) {
    const owner = h.split(".")[0];
    return `${owner}/${location.pathname.split("/").filter(Boolean)[0] || `${owner}.github.io`}`;
  }
  return "";
}
// 관문(Cloudflare Worker) 주소: 구글 로그인 한 번으로 개인 데이터·Gmail을 여는 곳 (worker/index.js)
//   비워 두면 구글 로그인 버튼이 숨고 예전처럼 GitHub 토큰으로만 연결
const GATE_DEFAULT = "https://mydash-gate.oneulot.workers.dev";
const cfg = {
  get repo() { return store.get("repo") || defaultRepo(); },
  get dataRepo() { return store.get("dataRepo") || (cfg.repo ? `${cfg.repo.split("/")[0]}/my-data` : ""); },
  get token() { return store.get("token") || ""; },
  get gate() { return (store.get("gate") || GATE_DEFAULT).replace(/\/+$/, ""); },
  get session() { return cfg.gate ? store.get("gateSession") || "" : ""; },
  get on() { return !!(cfg.session || cfg.token); }, // 이 기기가 연결됐는지 (구글 로그인 또는 토큰)
};
// 구글 로그인에서 돌아오면 주소 끝(#gate=…)에 세션이 붙어 온다 → 저장하고 주소에서 지움
(() => {
  const h = location.hash;
  const m = h.match(/[#&]gate=([^&]+)/), e = h.match(/[#&]gate_error=([^&]+)/);
  if (!m && !e) return;
  if (m) { store.set("gateSession", decodeURIComponent(m[1])); store.set("gateEmail", null); store.set("gateError", null); store.set("gateJustIn", "1"); }
  if (e) store.set("gateError", decodeURIComponent(e[1]));
  history.replaceState(null, "", location.pathname + location.search + `#${store.get("view", "home")}`);
})();
function gateLogin() {
  if (!cfg.gate) return toast("관문 주소가 아직 설정되지 않았습니다.");
  store.set("view", state.view); // 돌아와서 보던 탭을 다시 열도록
  const ret = location.origin + location.pathname;
  location.href = `${cfg.gate}/auth/login?return=${encodeURIComponent(ret)}`;
}
// 로그아웃 = 이 기기에 남은 연결 정보를 모두 지움 (구글 세션, 예비 GitHub 토큰, 메일 암호, Gmail 토큰)
//   예전에 넣어 둔 GitHub 토큰이 남아 있으면 구글 로그아웃 뒤에도 개인 데이터가 계속 보였음
function gateLogout() {
  for (const k of ["gateSession", "gateEmail", "token", "mailKey"]) store.set(k, null);
  try { sessionStorage.removeItem("gmailToken"); } catch {}
}
async function gateFetch(path, opts = {}) {
  const res = await fetch(`${cfg.gate}${path}`, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${cfg.session}` } });
  if (res.status === 401) {
    store.set("gateSession", null);
    throw Object.assign(new Error("구글 로그인이 만료되었습니다. 다시 로그인해 주세요."), { status: 401 });
  }
  return res;
}

// ---------- 날짜 (한국시간) ----------
const TZ = "Asia/Seoul";
const dayFmt = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ });
const timeFmt = new Intl.DateTimeFormat("ko-KR", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
const kstDay = (d) => dayFmt.format(new Date(d));
const today = () => kstDay(Date.now());
const addDays = (day, n) => { const d = new Date(day + "T12:00:00+09:00"); d.setUTCDate(d.getUTCDate() + n); return kstDay(d); };
const WD = "일월화수목금토";
const weekday = (day) => WD[new Date(day + "T12:00:00+09:00").getUTCDay()];
function dayLabel(day) {
  if (day === today()) return "오늘";
  if (day === addDays(today(), -1)) return "어제";
  if (day === addDays(today(), 1)) return "내일";
  const [, m, d] = day.split("-");
  return `${+m}월 ${+d}일 (${weekday(day)})`;
}
function rel(iso) {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 1) return "방금";
  if (min < 60) return `${min}분 전`;
  if (min < 1440) return `${Math.floor(min / 60)}시간 전`;
  return timeFmt.format(new Date(iso));
}
const won = (n) => (n == null || isNaN(n) ? "-" : Math.round(n).toLocaleString("ko-KR"));
const pct = (n) => (n == null || isNaN(n) ? "-" : `${n > 0 ? "+" : ""}${n.toFixed(1)}%`);
const sign = (n) => (n > 0 ? "up" : n < 0 ? "down" : "");
const fmtNum = (n, max = 4) => (n == null || isNaN(n) ? "-" : Number(n).toLocaleString("ko-KR", { maximumFractionDigits: max }));

// ---------- GitHub API ----------
function b64encode(s) {
  // 큰 문자열에서 스택이 넘치지 않도록 나눠서 변환
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const b64decode = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, "")), (c) => c.charCodeAt(0)));

async function gh(repo, path, opts = {}) {
  if (!repo || !cfg.on) throw new Error("설정에서 이 기기를 먼저 연결하세요.");
  const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(opts.headers || {}) };
  // 구글 로그인 상태면 관문을 거쳐서, 아니면 이 기기의 GitHub 토큰으로 직접
  const viaGate = !!cfg.session;
  const res = viaGate
    ? await gateFetch(`/gh/repos/${repo}${path}`, { ...opts, headers })
    : await fetch(`https://api.github.com/repos/${repo}${path}`, { ...opts, headers: { ...headers, Authorization: `Bearer ${cfg.token}` } });
  if (!res.ok) {
    const msg = (await res.json().catch(() => ({}))).message || res.statusText;
    if (viaGate) {
      if (res.status === 404 && !opts.method) throw Object.assign(new Error(`${repo}: 파일이 없습니다.`), { status: 404 });
      if (res.status === 409 || res.status === 422) throw Object.assign(new Error("다른 곳에서 먼저 저장했습니다. 다시 시도해 주세요."), { status: res.status });
      throw new Error(`관문 오류 ${res.status}: ${msg}`);
    }
    if (res.status === 401) throw new Error("토큰이 잘못되었거나 만료되었습니다. 새 토큰을 연결해 주세요.");
    if (res.status === 403 || (res.status === 404 && opts.method)) {
      const perm = path.startsWith("/actions") ? "Actions" : "Contents";
      throw new Error(`토큰 권한 부족(${repo}): ${perm} 권한을 'Read and write'로 바꿔 주세요. (${res.status})`);
    }
    if (res.status === 404) throw Object.assign(new Error(`${repo} 저장소에 접근할 수 없습니다. 토큰의 Repository access에 추가해 주세요.`), { status: 404 });
    throw new Error(`GitHub ${res.status}: ${msg}`);
  }
  return res.status === 204 ? null : res.json();
}

async function ghFile(repo, path) {
  const r = await gh(repo, `/contents/${path}?ref=main&t=${Date.now()}`);
  return { json: JSON.parse(b64decode(r.content)), sha: r.sha };
}

async function ghPut(repo, path, obj, sha, message) {
  return gh(repo, `/contents/${path}`, {
    method: "PUT",
    body: JSON.stringify({ message, content: b64encode(JSON.stringify(obj, null, 2) + "\n"), sha }),
  });
}

// 공개 파일: 토큰이 있으면 API(캐시 없음), 없으면 Pages 파일
async function loadPublic(path) {
  if (cfg.on && cfg.repo) {
    try { return (await ghFile(cfg.repo, path)).json; } catch (e) { console.warn(e); }
  }
  const res = await fetch(`${path}?t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`${path} 불러오기 실패`);
  return res.json();
}

// ---------- 상태 ----------
const state = {
  view: store.get("view", "home"),
  news: { keywords: {} },
  keywords: [],
  tab: store.get("tab", "__all"),
  range: +store.get("range", "1"),
  q: "",
  lastVisit: +store.get("lastVisit", "0"),
  priv: null,            // { events, todos, holdings }
  privError: null,
  prices: { prices: {}, fx: {} },
  gcal: null,            // 구글 캘린더에서 가져온 일정 (my-data/gcal.json)
  live: {},              // 빗썸 실시간 코인 시세
  selDay: today(),
  calMonth: today().slice(0, 7),
};

let toastTimer;
function toast(msg, ms = 3500) {
  const t = $("#toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}

// ---------- 비공개 데이터 ----------
const EMPTY = () => ({ events: [], todos: [], holdings: [] });

async function loadPrivate() {
  if (!cfg.on || !cfg.dataRepo) { state.priv = null; return; }
  try {
    const [d, p, g, hi, ap, mv, fx] = await Promise.all([
      ghFile(cfg.dataRepo, "data.json"),
      ghFile(cfg.dataRepo, "prices.json").catch(() => null),
      ghFile(cfg.dataRepo, "gcal.json").catch(() => null),
      ghFile(cfg.dataRepo, "history.json").catch(() => null),
      ghFile(cfg.dataRepo, "apt.json").catch(() => null),
      ghFile(cfg.dataRepo, "movers.json").catch(() => null),
      ghFile(cfg.dataRepo, "fx.json").catch(() => null),
    ]);
    state.priv = { ...EMPTY(), ...d.json };
    if (p) state.prices = p.json;
    state.gcal = g ? g.json : null;
    state.history = hi ? hi.json : null;
    state.apt = ap ? ap.json : null;
    state.movers = mv ? mv.json : null;
    state.fx = fx ? fx.json : null;
    state.privError = null;
  } catch (e) {
    state.priv = null;
    state.privError = e.message;
  }
}

// 최신 data.json을 받아 변경 함수를 적용하고 저장 (다른 기기에서 바꾼 내용 보존)
let saving = Promise.resolve();
function mutate(message, fn) {
  saving = saving.then(async () => {
    try {
      const { json, sha } = await ghFile(cfg.dataRepo, "data.json");
      const next = { ...EMPTY(), ...json };
      fn(next);
      await ghPut(cfg.dataRepo, "data.json", next, sha, message);
      state.priv = next;
      renderAll();
    } catch (e) {
      toast(e.message, 6000);
    }
  });
  return saving;
}

async function loadLiveCoins() {
  const coins = [...new Set((state.priv?.holdings || []).filter((h) => h.type === "coin").map((h) => h.symbol.toUpperCase()))];
  if (!coins.length) return;
  // 빗썸 원화마켓 실시간 시세. 한 번에 실패하면(상장 안 된 코인 포함 등) 하나씩 다시 시도
  const get = async (list) => {
    const res = await fetch(`https://api.bithumb.com/v1/ticker?markets=${list.map((c) => `KRW-${c}`).join(",")}`);
    if (!res.ok) throw new Error(res.status);
    for (const t of await res.json()) state.live[t.market.slice(4)] = { price: t.trade_price, changePct: t.signed_change_rate * 100 };
  };
  try { await get(coins); }
  catch { await Promise.all(coins.map((c) => get([c]).catch(() => {}))); }
}

// ---------- 투자 계산 ----------
const TYPE = {
  kr: { label: "국내", group: "주식·ETF", color: "var(--c-stock)", cur: "원", unit: "주" },
  us: { label: "해외", group: "주식·ETF", color: "var(--c-stock)", cur: "$", unit: "주" },
  gold: { label: "금", group: "금", color: "var(--c-gold)", cur: "원", unit: "g" },
  coin: { label: "코인", group: "코인", color: "var(--c-coin)", cur: "원", unit: "개" },
  etc: { label: "기타", group: "기타·현금", color: "var(--c-etc)", cur: "원", unit: "" },
};
const priceKey = (h) => `${h.type}:${h.type === "coin" ? h.symbol.toUpperCase() : h.symbol}`;

// ---------- 매수 기록 (trades) ----------
// h.trades = [{ id, date: "YYYY-MM-DD" | ""(기존 보유), side: "buy"|"sell", qty, price, account }]
// 계좌별 이동평균: 매수는 평단가를 다시 계산, 매도는 수량만 줄임(증권사와 같은 방식)
// before: 이 날짜 '전'까지의 기록만 (배당락일에 갖고 있던 수량 = 배당락일 전날까지 산 수량)
const tradeSort = (a, b) => (a.date || "").localeCompare(b.date || "");
function tradesToLots(trades, before = null) {
  const acc = new Map();
  for (const t of [...(trades || [])].sort(tradeSort)) {
    if (before && t.date && t.date >= before) continue;
    const k = (t.account || "").trim() || "일반";
    const a = acc.get(k) || { account: k, qty: 0, cost: 0, noPrice: false };
    const q = +t.qty || 0;
    if (t.side === "sell") {
      const avg = a.qty ? a.cost / a.qty : 0;
      a.qty = Math.max(0, a.qty - q); a.cost = avg * a.qty;
    } else {
      a.qty += q; a.cost += q * (+t.price || 0);
      if (!(+t.price)) a.noPrice = true;
    }
    acc.set(k, a);
  }
  return [...acc.values()].filter((a) => a.qty > 1e-9)
    .map((a) => ({ account: a.account, qty: +a.qty.toFixed(6), avg: a.noPrice ? null : +(a.cost / a.qty).toFixed(4) }));
}
// 그날(배당락일) 아침에 갖고 있던 수량. 매수 기록이 없으면 지금 수량
// 매수 기록이 없고 '처음 산 날'(h.since)이 있으면, 그날 이후의 배당락일부터 보유한 것으로 봄
function qtyAt(h, day) {
  if (!h.trades?.length) return h.since && day <= h.since ? 0 : +h.qty || 0;
  return tradesToLots(h.trades, day).reduce((s, l) => s + l.qty, 0);
}

// ---------- 배당 일정(지급 월별) ----------
// 지급 월 = 종목 창의 '배당 지급 월'. 배당락일은 규칙으로 추정하고, 종목 창에서 직접 고칠 수 있음(h.divs[YYYY-MM].ex)
//   국내·기타: 지급 전달 마지막 영업일이 기준일 → 그 전 영업일이 배당락일 (월말 분배 ETF 규칙)
//   '매월 15일' 분배(h.recordRule="mid"): 그 달 15일(휴일이면 직전 영업일) 기준일 → 전 영업일 배당락, 같은 달 지급
//   해외: Yahoo 배당락 기록(없으면 1년 전 기록 + 364일)에서 그 달 지급분을 찾고, 없으면 국내 규칙
// 금액 = 배당락일 보유 수량 × (연간 주당 배당금 ÷ 지급 횟수) × 환율.  입금액을 넣었으면(h.divs[..].actual) 그 금액
function defaultExDate(h, y, m) {
  const ym = `${y}-${pad2(m)}`;
  if (h.type === "us") {
    const hist = state.prices.divs?.[(h.symbol || "").toUpperCase()] || [];
    const cands = [...hist.map((x) => x.d), ...hist.map((x) => addDays(x.d, 364))];
    const hit = cands.find((d) => addDays(d, 7).slice(0, 7) === ym) || cands.find((d) => d.slice(0, 7) === ym);
    if (hit) return hit;
  }
  // 월중 분배(매월 15일 기준일, 휴일이면 직전 영업일): 같은 달에 지급
  if (h.recordRule === "mid") {
    let rec = `${y}-${pad2(m)}-15`;
    while (!isBizDay(rec)) rec = addDays(rec, -1);
    return addBiz(rec, -1);
  }
  const pm = m === 1 ? 12 : m - 1, py = m === 1 ? y - 1 : y;
  return addBiz(lastBiz(py, pm), -1);
}
function divEvents(h, fx, y) {
  const months = (h.divMonths || []).filter((m) => m >= 1 && m <= 12);
  if (!months.length || !(+h.dps > 0)) {
    // 배당금을 안 넣었어도 입금액 기록이 있으면 그것만 보여 줌
    return Object.entries(h.divs || {}).filter(([ym, v]) => ym.startsWith(`${y}-`) && v?.actual != null)
      .map(([ym, v]) => ({ ym, m: +ym.slice(5), ex: v.ex || null, qty: null, est: null, actual: +v.actual }));
  }
  const per = +h.dps / months.length;
  return months.map((m) => {
    const ym = `${y}-${pad2(m)}`, rec = h.divs?.[ym] || {};
    const ex = rec.ex || defaultExDate(h, y, m);
    const qty = rec.qty != null && rec.qty !== "" ? +rec.qty : qtyAt(h, ex); // 배당락일 수량을 기록해 두었으면 그 값
    const est = fx ? qty * per * fx : 0;
    return { ym, m, ex, qty, est, actual: rec.actual != null && rec.actual !== "" ? +rec.actual : null, exEdited: !!rec.ex, qtyRec: rec.qty != null };
  });
}

function calc(h) {
  const fx = h.type === "us" ? state.prices.fx?.USD || null : 1;
  const p = state.prices.prices?.[priceKey(h)];
  const live = h.type === "coin" ? state.live[h.symbol.toUpperCase()] : null;
  const price = h.manualPrice || live?.price || p?.price || null;
  const changePct = h.manualPrice ? null : live?.changePct ?? p?.changePct ?? null;
  const qty = +h.qty || 0, avg = +h.avg || 0;
  // 평단가를 입력하지 않은 종목은 매입금액·손익을 계산하지 않는다
  // 해외 종목을 원화 평단으로 넣었으면 환율을 곱하지 않는다 (환차손익이 손익에 포함됨)
  const avgKrw = h.type === "us" && h.avgCur === "KRW";
  const cost = fx && avg ? qty * avg * (avgKrw ? 1 : fx) : null;
  const value = price != null && fx ? qty * price * fx : null;
  const pnl = value != null && cost != null ? value - cost : null;
  const annualDiv = h.dps && fx ? qty * h.dps * fx : 0;
  return {
    h, fx, price, changePct, cost, value, pnl,
    rate: pnl != null && cost ? (pnl / cost) * 100 : null,
    annualDiv,
    name: h.name || p?.name || h.symbol || "이름 없음",
  };
}

// 그 해 월별 배당 (입금액을 넣은 달은 실제 금액)
function monthlyDivs(rows, y) {
  const monthly = Array(12).fill(0), monthlyActual = Array(12).fill(false);
  const detail = Array.from({ length: 12 }, () => []); // 달마다 종목별 금액 (확정/예상)
  for (const r of rows) {
    for (const ev of divEvents(r.h, r.fx, y)) {
      const amt = ev.actual ?? ev.est ?? 0;
      monthly[ev.m - 1] += amt;
      if (ev.actual != null) monthlyActual[ev.m - 1] = true;
      if (amt > 0 || ev.actual != null) detail[ev.m - 1].push({ name: r.name || r.h.name || r.h.symbol, type: r.h.type, ex: ev.ex, qty: ev.qty, amt, actual: ev.actual != null });
    }
  }
  return { monthly, monthlyActual, detail };
}
// 배당 내역을 볼 수 있는 해: 2026년(기록 시작)부터 올해까지 + 매수·배당 기록이 있는 해
function divYears(holdings) {
  const cur = +today().slice(0, 4), ys = new Set([cur]);
  for (let y = 2026; y <= cur; y++) ys.add(y);
  for (const h of holdings || []) {
    for (const t of h.trades || []) if (t.date) ys.add(+t.date.slice(0, 4));
    for (const k of Object.keys(h.divs || {})) ys.add(+k.slice(0, 4));
  }
  return [...ys].filter((y) => y >= 2000 && y <= cur + 1).sort((a, b) => a - b);
}
const yearChips = (years, sel, attr) => years.length > 1
  ? `<div class="year-chips" role="group" aria-label="연도">${years.map((y) => `<button type="button" class="sm${y === sel ? " on" : ""}" ${attr}="${y}" aria-pressed="${y === sel}">${y}년</button>`).join("")}</div>` : "";

function portfolio() {
  const rows = (state.priv?.holdings || []).map(calc);
  const valued = rows.filter((r) => r.value != null);
  const value = valued.reduce((s, r) => s + r.value, 0);
  // 손익·수익률은 평단가가 있는 종목만으로 계산
  const priced = valued.filter((r) => r.cost != null);
  const cost = priced.reduce((s, r) => s + r.cost, 0);
  const pricedValue = priced.reduce((s, r) => s + r.value, 0);
  const groups = {};
  for (const r of valued) {
    const g = TYPE[r.h.type].group;
    groups[g] = groups[g] || { value: 0, color: TYPE[r.h.type].color };
    groups[g].value += r.value;
  }
  // 올해 월별 배당: 입금액을 넣은 달은 실제 금액, 나머지는 배당락일 보유 수량으로 계산한 예상
  const { monthly, monthlyActual, detail: monthlyDetail } = monthlyDivs(rows, +today().slice(0, 4));
  return {
    rows, cost, value, pnl: pricedValue - cost, rate: cost ? ((pricedValue - cost) / cost) * 100 : 0,
    annualDiv: rows.reduce((s, r) => s + r.annualDiv, 0),
    groups, monthly, monthlyActual, monthlyDetail, missing: rows.length - valued.length,
    noAvg: rows.filter((r) => !(+r.h.avg)).length,
  };
}

// ---------- 공통 렌더 조각 ----------
const metric = (lb, v, cls = "", sub = "") =>
  `<div class="metric"><div class="lb">${lb}</div><div class="v ${cls}">${v}</div>${sub ? `<div class="sub">${sub}</div>` : ""}</div>`;
const clamp01 = (x) => Math.max(0, Math.min(1, x || 0));
// 캡슐 진행 바
const gauge = (ratio, color = "var(--accent)") =>
  `<div class="gauge"><i style="width:${(clamp01(ratio) * 100).toFixed(1)}%;background:${color}"></i></div>`;
// Apple Watch 스타일 링
function ring(ratio, { size = 76, stroke = 9, color = "var(--green)", center = "" } = {}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return `<div class="ring" style="width:${size}px;height:${size}px">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
      <circle class="track" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>
      <circle class="val" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}"
        stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - clamp01(ratio))}"/>
    </svg><div class="center" style="font-size:${Math.round(size / 4.6)}px">${center}</div></div>`;
}
// 자산 그룹 미니 바
const miniBar = (pf) => {
  const e = Object.values(pf.groups);
  return e.length ? `<div class="bar" style="height:6px;margin:0;gap:2px">${e.map((g) => `<div style="width:${(g.value / pf.value) * 100}%;background:${g.color};min-width:3px"></div>`).join("")}</div>` : "";
};
// 손익 게이지: 수익률 ±30%를 가득 찬 바로 표시. 평단가가 없으면 안내 문구
const pnlGauge = (pf) => pf.cost
  ? gauge(Math.abs(pf.rate) / 30, pf.pnl >= 0 ? "var(--up)" : "var(--down)")
  : gauge(0) + `<div class="muted sm" style="margin-top:6px">평단가를 넣으면 계산됩니다</div>`;
// 올해 지난 달까지 받은(예상) 배당 비율
const ytdDiv = (pf) => {
  const m = +today().slice(5, 7);
  const past = pf.monthly.slice(0, m - 1).reduce((a, b) => a + b, 0);
  return { past, ratio: pf.annualDiv ? past / pf.annualDiv : 0 };
};

function allocHtml(pf) {
  const entries = Object.entries(pf.groups).sort((a, b) => b[1].value - a[1].value);
  if (!entries.length) return `<div class="empty">종목을 추가하면 자산 배분이 표시됩니다.</div>`;
  return `<div class="bar">${entries.map(([, g]) => `<div style="width:${(g.value / pf.value) * 100}%;background:${g.color}"></div>`).join("")}</div>
    <div class="legend">${entries.map(([name, g]) =>
      `<div><span><span class="sw" style="background:${g.color}"></span>${esc(name)}</span><span>${won(g.value)}원 · ${((g.value / pf.value) * 100).toFixed(1)}%</span></div>`).join("")}</div>`;
}

// 막대 위 금액: 칸이 좁아 만 원 단위로 짧게 (1만 미만은 소수 한 자리)
const shortWon = (v) => (!v ? "" : v >= 1e4 ? `${Math.round(v / 1e4).toLocaleString("ko-KR")}만` : `${(v / 1e4).toFixed(1)}만`);
let divSelM = null; // 투자 탭에서 고른 달
function divChartHtml(pf, year = +today().slice(0, 4), { detail: withDetail = false } = {}) {
  const cur = +today().slice(0, 4);
  const md = year === cur ? { monthly: pf.monthly, monthlyActual: pf.monthlyActual, detail: pf.monthlyDetail } : monthlyDivs(pf.rows, year);
  const { monthly, monthlyActual } = md;
  const max = Math.max(...monthly);
  if (!max) return `<div class="empty">${year === cur ? "종목에 배당금과 지급 월을 넣으면 월별 예상이 표시됩니다." : `${year}년 배당 내역이 없습니다.`}</div>`;
  // 지난해는 12달 모두 지난 달, 올해는 이번 달 기준
  const nowM = year < cur ? 13 : year > cur ? 0 : +today().slice(5, 7);
  const got = monthly.slice(0, Math.max(0, nowM - 1)).reduce((a, b) => a + b, 0);
  const left = monthly.slice(Math.max(0, nowM - 1)).reduce((a, b) => a + b, 0);
  const sum = year < cur
    ? `${year}년 받은 배당 ${won(got)}원 (세전, 배당락일 보유 수량·입금액 기준)`
    : year > cur ? `${year}년 예상 ${won(left)}원 (세전, 지금 수량 기준)`
    : `올해 받은 배당 ${won(got)}원 · 남은 예상 ${won(left)}원 · 연간 ${won(pf.annualDiv)}원 (세전, 지금 수량 기준)`;
  // 고른 달(없으면 올해는 이번 달, 지난해는 마지막으로 배당이 있던 달)
  let sel = withDetail ? divSelM : null;
  if (withDetail && !(sel >= 1 && sel <= 12)) sel = year === cur ? nowM : (monthly.map((v, i) => (v ? i + 1 : 0)).filter(Boolean).pop() || 12);
  const amtRow = `<div class="divamt" aria-hidden="true">${monthly.map((v, i) => `<span class="${monthlyActual[i] ? "act" : ""}${i + 1 === sel ? " sel" : ""}">${shortWon(v)}</span>`).join("")}</div>`;
  const bars = `<div class="divchart${withDetail ? " pick" : ""}">${monthly.map((v, i) =>
      `<div class="${i + 1 === nowM ? "now" : i + 1 < nowM ? "past" : ""}${monthlyActual[i] ? " act" : ""}${i + 1 === sel ? " sel" : ""}" style="height:${Math.max(6, (v / max) * 120)}px"
        ${withDetail ? `role="button" tabindex="0" data-div-m="${i + 1}" aria-pressed="${i + 1 === sel}"` : ""} aria-label="${year}년 ${i + 1}월 ${won(v)}원${monthlyActual[i] ? " 확정 포함" : " 예상"}" title="${year}년 ${i + 1}월 ${won(v)}원${monthlyActual[i] ? " (입금액 포함)" : " (예상)"}"></div>`).join("")}</div>`;
  let det = "";
  if (withDetail) {
    const list = [...(md.detail[sel - 1] || [])].sort((a, b) => b.amt - a.amt);
    const conf = list.filter((x) => x.actual).reduce((a, x) => a + x.amt, 0);
    const est = list.filter((x) => !x.actual).reduce((a, x) => a + x.amt, 0);
    const head = !list.length ? "배당 없음"
      : !est ? `확정 ${won(conf)}원` : !conf ? `예상 ${won(est)}원` : `확정 ${won(conf)}원 + 예상 ${won(est)}원`;
    det = `<div class="divdet" aria-live="polite">
      <div class="divdet-h"><b>${year}년 ${sel}월</b><span>${head}</span></div>
      ${list.map((x) => `<div class="divdet-r">
        <span class="nm">${esc(x.name)}<small>${x.ex ? `배당락 ${+x.ex.slice(5, 7)}/${+x.ex.slice(8)}` : ""}${x.qty != null ? ` · 보유 ${fmtNum(x.qty)}${TYPE[x.type]?.unit || ""}` : ""}</small></span>
        <span class="tag ${x.actual ? "ok" : ""}">${x.actual ? "확정" : "예상"}</span>
        <b>${won(x.amt)}원</b></div>`).join("")}
    </div>`;
  }
  return `${amtRow}${bars}
    <div class="divlbl">${monthly.map((_, i) => `<span class="${i + 1 === nowM ? "now" : ""}${i + 1 === sel ? " sel" : ""}">${i + 1}</span>`).join("")}</div>
    ${year > cur ? "" : `<div class="divlegend"><span><i class="past"></i>지난달까지 (배당락일 수량·입금액)</span>${year === cur ? "<span><i></i>앞으로 (예상)</span>" : ""}</div>`}
    <p class="muted sm" style="margin:8px 0 0">${sum}</p>${det}`;
}

// 내 일정 + 구글 캘린더 일정 (여러 날 일정은 기간 내 매일 표시)
// 배당 일정 (예상): 국내 ETF는 '매월(분기) 마지막 영업일 기준일 → 전 영업일 배당락 → 다음 달 둘째 영업일 지급' 규칙,
// 해외 종목은 Yahoo 배당락 기록을 1년(52주) 뒤로 옮겨 다음 배당락을 추정한다
const pad2 = (n) => String(n).padStart(2, "0");
const isBizDay = (d) => { const w = new Date(d + "T12:00:00+09:00").getUTCDay(); return w > 0 && w < 6 && !d.endsWith("-12-31") && !d.endsWith("-01-01"); };
function addBiz(day, n) { let d = day, k = Math.abs(n); const st = n < 0 ? -1 : 1; while (k > 0) { d = addDays(d, st); if (isBizDay(d)) k--; } return d; }
function lastBiz(y, m) { let d = `${y}-${pad2(m)}-${pad2(new Date(Date.UTC(y, m, 0)).getUTCDate())}`; while (!isBizDay(d)) d = addDays(d, -1); return d; }
let divCache = null;
function divMap() {
  if (divCache) return divCache;
  const map = {};
  const add = (date, e) => { (map[date] = map[date] || []).push({ date, time: "", cat: "배당", src: "div", ...e }); };
  const from = addDays(today(), -45), to = addDays(today(), 100);
  const w = (n) => `≈ ${Math.round(n).toLocaleString("ko-KR")}원`;
  for (const h of state.priv?.holdings || []) {
    if (!(+h.dps > 0) || !h.qty) continue;
    const r = calc(h);
    if (h.type === "kr" && h.divMonths?.length) {
      const per = r.annualDiv / h.divMonths.length;
      // ETF는 월말 기준일 → 다음 달 초 지급, 개별 주식은 지급까지 1~2개월 걸려 배당락만 표시
      const etf = /^(TIGER|KODEX|SOL|ACE|RISE|KBSTAR|HANARO|PLUS|KIWOOM|ARIRANG|TIMEFOLIO|WON|1Q|BNK|마이티|파워)(?=\s|$)/i.test(r.name);
      const t = new Date(today() + "T12:00:00+09:00");
      for (let k = -2; k <= 4; k++) {
        const dt = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + k, 1));
        const y = dt.getUTCFullYear(), m = dt.getUTCMonth() + 1;
        if (!h.divMonths.includes(m)) continue;
        if (h.recordRule === "mid") {
          // 매월 15일 기준 분배: 지급 월 = 기준일이 있는 달
          const ex = h.divs?.[`${y}-${pad2(m)}`]?.ex || defaultExDate(h, y, m), pay = addBiz(addBiz(ex, 1), 2);
          if (ex >= from && ex <= to) add(ex, { title: `${r.name} 배당락`, location: `예상 · 15일 기준 분배 · 전날까지 보유 · ${w(per)}` });
          if (pay >= from && pay <= to) add(pay, { title: `${r.name} 분배금 지급`, location: `예상 · ${w(per)}` });
          continue;
        }
        const rec = lastBiz(y, m), ex = addBiz(rec, -1);
        const pay = addBiz(addDays(`${m === 12 ? y + 1 : y}-${pad2(m === 12 ? 1 : m + 1)}-01`, -1), 2);
        if (ex >= from && ex <= to) add(ex, { title: `${r.name} 배당락`, location: `예상 · 기준일 ${+rec.slice(5, 7)}/${+rec.slice(8)} 전 영업일까지 보유${etf ? "" : " · 지급은 보통 1~2개월 뒤"} · ${w(per)}` });
        if (etf && pay >= from && pay <= to) add(pay, { title: `${r.name} 분배금 지급`, location: `예상 · ${w(per)}` });
      }
    } else if (h.type === "us") {
      const hist = state.prices.divs?.[h.symbol.toUpperCase()] || [];
      if (!hist.length) continue;
      const amt = (hist.at(-1).amt || 0) * (+h.qty || 0) * (r.fx || 0);
      const lastActual = hist.at(-1).d;
      for (const x of hist) {
        if (x.d >= from && x.d <= to) add(x.d, { title: `${r.name} 배당락`, location: `확정 · 지급은 보통 며칠~1주 뒤 · ${w((x.amt || 0) * (+h.qty || 0) * (r.fx || 0))}` });
        const proj = addDays(x.d, 364);
        if (proj > lastActual && proj >= from && proj <= to) add(proj, { title: `${r.name} 배당락`, location: `예상 · 지급은 보통 며칠~1주 뒤 · ${w(amt)}` });
      }
    }
  }
  return (divCache = map);
}

function eventsOn(day) {
  const mine = (state.priv?.events || []).filter((e) => e.date === day);
  const google = (state.gcal?.events || [])
    .filter((e) => e.date === day || (e.endDate && e.date <= day && day <= e.endDate))
    .map((e) => ({ ...e, cat: "구글", src: "google" }));
  return [...mine, ...google, ...(divMap()[day] || [])].sort((a, b) => (a.time || "00").localeCompare(b.time || "00"));
}

// 구글 캘린더 "일정 만들기" 화면 주소 (내용이 미리 채워짐)
function gcalAddUrl(e) {
  const d = e.date.replace(/-/g, "");
  let dates;
  if (e.time) {
    const [h, m] = e.time.split(":").map(Number);
    const end = `${String((h + 1) % 24).padStart(2, "0")}${String(m).padStart(2, "0")}00`;
    dates = `${d}T${e.time.replace(":", "")}00/${h === 23 ? addDays(e.date, 1).replace(/-/g, "") : d}T${end}`;
  } else {
    dates = `${d}/${addDays(e.date, 1).replace(/-/g, "")}`;
  }
  const p = new URLSearchParams({ action: "TEMPLATE", text: e.title, dates, ctz: TZ, details: `분류: ${e.cat}` });
  return `https://calendar.google.com/calendar/render?${p}`;
}

function eventHtml(e, { del = true } = {}) {
  const google = e.src === "google";
  if (e.src === "div") del = false;
  // 시작 시각만 표시 (종료 시각은 표시하지 않음, 여러 날 일정은 끝나는 날짜만 제목 아래)
  const range = google && e.endDate ? `~${+e.endDate.slice(5, 7)}/${+e.endDate.slice(8)}` : "";
  return `<div class="ev"><span class="tm${e.time ? " has-t" : ""}">${esc(e.time || "종일")}</span>
    <span class="tt">${esc(e.title)}<span class="cat cat-${esc(e.cat)}">${esc(e.cat)}</span>
      ${range || e.location ? `<span class="muted sm" style="display:block">${esc([range, e.location].filter(Boolean).join(" · "))}</span>` : ""}</span>
    ${!google && del ? `<a class="gadd" href="${esc(gcalAddUrl(e))}" target="_blank" rel="noopener" title="구글 캘린더에 추가">G+</a>` : ""}
    ${!google && del ? `<button class="x" data-del-event="${esc(e.id)}" title="삭제" aria-label="삭제">×</button>` : ""}</div>`;
}

let editTodo = null; // 수정 중인 할 일 id (일정 탭 목록에서만)
function todoHtml(t, editable = false) {
  if (editable && editTodo === t.id) {
    return `<li class="editing"><form class="todo-edit" data-todo-edit="${esc(t.id)}">
      <div class="te-head">✎ 할 일 수정</div>
      <input name="title" value="${esc(t.title)}" placeholder="할 일" required>
      <textarea name="note" rows="3" placeholder="내용 (선택)">${esc(t.note || "")}</textarea>
      <div class="row"><input name="due" type="date" value="${esc(t.due || "")}" title="마감일 (선택)">
        <span style="flex:1"></span><button type="button" data-cancel-todo>취소</button><button class="primary" type="submit">저장</button></div>
    </form></li>`;
  }
  const late = t.due && !t.done && t.due < today();
  return `<li class="${t.done ? "done" : ""}">
    <input type="checkbox" data-toggle-todo="${esc(t.id)}" ${t.done ? "checked" : ""} aria-label="완료">
    <span class="tt${t.note ? " has-note" : ""}"${t.note ? ` data-todo-note title="눌러서 내용 펼치기"` : ""}>${esc(t.title)}${t.note ? `<span class="tnote">${esc(t.note)}</span>` : ""}</span>
    ${t.due ? `<span class="due ${late ? "late" : ""}">${dayLabel(t.due)}</span>` : ""}
    ${editable ? `<button class="x ed" data-edit-todo="${esc(t.id)}" title="수정" aria-label="수정">✎</button>` : ""}
    <button class="x" data-del-todo="${esc(t.id)}" title="삭제" aria-label="삭제">×</button></li>`;
}

function todoRatio() {
  const t = state.priv?.todos || [];
  return t.length ? t.filter((x) => x.done).length / t.length : 0;
}

function sortedTodos() {
  return [...(state.priv?.todos || [])].sort((a, b) =>
    (a.done - b.done) || (a.due || "9999").localeCompare(b.due || "9999") || (a.created || "").localeCompare(b.created || ""));
}

function newsItems(tab, range = state.range, q = state.q) {
  const minDay = addDays(today(), -(range - 1));
  const kws = tab === "__all" ? state.keywords : [tab];
  const seen = new Set();
  const out = [];
  for (const kw of kws) {
    for (const it of state.news.keywords?.[kw] || []) {
      if (kstDay(it.publishedAt) < minDay || seen.has(it.link)) continue;
      seen.add(it.link);
      out.push({ ...it, kw });
    }
  }
  const s = q.trim().toLowerCase();
  return out.filter((it) => !s || `${it.title} ${it.source}`.toLowerCase().includes(s))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

function newsLi(it, showKw) {
  const isNew = state.lastVisit && Date.parse(it.publishedAt) > state.lastVisit;
  return `<li><a href="${esc(it.link)}" target="_blank" rel="noopener">
    <div class="t">${isNew ? '<span class="badge">NEW</span>' : ""}${esc(it.title)}</div>
    <div class="meta">${showKw ? `<span class="kw">#${esc(it.kw)}</span>` : ""}<span>${esc(it.source || "")}</span><span>${rel(it.publishedAt)}</span></div>
  </a></li>`;
}

// 모바일 투자 목록 (종목 · 오늘 · 수익률 · 평가금액 · 비중), 긴 종목명은 … 처리
const manwon = (n) => (n == null || isNaN(n) ? "-" : Math.abs(n) >= 1e8
  ? `${(n / 1e8).toFixed(2).replace(/\.?0+$/, "")}억` : Math.abs(n) >= 1e4 ? `${Math.round(n / 1e4).toLocaleString("ko-KR")}만` : won(n));
// 좁은 화면(휴대폰)의 투자 목록: 종목 + 숫자 4칸
//   정렬 기준이 있으면 그 값을 첫 칸에 두고, 나머지는 기본 순서(오늘·수익률·평가금액·비중)에서 채움
//   칸 너비가 좁아 긴 금액은 줄여 표시: 100만 원 이상 가격은 '만·억' 단위, 1,000달러 이상은 소수점 없이
const compactPrice = (r, v) => {
  if (v == null || isNaN(v)) return "-";
  if (r.h.type === "us" && r.h.avgCur !== "KRW") return Math.abs(v) >= 1000 ? `$${fmtNum(Math.round(v))}` : `$${fmtNum(v, 2)}`;
  return Math.abs(v) >= 1e6 ? manwon(v) : won(v);
};
const HL_COLS = {
  today: { label: "오늘", w: 50, cell: (r) => `<span class="${sign(r.changePct)}">${pct(r.changePct)}</span>`, total: () => "<span></span>" },
  rate: { label: "수익률", w: 56, cell: (r) => `<span class="${sign(r.rate)}">${pct(r.rate)}</span>`, total: (pf) => `<span class="${sign(pf.rate)}">${pct(pf.rate)}</span>` },
  valueAmt: { label: "평가금액", w: 62, cell: (r) => `<span>${manwon(r.value)}</span>`, total: (pf) => `<span>${manwon(pf.value)}</span>` },
  value: { label: "비중", w: 50, cell: (r, sh) => `<span class="hl-w">${sh(r.value).toFixed(1)}%${gauge(sh(r.value) / 100, TYPE[r.h.type].color)}</span>`, total: () => "<span>100%</span>" },
  pnl: { label: "손익", w: 62, cell: (r) => `<span class="${sign(r.pnl)}">${r.pnl != null ? (r.pnl > 0 ? "+" : "") + manwon(r.pnl) : "-"}</span>`, total: (pf) => `<span class="${sign(pf.pnl)}">${pf.pnl > 0 ? "+" : ""}${manwon(pf.pnl)}</span>` },
  cost: { label: "매입금액", w: 62, cell: (r) => `<span>${manwon(r.cost)}</span>`, total: (pf) => `<span>${manwon(pf.cost)}</span>` },
  avg: { label: "평단가", w: 66, cell: (r) => `<span>${+r.h.avg ? compactPrice(r, +r.h.avg) : '<span class="up sm">미입력</span>'}</span>`, total: () => "<span></span>" },
  price: { label: "현재가", w: 66, cell: (r) => `<span>${r.price != null ? compactPrice({ h: { ...r.h, avgCur: null } }, r.price) : '<span class="muted">대기</span>'}</span>`, total: () => "<span></span>" },
  div: { label: "연 배당", w: 58, cell: (r) => `<span>${r.annualDiv ? manwon(r.annualDiv) : "-"}</span>`, total: (pf) => `<span>${manwon(pf.annualDiv)}</span>` },
};
const HL_DEFAULT = ["today", "rate", "valueAmt", "value"];
function holdingsCompact(rows, pf, { total = false, sortKey = null } = {}) {
  const share = (v) => (pf.value ? ((v || 0) / pf.value) * 100 : 0);
  const first = HL_COLS[sortKey] ? sortKey : null;
  const cols = (first ? [first, ...HL_DEFAULT.filter((k) => k !== first)] : HL_DEFAULT).slice(0, 4);
  const tpl = `style="grid-template-columns:minmax(0,1fr) ${cols.map((k) => HL_COLS[k].w + "px").join(" ")}"`;
  return `<div class="hl only-narrow">
    <div class="hl-row hl-head" ${tpl}><span>종목</span>${cols.map((k) => `<span${k === first ? ' class="on"' : ""}>${HL_COLS[k].label}</span>`).join("")}</div>
    ${rows.map((r) => `<div class="hl-row h" ${tpl} data-edit-holding="${esc(r.h.id)}">
      <span class="hl-name"><b title="${esc(r.name)}">${esc(r.name)}</b><small>${TYPE[r.h.type].label}${r.h.lots?.length > 1 ? ` · ${r.h.lots.length}개 계좌` : ""}</small></span>
      ${cols.map((k) => HL_COLS[k].cell(r, share)).join("")}
    </div>`).join("")}
    ${total ? `<div class="hl-row hl-total" ${tpl}><span class="hl-name"><b>합계</b></span>${cols.map((k) => HL_COLS[k].total(pf)).join("")}</div>` : ""}
  </div>`;
}

// ---------- 홈 ----------
function renderHome() {
  const connected = !!state.priv;
  const pf = connected ? portfolio() : null;
  const tEvents = connected ? eventsOn(today()) : [];
  const openTodos = connected ? sortedTodos().filter((t) => !t.done) : [];
  const newsToday = newsItems("__all", 1, "");

  $("#homeMetrics").innerHTML = connected
    ? metric("총 평가금액", `${won(pf.value)}<small>원</small>`, "", miniBar(pf)) +
      metric("총 수익 (수익률)", `${pf.pnl > 0 ? "+" : ""}${won(pf.pnl)} <small>${pct(pf.rate)}</small>`, sign(pf.pnl), pnlGauge(pf)) +
      metric("연 배당 예상", `${won(pf.annualDiv)}<small>원</small>`, "",
        gauge(ytdDiv(pf).ratio, "var(--green)") + `<div class="muted sm" style="margin-top:6px">올해 ${Math.round(ytdDiv(pf).ratio * 100)}% 수령 예상</div>`) +
      metric("오늘 일정", `${tEvents.length}건 <small class="muted">· 할 일 ${openTodos.length}</small>`, "",
        gauge(todoRatio(), "var(--indigo)"))
    : metric("오늘 뉴스", `${newsToday.length}건`) + metric("키워드", `${state.keywords.length}개`);

  $("#homeToday").hidden = $("#homeAlloc").hidden = $("#homeHoldings").hidden = !connected;
  if (connected) {
    const allTodos = state.priv.todos || [];
    const doneCnt = allTodos.filter((t) => t.done).length;
    const ytd = ytdDiv(pf);
    $("#homeToday").innerHTML = `<div class="card-head"><h3>오늘 · ${+today().slice(5, 7)}월 ${+today().slice(8)}일 (${weekday(today())})</h3><a class="more" data-go="plan">일정 →</a></div>
      <div class="rings">
        <div class="ring-item">${ring(todoRatio(), { size: 68, color: "var(--indigo)", center: `${Math.round(todoRatio() * 100)}%` })}
          <div class="ring-legend"><b>${doneCnt}/${allTodos.length}</b><span>할 일 완료</span></div></div>
        <div class="ring-item">${ring(ytd.ratio, { size: 68, color: "var(--green)", center: `${Math.round(ytd.ratio * 100)}%` })}
          <div class="ring-legend"><b>${won(ytd.past)}원</b><span>올해 배당 (예상)</span></div></div>
      </div>
      ${tEvents.map((e) => eventHtml(e, { del: false })).join("") || '<div class="empty" style="padding:10px 0">오늘 일정이 없습니다.</div>'}
      ${openTodos.length ? `<ul class="todos" style="border-top:1px solid var(--line);margin-top:6px;padding-top:4px">${openTodos.slice(0, 5).map(todoHtml).join("")}</ul>` : ""}`;
    $("#homeAlloc").innerHTML = `<div class="card-head"><h3>자산 배분</h3><span class="muted sm">평가금액 기준</span></div>${allocHtml(pf)}
      <h3 style="margin-top:14px">월별 배당 예상</h3>${divChartHtml(pf)}`;
    $("#homeHoldings").innerHTML = `<div class="card-head"><h3>투자 목록</h3><a class="more" data-go="invest">전체 →</a></div>
      ${pf.rows.length ? `${holdingsCompact([...pf.rows].sort((a, b) => (b.value || 0) - (a.value || 0)).slice(0, 6), pf)}<div class="table-wrap only-wide"><table class="tbl" style="min-width:420px">
        <tr><th>종목</th><th>비중</th><th>평가금액</th><th>수익률</th><th>오늘</th></tr>
        ${[...pf.rows].sort((a, b) => (b.value || 0) - (a.value || 0)).slice(0, 6).map((r) => `<tr class="h" data-edit-holding="${esc(r.h.id)}">
          <td><span class="nm">${esc(r.name)}</span><span class="ty">${TYPE[r.h.type].label}</span></td>
          <td class="w">${gauge((r.value || 0) / pf.value, TYPE[r.h.type].color)}${pf.value ? (((r.value || 0) / pf.value) * 100).toFixed(1) : "0"}%</td>
          <td>${won(r.value)}</td><td class="${sign(r.rate)}">${pct(r.rate)}</td><td class="${sign(r.changePct)}">${pct(r.changePct)}</td></tr>`).join("")}
      </table></div>` : `<div class="empty">아직 종목이 없습니다. <a class="more" data-go="invest">종목 추가 →</a></div>`}`;
  }

  renderHomeMail();
  renderHomeApt();
  renderHomeMovers();
  renderGuide();
  $("#homeNews").innerHTML = `<div class="card-head"><h3>오늘의 뉴스</h3><a class="more" data-go="news">전체 →</a></div>
    ${newsToday.length ? `<ul class="list">${newsToday.slice(0, 6).map((it) => newsLi(it, true)).join("")}</ul>` : '<div class="empty">오늘 올라온 기사가 없습니다.</div>'}`;
}

// ---------- 금일 자산 변동 가이드 (my-data/movers.json: 보유 종목 중 ±1% 이상 종목의 뉴스·리포트) ----------
const moversMore = { home: false, inv: false };
const pct2 = (n) => (n == null || isNaN(n) ? "-" : `${n > 0 ? "+" : ""}${(+n).toFixed(2)}%`);
// where: "home"(홈, 세로 목록) / "inv"(투자 탭, 칸으로 나눈 요약형)
function moversHtml(where) {
  const compact = where === "inv";
  const m = state.movers;
  const at = m?.priceAt || m?.updatedAt;
  const head = `<div class="card-head"><h3>금일 자산 변동 가이드</h3><span class="muted sm">${at ? `${dayLabel(kstDay(at))} ${timeFmt.format(new Date(at))} 시세 · ` : ""}±${m?.threshold ?? 1}% 이상</span></div>`;
  const note = `<p class="gd-note">보유 종목의 등락과 관련 기사·증권사 리포트를 규칙에 따라 자동으로 정리한 참고 자료입니다. 등락 원인을 단정하지 않으며 투자 권유가 아닙니다.</p>`;
  if (!m) return head + `<div class="empty" style="padding:16px 0">시세를 모을 때 함께 만들어집니다.</div>` + note;
  const mk = Object.entries(m.market || {});
  const mkt = mk.length ? `<div class="mv-mkt">${mk.map(([k, v]) => `<span>${esc(k)} <b class="${sign(v)}">${pct2(v)}</b></span>`).join("")}</div>` : "";
  const items = m.items || [];
  if (!items.length) return head + mkt + `<div class="empty" style="padding:16px 0">보유 종목 중 ±${m.threshold ?? 1}% 이상 움직인 종목이 없습니다.</div>` + note;
  const TYPE = { kr: "국내", us: "해외", coin: "코인", gold: "금" };
  const limit = compact ? (innerWidth >= 760 ? 4 : 2) : 3; // 투자 탭: PC 4종목(2칸×2줄), 모바일 2종목
  const shown = moversMore[where] ? items : items.slice(0, limit);
  const link = (url, inner) => `<a href="${esc(url)}" target="_blank" rel="noopener">${inner}</a>`;
  const body = shown.map((it) => `
    <div class="mv-item">
      <div class="mv-top"><b>${esc(it.name)}</b><span class="mv-type">${TYPE[it.type] || ""}</span><span class="mv-chg ${sign(it.changePct)}">${pct2(it.changePct)}</span></div>
      <p class="mv-sum">${esc(it.summary || "")}</p>
      ${it.reports?.length ? `<div class="gd-news">${it.reports.slice(0, compact ? 1 : 2).map((r) => link(r.url, `<span class="mv-tag">리포트</span>${esc(r.title)}<span class="muted"> · ${esc(r.broker)} ${esc((r.date || "").slice(5).replace("-", "/"))}</span>`)).join("")}</div>` : ""}
      ${it.news?.length ? `<div class="gd-news">${it.news.slice(0, compact ? 2 : 3).map((n) => link(n.url, `${esc(n.title)}<span class="muted"> · ${esc(n.office)}</span>`)).join("")}</div>` : ""}
    </div>`).join("");
  return head + mkt + (compact ? `<div class="mv-grid">${body}</div>` : body) +
    (items.length > limit ? `<button class="sm mv-more" data-mv-more="${where}">${moversMore[where] ? "접기" : `${items.length - limit}종목 더 보기`}</button>` : "") + note;
}
function renderHomeMovers() {
  const el = $("#homeMovers");
  if (!el) return;
  el.hidden = !state.priv;
  if (!el.hidden) el.innerHTML = moversHtml("home");
}
function renderInvMovers() {
  const el = $("#invMovers");
  if (el) el.innerHTML = moversHtml("inv");
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-mv-more]");
  if (!b) return;
  const w = b.dataset.mvMore;
  moversMore[w] = !moversMore[w];
  w === "inv" ? renderInvMovers() : renderHomeMovers();
});

// ---------- 금일 투자 가이드 (규칙 기반 계산, data/guide.json) ----------
function renderGuide() {
  const el = $("#homeGuide");
  if (!el) return;
  const g = state.guide;
  const head = `<div class="card-head"><h3>금일 투자 가이드</h3>${g?.basis ? `<span class="muted sm">${+g.basis.slice(4, 6)}/${+g.basis.slice(6)} 종가 기준 · 거래대금 상위</span>` : ""}</div>`;
  if (!g?.items?.length) { el.innerHTML = head + `<div class="empty">아직 가이드가 없습니다. 평일 05:30에 만들어집니다.</div>`; return; }
  let sel = store.get("guideSel", "");
  const it = g.items.find((x) => x.code === sel) || g.items[0];
  const L = it.levels;
  const w = (n) => n == null ? "-" : Math.round(n).toLocaleString("ko-KR");
  const tvStr = it.tv / 100 >= 10000 ? `${(it.tv / 1e6).toFixed(1)}조` : `${w(it.tv / 100)}억`;
  const sus = { 높음: "up", 보통: "mid", 낮음: "low" }[it.sustain] || "mid";
  const ul = (a) => `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  el.innerHTML = head + `
    <div class="tabs hs gd-tabs">${g.items.map((x) => `<button class="tab${x.code === it.code ? " active" : ""}" data-guide="${esc(x.code)}">${esc(x.name)}<span class="cnt ${sign(x.chg)}">${pct(x.chg)}</span></button>`).join("")}</div>
    <div class="gd-top">
      <div><div class="gd-name">${esc(it.name)} <span class="muted sm">${esc(it.code)} · ${it.market === "KOSPI" ? "코스피" : "코스닥"}</span></div>
        <div class="gd-price">${w(it.price)}<small>원</small> <span class="${sign(it.chg)}">${pct(it.chg)}</span></div>
        <div class="muted sm">거래대금 ${tvStr}원 · 거래량 20일 평균의 ${it.volRatio.toFixed(1)}배</div></div>
      <span class="gd-sus ${sus}">지속 가능성 ${esc(it.sustain)}</span>
    </div>
    <div class="gd-levels">
      <div><span>돌파 기준</span><b>${w(L.high)}</b></div>
      <div><span>피벗</span><b>${w(L.pivot)}</b></div>
      <div><span>1차 지지</span><b class="down">${w(L.s1)}</b></div>
      <div><span>1차 저항</span><b class="up">${w(L.r1)}</b></div>
    </div>
    <ol class="gd-sec">
      <li><h4>핵심 모멘텀</h4>${ul(it.sections.momentum)}
        ${it.news?.length ? `<div class="gd-news">${it.news.map((n) => `<a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}<span class="muted"> · ${esc(n.office)}</span></a>`).join("")}</div>` : ""}</li>
      <li><h4>진입 후보 구간과 조건</h4>${ul(it.sections.entry)}</li>
      <li><h4>손절 기준 및 무효화 조건</h4>${ul(it.sections.stop)}</li>
      <li><h4>분할 익절 기준 및 리스크</h4>${ul(it.sections.take)}<div class="gd-risk"><b>주의할 리스크</b>${ul(it.sections.risk)}</div></li>
    </ol>
    <p class="gd-note">전일 시세를 정해진 공식(전일 고가·저가, 피벗, 이동평균, ATR, 거래량)으로 자동 계산한 참고 자료이며 투자 권유가 아닙니다. 실제 매매 판단과 책임은 본인에게 있습니다.</p>`;
}
$("#homeGuide")?.addEventListener("click", (e) => {
  const b = e.target.closest("[data-guide]");
  if (!b) return;
  store.set("guideSel", b.dataset.guide);
  renderGuide();
  const bar = $("#homeGuide .gd-tabs");
  keepInView(bar, bar?.querySelector(".active"));
  hsUpdate();
});

// ---------- 뉴스 ----------
function renderNews() {
  if (state.tab !== "__all" && !state.keywords.includes(state.tab)) state.tab = "__all";
  const tabs = [["__all", "전체"], ...state.keywords.map((k) => [k, k])];
  $("#tabs").innerHTML = tabs.map(([id, label]) =>
    `<button class="tab${id === state.tab ? " active" : ""}" data-tab="${esc(id)}">${esc(label)}<span class="cnt">${newsItems(id).length}</span></button>`
  ).join("") + `<button class="tab add" id="addTab">＋ 키워드</button>`;
  $$("[data-range]").forEach((b) => b.classList.toggle("on", +b.dataset.range === state.range));

  const items = newsItems(state.tab);
  if (!items.length) {
    const pending = state.tab !== "__all" && !state.news.keywords?.[state.tab];
    $("#list").innerHTML = `<div class="empty">${
      !state.keywords.length ? "＋ 키워드 버튼을 눌러 키워드를 추가하세요."
      : pending ? "아직 수집되지 않은 키워드입니다.<br>잠시 후 자동으로 표시됩니다."
      : state.range === 1 ? "오늘 올라온 기사가 없습니다.<br>3일·7일 필터를 눌러보세요." : "기사가 없습니다."}</div>`;
    return;
  }
  const groups = new Map();
  for (const it of items) {
    const d = kstDay(it.publishedAt);
    if (!groups.has(d)) groups.set(d, []);
    groups.get(d).push(it);
  }
  $("#list").innerHTML = [...groups].map(([day, list]) =>
    `<div class="day">${dayLabel(day)} · ${list.length}건</div><ul class="list">${list.map((it) => newsLi(it, state.tab === "__all")).join("")}</ul>`).join("");
}

// ---------- 일정 ----------
function renderPlan() {
  const [y, m] = state.calMonth.split("-").map(Number);
  $("#calTitle").textContent = `${y}년 ${m}월`;
  const first = `${state.calMonth}-01`;
  const start = addDays(first, -new Date(first + "T12:00:00+09:00").getUTCDay());
  const catColor = { 업무: "var(--cat-work)", 개인: "var(--cat-life)", 재테크: "var(--cat-money)", 구글: "var(--cat-google)" };
  let html = [...WD].map((w) => `<div class="wd">${w}</div>`).join("");
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i);
    const dow = i % 7;
    const cls = ["d", d.slice(0, 7) !== state.calMonth && "other", d === today() && "today", d === state.selDay && "sel", dow === 0 && "sun", dow === 6 && "sat"].filter(Boolean).join(" ");
    const dots = eventsOn(d).slice(0, 3).map((e) => `<i style="background:${catColor[e.cat] || "var(--accent)"}"></i>`).join("");
    html += `<button class="${cls}" data-day="${d}">${+d.slice(8)}<span class="dots">${dots}</span></button>`;
    if (i >= 34 && addDays(start, i + 1).slice(0, 7) !== state.calMonth && dow === 6) break;
  }
  $("#cal").innerHTML = html;
  const g = state.gcal;
  $("#gcalStatus").innerHTML = g?.updatedAt
    ? `<span class="sw" style="background:var(--cat-google)"></span>구글 캘린더 ${dayLabel(kstDay(g.updatedAt))} ${timeFmt.format(new Date(g.updatedAt))} 동기화 · ${g.events.length}건${g.errors ? ` · <span class="up">${esc(g.errors.join(", "))}</span>` : ""}<button type="button" class="gcal-sync${gcalSyncing && Date.now() - gcalSyncing < 300000 ? " spin" : ""}" id="gcalSync" title="지금 동기화" aria-label="구글 캘린더 지금 동기화"><svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`
    : `구글 캘린더 미연동 · <a href="https://github.com/${esc(cfg.repo)}#구글-캘린더-연동" target="_blank" rel="noopener">연동 방법</a>`;

  $("#dayTitle").textContent = `${dayLabel(state.selDay) === "오늘" ? "오늘 · " : ""}${+state.selDay.slice(5, 7)}월 ${+state.selDay.slice(8)}일 (${weekday(state.selDay)})`;
  const evs = eventsOn(state.selDay);
  $("#dayEvents").innerHTML = evs.map((e) => eventHtml(e)).join("") || '<div class="empty" style="padding:10px 0">일정이 없습니다.</div>';
  if (!$("#evDate").matches(":focus")) $("#evDate").value = state.selDay;

  $("#todos").innerHTML = sortedTodos().map((t) => todoHtml(t, true)).join("") || '<li class="muted" style="justify-content:center">할 일이 없습니다.</li>';

  const up = [];
  for (let i = 0; i < 14; i++) {
    const d = addDays(today(), i);
    const list = eventsOn(d);
    if (list.length) up.push(`<div class="upday">${dayLabel(d)}${i > 1 ? "" : ` · ${+d.slice(5, 7)}/${+d.slice(8)}`}</div>${list.map((e) => eventHtml(e, { del: false })).join("")}`);
  }
  $("#upcoming").innerHTML = up.join("") || '<div class="empty">2주 안에 예정된 일정이 없습니다.</div>';
}

// ---------- 투자 ----------
function historyChart() {
  const days = state.history?.days || [];
  const range = store.get("histRange", "3m");
  const cut = { "1m": addDays(today(), -31), "3m": addDays(today(), -92), "1y": addDays(today(), -366), all: "0000" }[range] || "0000";
  const pts = days.filter((x) => x.d >= cut);
  const btns = [["1m", "1개월"], ["3m", "3개월"], ["1y", "1년"], ["all", "전체"]].map(([k, l]) =>
    `<button class="seg${range === k ? " on" : ""}" data-hist-range="${k}">${l}</button>`).join("");
  const head = `<div class="card-head"><h3>자산 추이</h3><div class="segs">${btns}</div></div>`;
  if (pts.length < 2) {
    const last = days.at(-1);
    return head + `<div class="empty" style="padding:28px 0">${last ? `오늘부터 기록을 시작했습니다 (${won(last.value)}원).<br>매일 한 점씩 쌓여 내일부터 그래프가 그려집니다.` : "아직 기록이 없습니다. 시세가 수집되면 매일 기록됩니다."}</div>`;
  }
  const W = 640, H = 200, P = { l: 8, r: 8, t: 14, b: 22 };
  // 세로축은 평가금액만으로 잡는다 (매입금액까지 넣으면 차이가 커서 평가금액 변동이 평평하게 보임)
  // 너무 작은 흔들림이 과장되지 않도록 최소 범위는 평가금액의 1%
  const vals = pts.map((x) => x.value);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const minSpan = hi * 0.01;
  if (hi - lo < minSpan) { const mid = (hi + lo) / 2; lo = mid - minSpan / 2; hi = mid + minSpan / 2; }
  const padv = (hi - lo) * 0.12; lo -= padv; hi += padv;
  const costIn = pts.some((x) => x.cost && x.cost >= lo && x.cost <= hi);
  const X = (i) => P.l + (i / (pts.length - 1)) * (W - P.l - P.r);
  const Y = (v) => P.t + (1 - (v - lo) / (hi - lo)) * (H - P.t - P.b);
  const line = (k) => pts.map((x, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(x[k] || x.value).toFixed(1)}`).join("");
  const first = pts[0], last = pts.at(-1);
  const diff = last.value - first.value, dr = first.value ? (diff / first.value) * 100 : 0;
  const lbl = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
  return head + `
    <div class="hist-sum"><b>${won(last.value)}<small>원</small></b>
      <span class="${sign(diff)}">${diff > 0 ? "+" : ""}${won(diff)}원 (${pct(dr)})</span><span class="muted sm"> · ${lbl(first.d)} 대비</span></div>
    <div class="hist-wrap" data-hist='${esc(JSON.stringify(pts.map((x) => [x.d, x.value, x.cost])))}'>
      <svg viewBox="0 0 ${W} ${H}" class="hist" preserveAspectRatio="none" role="img" aria-label="자산 추이 그래프">
        <path d="${line("value")}L${X(pts.length - 1)},${H - P.b}L${X(0)},${H - P.b}Z" class="hist-area"/>
        ${[0.25, 0.5, 0.75].map((f) => `<line class="hist-grid" x1="${P.l}" x2="${W - P.r}" y1="${(P.t + f * (H - P.t - P.b)).toFixed(1)}" y2="${(P.t + f * (H - P.t - P.b)).toFixed(1)}"/>`).join("")}
        ${costIn ? `<clipPath id="histClip"><rect x="0" y="${P.t}" width="${W}" height="${H - P.t - P.b}"/></clipPath><path d="${line("cost")}" class="hist-cost" clip-path="url(#histClip)"/>` : ""}
        <path d="${line("value")}" class="hist-line"/>
        <line class="hist-cursor" x1="0" x2="0" y1="${P.t}" y2="${H - P.b}" style="display:none"/>
      </svg>
      <div class="hist-y"><span>${manwon(hi - padv)}</span><span>${manwon(lo + padv)}</span></div>
      <div class="hist-axis"><span>${lbl(first.d)}</span><span>${lbl(last.d)}</span></div>
      <div class="hist-tip" hidden></div>
    </div>
    <div class="hist-legend"><span><i class="lg-v"></i>평가금액</span>${costIn ? `<span><i class="lg-c"></i>매입금액</span>` : last.cost ? `<span class="muted">매입금액 ${manwon(last.cost)}원 (그래프 범위 밖)</span>` : ""}</div>`;
}
// ---------- 환율 변동 (my-data/fx.json): 자산 추이와 같은 기간, 시작일 대비 등락률(%)로 두 통화를 한 그래프에 ----------
const FX_CUR = [["USD", "달러", "1달러"], ["JPY", "엔", "100엔"]];
function fxChart() {
  const fx = state.fx;
  const head = `<div class="card-head"><h3>환율 변동</h3><span class="muted sm">원화 기준 · 자산 추이와 같은 기간</span></div>`;
  if (!fx?.USD?.length) return head + `<div class="empty" style="padding:28px 0">환율 기록이 아직 없습니다. 다음 시세 수집 때 만들어집니다.</div>`;
  const range = store.get("histRange", "3m");
  const cut = { "1m": addDays(today(), -31), "3m": addDays(today(), -92), "1y": addDays(today(), -366), all: "0000" }[range] || "0000";
  // 두 통화의 날짜를 합쳐 한 줄로 (한쪽만 있는 날은 직전 값으로 채움)
  const maps = Object.fromEntries(FX_CUR.map(([k]) => [k, new Map(fx[k] || [])]));
  const dates = [...new Set(FX_CUR.flatMap(([k]) => (fx[k] || []).map((r) => r[0])))].filter((d) => d >= cut).sort();
  const lastSeen = {};
  for (const [k] of FX_CUR) lastSeen[k] = (fx[k] || []).filter((r) => r[0] < (dates[0] || "")).at(-1)?.[1] ?? null;
  const pts = dates.map((d) => {
    const row = { d };
    for (const [k] of FX_CUR) { if (maps[k].has(d)) lastSeen[k] = maps[k].get(d); row[k] = lastSeen[k]; }
    return row;
  }).filter((r) => FX_CUR.every(([k]) => r[k] != null));
  if (pts.length < 2) return head + `<div class="empty" style="padding:28px 0">기록이 이틀 이상 쌓이면 그래프가 그려집니다.</div>`;
  const base = Object.fromEntries(FX_CUR.map(([k]) => [k, pts[0][k]]));
  const chg = (k, v) => (v / base[k] - 1) * 100;
  const all = pts.flatMap((r) => FX_CUR.map(([k]) => chg(k, r[k])));
  let lo = Math.min(0, ...all), hi = Math.max(0, ...all);
  if (hi - lo < 1) { const mid = (hi + lo) / 2; lo = mid - 0.5; hi = mid + 0.5; } // 아주 작은 흔들림이 과장되지 않게 최소 1%p
  const padv = (hi - lo) * 0.12; lo -= padv; hi += padv;
  const W = 640, H = 200, P = { l: 8, r: 8, t: 14, b: 22 };
  const X = (i) => P.l + (i / (pts.length - 1)) * (W - P.l - P.r);
  const Y = (v) => P.t + (1 - (v - lo) / (hi - lo)) * (H - P.t - P.b);
  const line = (k) => pts.map((r, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(chg(k, r[k])).toFixed(1)}`).join("");
  const lbl = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
  const nf = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const last = pts.at(-1);
  const sum = FX_CUR.map(([k, , unit]) => {
    const c = chg(k, last[k]);
    return `<div class="fx-sum-i"><span class="muted sm"><i class="lg-${k.toLowerCase()}"></i>${k} · ${unit}</span>
      <b>${nf.format(last[k])}<small>원</small></b><span class="${sign(c)}">${c > 0 ? "+" : ""}${c.toFixed(2)}%</span></div>`;
  }).join("");
  const y0 = Y(0).toFixed(1);
  return head + `
    <div class="fx-sum">${sum}</div>
    <div class="hist-wrap fx-wrap" data-fx='${esc(JSON.stringify(pts.map((r) => [r.d, r.USD, r.JPY])))}' data-fx-base='${esc(JSON.stringify([base.USD, base.JPY]))}'>
      <svg viewBox="0 0 ${W} ${H}" class="hist" preserveAspectRatio="none" role="img" aria-label="환율 변동 그래프">
        ${[0.25, 0.5, 0.75].map((f) => `<line class="hist-grid" x1="${P.l}" x2="${W - P.r}" y1="${(P.t + f * (H - P.t - P.b)).toFixed(1)}" y2="${(P.t + f * (H - P.t - P.b)).toFixed(1)}"/>`).join("")}
        <line class="fx-zero" x1="${P.l}" x2="${W - P.r}" y1="${y0}" y2="${y0}"/>
        <path d="${line("JPY")}" class="fx-line fx-jpy"/>
        <path d="${line("USD")}" class="fx-line fx-usd"/>
        <line class="hist-cursor" x1="0" x2="0" y1="${P.t}" y2="${H - P.b}" style="display:none"/>
      </svg>
      <div class="hist-y"><span>${(hi - padv) > 0 ? "+" : ""}${(hi - padv).toFixed(1)}%</span><span>${(lo + padv).toFixed(1)}%</span></div>
      <div class="hist-axis"><span>${lbl(pts[0].d)}</span><span>${lbl(last.d)}</span></div>
      <div class="hist-tip" hidden></div>
    </div>
    <div class="hist-legend"><span><i class="lg-usd"></i>달러(USD)</span><span><i class="lg-jpy"></i>엔(JPY, 100엔)</span><span class="muted">${lbl(pts[0].d)} 대비 등락률</span></div>`;
}
function renderFx() { const el = $("#invFx"); if (el) el.innerHTML = fxChart(); }
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-hist-range]");
  if (!b) return;
  store.set("histRange", b.dataset.histRange);
  $("#invHistory").innerHTML = historyChart();
  renderFx();
});
document.addEventListener("pointermove", (e) => {
  const wrap = e.target.closest?.(".hist-wrap");
  if (!wrap) return;
  if (wrap.dataset.fx) { // 환율 그래프
    const pts = JSON.parse(wrap.dataset.fx), [bu, bj] = JSON.parse(wrap.dataset.fxBase);
    const r = wrap.querySelector("svg").getBoundingClientRect();
    const i = Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1))));
    const [d, u, j] = pts[i];
    const x = 8 + (i / (pts.length - 1)) * (640 - 16);
    const cur = wrap.querySelector(".hist-cursor");
    cur.setAttribute("x1", x); cur.setAttribute("x2", x); cur.style.display = "";
    const f = (v, b) => `${v.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}<span class="muted"> (${v >= b ? "+" : ""}${((v / b - 1) * 100).toFixed(2)}%)</span>`;
    const tip = wrap.querySelector(".hist-tip");
    tip.hidden = false;
    tip.innerHTML = `<b>${+d.slice(5, 7)}/${+d.slice(8)}</b> $ ${f(u, bu)} · ¥100 ${f(j, bj)}`;
    tip.style.left = `${Math.min(Math.max((x / 640) * 100, 22), 78)}%`;
    return;
  }
  const pts = JSON.parse(wrap.dataset.hist);
  const r = wrap.querySelector("svg").getBoundingClientRect();
  const i = Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1))));
  const [d, v, c] = pts[i];
  const x = (8 + (i / (pts.length - 1)) * (640 - 16));
  const cur = wrap.querySelector(".hist-cursor");
  cur.setAttribute("x1", x); cur.setAttribute("x2", x); cur.style.display = "";
  const tip = wrap.querySelector(".hist-tip");
  tip.hidden = false;
  tip.innerHTML = `<b>${+d.slice(5, 7)}/${+d.slice(8)}</b> ${won(v)}원${c ? `<span class="muted"> · 손익 ${v - c > 0 ? "+" : ""}${won(v - c)}</span>` : ""}`;
  tip.style.left = `${Math.min(Math.max((x / 640) * 100, 12), 88)}%`;
});
document.addEventListener("pointerleave", (e) => {
  if (!e.target.classList?.contains("hist-wrap")) return;
  e.target.querySelector(".hist-cursor").style.display = "none";
  e.target.querySelector(".hist-tip").hidden = true;
}, true);

// ---------- 아파트 실거래가 (my-data/apt.json) ----------
const eokStr = (won) => {
  if (won == null) return "-";
  const man = Math.round(won / 10000), eok = Math.floor(man / 10000), rest = man % 10000;
  return eok ? `${eok}억${rest ? ` ${rest.toLocaleString("ko-KR")}` : ""}` : `${rest.toLocaleString("ko-KR")}만`;
};
let aptMore = false;
function aptCard() {
  const a = state.apt;
  const head = (t) => `<div class="card-head"><h3>아파트 실거래가${t ? ` · ${esc(t)}` : ""}</h3><span class="muted sm">${a?.updatedAt ? `${dayLabel(kstDay(a.updatedAt))} ${timeFmt.format(new Date(a.updatedAt))} 갱신` : "매일 새벽 갱신"}</span></div>`;
  if (!a?.targets?.length) return head() + `<div class="empty" style="padding:20px 0">공공데이터포털 인증키(APT_API_KEY)를 등록하면 매일 실거래 내역이 표시됩니다.</div>`;
  return a.targets.map((t) => {
    if (!t.found && a.errors?.length) return head(t.name) + `<div class="empty" style="padding:16px 0">국토교통부 서버 오류로 실거래 자료를 받지 못했습니다.<br><span class="sm">국토부 쪽 서버가 응답하지 않는 일시적인 문제로, 복구되면 자동으로 다시 받아옵니다.</span></div>`;
    if (!t.found) return head(t.name) + `<div class="empty" style="padding:16px 0">단지를 찾지 못했습니다.${t.hints?.length ? `<br><span class="sm">비슷한 이름: ${t.hints.map(esc).join(", ")}</span>` : ""}</div>`;
    const deals = t.deals || [];
    const shown = aptMore ? deals.slice(0, 60) : deals.slice(0, 10);
    const last = deals.find((x) => !x.canceled);
    const stale = t.stale ? `<p class="muted sm" style="margin:0 0 10px">국토교통부 서버 오류(국토부 쪽 서버 응답 없음)로 새 자료를 못 받아, ${dayLabel(kstDay(t.stale))} 기준 자료를 보여 줍니다. 복구되면 자동으로 갱신됩니다.</p>` : "";
    return head(t.name) + stale + `
      <div class="apt-top">
        <div><span class="muted sm">34·35평 최근 1개월 평균</span>
          <div class="apt-avg">${t.avg1m?.n ? `${eokStr(t.avg1m.avg)}` : "<small>최근 1개월 거래 없음</small>"}</div>
          <span class="muted sm">${t.avg1m?.n ? `${t.avg1m.n}건 · ${+t.avg1m.since.slice(5, 7)}/${+t.avg1m.since.slice(8)} 이후 계약` : last ? `마지막 거래 ${last.date} ${eokStr(last.price)}` : ""}</span></div>
      </div>
      ${deals.length ? `<div class="table-wrap"><table class="tbl apt-tbl">
        <tr><th>계약일</th><th>단지·동</th><th>층</th><th>거래가</th></tr>
        ${shown.map((x) => `<tr class="${x.canceled ? "cx" : ""}"><td>${x.date.slice(2).replace(/-/g, ".")}</td><td>${esc([(x.apt.match(/(\d+)\s*단지/) || [])[1] ? `${(x.apt.match(/(\d+)\s*단지/))[1]}단지` : "", x.dong ? `${x.dong}동` : ""].filter(Boolean).join(" ") || "-")}</td>
          <td>${x.floor ?? "-"}층</td>
          <td><b>${eokStr(x.price)}</b>${x.canceled ? ' <span class="apt-tag">해제</span>' : x.kind === "직거래" ? ' <span class="apt-tag">직거래</span>' : ""}</td></tr>`).join("")}
      </table></div>
      ${deals.length > 10 ? `<button class="sm apt-more" data-apt-more>${aptMore ? "접기" : `더 보기 (${Math.min(deals.length, 60)}건)`}</button>` : ""}` : `<div class="empty">최근 12개월 거래가 없습니다.</div>`}
      <p class="muted sm" style="margin:8px 0 0">국토교통부 실거래가 공개 자료 기준 · 신고 기한(계약 후 30일) 때문에 최근 거래는 늦게 올라올 수 있습니다.</p>`;
  }).join("");
}
function renderHomeApt() {
  const el = $("#homeApt");
  if (!el) return;
  const t = state.apt?.targets?.[0];
  el.hidden = !state.priv || !t;
  if (el.hidden) return;
  const deals = (t.deals || []).filter((x) => !x.canceled).slice(0, 3);
  el.innerHTML = `<div class="card-head"><h3>실거래가 · ${esc(t.name)}</h3><a class="more" data-go="apt">부동산 →</a></div>
    ${!t.found ? `<div class="empty" style="padding:10px 0">${state.apt.errors?.length ? "국토부 서버 오류로 자료를 받지 못했습니다." : "단지를 찾지 못했습니다."}</div>` : `
    <div class="ha-top" data-go="apt"><span class="muted sm">34·35평 최근 1개월 평균</span>
      <b>${t.avg1m?.n ? eokStr(t.avg1m.avg) : "거래 없음"}</b>${t.avg1m?.n ? `<span class="muted sm">${t.avg1m.n}건</span>` : ""}</div>
    <ul class="ha-list">${deals.map((x) => `<li data-go="apt"><span class="muted">${+x.date.slice(5, 7)}/${+x.date.slice(8)}</span>
      <span>${esc([(x.apt.match(/(\d+)\s*단지/) || [])[1] ? `${x.apt.match(/(\d+)\s*단지/)[1]}단지` : "", `${x.floor ?? "-"}층`].filter(Boolean).join(" · "))}</span>
      <b>${eokStr(x.price)}</b></li>`).join("")}</ul>`}`;
}

document.addEventListener("click", (e) => {
  if (!e.target.closest("[data-apt-more]")) return;
  aptMore = !aptMore;
  $("#aptBox").innerHTML = aptCard();
});

// 투자 목록 정렬 (값이 없는 종목은 항상 맨 아래). 평단가·현재가는 해외 종목도 원화로 환산해 비교
const HOLD_SORTS = {
  value: { label: "비중", get: (r) => r.value },
  avg: { label: "평단가", get: (r) => (+r.h.avg ? +r.h.avg * (r.h.type === "us" && r.h.avgCur !== "KRW" ? r.fx || 0 : 1) : null) },
  price: { label: "현재가", get: (r) => (r.price != null ? r.price * (r.fx || 1) : null) },
  cost: { label: "매입금액", get: (r) => r.cost },
  valueAmt: { label: "평가금액", get: (r) => r.value },
  pnl: { label: "손익", get: (r) => r.pnl },
  rate: { label: "수익률", get: (r) => r.rate },
  div: { label: "연 배당", get: (r) => r.annualDiv || null },
};
function sortHoldings(rows, key, dir) {
  const get = HOLD_SORTS[key].get, m = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = get(a), y = get(b);
    if (x == null && y == null) return (b.value || 0) - (a.value || 0);
    if (x == null) return 1;
    if (y == null) return -1;
    return (x - y) * m || (b.value || 0) - (a.value || 0);
  });
}
function setHoldSort(key, dir) {
  store.set("holdSort", key);
  store.set("holdDir", dir);
  renderInvest();
}
$("#holdSort").addEventListener("change", (e) => setHoldSort(e.target.value, "desc")); // 기준을 바꾸면 높은 순부터
$("#holdDir").addEventListener("click", () => setHoldSort(store.get("holdSort", "value"), store.get("holdDir", "desc") === "desc" ? "asc" : "desc"));
$("#holdings").addEventListener("click", (e) => {
  const t = e.target.closest("[data-sort]");
  if (!t) return;
  e.stopPropagation();
  const key = t.dataset.sort, cur = store.get("holdSort", "value");
  // 같은 열을 다시 누르면 방향만 바꿈
  setHoldSort(key, key === cur && store.get("holdDir", "desc") === "desc" ? "asc" : "desc");
});

function renderInvDiv(pf = portfolio()) {
  const years = divYears(state.priv?.holdings), cur = +today().slice(0, 4);
  let y = +store.get("divYear", cur);
  if (!years.includes(y)) y = cur;
  $("#invDiv").innerHTML = `<div class="card-head"><h3>월별 배당</h3>${yearChips(years, y, "data-div-year")}</div>${divChartHtml(pf, y, { detail: true })}`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-div-year]");
  if (!b) return;
  store.set("divYear", b.dataset.divYear);
  divSelM = null;
  renderInvDiv();
});
// 월 막대를 누르면 그 달의 종목별 확정·예상 금액
function pickDivMonth(el) { divSelM = +el.dataset.divM; renderInvDiv(); $(`#invDiv [data-div-m="${divSelM}"]`)?.focus(); }
document.addEventListener("click", (e) => { const m = e.target.closest("#invDiv [data-div-m]"); if (m) pickDivMonth(m); });
document.addEventListener("keydown", (e) => {
  const m = e.target.closest?.("#invDiv [data-div-m]");
  if (m && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pickDivMonth(m); }
});

function renderInvest() {
  const pf = portfolio();
  $("#aptBox").innerHTML = aptCard();
  $("#invHistory").innerHTML = historyChart();
  renderFx();
  renderInvMovers();
  $("#invMetrics").innerHTML =
    metric("매입금액", `${won(pf.cost)}<small>원</small>`, "",
      gauge(pf.value ? pf.cost / Math.max(pf.cost, pf.value) : 0, "var(--faint)") +
      `<div class="muted sm" style="margin-top:6px">평단 입력 ${pf.rows.length - pf.noAvg}/${pf.rows.length}종목</div>`) +
    metric("평가금액", `${won(pf.value)}<small>원</small>`, "", miniBar(pf)) +
    metric("평가손익", `${pf.pnl > 0 ? "+" : ""}${won(pf.pnl)}<small>원</small>`, sign(pf.pnl), pnlGauge(pf)) +
    metric("수익률", pct(pf.rate), sign(pf.rate), pnlGauge(pf)) +
    metric("연 배당 예상", `${won(pf.annualDiv)}<small>원</small>`, "",
      gauge(ytdDiv(pf).ratio, "var(--green)") + `<div class="muted sm" style="margin-top:6px">올해 ${Math.round(ytdDiv(pf).ratio * 100)}% 수령 예상</div>`);

  const u = state.prices.updatedAt;
  $("#priceTime").textContent = u ? `시세 ${dayLabel(kstDay(u))} ${timeFmt.format(new Date(u))}` : "시세 수집 전";

  const sk = HOLD_SORTS[store.get("holdSort", "value")] ? store.get("holdSort", "value") : "value";
  const dir = store.get("holdDir", "desc");
  const rows = sortHoldings(pf.rows, sk, dir);
  $("#holdSort").value = sk;
  $("#holdDir").textContent = dir === "desc" ? "높은 순 ↓" : "낮은 순 ↑";
  const th = (label, key) => key
    ? `<th class="sortable${sk === key ? " on" : ""}" data-sort="${key}">${label}${sk === key ? (dir === "desc" ? " ↓" : " ↑") : ""}</th>`
    : `<th>${label}</th>`;
  $("#holdings").innerHTML = rows.length ? `
    <tr>${th("종목")}${th("비중", "value")}${th("수량")}${th("평단가", "avg")}${th("현재가", "price")}${th("매입금액", "cost")}${th("평가금액", "valueAmt")}${th("손익", "pnl")}${th("수익률", "rate")}${th("연 배당", "div")}</tr>
    ${rows.map((r) => {
      const t = TYPE[r.h.type];
      const money = (v) => (r.h.type === "us" ? `$${fmtNum(v, 2)}` : won(v));
      const avgMoney = (v) => (r.h.type === "us" && r.h.avgCur === "KRW" ? `${won(v)}원` : money(v));
      return `<tr class="h" data-edit-holding="${esc(r.h.id)}" title="${esc(r.h.memo || "눌러서 수정")}">
        <td><span class="nm">${esc(r.name)}</span><span class="ty">${t.label}${r.h.symbol && r.h.type !== "gold" ? ` · ${esc(r.h.symbol)}` : ""}</span>
          ${r.h.lots?.length > 1 ? `<span class="lots">${r.h.lots.map((l) => `${esc(l.account)} ${fmtNum(l.qty)}${t.unit}${l.avg ? ` @${avgMoney(l.avg)}` : ""}`).join(" · ")}</span>` : ""}</td>
        <td class="w">${gauge((r.value || 0) / pf.value, t.color)}${pf.value ? (((r.value || 0) / pf.value) * 100).toFixed(1) : "0"}%</td>
        <td>${fmtNum(r.h.qty)}${t.unit}</td><td>${+r.h.avg ? avgMoney(r.h.avg) : '<span class="up sm">미입력</span>'}</td>
        <td>${r.price != null ? money(r.price) : '<span class="muted">대기</span>'}${r.changePct != null ? ` <span class="${sign(r.changePct)} sm">${pct(r.changePct)}</span>` : ""}</td>
        <td>${won(r.cost)}</td><td>${won(r.value)}</td>
        <td class="${sign(r.pnl)}">${r.pnl != null ? (r.pnl > 0 ? "+" : "") + won(r.pnl) : "-"}</td>
        <td class="${sign(r.rate)}">${pct(r.rate)}</td><td>${r.annualDiv ? won(r.annualDiv) : "-"}</td></tr>`;
    }).join("")}
    <tfoot><tr><td>합계</td><td>100%</td><td></td><td></td><td></td><td>${won(pf.cost)}</td><td>${won(pf.value)}</td>
      <td class="${sign(pf.pnl)}">${pf.pnl > 0 ? "+" : ""}${won(pf.pnl)}</td><td class="${sign(pf.rate)}">${pct(pf.rate)}</td><td>${won(pf.annualDiv)}</td></tr></tfoot>`
    : `<tr><td class="empty" style="text-align:center">＋ 종목 추가 버튼으로 주식, 금, 코인 등을 등록하세요.</td></tr>`;
  $("#holdingsCompact").innerHTML = rows.length ? holdingsCompact(rows, pf, { total: true, sortKey: sk }) : "";
  if (pf.missing) $("#priceTime").textContent += ` · ${pf.missing}개 종목 시세 대기 중`;
  if (pf.noAvg) $("#priceTime").textContent += ` · 평단가 미입력 ${pf.noAvg}개는 손익 계산에서 제외 (눌러서 입력)`;

  $("#invAlloc").innerHTML = `<div class="card-head"><h3>자산 배분</h3></div>${allocHtml(pf)}`;
  renderInvDiv(pf);
}

// ---------- 전체 렌더 ----------
function renderAll() {
  divCache = null;
  const v = ["home", "news", "mail", "plan", "invest", "apt"].includes(state.view) ? state.view : "home";
  $$("#views button").forEach((b) => b.classList.toggle("active", b.dataset.view === v));
  const needsPriv = v === "plan" || v === "invest" || v === "mail" || v === "apt";
  const locked = needsPriv && !state.priv;
  $$(".view").forEach((s) => s.classList.toggle("active", s.id === `view-${v}` && !locked));
  $("#needConnect").hidden = !locked;
  renderGateBox();
  if (locked && state.privError && cfg.on) {
    $("#needConnect p").textContent = state.privError;
  }

  const u = state.news.updatedAt;
  $("#updated").textContent = u ? `뉴스 ${dayLabel(kstDay(u))} ${timeFmt.format(new Date(u))}` : "";

  renderNews();
  renderHome();
  if (state.priv) { renderPlan(); renderInvest(); renderMail(); }
  if ((v === "mail" || v === "home") && state.priv) loadMail();
  hsUpdate();
}

function go(view) {
  state.view = view; store.set("view", view);
  if (location.hash !== `#${view}`) history.replaceState(null, "", `#${view}`);
  renderAll();
  window.scrollTo({ top: 0 });
}

// ---------- 키워드 ----------
async function saveKeywords(next, message) {
  const cur = await gh(cfg.repo, `/contents/keywords.json`);
  await ghPut(cfg.repo, "keywords.json", next, cur.sha, message);
  state.keywords = next;
  renderAll(); renderChips();
  toast("저장했습니다. 1~2분 뒤 기사가 수집됩니다.");
  pollFor(() => loadPublic("data/news.json"), (d) => d.updatedAt !== state.news.updatedAt, (d) => { state.news = d; });
}

async function addKeyword(kw) {
  kw = kw.trim();
  if (!kw) return;
  if (state.keywords.includes(kw)) return toast("이미 등록된 키워드입니다.");
  if (!cfg.on) {
    pendingAdd = kw;
    openSettings({ needConnect: true });
    return toast(`이 기기를 연결하면 "${kw}"가 바로 추가됩니다.`);
  }
  try {
    await saveKeywords([...state.keywords, kw], `키워드 추가: ${kw}`);
    $("#kwInput").value = "";
    state.tab = kw; store.set("tab", kw); renderAll();
  } catch (err) { toast(err.message, 6000); }
}

let pollTimers = {};
function pollFor(load, changed, apply, key = load.toString()) {
  clearInterval(pollTimers[key]);
  let n = 0;
  pollTimers[key] = setInterval(async () => {
    if (++n > 20) return clearInterval(pollTimers[key]);
    try {
      const d = await load();
      if (changed(d)) {
        clearInterval(pollTimers[key]);
        apply(d); renderAll(); toast("새 데이터를 불러왔습니다.");
      }
    } catch {}
  }, 15000);
}

// ---------- 설정 / 연결 ----------
function tokenUrl() {
  const p = new URLSearchParams({
    name: "내 대시보드", description: "news-feed 키워드, my-data 개인 데이터",
    target_name: cfg.repo.split("/")[0] || "", expires_in: "none", contents: "write", actions: "write",
  });
  return `https://github.com/settings/personal-access-tokens/new?${p}`;
}

function renderChips() {
  $("#kwChips").innerHTML = state.keywords.map((k) =>
    `<span class="chip">${esc(k)}<button data-del="${esc(k)}" title="삭제">×</button></span>`).join("") || '<span class="help">등록된 키워드가 없습니다.</span>';
  $("#kwHelp").textContent = cfg.on ? "추가·삭제하면 탭에 바로 반영되고, 1~2분 뒤 기사가 수집됩니다." : "처음 한 번은 아래에서 이 기기를 연결해야 추가·삭제할 수 있습니다.";
  $("#connStatus").textContent = !cfg.on ? "" : state.priv ? "✓ 뉴스·개인 데이터 연결됨" : "✓ 뉴스 연결됨 · 개인 데이터 미연결";
  if (cfg.on && !state.priv && state.privError) $("#connDetail").textContent = state.privError;
  renderGateBox();
}

let pendingAdd = null;
async function connect() {
  const token = $("#tokenInput").value.trim();
  if (!token) return toast("토큰을 붙여넣어 주세요.");
  store.set("token", token);
  try {
    await gh(cfg.repo, "");
  } catch (err) {
    store.set("token", null); renderChips();
    return toast(`연결 실패: ${err.message}`, 6000);
  }
  $("#connect").classList.remove("attention");
  await loadPrivate();
  await loadLiveCoins();
  renderAll(); renderChips();
  toast(state.priv ? "연결되었습니다." : `뉴스는 연결됐지만 개인 데이터는 아직입니다: ${state.privError}`, 6000);
  if (pendingAdd) { const kw = pendingAdd; pendingAdd = null; addKeyword(kw); }
}

// ---------- 구글 로그인(관문) 화면 ----------
const GATE_ERR = {
  not_allowed: "이 구글 계정은 허용되지 않았습니다. 관문에 등록한 계정으로 로그인해 주세요.",
  access_denied: "구글 로그인을 취소했습니다.",
  bad_token: "구글 로그인 확인에 실패했습니다. 다시 시도해 주세요.",
};
let gateTokenOpen = false;
function renderGateBox() {
  const box = $("#gateBox");
  if (!box) return;
  $$("[data-gate-login]").forEach((b) => { if (b.closest("#gateBox")) return; b.hidden = !cfg.gate; });
  box.hidden = !cfg.gate;
  const inn = !!cfg.session;
  $("#gateOut").hidden = inn; $("#gateIn").hidden = !inn;
  const nb = $("#needConnectBtn");
  if (nb) { nb.classList.toggle("primary", !cfg.gate); nb.textContent = cfg.gate ? "토큰으로 연결" : "연결하기"; }
  const email = store.get("gateEmail");
  $("#gateWho").textContent = inn ? `✓ ${email || "구글 계정"}으로 로그인됨` : "";
  const err = store.get("gateError");
  $("#gateErr").hidden = !err; $("#gateErr").textContent = err ? GATE_ERR[err] || `구글 로그인 실패: ${err}` : "";
  // 구글 로그인을 쓰는 동안 토큰 입력은 접어 둔다
  $("#tokenBox").hidden = !!cfg.gate && !gateTokenOpen && !cfg.token;
  $("#tokenToggle").hidden = !cfg.gate || !$("#tokenBox").hidden;
  if (inn && !email) {
    gateFetch("/auth/me").then((r) => r.ok && r.json()).then((d) => { if (d?.email) { store.set("gateEmail", d.email); renderGateBox(); } }).catch(() => {});
  }
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-gate-login]")) { store.set("gateError", null); gateLogin(); return; }
  if (e.target.closest("#gateLogoutBtn")) {
    gateLogout();
    try { sessionStorage.setItem("justLoggedOut", "1"); } catch {}
    location.reload(); // 화면에 남은 개인 데이터·메일까지 깨끗이 비우려고 새로 불러옴
    return;
  }
  if (e.target.closest("#tokenToggle")) { gateTokenOpen = true; renderGateBox(); }
});

function openSettings({ needConnect = false } = {}) {
  $("#repoInput").value = cfg.repo;
  $("#dataRepoInput").value = cfg.dataRepo;
  $("#tokenInput").value = cfg.token;
  $("#tokenLink").href = tokenUrl();
  $("#gmailClientId").value = state.priv?.settings?.gmailClientId || "";
  $("#mailKeyInput").value = store.get("mailKey") || "";
  $("#companyMailUrl").value = state.priv?.settings?.companyMailUrl || "https://webmail.ehyundai.com";
  $("#mailSettings").hidden = !state.priv;
  renderChips();
  if (!$("#settings").open) $("#settings").showModal();
  if (needConnect) {
    $("#connect").classList.add("attention");
    $("#connect").scrollIntoView({ block: "center" });
  }
}

// ---------- 종목 다이얼로그 ----------
const SYMBOL_HINT = {
  kr: ["종목 코드 (6자리)", "005930, 0104N0"],
  us: ["티커", "SCHD, AAPL, QQQ"],
  gold: ["", ""],
  coin: ["코인 심볼", "BTC, ETH, XRP"],
  etc: ["", ""],
};
function syncHoldingForm() {
  const t = $("#hType").value;
  const [label, ph] = SYMBOL_HINT[t];
  $("#hSymbolField").hidden = !label;
  $("#hSymbolLabel").textContent = label;
  $("#hSymbol").placeholder = ph;
  $("#hSymbol").required = !!label;
  const cur = t === "us" ? "달러" : "원";
  $("#hQtyLabel").textContent = t === "gold" ? "보유량 (g)" : t === "etc" ? "수량 (예금·현금은 1)" : "수량";
  $("#hAvgCur").hidden = t !== "us";
  const avgCur = t === "us" && $("#hAvgCur").value === "KRW" ? "원" : cur;
  $("#hAvgLabel").textContent = t === "gold" ? `평균 매입가 (원/g)` : t === "etc" ? "매입금액 (원)" : `평단가 (${avgCur})`;
  $$("#hLots .lot-avg").forEach((i) => { i.placeholder = `평단가 (${avgCur})`; });
  $("#hDpsLabel").textContent = t === "etc" ? "연 이자 (원)" : `연간 주당 배당금 (${cur})`;
  $("#hManualLabel").textContent = t === "etc" ? "현재 평가액 (원)" : `현재가 직접 입력 (${cur}, 선택)`;
  $("#hManual").required = t === "etc";
  $("#hLotsField").hidden = t === "etc";
  if ($("#holdingDlg").open) renderTrades();
}

let editingId = null;
function openHolding(id = null) {
  if (!state.priv) return openSettings({ needConnect: true });
  editingId = id;
  const h = (state.priv.holdings || []).find((x) => x.id === id) || { type: "kr", divMonths: [] };
  $("#holdingTitle").textContent = id ? "종목 수정" : "종목 추가";
  $("#hType").value = h.type;
  $("#hSymbol").value = h.symbol || "";
  $("#hName").value = h.name || "";
  $("#hQty").value = h.qty ?? "";
  // 기타 자산은 총액으로 입력받고 1단위 가격으로 저장하므로 다시 총액으로 보여준다
  const k = h.type === "etc" ? +h.qty || 1 : 1;
  $("#hAvg").value = h.avg != null ? +(h.avg * k).toFixed(4) : "";
  $("#hAvgCur").value = h.avgCur === "KRW" ? "KRW" : "USD";
  $("#hDps").value = h.dps ? +(h.dps * k).toFixed(4) : "";
  $("#hManual").value = h.manualPrice ? +(h.manualPrice * k).toFixed(4) : "";
  $("#hMemo").value = h.memo || "";
  $("#hRule").value = h.recordRule === "mid" ? "mid" : "end";
  $("#hSince").value = h.since || "";
  $("#hMonths").innerHTML = Array.from({ length: 12 }, (_, i) =>
    `<label><input type="checkbox" value="${i + 1}" ${(h.divMonths || []).includes(i + 1) ? "checked" : ""}>${i + 1}월</label>`).join("");
  $("#hLots").innerHTML = (h.lots || []).map(lotRowHtml).join("");
  $("#holdingDelete").hidden = !id;
  dlgTrades = JSON.parse(JSON.stringify(h.trades || []));
  dlgDivs = JSON.parse(JSON.stringify(h.divs || {}));
  dlgDivYear = null;
  $("#tDate").value = today(); $("#tSide").value = "buy"; $("#tAcc").value = ""; $("#tQty").value = ""; $("#tPrice").value = "";
  syncHoldingForm();
  syncLots();
  renderTrades();
  $("#holdingDlg").showModal();
}

// ---------- 매수 기록 · 배당 기록 (종목 창) ----------
let dlgTrades = [], dlgDivs = {};
// 기타 자산(예금 등)은 매수 기록 없이 총액으로 관리
const tradesOn = () => $("#hType").value !== "etc";
function priceUnit() {
  const t = $("#hType").value;
  return t === "us" ? ($("#hAvgCur").value === "KRW" ? "원" : "달러") : t === "gold" ? "원/g" : "원";
}
function renderTrades() {
  const on = tradesOn();
  $("#hTradesField").hidden = !on;
  const has = on && dlgTrades.length > 0;
  $("#tPrice").placeholder = `가격 (${priceUnit()})`;
  if (has) {
    // 기록이 있으면 수량·평단가·계좌별 보유는 기록에서 계산
    const lots = tradesToLots(dlgTrades), t = lotTotals(lots);
    $("#hQty").value = t.qty ? +t.qty.toFixed(6) : "";
    $("#hAvg").value = t.avg ? +t.avg.toFixed(4) : "";
    $("#hQty").readOnly = $("#hAvg").readOnly = true;
    $("#hLotsField").hidden = true;
  } else {
    $("#hLotsField").hidden = !on;
    syncLots();
    if (!$$("#hLots .lot").length) $("#hQty").readOnly = $("#hAvg").readOnly = false;
  }
  const money = (v) => (v ? `${fmtNum(+v, priceUnit() === "달러" ? 2 : 0)}${priceUnit() === "달러" ? "$" : "원"}` : "가격 없음");
  $("#hTrades").innerHTML = [...dlgTrades].sort(tradeSort).map((t) => `<div class="trade">
      <span class="d">${t.date ? `${t.date.slice(2).replace(/-/g, ".")}` : "기존 보유"}</span>
      <span class="acc">${t.side === "sell" ? '<span class="sell">매도</span>' : "매수"} · ${esc((t.account || "").trim() || "일반")}</span>
      <span>${fmtNum(+t.qty)} @ ${money(t.price)}</span>
      <button type="button" class="tr-del" data-trade="${esc(t.id)}" aria-label="이 기록 삭제">×</button></div>`).join("");
  $("#tHelp").textContent = has
    ? "수량·평단가는 기록에서 자동 계산됩니다. '기존 보유'는 기록을 시작하기 전부터 갖고 있던 수량이에요."
    : on ? "처음 기록을 추가하면 지금 수량·평단가(계좌별 보유 포함)가 '기존 보유'로 옮겨진 뒤 새 기록이 더해집니다." : "";
  renderDivLog();
}
$("#addTrade").addEventListener("click", () => {
  const date = $("#tDate").value || today(), side = $("#tSide").value;
  const qty = +$("#tQty").value, price = +$("#tPrice").value || null;
  const account = $("#tAcc").value.trim() || "일반";
  if (!(qty > 0)) return toast("수량을 넣어 주세요.");
  if (!dlgTrades.length) {
    // 기록을 처음 시작: 지금 보유분을 '기존 보유'로 옮김
    const lots = readLots();
    const base = lots.length ? lots : +$("#hQty").value > 0 ? [{ account: "일반", qty: +$("#hQty").value, avg: +$("#hAvg").value || null }] : [];
    dlgTrades = base.map((l) => ({ id: uid(), date: "", side: "buy", qty: l.qty, price: l.avg, account: l.account }));
  }
  if (side === "sell") {
    const held = tradesToLots(dlgTrades).find((l) => l.account === account)?.qty || 0;
    if (qty > held + 1e-9) return toast(`${account} 계좌에 ${fmtNum(held)}만큼만 있어요.`);
  }
  dlgTrades.push({ id: uid(), date, side, qty, price, account });
  $("#tQty").value = ""; $("#tPrice").value = "";
  renderTrades();
});
$("#hTrades").addEventListener("click", (e) => {
  const b = e.target.closest(".tr-del");
  if (!b) return;
  dlgTrades = dlgTrades.filter((t) => t.id !== b.dataset.trade);
  renderTrades();
});
// 고른 해의 지급 월별 기록 (기본: 올해)
let dlgDivYear = null;
function renderDivLog() {
  const h = formHolding(true);
  const fx = h.type === "us" ? state.prices.fx?.USD || null : 1;
  const cur = +today().slice(0, 4);
  const years = divYears([h]);
  if (!dlgDivYear || !years.includes(dlgDivYear)) dlgDivYear = cur;
  const evs = divEvents(h, fx, dlgDivYear).sort((a, b) => b.ym.localeCompare(a.ym));
  const anyYear = years.some((y) => divEvents(h, fx, y).length);
  $("#hDivLogField").hidden = !anyYear;
  $("#hDivYears").innerHTML = yearChips(years, dlgDivYear, "data-dlg-year");
  if (!evs.length) { $("#hDivLog").innerHTML = `<div class="muted sm" style="padding:8px 0">${dlgDivYear}년 배당 내역이 없습니다.</div>`; return; }
  const unit = TYPE[h.type]?.unit || "";
  $("#hDivLog").innerHTML = evs.map((e) => `<div class="dl-row${e.actual != null ? " done" : ""}" data-ym="${e.ym}">
      <span class="m">${+e.ym.slice(2, 4)}.${+e.ym.slice(5)}월</span>
      <span class="sub">${e.ex ? `배당락 <input type="date" class="dl-ex" value="${e.ex}" aria-label="${e.ym} 배당락일">` : ""}
        ${e.qty != null ? `<span>보유 ${fmtNum(e.qty)}${unit}${e.qtyRec ? " (기록)" : ""}</span>` : ""}
        ${e.est != null ? `<span class="est">예상 ${won(e.est)}원</span>` : ""}</span>
      <input class="act" type="number" step="any" min="0" inputmode="numeric" placeholder="입금액" value="${e.actual ?? ""}" aria-label="${e.ym} 실제 입금액(원)">
    </div>`).join("");
}
$("#hDivYears").addEventListener("click", (e) => {
  const b = e.target.closest("[data-dlg-year]");
  if (!b) return;
  dlgDivYear = +b.dataset.dlgYear;
  renderDivLog();
});
$("#hDivLog").addEventListener("change", (e) => {
  const row = e.target.closest(".dl-row");
  if (!row) return;
  const ym = row.dataset.ym, rec = { ...(dlgDivs[ym] || {}) };
  if (e.target.classList.contains("dl-ex")) rec.ex = e.target.value || undefined;
  if (e.target.classList.contains("act")) rec.actual = e.target.value === "" ? undefined : +e.target.value;
  for (const k of Object.keys(rec)) if (rec[k] === undefined) delete rec[k];
  if (Object.keys(rec).length) dlgDivs[ym] = rec; else delete dlgDivs[ym];
  renderDivLog();
});
["#hDps", "#hQty"].forEach((sel) => $(sel).addEventListener("input", () => renderDivLog()));
$("#hMonths").addEventListener("change", () => renderDivLog());
["#hRule", "#hSince"].forEach((sel) => $(sel).addEventListener("change", () => renderDivLog()));
$("#hAvgCur").addEventListener("change", () => renderTrades());

// ---------- 계좌별 보유 (연금저축·ISA 등) ----------
function lotRowHtml(l = {}) {
  return `<div class="row lot">
    <input class="lot-acc" list="accList" placeholder="계좌 (예: ISA)" value="${esc(l.account || "")}">
    <input class="lot-qty" type="number" step="any" min="0" placeholder="수량" value="${l.qty ?? ""}">
    <input class="lot-avg" type="number" step="any" min="0" placeholder="평단가" value="${l.avg ?? ""}">
    <button type="button" class="lot-del" title="계좌 삭제" aria-label="계좌 삭제">×</button></div>`;
}
function readLots() {
  return $$("#hLots .lot").map((r) => ({
    account: $(".lot-acc", r).value.trim() || "계좌",
    qty: +$(".lot-qty", r).value || 0,
    avg: +$(".lot-avg", r).value || null,
  })).filter((l) => l.qty > 0);
}
// 합계 수량, 전체 평단가(수량 가중평균). 평단가가 빠진 계좌가 있으면 전체 평단가는 비운다
function lotTotals(lots) {
  const qty = lots.reduce((s, l) => s + l.qty, 0);
  const avg = lots.length && lots.every((l) => l.avg) ? lots.reduce((s, l) => s + l.qty * l.avg, 0) / qty : null;
  return { qty, avg };
}
function syncLots() {
  const hasRows = $$("#hLots .lot").length > 0;
  $("#hQty").readOnly = $("#hAvg").readOnly = hasRows;
  if (!hasRows) return;
  const t = lotTotals(readLots());
  $("#hQty").value = t.qty ? +t.qty.toFixed(6) : "";
  $("#hAvg").value = t.avg ? +t.avg.toFixed(4) : "";
}
$("#addLot").addEventListener("click", () => {
  // 처음 나눌 때는 지금 입력된 수량·평단가를 첫 계좌로 옮겨 준다
  const first = !$$("#hLots .lot").length && $("#hQty").value
    ? { qty: $("#hQty").value, avg: $("#hAvg").value } : {};
  $("#hLots").insertAdjacentHTML("beforeend", lotRowHtml(first));
  syncHoldingForm();
  syncLots();
  $$("#hLots .lot-acc").at(-1).focus();
});
$("#hLots").addEventListener("input", syncLots);
$("#hLots").addEventListener("click", (e) => {
  if (!e.target.closest(".lot-del")) return;
  e.target.closest(".lot").remove();
  syncLots();
});

// ---------- 이벤트 연결 ----------
$("#views").addEventListener("click", (e) => { const b = e.target.closest("[data-view]"); if (b) go(b.dataset.view); });
document.addEventListener("click", (e) => {
  const g = e.target.closest("[data-go]");
  if (g) { e.preventDefault(); go(g.dataset.go); return; }
  if (e.target.closest("[data-open-settings]")) return openSettings({ needConnect: true });
  const eh = e.target.closest("[data-edit-holding]");
  if (eh) return openHolding(eh.dataset.editHolding);
  const de = e.target.closest("[data-del-event]");
  if (de) {
    const id = de.dataset.delEvent;
    if (confirm("이 일정을 삭제할까요?")) mutate("일정 삭제", (d) => { d.events = d.events.filter((x) => x.id !== id); });
    return;
  }
  const et = e.target.closest("[data-edit-todo]");
  if (et) {
    editTodo = et.dataset.editTodo; renderPlan();
    const f = $(`[data-todo-edit="${CSS.escape(editTodo)}"]`);
    if (f) { f.elements.title.focus(); f.elements.title.setSelectionRange(f.elements.title.value.length, f.elements.title.value.length); }
    return;
  }
  if (e.target.closest("[data-cancel-todo]")) { editTodo = null; renderPlan(); return; }
  const tn = e.target.closest("[data-todo-note]");
  if (tn) { tn.classList.toggle("open"); return; }
  const dt = e.target.closest("[data-del-todo]");
  if (dt) {
    const id = dt.dataset.delTodo;
    mutate("할 일 삭제", (d) => { d.todos = d.todos.filter((x) => x.id !== id); });
  }
});
document.addEventListener("change", (e) => {
  const t = e.target.closest("[data-toggle-todo]");
  if (!t) return;
  const id = t.dataset.toggleTodo, done = t.checked;
  // 화면 먼저 반영
  const local = state.priv?.todos.find((x) => x.id === id);
  if (local) { local.done = done; renderAll(); }
  mutate(done ? "할 일 완료" : "할 일 되돌림", (d) => { const x = d.todos.find((y) => y.id === id); if (x) x.done = done; });
});

// 뉴스
$("#tabs").addEventListener("click", (e) => {
  if (e.target.closest("#addTab")) {
    const kw = prompt("추가할 키워드를 입력하세요 (예: 현대리바트)");
    if (kw) addKeyword(kw);
    return;
  }
  const b = e.target.closest("[data-tab]");
  if (!b) return;
  state.tab = b.dataset.tab; store.set("tab", state.tab);
  renderNews(); window.scrollTo({ top: 0 });
});
$$("[data-range]").forEach((b) => b.addEventListener("click", () => { state.range = +b.dataset.range; store.set("range", state.range); renderNews(); }));
$("#search").addEventListener("input", (e) => { state.q = e.target.value; renderNews(); });

// 일정
$("#cal").addEventListener("click", (e) => {
  const b = e.target.closest("[data-day]");
  if (!b) return;
  state.selDay = b.dataset.day;
  if (state.selDay.slice(0, 7) !== state.calMonth) state.calMonth = state.selDay.slice(0, 7);
  renderPlan();
});
const shiftMonth = (n) => {
  const [y, m] = state.calMonth.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  state.calMonth = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  renderPlan();
};
$("#calPrev").addEventListener("click", () => shiftMonth(-1));
$("#calNext").addEventListener("click", () => shiftMonth(1));
$("#calToday").addEventListener("click", () => { state.selDay = today(); state.calMonth = today().slice(0, 7); renderPlan(); });
$("#eventForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const ev = { id: uid(), date: $("#evDate").value, time: $("#evTime").value, title: $("#evTitle").value.trim(), cat: $("#evCat").value };
  if (!ev.date || !ev.title) return;
  state.selDay = ev.date; state.calMonth = ev.date.slice(0, 7);
  $("#evTitle").value = ""; $("#evTime").value = "";
  mutate(`일정 추가: ${ev.title}`, (d) => { d.events.push(ev); }).then(() => toast("일정을 추가했습니다."));
});
// 할 일 수정 저장
document.addEventListener("submit", (e) => {
  const f = e.target.closest("[data-todo-edit]");
  if (!f) return;
  e.preventDefault();
  const id = f.dataset.todoEdit;
  const title = f.elements.title.value.trim();
  if (!title) return;
  const note = f.elements.note.value.trim(), due = f.elements.due.value || "";
  const apply = (x) => { x.title = title; x.due = due; if (note) x.note = note; else delete x.note; };
  // 화면 먼저 반영하고 저장
  const local = state.priv?.todos.find((x) => x.id === id);
  if (local) apply(local);
  editTodo = null; renderAll();
  mutate(`할 일 수정: ${title}`, (d) => { const x = d.todos.find((y) => y.id === id); if (x) apply(x); });
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && editTodo && e.target.closest?.("[data-todo-edit]")) { editTodo = null; renderPlan(); }
});

$("#todoForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const note = $("#todoNote").value.trim();
  const t = { id: uid(), title: $("#todoTitle").value.trim(), ...(note ? { note } : {}), due: $("#todoDue").value || "", done: false, created: new Date().toISOString() };
  if (!t.title) return;
  $("#todoTitle").value = ""; $("#todoNote").value = ""; $("#todoDue").value = "";
  mutate(`할 일 추가: ${t.title}`, (d) => { d.todos.push(t); });
});

// 투자
$("#addHolding").addEventListener("click", () => openHolding());
$("#hType").addEventListener("change", syncHoldingForm);
$("#hAvgCur").addEventListener("change", syncHoldingForm);
$("#holdingCancel").addEventListener("click", () => $("#holdingDlg").close());
$("#holdingDelete").addEventListener("click", () => {
  const id = editingId;
  if (!id || !confirm("이 종목을 삭제할까요?")) return;
  $("#holdingDlg").close();
  mutate("종목 삭제", (d) => { d.holdings = d.holdings.filter((x) => x.id !== id); });
});
// 종목 창 입력값 → 종목 데이터. preview=true면 검사 없이(배당 기록 미리 계산용)
function formHolding(preview = false) {
  const type = $("#hType").value;
  let symbol = $("#hSymbol").value.trim();
  if (type === "kr") symbol = symbol.toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (type === "us" || type === "coin") symbol = symbol.toUpperCase();
  if (type === "gold") symbol = "gold";
  if (type === "etc") symbol = "";
  if (type === "kr" && /^\d{1,5}$/.test(symbol)) symbol = symbol.padStart(6, "0");
  if (!preview && type === "kr" && !/^[0-9A-Z]{6}$/.test(symbol)) { toast("국내 종목 코드는 6자리입니다. (예: 005930, 0104N0)"); return null; }
  const h = {
    id: editingId || uid(), type, symbol,
    name: $("#hName").value.trim(),
    qty: +$("#hQty").value, avg: +$("#hAvg").value || null,
    ...(type === "us" && { avgCur: $("#hAvgCur").value }),
    dps: +$("#hDps").value || 0,
    divMonths: $$("#hMonths input:checked").map((c) => +c.value),
    manualPrice: +$("#hManual").value || null,
    memo: $("#hMemo").value.trim(),
    ...($("#hRule").value === "mid" && { recordRule: "mid" }),
    ...($("#hSince").value && { since: $("#hSince").value }),
  };
  const trades = type === "etc" ? [] : dlgTrades;
  if (trades.length) {
    // 매수 기록이 있으면 수량·평단가·계좌별 보유를 기록에서 계산해 함께 저장 (수집기·알림은 이 값을 씀)
    const lots = tradesToLots(trades);
    h.trades = trades;
    Object.assign(h, lotTotals(lots));
    if (lots.length > 1 || (lots[0] && lots[0].account !== "일반")) h.lots = lots;
  } else {
    const lots = type === "etc" ? [] : readLots();
    if (lots.length) Object.assign(h, { lots }, lotTotals(lots));
  }
  const divs = Object.fromEntries(Object.entries(dlgDivs).filter(([, v]) => v && Object.keys(v).length));
  if (Object.keys(divs).length) h.divs = divs;
  if (!preview && !(h.qty > 0)) { toast("수량을 입력해 주세요."); return null; }
  if (type === "etc" && h.qty) { h.avg /= h.qty; h.dps /= h.qty; if (h.manualPrice) h.manualPrice /= h.qty; }
  return h;
}
$("#holdingForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const h = formHolding();
  if (!h) return;
  $("#holdingDlg").close();
  const isNew = !editingId;
  mutate(`${isNew ? "종목 추가" : "종목 수정"}: ${h.name || h.symbol || "기타"}`, (d) => {
    const i = d.holdings.findIndex((x) => x.id === h.id);
    if (i >= 0) d.holdings[i] = h; else d.holdings.push(h);
  }).then(() => {
    if (!isNew) return;
    toast("저장했습니다. 1~2분 뒤 시세가 반영됩니다.");
    loadLiveCoins().then(renderAll);
    watchPrices();
  });
});
// 구글 캘린더 지금 동기화: my-data 의 gcal.yml 을 실행하고 새 gcal.json 이 올라오면 다시 그림
let gcalSyncing = 0;
$("#gcalStatus").addEventListener("click", async (e) => {
  if (!e.target.closest("#gcalSync")) return;
  if (!cfg.on) return openSettings({ needConnect: true });
  if (gcalSyncing && Date.now() - gcalSyncing < 300000) return toast("동기화 중입니다. 잠시만 기다려 주세요.");
  try {
    await gh(cfg.dataRepo, "/actions/workflows/gcal.yml/dispatches", { method: "POST", body: JSON.stringify({ ref: "main" }) });
    gcalSyncing = Date.now();
    e.target.classList.add("spin");
    toast("구글 캘린더 동기화를 시작했습니다. 1분쯤 뒤 자동으로 갱신됩니다.");
    const before = state.gcal?.updatedAt;
    pollFor(async () => (await ghFile(cfg.dataRepo, "gcal.json")).json, (d) => d.updatedAt !== before, (d) => { state.gcal = d; gcalSyncing = 0; }, "gcal");
    setTimeout(() => { if (gcalSyncing) { gcalSyncing = 0; $("#gcalSync")?.classList.remove("spin"); } }, 300000);
  } catch (err) { toast(err.message, 6000); }
});

function watchPrices() {
  const before = state.prices.updatedAt;
  pollFor(async () => (await ghFile(cfg.dataRepo, "prices.json")).json, (d) => d.updatedAt !== before, (d) => { state.prices = d; }, "prices");
}
$("#refreshPrices").addEventListener("click", async () => {
  try {
    await gh(cfg.dataRepo, "/actions/workflows/prices.yml/dispatches", { method: "POST", body: JSON.stringify({ ref: "main" }) });
    toast("시세 수집을 시작했습니다. 1~2분 뒤 자동으로 갱신됩니다.");
    await loadLiveCoins(); renderAll();
    watchPrices();
  } catch (err) { toast(err.message, 6000); }
});

// 설정
$("#openSettings").addEventListener("click", () => openSettings());
$("#closeSettings").addEventListener("click", () => { pendingAdd = null; $("#settings").close(); });
// 창 바깥 어두운 영역을 누르면 닫기 (취소·닫기 버튼과 같은 동작)
//  · 창 안에서 누르기 시작해 바깥에서 뗀 경우(글자 드래그 등)는 닫지 않음
//  · 창 안쪽 여백도 target이 dialog라서, 실제 창 영역 밖인지 좌표로 확인
const DLG_CLOSE = { settings: "#closeSettings", holdingDlg: "#holdingCancel" };
document.querySelectorAll("dialog").forEach((dlg) => {
  let downOutside = false;
  const outside = (e) => {
    if (e.target !== dlg) return false;
    const r = dlg.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  dlg.addEventListener("pointerdown", (e) => { downOutside = outside(e); });
  dlg.addEventListener("click", (e) => {
    if (!downOutside || !outside(e)) return;
    downOutside = false;
    const btn = DLG_CLOSE[dlg.id] && $(DLG_CLOSE[dlg.id]);
    btn ? btn.click() : dlg.close();
  });
});
$("#repoInput").addEventListener("change", (e) => { store.set("repo", e.target.value.trim() || null); $("#tokenLink").href = tokenUrl(); });
$("#dataRepoInput").addEventListener("change", async (e) => { store.set("dataRepo", e.target.value.trim() || null); await loadPrivate(); renderAll(); renderChips(); });
$("#connectBtn").addEventListener("click", connect);
$("#tokenInput").addEventListener("keydown", (e) => { if (e.key === "Enter") connect(); });
$("#addForm").addEventListener("submit", (e) => { e.preventDefault(); addKeyword($("#kwInput").value); });
$("#kwChips").addEventListener("click", async (e) => {
  const kw = e.target.closest("[data-del]")?.dataset.del;
  if (!kw) return;
  if (!cfg.on) return openSettings({ needConnect: true });
  if (!confirm(`'${kw}' 키워드를 삭제할까요?`)) return;
  try { await saveKeywords(state.keywords.filter((k) => k !== kw), `키워드 삭제: ${kw}`); }
  catch (err) { toast(err.message, 6000); }
});
$("#runNow").addEventListener("click", async () => {
  try {
    await gh(cfg.repo, "/actions/workflows/fetch-news.yml/dispatches", { method: "POST", body: JSON.stringify({ ref: "main" }) });
    toast("뉴스 수집을 시작했습니다. 1~2분 뒤 자동으로 갱신됩니다.");
    pollFor(() => loadPublic("data/news.json"), (d) => d.updatedAt !== state.news.updatedAt, (d) => { state.news = d; });
  } catch (err) { toast(err.message, 6000); }
});

// ---------- 메일 ----------
// 네이버·다음: my-data/mail 의 암호화된 목록·본문을 브라우저에서 복호화
// Gmail: 구글 로그인(OAuth) 후 Gmail API로 직접 읽음 (어디에도 저장하지 않음)
const PROVIDER = {
  gmail: { label: "Gmail", color: "#ea4335", web: (it) => `https://mail.google.com/mail/u/0/#inbox/${it.threadId}` },
  naver: { label: "네이버", color: "#03c75a", web: () => "https://mail.naver.com/" },
  daum: { label: "다음", color: "#ff5a00", web: () => "https://mail.daum.net/" },
  imap: { label: "메일", color: "#8e8e93", web: () => "" },
};
const mail = {
  loaded: false, loading: false,
  imap: null, imapErr: "", key: null, keySalt: null,
  gmail: { token: null, exp: 0, items: [], email: "", err: "", unread: null },
  filter: store.get("mailFilter", "all"), folder: "", q: "", sel: null, showImages: store.get("mailImages", "1") === "1",
  bodies: new Map(),
  read: new Set(JSON.parse(store.get("mailRead", "[]") || "[]")),
};
const mailSettings = () => state.priv?.settings || {};
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// 메일 암호: 이 기기에 저장된 값 → 없으면(또는 틀리면) my-data에 저장된 값.
// GitHub 토큰만 넣으면 다른 기기에서도 따로 입력하지 않고 네이버·다음 메일을 볼 수 있게 함
async function mailKey(saltB64, pass) {
  if (!pass) return null;
  if (mail.key && mail.keySalt === saltB64 + pass) return mail.key;
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  mail.key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: unb64(saltB64), iterations: 200000, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  mail.keySalt = saltB64 + pass;
  return mail.key;
}
let mailKeySharing = false;
function shareMailKey(pass) {
  if (mailKeySharing) return;
  mailKeySharing = true;
  mutate("메일 설정: 메일 암호 저장 (다른 기기 자동 연동)", (d) => { d.settings = { ...(d.settings || {}), mailKey: pass }; })
    .finally(() => { mailKeySharing = false; });
}
async function openBox(box) {
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(box.iv) }, mail.key, unb64(box.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
// 큰 파일도 받을 수 있게 raw 형식으로
const ghRaw = (repo, path) => gh(repo, `/contents/${path}?ref=main&t=${Date.now()}`, { headers: { Accept: "application/vnd.github.raw+json" } });

async function loadImapMail() {
  mail.imapErr = "";
  try {
    const meta = await ghRaw(cfg.dataRepo, "mail/meta.json");
    const local = store.get("mailKey") || "", shared = mailSettings().mailKey || "";
    const tries = [...new Set([local, shared].filter(Boolean))];
    if (!tries.length) { mail.imap = null; mail.imapErr = "nokey"; return; }
    const box = await ghRaw(cfg.dataRepo, "mail/index.enc.json");
    let lastErr;
    for (const pass of tries) {
      try {
        await mailKey(meta.salt, pass);
        mail.imap = await openBox(box);
        if (pass !== local) store.set("mailKey", pass); // 맞는 암호를 이 기기에도 기억
        if (pass !== shared) shareMailKey(pass); // 처음 맞춘 기기에서 한 번 저장 → 다른 기기는 입력 불필요
        return;
      } catch (e) { lastErr = e; mail.key = null; }
    }
    throw lastErr;
  } catch (e) {
    mail.imap = null;
    mail.imapErr = e.status === 404 ? "none" : e.name === "OperationError" ? "badkey" : e.message;
  }
}

// --- Gmail ---
function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client"; s.async = true;
    s.onload = ok; s.onerror = () => fail(new Error("구글 로그인 스크립트를 불러오지 못했습니다."));
    document.head.appendChild(s);
  });
}
function gmailSavedToken() {
  try {
    const t = JSON.parse(sessionStorage.getItem("gmailToken") || "null");
    if (t && t.exp > Date.now() + 60000) { mail.gmail.token = t.token; mail.gmail.exp = t.exp; mail.gmail.canModify = !!t.modify; return true; }
  } catch {}
  return false;
}
const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.modify";
// 구글 로그인(관문) 상태면 관문에서 Gmail 접근 토큰을 받아 온다 — 구글 창 없이, 1시간마다 자동으로
let gateGmailBusy = null;
function gateGmailToken() {
  if (!cfg.session) return Promise.resolve(false);
  return gateGmailBusy ||= (async () => {
    try {
      const res = await gateFetch("/auth/gmail-token");
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { mail.gmail.err = d.error || `Gmail 연결 실패 (${res.status})`; return false; }
      mail.gmail.token = d.access_token;
      mail.gmail.exp = Date.now() + (d.expires_in || 3600) * 1000;
      mail.gmail.canModify = (d.scope || GMAIL_SCOPE).includes("gmail.modify");
      mail.gmail.viaGate = true;
      try { sessionStorage.setItem("gmailToken", JSON.stringify({ token: mail.gmail.token, exp: mail.gmail.exp, modify: mail.gmail.canModify })); } catch {}
      return true;
    } catch (e) { mail.gmail.err = e.message; return false; }
    finally { gateGmailBusy = null; }
  })();
}
async function gmailConnect() {
  if (cfg.session) {
    if (await gateGmailToken()) { await loadGmail(); renderMail(); renderHomeMail(); return; }
    return gateLogin(); // 관문에 Gmail 권한이 없거나 만료 → 구글 로그인 다시
  }
  const clientId = mailSettings().gmailClientId;
  if (!clientId) { openSettings(); $("#mailSettings").scrollIntoView({ block: "center" }); return toast("설정에서 Gmail 클라이언트 ID를 먼저 저장하세요."); }
  await loadGis();
  await new Promise((ok, fail) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      // 읽음 표시 동기화를 위해 '메일 수정' 권한 (대시보드는 읽음 표시만 바꾼다)
      scope: GMAIL_SCOPE,
      callback: (r) => {
        if (r.error) return fail(new Error(`Gmail 로그인 실패: ${r.error}`));
        mail.gmail.token = r.access_token;
        mail.gmail.exp = Date.now() + (r.expires_in || 3600) * 1000;
        mail.gmail.canModify = (r.scope || "").includes("gmail.modify");
        try { sessionStorage.setItem("gmailToken", JSON.stringify({ token: mail.gmail.token, exp: mail.gmail.exp, modify: mail.gmail.canModify })); } catch {}
        store.set("gmailLinked", "modify");
        ok();
      },
      error_callback: (e) => fail(new Error(e?.type === "popup_closed" ? "로그인 창이 닫혔습니다." : "Gmail 로그인 창을 열 수 없습니다. (팝업 차단 확인)")),
    });
    client.requestAccessToken({ prompt: store.get("gmailLinked") === "modify" ? "" : "consent" });
  });
  await loadGmail();
  renderMail(); renderHomeMail();
}
async function gapi(path, retried = false) {
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { headers: { Authorization: `Bearer ${mail.gmail.token}` } });
  if (res.status === 401) {
    mail.gmail.token = null; sessionStorage.removeItem("gmailToken");
    if (!retried && (await gateGmailToken())) return gapi(path, true); // 관문에서 새 토큰 받아 한 번 더
    throw new Error("Gmail 로그인이 만료되었습니다. 다시 연결해 주세요.");
  }
  if (!res.ok) throw new Error(`Gmail ${res.status}: ${(await res.json().catch(() => ({}))).error?.message || res.statusText}`);
  return res.json();
}
const header = (msg, name) => (msg.payload?.headers || []).find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || "";
function parseFrom(v) {
  const m = v.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m ? { name: m[1].trim(), addr: m[2].trim() } : { name: "", addr: v.trim() };
}
const decodeEntities = (s) => { const t = document.createElement("textarea"); t.innerHTML = s; return t.value; };

async function loadGmail() {
  mail.gmail.err = "";
  const live = mail.gmail.token && mail.gmail.exp > Date.now() + 60000;
  if (!live && !gmailSavedToken() && !(await gateGmailToken())) return;
  try {
    if (!mail.gmail.email) mail.gmail.email = (await gapi("profile")).emailAddress || "";
    const [fresh, inbox] = await Promise.all([gmailFetch("in:inbox newer_than:7d"), gapi("labels/INBOX").catch(() => null)]);
    // 받은편지함 전체의 안 읽은 수 (Gmail 서버 숫자) — 최근 7일·30통만 세면 실제보다 적게 나와서
    mail.gmail.unread = inbox?.messagesUnread ?? null;
    const ids = new Set(fresh.map((x) => x.id));
    mail.gmail.items = [...fresh, ...mail.gmail.items.filter((x) => x.more && !ids.has(x.id))];
  } catch (e) { mail.gmail.err = e.message; }
}
const GMAIL_STEP = 30; // Gmail 기본으로 불러오는 개수 (더 보기도 같은 개수씩)
async function gmailFetch(q, more = false) {
  const list = await gapi(`messages?maxResults=${GMAIL_STEP}&q=${encodeURIComponent(q)}`);
  const metas = await Promise.all((list.messages || []).map((m) =>
    gapi(`messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`)));
  return metas.map((m) => ({
    id: `g-${m.id}`, gid: m.id, threadId: m.threadId, provider: "gmail", label: "Gmail", account: mail.gmail.email,
    from: parseFrom(header(m, "From")), subject: header(m, "Subject") || "(제목 없음)",
    date: new Date(+m.internalDate).toISOString(), snippet: decodeEntities(m.snippet || ""),
    seen: !(m.labelIds || []).includes("UNREAD"), seen0: !(m.labelIds || []).includes("UNREAD"), hasAtt: false, more,
  }));
}
// Gmail 더 보기: 지금 받은 것 중 가장 오래된 메일보다 이전 메일을 GMAIL_STEP 통 더
async function gmailMore() {
  const oldest = mail.gmail.items.reduce((m, x) => Math.min(m, Date.parse(x.date)), Date.now());
  const got = await gmailFetch(`in:inbox before:${Math.floor(oldest / 1000)}`, true);
  const ids = new Set(mail.gmail.items.map((x) => x.id));
  const add = got.filter((x) => !ids.has(x.id));
  mail.gmail.items.push(...add);
  return add.length;
}
function b64urlBytes(s) {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
function partText(part) {
  const ct = (part.headers || []).find((h) => h.name.toLowerCase() === "content-type")?.value || "";
  const charset = (ct.match(/charset="?([^";]+)"?/i) || [])[1] || "utf-8";
  try { return new TextDecoder(charset.toLowerCase()).decode(b64urlBytes(part.body.data)); }
  catch { return new TextDecoder().decode(b64urlBytes(part.body.data)); }
}
async function gmailBody(it) {
  const m = await gapi(`messages/${it.gid}?format=full`);
  let html = "", text = "";
  const atts = [], inline = [];
  const hdr = (p, n) => (p.headers || []).find((h) => h.name.toLowerCase() === n)?.value || "";
  (function walk(p) {
    if (!p) return;
    const cid = hdr(p, "content-id").replace(/[<>]/g, "");
    if (cid && p.mimeType?.startsWith("image/") && (p.body?.attachmentId || p.body?.data)) inline.push({ cid, p });
    else if (p.filename && p.body?.attachmentId) atts.push({ name: p.filename, size: p.body.size });
    else if (p.mimeType === "text/html" && p.body?.data && !html) html = partText(p);
    else if (p.mimeType === "text/plain" && p.body?.data && !text) text = partText(p);
    (p.parts || []).forEach(walk);
  })(m.payload);
  const reCid = (cid) => new RegExp(`cid:${cid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "gi");
  for (const { cid, p } of inline) {
    if (!reCid(cid).test(html)) { if (p.filename) atts.push({ name: p.filename, size: p.body.size }); continue; }
    try {
      const data = p.body.data || (await gapi(`messages/${it.gid}/attachments/${p.body.attachmentId}`)).data;
      html = html.replace(reCid(cid), `data:${p.mimeType};base64,${data.replace(/-/g, "+").replace(/_/g, "/")}`);
    } catch {}
  }
  return { from: it.from, to: header(m, "To").split(",").map((x) => parseFrom(x).addr).filter(Boolean).slice(0, 5), subject: it.subject, date: it.date, html, text, attachments: atts };
}

// --- 홈 카드 ---
function renderHomeMail() {
  const el = $("#homeMail");
  if (!el) return;
  el.hidden = !state.priv;
  if (!state.priv) return;
  const accts = accountsList();
  const all = allMail().filter((it) => !it.more);
  const unread = accts.reduce((sum, a) => sum + a.unread, 0);
  const groups = accts.map((a) => {
    const mine = all.filter((it) => `${it.provider}|${it.account}` === a.key);
    const items = mine.slice(0, 3), nUnread = a.unread;
    const color = PROVIDER[a.provider]?.color || "#8e8e93";
    const many = accts.filter((x) => x.provider === a.provider).length > 1;
    return `<div class="hm-acc">
      <div class="hm-head"><span class="sw" style="background:${color}"></span><b>${esc(a.label)}</b>${many ? `<span class="muted sm">${esc(a.account.split("@")[0])}</span>` : ""}
        <span class="hm-cnt${nUnread ? " on" : ""}">${nUnread ? `안 읽음 ${nUnread}` : "모두 읽음"}</span></div>
      ${items.length ? `<ul class="hm-list">${items.map((it) => `<li class="${isUnread(it) ? "unread" : ""}" data-home-mail="${esc(it.id)}">
        <span class="hm-from">${esc(it.from.name || it.from.addr)}</span>
        <span class="hm-subj">${folderLabel(it) ? `<span class="mfold">${esc(folderLabel(it))}</span>` : ""}${esc(it.subject)}</span>
        <span class="mdate">${mailDate(it.date)}</span></li>`).join("")}</ul>` : `<div class="muted sm hm-empty">최근 메일이 없습니다.</div>`}
    </div>`;
  }).join("");
  const notes = [];
  if (mail.loading && !all.length) notes.push("메일을 불러오는 중…");
  if (!mail.gmail.token && (mailSettings().gmailClientId || cfg.session)) notes.push(`<button class="sm" data-gmail-connect>＋ Gmail 연결</button>`);
  if (mail.imapErr === "nokey") notes.push(`네이버·다음은 <a class="more" data-open-mailsettings>메일 암호</a>를 입력하면 보입니다.`);
  if (mail.imapErr === "badkey") notes.push(`메일 암호가 MAIL_KEY와 다릅니다. <a class="more" data-open-mailsettings>다시 입력</a>`);
  el.innerHTML = `<div class="card-head"><h3>새 메일${unread ? ` <span class="hm-badge">${unread}</span>` : ""}</h3><a class="more" data-go="mail">메일 →</a></div>
    ${groups || (notes.length ? "" : `<div class="empty" style="padding:10px 0">연결된 메일 계정이 없습니다.</div>`)}
    ${notes.length ? `<div class="hm-notes">${notes.join(" ")}</div>` : ""}`;
}
$("#homeMail")?.addEventListener("click", (e) => {
  if (e.target.closest("[data-gmail-connect]")) { gmailConnect().catch((err) => toast(err.message, 6000)); return; }
  if (e.target.closest("[data-open-mailsettings]")) { openSettings(); $("#mailSettings").scrollIntoView({ block: "center" }); return; }
  const li = e.target.closest("[data-home-mail]");
  if (!li) return;
  mail.filter = "all"; mail.folder = ""; mail.q = ""; $("#mailSearch").value = "";
  mail.sel = li.dataset.homeMail;
  go("mail");
});

// --- 읽음 표시를 원래 메일함에도 반영 ---
// Gmail: 바로 UNREAD 라벨 제거 / 네이버·다음: my-data/mail/seen-queue.json 에 모아 두면 메일 수집 작업이 IMAP으로 읽음 처리
const seenQ = { pending: new Set(JSON.parse(store.get("mailSeenPending", "[]") || "[]")), writeTimer: null, dispatchTimer: null };
const saveSeenPending = () => store.set("mailSeenPending", JSON.stringify([...seenQ.pending]));
async function syncRead(it) {
  if (it.provider === "gmail") {
    if (!mail.gmail.canModify || !mail.gmail.token) return;
    try {
      const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${it.gid}/modify`, {
        method: "POST", headers: { Authorization: `Bearer ${mail.gmail.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ removeLabelIds: ["UNREAD"] }),
      });
      if (res.ok) it.seen = true;
      // 권한이 없으면(예전에 '읽기 전용'으로 연결) 'Gmail 다시 연결' 안내가 보이게
      else if (res.status === 403) { mail.gmail.canModify = false; renderMail(); }
    } catch {}
    return;
  }
  seenQ.pending.add(it.id); saveSeenPending();
  clearTimeout(seenQ.writeTimer);
  seenQ.writeTimer = setTimeout(flushSeenQueue, 5000);          // 5초 모아서 저장
  if (!seenQ.dispatchTimer) seenQ.dispatchTimer = setTimeout(dispatchSeen, 10 * 60_000); // 10분 뒤 한 번 반영
}
async function flushSeenQueue() {
  if (!seenQ.pending.size || !state.priv) return;
  const ids = [...seenQ.pending];
  try {
    let cur = { ids: [] }, sha;
    try { const f = await ghFile(cfg.dataRepo, "mail/seen-queue.json"); cur = f.json; sha = f.sha; } catch (e) { if (e.status !== 404) throw e; }
    // 이미 처리된 것(seen-done.json)은 빼서 파일이 커지지 않게
    let done = new Set();
    try { done = new Set((await ghFile(cfg.dataRepo, "mail/seen-done.json")).json.ids || []); } catch {}
    const next = [...new Set([...(cur.ids || []), ...ids])].filter((x) => !done.has(x)).slice(-500);
    await ghPut(cfg.dataRepo, "mail/seen-queue.json", { ids: next, updatedAt: new Date().toISOString() }, sha, "메일 읽음 표시 대기열");
    ids.forEach((x) => seenQ.pending.delete(x)); saveSeenPending();
  } catch (e) { console.warn("읽음 대기열 저장 실패", e); }
}
async function dispatchSeen() {
  seenQ.dispatchTimer = null;
  await flushSeenQueue();
  try { await gh(cfg.dataRepo, "/actions/workflows/mail.yml/dispatches", { method: "POST", body: JSON.stringify({ ref: "main" }) }); } catch {}
}
// 페이지를 닫거나 다른 앱으로 갈 때: 모아 둔 읽음 표시를 저장하고, 반영 예정이던 것은 바로 메일 수집을 실행
// (휴대폰은 화면을 벗어나면 10분 타이머가 멈춰서, 예약 수집(실제로는 1~2시간 간격)까지 반영이 늦어지던 문제)
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  if (seenQ.dispatchTimer) { clearTimeout(seenQ.dispatchTimer); dispatchSeen(); }
  else if (seenQ.pending.size) flushSeenQueue();
});
setTimeout(() => { if (seenQ.pending.size) flushSeenQueue(); }, 8000); // 지난번에 저장 못 한 것

// --- 더 많은 메일 보기 ---
// Gmail 은 바로 더 받아 오고, 네이버·다음은 my-data/mail/more.json 에 폴더별 추가 개수를 남긴 뒤 메일 수집 작업을 실행
let mailMoreBusy = 0;
function moreTargets() {
  const cur = mail.filter === "all" ? null : mail.filter;
  const gmail = mail.gmail.token && (!cur || cur.startsWith("gmail|"));
  const folders = (mail.imap?.folders || []).filter((f) =>
    (!cur || `${f.provider}|${f.account}` === cur) && (!mail.folder || f.path === mail.folder) &&
    (f.total == null || (f.loaded ?? 0) < f.total));
  return { gmail, folders };
}
async function loadMoreMail(btn) {
  if (!cfg.on) return openSettings({ needConnect: true });
  if (mailMoreBusy && Date.now() - mailMoreBusy < 300000) return toast("이전 메일을 불러오는 중입니다. 잠시만 기다려 주세요.");
  const { gmail, folders } = moreTargets();
  if (!gmail && !folders.length) return toast("더 불러올 메일이 없습니다.");
  btn.disabled = true; btn.textContent = "불러오는 중…";
  const msgs = [];
  try {
    if (gmail) {
      const n = await gmailMore().catch((e) => { msgs.push(`Gmail: ${e.message}`); return -1; });
      if (n >= 0) msgs.push(n ? `Gmail ${n}통 추가` : "Gmail은 더 오래된 메일이 없습니다");
      renderMail();
    }
    if (folders.length) {
      let cur = { folders: {} }, sha;
      try { const f = await ghFile(cfg.dataRepo, "mail/more.json"); cur = f.json; sha = f.sha; } catch (e) { if (e.status !== 404) throw e; }
      const at = new Date().toISOString();
      for (const f of folders) {
        const k = `${f.account}|${f.path}`, step = Math.max(f.base || 0, 20);
        const prevExtra = Math.max(cur.folders?.[k]?.extra || 0, (f.loaded || 0) - (f.base || 0));
        cur.folders = { ...cur.folders, [k]: { extra: prevExtra + step, at } };
      }
      await ghPut(cfg.dataRepo, "mail/more.json", { ...cur, updatedAt: at }, sha, "메일 더 보기 요청");
      await gh(cfg.dataRepo, "/actions/workflows/mail.yml/dispatches", { method: "POST", body: JSON.stringify({ ref: "main" }) });
      mailMoreBusy = Date.now();
      msgs.push("네이버·다음은 1~2분 뒤 이전 메일이 목록에 추가됩니다");
      const before = mail.imap?.updatedAt;
      pollFor(async () => { await loadImapMail(); return mail.imap; }, (d) => d && d.updatedAt !== before,
        () => { mailMoreBusy = 0; renderMail(); renderHomeMail(); }, "mailMore");
      setTimeout(() => { if (mailMoreBusy) { mailMoreBusy = 0; renderMail(); } }, 300000);
    }
  } catch (e) { msgs.push(e.message); }
  toast(msgs.join(" · "), 6000);
  renderMail();
}

// --- 공통 ---
async function loadMail(force = false) {
  if (!state.priv || mail.loading || (mail.loaded && !force)) return;
  mail.loading = true; renderMail();
  await Promise.all([loadImapMail(), loadGmail()]);
  mail.loading = false; mail.loaded = true;
  renderMail(); renderHomeMail();
}
function allMail() {
  const imap = (mail.imap?.items || []).map((it) => ({ ...it, provider: it.provider || "imap" }));
  return [...mail.gmail.items, ...imap].sort((a, b) => b.date.localeCompare(a.date));
}
const isUnread = (it) => !it.seen && !mail.read.has(it.id);
const isInboxPath = (f) => !f || f.toUpperCase() === "INBOX";
function folderLabel(it) {
  if (isInboxPath(it.folder)) return "";
  return (mail.imap?.folders || []).find((f) => f.account === it.account && f.path === it.folder)?.name || it.folder;
}
function mailDate(iso) {
  const d = kstDay(iso);
  if (d === today()) return timeFmt.format(new Date(iso));
  if (d === addDays(today(), -1)) return "어제";
  return `${+d.slice(5, 7)}/${+d.slice(8)}`;
}
function accountsList() {
  const map = new Map();
  for (const it of allMail()) {
    const k = `${it.provider}|${it.account}`;
    if (!map.has(k)) map.set(k, { key: k, provider: it.provider, account: it.account, label: PROVIDER[it.provider]?.label || it.label, unread: 0, n: 0 });
    map.get(k).n++;
  }
  for (const a of mail.imap?.accounts || []) {
    const k = `${a.provider}|${a.user}`;
    if (!map.has(k)) map.set(k, { key: k, provider: a.provider, account: a.user, label: PROVIDER[a.provider]?.label || a.label, unread: 0, n: 0 });
  }
  const list = [...map.values()];
  list.forEach((a) => { a.unread = acctUnread(a); });
  return list;
}
// 계정의 안 읽은 수 = 메일 서버가 알려 준 숫자 − 그 뒤 이 기기에서 읽은 수
//  · 네이버·다음: 수집기가 받은 폴더별 서버 숫자(받은메일함 전체 + 그 밖의 폴더) 합계 — 폴더 칩 숫자와 같은 기준
//  · Gmail: 받은편지함 라벨의 안 읽은 수
//  서버 숫자가 없으면 받아 온 메일 중 안 읽은 것만 센다 (예전 방식)
function acctUnread(a) {
  const mine = allMail().filter((it) => `${it.provider}|${it.account}` === a.key);
  const byItems = () => mine.filter(isUnread).length;
  if (a.provider === "gmail") {
    if (mail.gmail.unread == null) return byItems();
    const readHere = mine.filter((it) => !(it.seen0 ?? it.seen) && mail.read.has(it.id)).length;
    return Math.max(0, mail.gmail.unread - readHere);
  }
  const folders = (mail.imap?.folders || []).filter((f) => f.account === a.account && f.provider === a.provider);
  if (!folders.length || folders.some((f) => f.unread == null)) return byItems();
  return folders.reduce((sum, f) => sum + folderUnread(f), 0);
}

function renderMailTabs() {
  const accts = accountsList();
  const total = accts.reduce((sum, a) => sum + a.unread, 0);
  const company = mailSettings().companyMailUrl || "https://webmail.ehyundai.com";
  $("#mailTabs").innerHTML =
    `<button class="tab${mail.filter === "all" ? " active" : ""}" data-mfilter="all">전체 메일${total ? `<span class="cnt">${total}</span>` : ""}</button>` +
    accts.map((a) => `<button class="tab${mail.filter === a.key ? " active" : ""}" data-mfilter="${esc(a.key)}" title="${esc(a.account)}">
      <span class="sw" style="background:${PROVIDER[a.provider]?.color || "#8e8e93"}"></span>${esc(a.label)}${accts.filter((x) => x.provider === a.provider).length > 1 ? ` · ${esc(a.account.split("@")[0])}` : ""}${a.unread ? `<span class="cnt">${a.unread}</span>` : ""}</button>`).join("") +
    (!mail.gmail.token ? `<button class="tab add" data-gmail-connect>＋ Gmail 연결</button>` : "") +
    `<a class="tab" href="${esc(company)}" target="_blank" rel="noopener">회사 메일 ↗</a>`;
  return accts;
}

// 폴더 칩의 안 읽은 수: 수집기가 받은 메일 서버 숫자에서, 그 뒤 사이트에서 읽은 메일 수를 뺀다
function folderUnread(f) {
  if (!f.unread) return 0;
  const readHere = allMail().filter((it) => it.provider === f.provider && it.account === f.account &&
    (it.folder || "INBOX") === f.path && !it.seen && mail.read.has(it.id)).length;
  return Math.max(0, f.unread - readHere);
}
function folderChip(f) {
  const n = folderUnread(f);
  return `<button class="fchip${mail.folder === f.path ? " on" : ""}" data-mfolder="${esc(f.path)}" title="${esc(f.name)}${f.total != null ? ` · 전체 ${f.total}통` : ""}">${esc(f.name)}${n ? `<span class="cnt">${n}</span>` : ""}</button>`;
}
// 메일을 읽은 직후 폴더 칩 숫자만 다시 그림 (목록 스크롤 위치 유지)
function refreshFolderCounts() {
  const cur = (mail.imap?.folders || []).filter((f) => `${f.provider}|${f.account}` === mail.filter);
  for (const f of cur) {
    $$(`#mailList [data-mfolder="${CSS.escape(f.path)}"]`).forEach((b) => b.outerHTML = folderChip(f));
  }
}

function renderMail() {
  if (!$("#mailList")) return;
  const accts = renderMailTabs();

  const q = mail.q.trim().toLowerCase();
  if (mail.filter !== "all" && !accts.some((a) => a.key === mail.filter)) mail.filter = "all";
  const cur = accts.find((a) => a.key === mail.filter);
  const folders = cur ? (mail.imap?.folders || []).filter((f) => f.account === cur.account && f.provider === cur.provider) : [];
  if (!folders.some((f) => f.path === mail.folder)) mail.folder = "";
  const list = allMail().filter((it) => (mail.filter === "all" || `${it.provider}|${it.account}` === mail.filter) &&
    (!mail.folder || (it.folder || "INBOX") === mail.folder) &&
    (!q || `${it.from.name} ${it.from.addr} ${it.subject} ${it.snippet}`.toLowerCase().includes(q)));
  const folderBar = folders.length > 1 ? `<div class="mfolders hs">
      <button class="fchip${!mail.folder ? " on" : ""}" data-mfolder="">전체</button>
      ${folders.map(folderChip).join("")}
    </div>` : "";

  const notes = [];
  if (mail.loading) notes.push("메일을 불러오는 중…");
  if (mail.gmail.err) notes.push(`Gmail: ${esc(mail.gmail.err)}`);
  if (mail.gmail.token && !mail.gmail.canModify) notes.push(`Gmail 읽음 표시를 Gmail에도 반영하려면 <a class="more" data-gmail-connect>Gmail 다시 연결</a>을 눌러 '메일 수정' 권한을 허용하세요.`);
  if (mail.imapErr === "nokey") notes.push(`네이버·다음 메일을 보려면 <a class="more" data-open-mailsettings>메일 암호</a>를 입력하세요.`);
  if (mail.imapErr === "badkey") notes.push(`메일 암호가 MAIL_KEY와 다릅니다. <a class="more" data-open-mailsettings>다시 입력</a>`);
  if (mail.imapErr && !["nokey", "badkey", "none"].includes(mail.imapErr)) notes.push(`네이버·다음: ${esc(mail.imapErr)}`);
  for (const [acc, err] of Object.entries(mail.imap?.errors || {})) notes.push(`${esc(acc)}: ${esc(err)}`);
  const synced = mail.imap?.updatedAt ? `네이버·다음 ${dayLabel(kstDay(mail.imap.updatedAt))} ${timeFmt.format(new Date(mail.imap.updatedAt))} 동기화` : "";

  const prevLeft = $("#mailList .mfolders")?.scrollLeft || 0;
  $("#mailList").innerHTML = `
    ${folderBar}
    ${notes.length ? `<div class="mail-note">${notes.join("<br>")}</div>` : ""}
    ${list.length ? `<ul class="mlist">${list.map((it) => `
      <li class="${isUnread(it) ? "unread" : ""}${mail.sel === it.id ? " sel" : ""}" data-mail="${esc(it.id)}">
        <div class="m1"><span class="mfrom">${esc(it.from.name || it.from.addr)}</span><span class="mdate">${mailDate(it.date)}</span></div>
        <div class="msubj">${it.hasAtt ? "📎 " : ""}${esc(it.subject)}</div>
        <div class="msnip"><span class="sw" style="background:${PROVIDER[it.provider]?.color || "#8e8e93"}"></span>${folderLabel(it) ? `<span class="mfold">${esc(folderLabel(it))}</span>` : ""}${esc(it.snippet)}</div>
      </li>`).join("")}</ul>`
      : mail.loading ? "" : `<div class="empty">${mail.imapErr === "none" && !mail.gmail.token ? "연결된 메일 계정이 없습니다.<br>＋ Gmail 연결 또는 README의 네이버·다음 설정을 참고하세요." : mail.folder ? "이 폴더에 받아 온 메일이 없습니다." : "최근 7일 메일이 없습니다."}</div>`}
    ${list.length || mail.folder ? `<div class="mail-more"><button class="sm" data-mail-more${mailMoreBusy ? " disabled" : ""}>${mailMoreBusy ? "이전 메일 불러오는 중…" : "더 많은 메일 보기"}</button></div>` : ""}
    ${synced ? `<p class="help" style="text-align:center">${synced}</p>` : ""}`;
  const fbar = $("#mailList .mfolders");
  if (fbar) { fbar.scrollLeft = prevLeft; keepInView(fbar, fbar.querySelector(".on")); }
  hsUpdate();

  renderReader();
}

async function renderReader() {
  const box = $("#mailBox");
  const it = allMail().find((x) => x.id === mail.sel);
  box.classList.toggle("reading", !!it);
  if (!it) { $("#mailReader").innerHTML = `<div class="empty reader-empty">메일을 선택하세요</div>`; return; }
  const p = PROVIDER[it.provider] || PROVIDER.imap;
  const web = p.web(it);
  $("#mailReader").innerHTML = `
    <div class="rhead">
      <button class="sm back" data-mail-back>‹ 목록</button>
      <span style="flex:1"></span>
      <button class="sm" data-mail-images>${mail.showImages ? "이미지 숨기기" : "이미지 보기"}</button>
      ${web ? `<a class="sm btnish" href="${esc(web)}" target="_blank" rel="noopener">${esc(p.label)}에서 열기 ↗</a>` : ""}
    </div>
    <h2 class="rsubj">${esc(it.subject)}</h2>
    <div class="rmeta">
      <div class="avatar" style="background:${p.color}">${esc((it.from.name || it.from.addr || "?").trim().charAt(0).toUpperCase())}</div>
      <div><b>${esc(it.from.name || it.from.addr)}</b> <span class="muted">${esc(it.from.name ? `<${it.from.addr}>` : "")}</span>
        <div class="muted sm">${new Intl.DateTimeFormat("ko-KR", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" }).format(new Date(it.date))} · ${esc(p.label)} ${esc(it.account || "")}</div></div>
    </div>
    <div id="rbody"><div class="empty">본문을 불러오는 중…</div></div>`;

  if (!mail.read.has(it.id)) {
    const wasUnread = isUnread(it);
    mail.read.add(it.id);
    store.set("mailRead", JSON.stringify([...mail.read].slice(-500)));
    $$(`[data-mail="${CSS.escape(it.id)}"]`).forEach((li) => li.classList.remove("unread"));
    renderMailTabs(); renderHomeMail(); refreshFolderCounts();
    if (wasUnread) syncRead(it);
  }
  try {
    let body = mail.bodies.get(it.id);
    if (!body) {
      body = it.provider === "gmail" ? await gmailBody(it) : await openBox(await ghRaw(cfg.dataRepo, `mail/b/${it.id}.enc.json`));
      mail.bodies.set(it.id, body);
    }
    if (mail.sel !== it.id) return;
    const atts = body.attachments?.length
      ? `<div class="ratts">${body.attachments.map((a) => `<span class="chip">📎 ${esc(a.name)} <small class="muted">${a.size ? Math.max(1, Math.round(a.size / 1024)) + "KB" : ""}</small></span>`).join("")}</div>` : "";
    $("#rbody").innerHTML = `${atts}<iframe class="rframe" sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin" title="메일 본문"></iframe>`;
    const frame = $("#rbody iframe");
    const csp = mail.showImages
      ? "default-src 'none'; img-src * data: blob: http: https:; style-src 'unsafe-inline' * http: https:; font-src * data: http: https:"
      : "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:";
    const dark = matchMedia("(prefers-color-scheme: dark)").matches;
    const content = body.html || `<pre style="white-space:pre-wrap;font:inherit;margin:0">${esc(body.text || "(본문 없음)")}</pre>`;
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="referrer" content="no-referrer">
      <base target="_blank"><style>
        html,body{margin:0;padding:0;background:#fff;color:#1d1d1f;font:15px/1.6 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",sans-serif;word-break:break-word}
        body{padding:4px 2px} img{max-width:100%;height:auto} table{max-width:100%!important} a{color:#0071e3}
        ${dark ? "html{filter:invert(.92) hue-rotate(180deg)} img{filter:invert(1) hue-rotate(180deg)}" : ""}
      </style></head><body>${content}</body></html>`;
    const fit = () => { try { frame.style.height = Math.min(20000, frame.contentDocument.documentElement.scrollHeight + 8) + "px"; } catch {} };
    frame.onload = () => {
      fit();
      // 이미지가 늦게 뜨면 높이를 다시 맞춤
      try { frame.contentDocument.querySelectorAll("img").forEach((im) => im.addEventListener("load", fit)); } catch {}
    };
  } catch (e) {
    $("#rbody").innerHTML = `<div class="empty">본문을 열 수 없습니다: ${esc(e.message)}</div>`;
  }
}

$("#mailTabs").addEventListener("click", (e) => {
  if (e.target.closest("[data-gmail-connect]")) { gmailConnect().catch((err) => toast(err.message, 6000)); return; }
  const b = e.target.closest("[data-mfilter]");
  if (!b) return;
  mail.filter = b.dataset.mfilter; mail.folder = ""; store.set("mailFilter", mail.filter); renderMail();
});
$("#mailSearch").addEventListener("input", (e) => { mail.q = e.target.value; renderMail(); });
$("#mailList").addEventListener("click", (e) => {
  if (e.target.closest("[data-gmail-connect]")) { gmailConnect().catch((err) => toast(err.message, 6000)); return; }
  if (e.target.closest("[data-open-mailsettings]")) { openSettings(); $("#mailSettings").scrollIntoView({ block: "center" }); return; }
  const fb = e.target.closest("[data-mfolder]");
  if (fb) { mail.folder = fb.dataset.mfolder; mail.sel = null; renderMail(); return; }
  const li = e.target.closest("[data-mail]");
  if (!li) return;
  mail.sel = li.dataset.mail;
  $$("#mailList li.sel").forEach((x) => x.classList.remove("sel")); li.classList.add("sel");
  renderReader();
  if (matchMedia("(max-width: 1000px)").matches) window.scrollTo({ top: 0 });
});
$("#mailList").addEventListener("click", (e) => {
  const mb = e.target.closest("[data-mail-more]");
  if (mb && !mb.disabled) loadMoreMail(mb);
});
$("#mailReader").addEventListener("click", (e) => {
  if (e.target.closest("[data-mail-back]")) { mail.sel = null; renderMail(); return; }
  if (e.target.closest("[data-mail-images]")) { mail.showImages = !mail.showImages; store.set("mailImages", mail.showImages ? "1" : "0"); renderReader(); }
});
$("#mailRefresh").addEventListener("click", async () => {
  if (state.priv && mail.imap) {
    // 네이버·다음은 서버에서 다시 가져오도록 요청 (1~2분 소요)
    gh(cfg.dataRepo, "/actions/workflows/mail.yml/dispatches", { method: "POST", body: JSON.stringify({ ref: "main" }) })
      .then(() => {
        toast("네이버·다음 메일을 새로 가져오는 중입니다. 1~2분 뒤 자동 갱신됩니다.");
        const before = mail.imap?.updatedAt;
        pollFor(async () => { await loadImapMail(); return mail.imap; }, (d) => d?.updatedAt !== before, () => {}, "mail");
      }).catch((err) => toast(err.message, 6000));
  }
  await loadMail(true);
});
$("#saveGmailId").addEventListener("click", () => {
  const v = $("#gmailClientId").value.trim();
  mutate("메일 설정: Gmail 클라이언트 ID", (d) => { d.settings = { ...(d.settings || {}), gmailClientId: v }; })
    .then(() => toast("저장했습니다. 메일 탭에서 ＋ Gmail 연결을 누르세요."));
});
$("#saveMailKey").addEventListener("click", async () => {
  store.set("mailKey", $("#mailKeyInput").value || null);
  mail.key = null; toast("메일 암호를 저장했습니다.");
  await loadMail(true);
});
$("#saveCompanyMail").addEventListener("click", () => {
  const v = $("#companyMailUrl").value.trim();
  mutate("메일 설정: 회사 웹메일 주소", (d) => { d.settings = { ...(d.settings || {}), companyMailUrl: v }; })
    .then(() => toast("저장했습니다."));
});


// ---------- 가로 스크롤 줄 (탭·폴더) : 마우스 휠·드래그, 양끝 흐림 표시 ----------
function keepInView(bar, el) {
  if (!bar || !el) return;
  const l = el.getBoundingClientRect().left - bar.getBoundingClientRect().left + bar.scrollLeft, r = l + el.offsetWidth;
  if (l < bar.scrollLeft + 24) bar.scrollLeft = l - 24;
  else if (r > bar.scrollLeft + bar.clientWidth - 24) bar.scrollLeft = r - bar.clientWidth + 24;
}
function hsMark(el) {
  const max = el.scrollWidth - el.clientWidth;
  el.classList.toggle("fade-l", el.scrollLeft > 2);
  el.classList.toggle("fade-r", max > 2 && el.scrollLeft < max - 2);
}
function hsUpdate() { requestAnimationFrame(() => $$(".hs").forEach(hsMark)); }
document.addEventListener("scroll", (e) => { if (e.target.classList?.contains("hs")) hsMark(e.target); }, true);
window.addEventListener("resize", hsUpdate);
document.addEventListener("wheel", (e) => {
  const el = e.target.closest?.(".hs");
  if (!el || el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  e.preventDefault();
  el.scrollLeft += e.deltaY;
}, { passive: false });
let hsDrag = null;
document.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "mouse" || e.button !== 0) return;
  const el = e.target.closest(".hs");
  if (el && el.scrollWidth > el.clientWidth) hsDrag = { el, x: e.clientX, left: el.scrollLeft, moved: false };
});
document.addEventListener("pointermove", (e) => {
  if (!hsDrag) return;
  const dx = e.clientX - hsDrag.x;
  if (Math.abs(dx) > 5) { hsDrag.moved = true; hsDrag.el.classList.add("dragging"); }
  if (hsDrag.moved) hsDrag.el.scrollLeft = hsDrag.left - dx;
});
document.addEventListener("pointerup", () => {
  if (!hsDrag) return;
  const d = hsDrag; hsDrag = null;
  d.el.classList.remove("dragging");
  // 드래그했을 때는 손을 뗀 곳의 버튼이 눌리지 않게
  if (d.moved) document.addEventListener("click", (ev) => { ev.stopPropagation(); ev.preventDefault(); }, { capture: true, once: true });
});

// ---------- 로드 ----------
async function load(manual = false) {
  try {
    const [kws, news] = await Promise.all([
      loadPublic("keywords.json"),
      loadPublic("data/news.json").catch(() => ({ keywords: {} })),
      loadPrivate(),
      loadPublic("data/guide.json").then((g) => { state.guide = g; }).catch(() => {}),
    ]);
    state.keywords = kws; state.news = news;
    if (state.view === "mail") mail.loaded = false;
    await loadLiveCoins();
    renderAll();
    if (manual) toast("최신 데이터를 불러왔습니다.");
  } catch (err) {
    $("#list").innerHTML = $("#homeNews").innerHTML = `<div class="empty">불러오기 실패: ${esc(err.message)}</div>`;
  }
}

$("#reload").addEventListener("click", () => load(true));
window.addEventListener("hashchange", () => { const v = location.hash.slice(1); if (v && v !== state.view) go(v); });
window.addEventListener("pagehide", () => store.set("lastVisit", Date.now()));
let lastLoad = Date.now();
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && Date.now() - lastLoad > 60000) { lastLoad = Date.now(); load(); }
});

if (location.hash.length > 1) state.view = location.hash.slice(1);
renderAll();
load().then(() => {
  if (sessionStorage.getItem("justLoggedOut")) { sessionStorage.removeItem("justLoggedOut"); toast("로그아웃했습니다. 이 기기에 저장된 연결 정보를 모두 지웠어요.", 5000); }
  else if (store.get("gateJustIn")) { store.set("gateJustIn", null); toast(state.priv ? "구글 계정으로 로그인했습니다." : `로그인은 됐지만 개인 데이터를 열지 못했습니다: ${state.privError}`, 6000); }
  else if (store.get("gateError")) openSettings({ needConnect: true });
});
