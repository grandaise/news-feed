// My Dashboard 관문 (Cloudflare Worker)
// 구글 로그인 한 번으로 ① 비공개 저장소(my-data) 읽기·쓰기 ② Gmail 접근 토큰 발급 을 대신 처리한다.
//
// 흐름
//   1) 사이트 → GET /auth/login?return=<대시보드 주소>  → 구글 로그인 화면
//   2) 구글 → GET /auth/callback?code=…  → 허용된 이메일인지 확인 → 대시보드 주소#gate=<세션>
//   3) 사이트는 세션을 브라우저에 저장하고, 이후 요청에 Authorization: Bearer <세션>
//      · /gh/repos/{owner}/{repo}/contents|actions/…  → GitHub API (관문의 GitHub 토큰으로)
//      · /auth/gmail-token                            → Gmail 접근 토큰(1시간, 세션 안의 refresh token으로 새로 받음)
//      · /auth/me                                     → 로그인한 이메일
//
// 세션 = AES-GCM으로 암호화한 { email, rt(구글 refresh token), exp } — 서버에 따로 저장하지 않음(KV 불필요)
//
// Secrets (GitHub Secrets에 등록 → 배포 워크플로가 넣음)
//   GATE_GITHUB_TOKEN     fine-grained 토큰: news-feed·my-data의 Contents·Actions Read and write
//   GOOGLE_CLIENT_ID      구글 OAuth 클라이언트 ID (대시보드 Gmail 설정에 넣었던 것)
//   GOOGLE_CLIENT_SECRET  같은 클라이언트의 '클라이언트 보안 비밀번호'
//   ALLOWED_EMAIL         로그인을 허용할 구글 계정 (여러 개면 쉼표)
//   GATE_SESSION_SECRET   (선택) 세션 암호화 열쇠. 없으면 위 두 비밀 값으로 만든다 → 둘 중 하나를 바꾸면 모든 기기가 로그아웃됨

const SESSION_DAYS = 180;
const SCOPES = "openid email https://www.googleapis.com/auth/gmail.modify";

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get("Origin") || "";
    const cors = corsHeaders(env, origin);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    try {
      let res;
      if (url.pathname === "/auth/login") res = await login(url, env);
      else if (url.pathname === "/auth/callback") res = await callback(url, env);
      else if (url.pathname === "/auth/me") res = json(await me(req, env));
      else if (url.pathname.startsWith("/gh/")) res = await ghProxy(req, url, env);
      else if (url.pathname === "/auth/gmail-token") res = json(await gmailToken(req, env));
      else if (url.pathname === "/") res = new Response("My Dashboard gate: ok", { headers: { "content-type": "text/plain; charset=utf-8" } });
      else res = json({ error: "not found" }, 404);
      return withHeaders(res, cors);
    } catch (e) {
      const status = e.status || 500;
      return withHeaders(json({ error: e.message || String(e) }, status), cors);
    }
  },
};

// ---------- 공통 ----------
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8" } });
const fail = (status, message) => Object.assign(new Error(message), { status });
const list = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);

function corsHeaders(env, origin) {
  const ok = list(env.ALLOWED_ORIGINS).includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin) && env.ALLOW_LOCALHOST === "1";
  return ok ? {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, X-GitHub-Api-Version",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  } : { Vary: "Origin" };
}
function withHeaders(res, extra) {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(extra)) h.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
function returnOk(env, ret) {
  try {
    const u = new URL(ret);
    return list(env.ALLOWED_ORIGINS).includes(u.origin) || (env.ALLOW_LOCALHOST === "1" && u.hostname === "localhost");
  } catch { return false; }
}

// ---------- 암호화 (세션·state) ----------
const te = new TextEncoder(), td = new TextDecoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
let keyCache;
async function aesKey(env) {
  const secret = env.GATE_SESSION_SECRET || (env.GOOGLE_CLIENT_SECRET && env.GATE_GITHUB_TOKEN ? `${env.GOOGLE_CLIENT_SECRET}:${env.GATE_GITHUB_TOKEN}` : "");
  if (secret.length < 16) throw fail(500, "관문 비밀 값(GOOGLE_CLIENT_SECRET, GATE_GITHUB_TOKEN)이 등록되지 않았습니다.");
  if (keyCache?.s === secret) return keyCache.k;
  const raw = await crypto.subtle.digest("SHA-256", te.encode("mydash-gate-session:" + secret));
  const k = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  keyCache = { s: secret, k };
  return k;
}
async function seal(env, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), te.encode(JSON.stringify(obj)));
  return b64u(iv) + "." + b64u(ct);
}
async function open(env, token) {
  const [iv, ct] = String(token || "").split(".");
  if (!iv || !ct) return null;
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(iv) }, await aesKey(env), unb64u(ct));
    return JSON.parse(td.decode(pt));
  } catch { return null; }
}

// ---------- 로그인 ----------
async function login(url, env) {
  const ret = url.searchParams.get("return") || "";
  if (!returnOk(env, ret)) throw fail(400, "돌아갈 주소가 허용 목록에 없습니다.");
  if (!env.GOOGLE_CLIENT_ID) throw fail(500, "GOOGLE_CLIENT_ID가 등록되지 않았습니다.");
  const state = await seal(env, { ret, t: Date.now(), n: crypto.randomUUID() });
  const q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: `${url.origin}/auth/callback`,
    response_type: "code",
    scope: SCOPES,
    access_type: "offline", // refresh token → 1시간마다 다시 로그인할 필요 없음
    prompt: "consent",       // 매번 refresh token을 받도록 (로그인은 180일에 한 번 정도)
    include_granted_scopes: "true",
    state,
  });
  return Response.redirect(`${env.GOOGLE_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth"}?${q}`, 302); // GOOGLE_AUTH_URL은 테스트용
}

