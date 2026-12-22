/* 파트 WBS → 마이홈간트(LIVART WORKS) 전송. 파트 WBS에서만 씀.
   - 마이홈간트 계정으로 로그인한 사람의 권한으로 저장함(비밀번호는 저장하지 않음)
   - 파트 WBS 프로젝트 1개 = 마이홈간트 프로젝트 1개. 문서 번호가 p-wbs-… 인 것만 만들고 고침 → 기존 마이홈간트 프로젝트는 건드리지 않음
   - 분류 = 대분류, 작업 분류 = 중분류, 업무 = 소분류(담당자 칸이 소분류에만 있음)
   - 각 작업의 wbsBase = 마지막으로 보낸 값. 파트 WBS에서 바뀐 칸만 고쳐서, 마이홈간트에서 고친 칸·첨부·체크리스트는 남김
   - 파트 WBS에서 지운 업무는 마이홈간트에서 지우지 않고 건수만 알림 */
const V = "13.5.0";
const BASE = "https://www.gstatic.com/firebasejs/" + V + "/";
/* Firebase 웹 앱 설정값(비밀번호 아님). 접근 제한은 마이홈간트 쪽 보안 규칙이 함 */
const CONFIG = {
  apiKey: "AIzaSyAcoPcmEu6aT6gab5PYvZev_d34YU2O1xE",
  authDomain: "newcadwbs.firebaseapp.com",
  projectId: "newcadwbs",
  appId: "1:637945218653:web:1f7b895cc36862ff292fb4"
};
const MAX = 900 * 1024; /* Firestore 문서 한도 1MB보다 조금 작게 */
export const docId = pid => "p-wbs-" + pid;

/* ---------- 변환 (네트워크 없이 계산만) ---------- */
const COLOR = {"사이트 구축": "blue", "서비스 개선": "indigo", "콘텐츠 제작": "orange", "기타 업무": "emerald"};
const STAGES = ["기획", "디자인", "퍼블", "개발", "기타"];
const PROGRESS = {"예정": 0, "보류": 0, "제작중": 30, "진행중": 30, "검토대기": 50, "검토중": 70, "수정중": 80, "완료": 100};
const MARK = "── 파트WBS에서 가져온 정보 ──";
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const day = v => { const m = /^\d{4}-\d{2}-\d{2}/.exec(String(v || "")); return m ? m[0] : ""; };
const owners = s => [...new Set(String(s || "").split(/[,，\/·]/).map(x => x.trim()).filter(Boolean))];
const lines = a => a.filter(([, v]) => String(v || "").trim()).map(([k, v]) => k + ": " + String(v).trim()).join("\n");
const minOf = a => a.reduce((m, x) => (!m || x < m ? x : m), "");
const maxOf = a => a.reduce((m, x) => (!m || x > m ? x : m), "");

function put(node, vals) {
  const base = node.wbsBase || (node.wbsBase = {});
  for (const k of Object.keys(vals)) if (!same(vals[k], base[k])) {
    if (k === "description") { /* 표시 줄 위에 마이홈간트에서 적은 메모는 남김 */
      const own = String(node.description || "").split(MARK)[0].trim();
      node.description = [own, vals[k] && MARK + "\n" + vals[k]].filter(Boolean).join("\n\n");
    } else node[k] = vals[k];
    base[k] = vals[k];
  }
}
const make = (id, parentId, level) => ({id, parentId, level, title: "", assignee: "", startDate: "", endDate: "", progress: 0, description: "",
  substeps: [], attachments: [], colorId: "indigo", color: ["bg-indigo-600", "bg-indigo-500", "bg-indigo-400"][level], children: []});
/* 상위 작업의 일정·진행률·완료는 아래 작업에서 계산 */
function rollup(node, today) {
  const kids = node.children || [], dated = kids.filter(k => !k.unscheduled);
  const base = node.wbsBase || {}; /* 날짜가 없으면 처음 보낸 날을 유지 */
  const all = kids.length > 0 && kids.every(k => k.completed);
  put(node, {
    startDate: minOf(dated.map(k => k.startDate).filter(Boolean)) || base.startDate || today,
    endDate: maxOf(dated.map(k => k.endDate).filter(Boolean)) || base.endDate || today,
    progress: kids.length ? Math.round(kids.reduce((s, k) => s + (Number(k.progress) || 0), 0) / kids.length) : 0,
    completed: all
  });
  if (node.completed) node.completedAt = node.completedAt || maxOf(kids.map(k => k.completedAt).filter(Boolean)) || today; else delete node.completedAt;
}

