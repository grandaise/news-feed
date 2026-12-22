/* 파트 WBS 공통 모듈: Firebase 로그인 + Firestore 읽기·쓰기 + 개인 WBS → 파트 WBS 단방향 동기화
   개인 WBS(/wbs/)와 파트 WBS(/wbs-team/)가 함께 씀. 데이터는 Firestore에만 있고 이 저장소에는 없음. */
import {firebaseConfig} from "./firebase-config.js?v=202612221600";

const V = "13.5.0";
const BASE = "https://www.gstatic.com/firebasejs/" + V + "/";
const COLS = ["projects", "tasks"];
/* 동기화하지 않는 칸: 문서 관리용이거나 개인 화면에서만 쓰는 값 */
const SKIP = new Set(["id", "team", "_base", "origin", "updatedBy"]);

let A, F, app, auth, db;

export const configured = () => !!(firebaseConfig && firebaseConfig.apiKey);

export async function init() {
  if (app && A && auth) return;
  if (!configured()) throw new Error("파트 WBS가 아직 설정되지 않았습니다.");
  const [appM, authM, fsM] = await Promise.all([
    import(BASE + "firebase-app.js"), import(BASE + "firebase-auth.js"), import(BASE + "firebase-firestore.js")]);
  A = authM; F = fsM;
  app = appM.getApps().length ? appM.getApp() : appM.initializeApp(firebaseConfig);
  auth = A.getAuth(app);
  db = F.getFirestore(app);
  const emu = new URLSearchParams(location.search).get("emu");
  if (emu && location.hostname === "localhost") {
    A.connectAuthEmulator(auth, "http://localhost:9099", {disableWarnings: true});
    F.connectFirestoreEmulator(db, "localhost", 8080);
  }
  try { auth.languageCode = "ko"; } catch (e) {}
}

/* ---------- 로그인 ---------- */
export function onUser(cb) { return A.onAuthStateChanged(auth, cb); }
export const currentUser = () => auth && auth.currentUser;
export const emailOf = u => String((u && u.email) || "").toLowerCase();

const AUTH_MSG = {
  "auth/invalid-email": "이메일 주소 형식이 올바르지 않습니다.",
  "auth/missing-password": "비밀번호를 입력해 주세요.",
  "auth/weak-password": "비밀번호는 6자 이상이어야 합니다.",
  "auth/email-already-in-use": "이미 가입된 이메일입니다. '로그인'을 눌러 주세요.",
  "auth/invalid-credential": "이메일 또는 비밀번호가 맞지 않습니다.",
  "auth/wrong-password": "이메일 또는 비밀번호가 맞지 않습니다.",
  "auth/user-not-found": "가입되지 않은 이메일입니다. '처음이에요'로 계정을 만들어 주세요.",
  "auth/too-many-requests": "시도가 너무 많습니다. 잠시 뒤 다시 해 주세요.",
  "auth/popup-closed-by-user": "로그인 창이 닫혔습니다.",
  "auth/popup-blocked": "팝업이 막혔습니다. 브라우저에서 팝업을 허용해 주세요.",
  "auth/unauthorized-domain": "이 주소는 Firebase 승인된 도메인에 등록되지 않았습니다.",
  "auth/network-request-failed": "네트워크 연결을 확인해 주세요.",
  "permission-denied": "권한이 없습니다. 관리자에게 팀원 등록을 요청하세요."
};
export const errMsg = e => AUTH_MSG[e && e.code] || (e && e.message) || String(e);
const wrap = p => p.catch(e => { throw Object.assign(new Error(errMsg(e)), {code: e && e.code}); });

/* 로그인 함수를 부를 때 준비가 안 돼 있으면 다시 준비함 */
const ready = async () => { if (!A || !auth) await init(); };
export const signIn = async (email, pw) => { await ready(); return wrap(A.signInWithEmailAndPassword(auth, email.trim(), pw)); };
export async function signUp(email, pw) {
  await ready();
  const c = await wrap(A.createUserWithEmailAndPassword(auth, email.trim(), pw));
  await wrap(A.sendEmailVerification(c.user, {url: location.href.split("#")[0].split("?")[0]}));
  return c.user;
}
export const resendVerify = () => wrap(A.sendEmailVerification(auth.currentUser, {url: location.href.split("#")[0].split("?")[0]}));
export const resetPw = async email => { await ready(); return wrap(A.sendPasswordResetEmail(auth, email.trim())); };
/* 메일 인증 직후에는 로그인 토큰을 새로 받아야 보안 규칙이 '인증됨'으로 봄 */
export const reloadUser = () => wrap(auth.currentUser.reload().then(() => auth.currentUser.getIdToken(true))).then(() => auth.currentUser);
/* 구글 로그인은 팝업으로만 함. 현재 창 이동(redirect) 방식은 로그인 처리 주소(firebaseapp.com)와 이 사이트 주소가 달라서
   휴대폰 브라우저·카카오톡 안 브라우저에서 "missing initial state" 오류가 나므로 쓰지 않음 */