async function callback(url, env) {
  const st = await open(env, url.searchParams.get("state"));
  if (!st || Date.now() - st.t > 10 * 60 * 1000 || !returnOk(env, st.ret)) throw fail(400, "로그인 요청이 만료되었습니다. 대시보드에서 다시 로그인해 주세요.");
  const back = (hash) => Response.redirect(`${st.ret.split("#")[0]}#${hash}`, 302);
  if (url.searchParams.get("error")) return back(`gate_error=${encodeURIComponent(url.searchParams.get("error"))}`);
  const tok = await googleToken(env, {
    grant_type: "authorization_code",
    code: url.searchParams.get("code") || "",
    redirect_uri: `${url.origin}/auth/callback`,
  });
  // id_token은 구글 토큰 서버에서 TLS로 직접 받은 것이라 서명 검증 없이 내용만 읽어도 됨
  const idp = JSON.parse(td.decode(unb64u((tok.id_token || "").split(".")[1] || "")) || "{}");
  const email = String(idp.email || "").toLowerCase();
  if (idp.aud !== env.GOOGLE_CLIENT_ID || !idp.email_verified) return back("gate_error=bad_token");
  if (!list(env.ALLOWED_EMAIL).map((x) => x.toLowerCase()).includes(email)) return back("gate_error=not_allowed");
  const gmail = String(tok.scope || "").includes("gmail.modify");
  const session = await seal(env, { email, rt: tok.refresh_token || null, gmail, exp: Date.now() + SESSION_DAYS * 86400e3 });
  return back(`gate=${session}`);
}

async function googleToken(env, params) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET || "", ...params }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw fail(res.status === 400 || res.status === 401 ? 401 : 502, `구글 인증 실패: ${d.error_description || d.error || res.status}`);
  return d;
}

async function session(req, env) {
  const tok = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const s = await open(env, tok);
  if (!s || !s.email || s.exp < Date.now()) throw fail(401, "로그인이 필요합니다.");
  // 허용 목록에서 빠진 계정은 세션이 남아 있어도 막음
  if (!list(env.ALLOWED_EMAIL).map((x) => x.toLowerCase()).includes(s.email)) throw fail(401, "허용되지 않은 계정입니다.");
  return s;
}

async function me(req, env) {
  const s = await session(req, env);
  return { email: s.email, gmail: !!(s.rt && s.gmail), exp: s.exp };
}

// ---------- GitHub ----------
async function ghProxy(req, url, env) {
  await session(req, env);
  const m = url.pathname.match(/^\/gh\/repos\/([^/]+\/[^/]+)(\/(contents|actions)\/.*)$/);
  if (!m) throw fail(403, "허용되지 않은 경로입니다.");
  const [, repo, rest] = m;
  if (!list(env.ALLOWED_REPOS).includes(repo)) throw fail(403, "허용되지 않은 저장소입니다.");
  if (!["GET", "PUT", "POST"].includes(req.method)) throw fail(405, "허용되지 않은 요청입니다.");
  if (req.method === "POST" && !/^\/actions\/workflows\/[^/]+\/dispatches$/.test(rest)) throw fail(403, "허용되지 않은 요청입니다.");
  if (!env.GATE_GITHUB_TOKEN) throw fail(500, "GATE_GITHUB_TOKEN이 등록되지 않았습니다.");
  const res = await fetch(`https://api.github.com/repos/${repo}${rest}${url.search}`, {
    method: req.method,
    headers: {
      Authorization: `Bearer ${env.GATE_GITHUB_TOKEN}`,
      Accept: req.headers.get("Accept") || "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "mydash-gate",
      ...(req.method !== "GET" ? { "content-type": "application/json" } : {}),
    },
    body: req.method === "GET" ? undefined : await req.text(),
  });
  // 관문 자신의 토큰 문제는 사이트가 '다시 로그인'으로 오해하지 않게 502로 바꿔 전달
  if (res.status === 401) return json({ message: "관문의 GitHub 토큰이 잘못되었거나 만료되었습니다. GATE_GITHUB_TOKEN을 새로 등록해 주세요." }, 502);
  const h = new Headers();
  for (const k of ["content-type", "etag"]) if (res.headers.get(k)) h.set(k, res.headers.get(k));
  h.set("Cache-Control", "no-store");
  return new Response(res.body, { status: res.status, headers: h });
}

// ---------- Gmail ----------
// 사이트가 Gmail API를 직접 부르도록 1시간짜리 접근 토큰만 건네준다 (지금까지와 같은 방식, 대신 구글 창이 다시 뜨지 않음)
async function gmailToken(req, env) {
  const s = await session(req, env);
  if (!s.rt || !s.gmail) throw fail(403, "Gmail 권한이 없습니다. 대시보드에서 다시 로그인해 주세요.");
  let tok;
  try { tok = await googleToken(env, { grant_type: "refresh_token", refresh_token: s.rt }); }
  catch { throw fail(403, "Gmail 연결이 만료되었습니다. 대시보드에서 다시 로그인해 주세요."); }
  return { access_token: tok.access_token, expires_in: tok.expires_in || 3600, scope: tok.scope || "" };
}