export function merge(tree, project, tasks, today, codeOf = () => "") {
  const roots = JSON.parse(JSON.stringify(Array.isArray(tree) ? tree : []));
  const at = new Map();
  const walk = (list, parent) => list.forEach(n => { at.set(n.id, {n, list, parent}); if (Array.isArray(n.children)) walk(n.children, n); });
  walk(roots, null);
  const n = {add: 0, upd: 0, same: 0, gone: 0};

  const catId = "wbs-c-" + project.id;
  if (!at.has(catId)) { const c = make(catId, null, 0); roots.push(c); at.set(catId, {n: c, list: roots, parent: null}); }
  const cat = at.get(catId).n; cat.children = cat.children || [];
  const cname = project.category || "기타 업무";
  put(cat, {title: cname, colorId: COLOR[cname] || "emerald",
    description: lines([["메모", project.note], ["링크", project.link], ["주관부서", project.dept], ["구분", project.area], ["연도", project.year]])});

  const stageNode = st => {
    const id = "wbs-s-" + project.id + "-" + st;
    if (!at.has(id)) { const s = make(id, catId, 1); cat.children.push(s); at.set(id, {n: s, list: cat.children, parent: cat}); }
    const s = at.get(id).n; s.children = s.children || []; put(s, {title: st, colorId: cat.colorId}); return s;
  };
  const touched = new Set();
  const sorted = [...tasks].sort((a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage) || (day(a.due) || "9").localeCompare(day(b.due) || "9") || (a.seq || 0) - (b.seq || 0));
  for (const t of sorted) {
    const st = STAGES.includes(t.stage) ? t.stage : "기타", id = "wbs-t-" + t.id;
    let e = at.get(id), before = e ? JSON.stringify(e.n) : null, moved = false;
    if (!e || (e.n.wbsBase || {}).stage !== st) {
      const s = stageNode(st), node = e ? e.n : make(id, s.id, 2);
      if (!e) delete node.children;
      if (e) { e.list.splice(e.list.indexOf(node), 1); if (e.parent) touched.add(e.parent); moved = true; }
      node.parentId = s.id; s.children.push(node);
      e = {n: node, list: s.children, parent: s}; at.set(id, e);
      node.wbsBase = {...(node.wbsBase || {}), stage: st};
    }
    if (e.parent) touched.add(e.parent);
    const node = e.n, a = day(t.start), b = day(t.due), who = owners(t.owner), done = t.status === "완료";
    const d0 = (a || b) ? "" : (node.wbsBase.unscheduled && node.wbsBase.startDate) || today;
    put(node, {title: t.title || "이름 없음", assignee: who.join(", "), assignees: who, colorId: cat.colorId,
      startDate: a || b || d0, endDate: b || a || d0, unscheduled: !a && !b,
      progress: PROGRESS[t.status] || 0, completed: done,
      description: lines([["메모", t.note], ["진행상태", t.status || "예정"], ["링크", t.link], ["출처", t.source], ["업무번호", codeOf(t)]])});
    if (node.completed) node.completedAt = node.completedAt || (node.endDate < today ? node.endDate : today); else delete node.completedAt;
    if (before === null) n.add++; else if (moved || before !== JSON.stringify(node)) n.upd++; else n.same++;
  }
  /* 이 기능이 만든 중분류가 비었으면 정리 (첨부·체크리스트가 있으면 남김) */
  cat.children = cat.children.filter(s => !(String(s.id).startsWith("wbs-s-") && !(s.children || []).length && !(s.substeps || []).length && !(s.attachments || []).length && !s.description));
  cat.children.forEach(s => { if (touched.has(s)) rollup(s, today); });
  rollup(cat, today);
  const want = new Set(tasks.map(t => "wbs-t-" + t.id));
  for (const id of at.keys()) if (String(id).startsWith("wbs-t-") && !want.has(id)) n.gone++;
  return {tree: roots, n};
}

/* ---------- 로그인·저장 ---------- */
let A, F, auth, db;
export async function init() {
  if (db) return;
  const [appM, authM, fsM] = await Promise.all([import(BASE + "firebase-app.js"), import(BASE + "firebase-auth.js"), import(BASE + "firebase-firestore.js")]);
  A = authM; F = fsM;
  const app = appM.getApps().find(a => a.name === "gantt") || appM.initializeApp(CONFIG, "gantt");
  auth = A.getAuth(app); db = F.getFirestore(app);
  await auth.authStateReady();
}
export const user = () => auth && auth.currentUser;
export const signIn = (email, pw) => A.signInWithEmailAndPassword(auth, email.trim(), pw);
export const signOut = () => A.signOut(auth);

/* 이미 보낸 프로젝트: 문서 번호 → 이름 */
export async function sent() {
  const s = await F.getDocs(F.query(F.collection(db, "shared-projects"), F.where("members", "array-contains", user().uid)));
  return new Map(s.docs.filter(d => d.id.startsWith("p-wbs-")).map(d => [d.id, d.data().name]));
}
export async function send(project, tasks, exists, today, codeOf) {
  const uid = user().uid, ref = F.doc(db, "shared-projects", docId(project.id));
  const pack = tree => {
    const s = JSON.stringify(tree);
    if (new Blob([s]).size > MAX) throw new Error("업무가 너무 많아 한 프로젝트에 담을 수 없습니다.");
    /* by에 표시를 붙임: 같은 계정으로 열어 둔 마이홈간트 창도 새 내용을 받게 해서, 그 창이 예전 내용으로 덮어쓰지 않게 함 */
    return {tasksData: s, tasksUpdatedAt: new Date(), tasksUpdatedBy: "wbs:" + uid};
  };
  if (!exists) {
    const r = merge([], project, tasks, today, codeOf), at = new Date();
    await F.setDoc(ref, {id: ref.id, name: project.name, owner: uid, members: [uid], createdAt: at, updatedAt: at, ...pack(r.tree)});
    return {...r.n, created: true};
  }
  /* 읽고 합치고 쓰는 사이에 누가 저장하면 처음부터 다시 함 */
  return F.runTransaction(db, async tx => {
    const v = (await tx.get(ref)).data() || {};
    let tree = [];
    if (v.tasksData) { try { tree = JSON.parse(v.tasksData); } catch (e) { throw new Error("마이홈간트의 기존 내용을 읽지 못해 보내지 않았습니다."); } }
    const r = merge(tree, project, tasks, today, codeOf);
    const ch = v.name !== project.name ? {name: project.name, updatedAt: new Date()} : {};
    if (!same(tree, r.tree)) Object.assign(ch, pack(r.tree));
    if (Object.keys(ch).length) tx.update(ref, ch);
    return {...r.n, created: false};
  });
}