export const inApp = () => /KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|Line\/|DaumApps|everytimeApp|; wv\)/i.test(navigator.userAgent);
/* 휴대폰용 Google 로그인: Google이 직접 주는 로그인 표(ID 토큰)로 Firebase에 로그인.
   firebaseapp.com 중간 페이지를 거치지 않아서 iPhone Chrome 등에서 나는 "missing initial state" 오류를 피함.
   Google Cloud 콘솔의 OAuth 웹 클라이언트에 https://grandaise.github.io 가 승인된 자바스크립트 원본으로 등록돼 있어야 함 */
export const GOOGLE_CLIENT_ID = "57837542302-bjvrepne6uqs16te9tajq0fm4iehh800.apps.googleusercontent.com";
export async function googleIdToken(idToken) {
  await ready();
  return wrap(A.signInWithCredential(auth, A.GoogleAuthProvider.credential(idToken)));
}
export async function googleSignIn() {
  if (inApp()) throw Object.assign(new Error("앱 안의 브라우저에서는 Google 로그인이 안 됩니다. Safari나 Chrome에서 열거나, 이메일과 비밀번호로 로그인해 주세요."), {code: "inapp"});
  await ready();
  const p = new A.GoogleAuthProvider();
  p.setCustomParameters({prompt: "select_account"});
  try { return await A.signInWithPopup(auth, p); }
  catch (e) {
    if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment", "auth/web-storage-unsupported"].includes(e && e.code))
      throw Object.assign(new Error("이 브라우저에서는 Google 로그인 창을 열 수 없습니다. 팝업을 허용하거나, 이메일과 비밀번호로 로그인해 주세요."), {code: e.code});
    throw Object.assign(new Error(errMsg(e)), {code: e && e.code});
  }
}
export const signOut = () => A.signOut(auth);

/* ---------- 권한 ---------- */
/* 관리자 이메일은 Firestore 보안 규칙과 meta/access 문서에 있음(이 공개 코드에는 없음) */
export async function access(retry) {
  const me = emailOf(auth.currentUser);
  let owner = "";
  try { const m = await F.getDoc(F.doc(db, "meta", "access")); owner = String((m.data() || {}).owner || "").toLowerCase(); }
  catch (e) {
    if (e.code !== "permission-denied") throw e;
    if (retry) return {member: false, owner: false};
    await auth.currentUser.getIdToken(true); /* 토큰이 오래됐을 수 있어 한 번 새로 받아 다시 확인 */
    return access(true);
  }
  return {member: true, owner: !!me && me === owner};
}
export async function claimOwner() { /* 보안 규칙이 관리자만 허용 */
  await F.setDoc(F.doc(db, "meta", "access"), {owner: emailOf(auth.currentUser), updatedAt: new Date().toISOString()}, {merge: true});
}

/* ---------- 팀원 ---------- */
export async function listMembers() {
  const s = await F.getDocs(F.collection(db, "members"));
  return s.docs.map(d => ({email: d.id, ...d.data()})).sort((a, b) => a.email.localeCompare(b.email));
}
export const addMember = (email, name) => F.setDoc(F.doc(db, "members", email.trim().toLowerCase()), {name: name || "", addedAt: new Date().toISOString()});
export const removeMember = email => F.deleteDoc(F.doc(db, "members", email));

/* ---------- 데이터 ---------- */
const docsOf = s => s.docs.map(d => ({...d.data(), id: d.id}));
export async function loadAll() {
  const [p, t] = await Promise.all(COLS.map(c => F.getDocs(F.collection(db, c))));
  return {projects: docsOf(p), tasks: docsOf(t)};
}
/* 실시간 반영: 두 모음 중 하나라도 바뀌면 전체를 다시 넘김 */
export function watch(cb, onErr) {
  const cur = {projects: null, tasks: null};
  const un = COLS.map(c => F.onSnapshot(F.collection(db, c), s => {
    cur[c] = docsOf(s);
    if (cur.projects && cur.tasks) cb({projects: cur.projects, tasks: cur.tasks}, s.metadata.hasPendingWrites);
  }, e => onErr && onErr(Object.assign(new Error(errMsg(e)), {code: e.code}))));
  return () => un.forEach(f => f());
}

const clean = v => (v === undefined ? null : v);
const same = (a, b) => JSON.stringify(clean(a)) === JSON.stringify(clean(b));

/* ops: [{col,id,data,merge}] 또는 [{col,id,del:true}] → 450개씩 나눠 한 번에 씀 */
export async function commit(ops) {
  for (let i = 0; i < ops.length; i += 450) {
    const b = F.writeBatch(db);
    for (const o of ops.slice(i, i + 450)) {
      const ref = F.doc(db, o.col, o.id);
      if (o.del) b.delete(ref); else b.set(ref, o.data, {merge: !!o.merge});
    }
    await b.commit();
  }
  return ops.length;
}

/* 팀 화면의 저장: 바뀐 문서의 바뀐 칸만 씀(다른 팀원이 동시에 고친 다른 칸을 덮지 않도록) */
export async function saveDiff(before, after, who) {
  const ops = [];
  const at = new Date().toISOString();
  for (const col of COLS) {
    const old = new Map(before[col].map(x => [x.id, x]));
    const now = new Map(after[col].map(x => [x.id, x]));
    for (const [id, x] of now) {
      const o = old.get(id);
      if (!o) { const {id: _, ...data} = x; ops.push({col, id, data: {...data, origin: data.origin || "team", updatedBy: who}}); continue; }
      const ch = {};
      for (const k of new Set([...Object.keys(x), ...Object.keys(o)])) if (k !== "id" && k !== "_base" && !same(x[k], o[k])) ch[k] = clean(x[k]);
      if (Object.keys(ch).length) ops.push({col, id, data: {...ch, updatedBy: who}, merge: true});
    }
    for (const [id, o] of old) if (!now.has(id)) {
      ops.push({col, id, del: true});
      /* 개인 WBS에서 온 항목을 팀에서 지우면 다음 동기화 때 되살아나지 않게 표시 */
      if (o.origin === "personal") ops.push({col: "gone", id, data: {col, at, by: who}});
    }
  }
  return commit(ops);
}

/* ---------- 개인 WBS → 파트 WBS 단방향 동기화 ----------
   - 공유 대상: team:true 인 프로젝트와 그 안의 모든 업무, team:true 인 프로젝트 없는 업무
   - 팀 문서의 _base = 개인 WBS에서 마지막으로 보낸 값. 개인 값이 _base와 다른 칸만 팀 문서에 씀
     → 개인 쪽에서 안 바뀐 칸은 팀원이 고친 값이 그대로 남음
   - 개인 WBS에서 지운(또는 공유를 끈) 항목은 팀에서도 지움. 팀원이 지운 항목은 되살리지 않음 */
const pick = x => { const o = {}; for (const k of Object.keys(x)) if (!SKIP.has(k)) o[k] = clean(x[k]); return o; };
export function shared(personal) {
  const pids = new Set((personal.projects || []).filter(p => p.team).map(p => p.id));
  return {
    projects: (personal.projects || []).filter(p => pids.has(p.id)),
    tasks: (personal.tasks || []).filter(t => t.projectId ? pids.has(t.projectId) : !!t.team)
  };
}
export async function syncPersonal(personal, who) {
  const src = shared(personal);
  /* 다른 기기에서 더 최근 내용을 이미 보냈다면, 예전 데이터를 가진 이 기기는 보내지 않음 */
  const metaRef = F.doc(db, "meta", "sync");
  const last = (await F.getDoc(metaRef)).data() || {};
  if (personal.updatedAt && last.at && personal.updatedAt < last.at) return {add: 0, upd: 0, del: 0, skipped: true};
  const [team, goneS] = await Promise.all([loadAll(), F.getDocs(F.collection(db, "gone"))]);
  const gone = new Set(goneS.docs.map(d => d.id));
  const ops = [], at = new Date().toISOString();
  const n = {add: 0, upd: 0, del: 0};
  for (const col of COLS) {
    const cur = new Map(team[col].map(x => [x.id, x]));
    const want = new Set(src[col].map(x => x.id));
    for (const x of src[col]) {
      if (gone.has(x.id)) continue;
      const f = pick(x), d = cur.get(x.id);
      if (!d) { ops.push({col, id: x.id, data: {...f, origin: "personal", updatedBy: who, _base: f}}); n.add++; continue; }
      const base = d._base || {};
      const ch = {}, chBase = {};
      for (const k of new Set([...Object.keys(f), ...Object.keys(base)])) {
        if (!same(f[k], base[k])) { ch[k] = clean(f[k]); chBase[k] = clean(f[k]); }
      }
      if (Object.keys(ch).length) { ops.push({col, id: x.id, data: {...ch, updatedBy: who, _base: chBase}, merge: true}); n.upd++; }
    }
    /* 안전장치: 개인 데이터가 비어 보이면(불러오기 실패 등) 지우지 않음 */
    if (!src.projects.length) continue;
    for (const d of team[col]) if (d.origin === "personal" && !want.has(d.id)) { ops.push({col, id: d.id, del: true}); n.del++; }
  }
  /* 지워진 프로젝트 안에 팀원이 만든 업무도 함께 정리 */
  const delP = new Set(ops.filter(o => o.del && o.col === "projects").map(o => o.id));
  if (delP.size) for (const t of team.tasks) if (delP.has(t.projectId) && !ops.some(o => o.del && o.id === t.id)) { ops.push({col: "tasks", id: t.id, del: true}); n.del++; }
  await commit(ops);
  if (personal.updatedAt) await F.setDoc(metaRef, {at: personal.updatedAt, by: who, syncedAt: at});
  return {...n, at};
}
