#!/usr/bin/env python3
"""개인 WBS(wbs/index.html)를 바탕으로 파트 WBS(wbs-team/index.html)를 만든다.

개인 WBS 화면을 고친 뒤 이 스크립트를 다시 돌리면 파트 WBS에도 같은 화면 변경이 들어간다.
바뀌는 것: 제목, 시스템 메뉴(→ 계정 메뉴), 저장 방식(GitHub → Firebase), 로그인 화면, 업무 번호(T-),
개인 WBS 전용 기능(파트 공유 버튼·동기화 버튼) 제거.
    python3 dev/build-team-wbs.py
"""
import pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
src = (ROOT / "wbs/index.html").read_text(encoding="utf-8")
out = src


def sub(old, new, count=1, regex=False):
    global out
    if regex:
        out, n = re.subn(old, new, out, count=count, flags=re.S)
    else:
        n = out.count(old)
        out = out.replace(old, new, count if count else -1)
    if n == 0:
        sys.exit("찾지 못함: " + (old[:80] if isinstance(old, str) else str(old)))


# 1) 제목
sub("<title>WBS</title>", "<title>파트 WBS</title>")
sub('<meta name="apple-mobile-web-app-title" content="WBS">', '<meta name="apple-mobile-web-app-title" content="파트 WBS">')
sub(r'<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="currentColor"/>(?:<rect [^>]*/>)+</svg><span>WBS</span><svg class="sys-chev"',
    '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#5e5ce6"/><rect x="7" y="8" width="12" height="4" rx="2" fill="#fff"/><rect x="11" y="14" width="13" height="4" rx="2" fill="#fff" fill-opacity=".8"/><rect x="15" y="20" width="10" height="4" rx="2" fill="#fff" fill-opacity=".6"/></svg><span>파트 WBS</span><svg class="sys-chev"', regex=True)
sub('title="시스템 바꾸기"', 'title="계정 메뉴"')

# 탭 아이콘: 개인 WBS와 같은 모양, 보라색
sub('<link rel="icon" href="../favicon.svg" type="image/svg+xml">', '<link rel="icon" href="favicon.svg?v=2" type="image/svg+xml">')
sub('<link rel="apple-touch-icon" href="../apple-touch-icon.png">', '<link rel="apple-touch-icon" href="apple-touch-icon.png?v=2">')

# 강조색: 파랑 → 로고와 같은 보라 (분류·단계 색은 그대로)
for a, b in [("--accent:#0071e3", "--accent:#5e5ce6"), ("--accent-soft:rgba(0,113,227,.1)", "--accent-soft:rgba(94,92,230,.1)"),
             ("--accent-2:#4c9df0", "--accent-2:#8583f0"), ("--accent:#2997ff", "--accent:#7d7aff"),
             ("--accent-soft:rgba(41,151,255,.16)", "--accent-soft:rgba(125,122,255,.18)"), ("--accent-2:#64b3ff", "--accent-2:#a5a3ff")]:
    sub(a, b, count=0)

# 2) 시스템 메뉴(개인 대시보드·포트폴리오 링크) → 계정 메뉴(내용은 스크립트가 채움)
sub(r'<div class="sys-menu" id="sysMenu" role="menu" hidden>.*?</div>\n',
    '<div class="sys-menu" id="sysMenu" role="menu" hidden></div>\n', regex=True)

# 메뉴를 열 때 첫 항목에 초점 (계정 메뉴는 링크 대신 버튼)
sub('(m.querySelector("[aria-current]")||m.querySelector("a")).focus()', '(m.querySelector("[aria-current]")||m.querySelector("a,button")||b).focus()')

# 3) 개인 WBS 전용 표시 제거 (구간 표시 주석 사이)
sub(r"<!--personal-only-->.*?<!--/personal-only-->", "", count=0, regex=True)
sub(r"/\*personal-only\*/.*?/\*/personal-only\*/", "", count=0, regex=True)

# 4) 로그인 화면 자리와 스타일
sub('<main class="wrap">\n', '<main class="wrap">\n  <div id="gate" hidden></div>\n')
sub("</style>", """/* ---------- 파트 WBS: 로그인 화면 ---------- */
body.gated main>:not(#gate){display:none!important}
body.gated .top .tabs,body.gated .actions-top{visibility:hidden}
#gate{max-width:420px;margin:48px auto}
#gate .panel-card{padding:28px}
#gate h2{margin:0;font-size:22px;letter-spacing:-.02em}
#gate p{margin:0;color:var(--muted);font-size:14px;line-height:1.55}
#gate form{display:flex;flex-direction:column;gap:10px}
#gate input{width:100%}
#gate .btn{width:100%;justify-content:center}
#gate .row{display:flex;gap:8px}
#gate .row .btn{flex:1}
#gate .or{display:flex;align-items:center;gap:10px;color:var(--faint);font-size:12px}
#gate .or:before,#gate .or:after{content:"";flex:1;height:1px;background:var(--line)}
#gate .linkbtn{align-self:center}
#gate .err{color:var(--danger);font-size:13px;min-height:1em}
.sys-menu .who{padding:10px 12px 6px;font-size:12.5px;color:var(--muted);word-break:break-all}
.sys-menu button.sys-item{width:100%;border:0;background:none;font:inherit;color:inherit;text-align:left;cursor:pointer}
.mem{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--line)}
.mem b{font-weight:500;flex:1;min-width:0;word-break:break-all}
.mem .sub{white-space:nowrap}
</style>""")

# 5) 화면 설정 저장 이름을 개인 WBS와 분리
sub('"wbs-ui2"', '"wbs-team-ui"', count=0)

# 6) 저장 방식: GitHub(wbs.json) → Firebase
start = out.index("const store={get(k,d=null)")
end = out.index("function setSync(){")
out = out[:start] + r"""const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const clone=o=>JSON.parse(JSON.stringify(o));
let FB=null,me="",isOwner=false,unwatch=null,snap={projects:[],tasks:[]},busy=0;
function applyData(j){projects=Array.isArray(j.projects)?j.projects:[];tasks=Array.isArray(j.tasks)?j.tasks:[];
  if(state.year===null){const ys=allYears();state.year=ys[ys.length-1]}}
const curYear=()=>state.year||String(new Date().getFullYear());
let saving=Promise.resolve();
/* 바뀐 문서의 바뀐 칸만 저장 → 다른 팀원이 같은 업무의 다른 칸을 고쳐도 덮어쓰지 않음 */
function mutate(message,fn){
  const run=async()=>{
    const before=clone(snap),next=clone(snap);
    const out=fn(next);
    await FB.saveDiff(before,next,me);
    snap=next;applyData(clone(next));render();return out;
  };
  const p=saving.then(()=>{busy++;$("#sync").textContent="저장 중";return run()}).then(o=>{busy--;setSync();return o===undefined?true:o},e=>{busy--;setSync();toast(FB.errMsg(e));return false});
  saving=p.catch(()=>{});return p;
}
""" + out[end:]

# 7) 팀에서 만든 업무는 T- 번호
sub('const codeOf=t=>t.seq?"W-"+String(t.seq).padStart(3,"0"):"";',
    'const codeOf=t=>t.seq?(t.origin==="team"?"T-":"W-")+String(t.seq).padStart(3,"0"):"";')

sub('const t={id:uid(),seq,createdAt:now(),updatedAt:now(),...data};', 'const t={id:uid(),seq,createdAt:now(),updatedAt:now(),origin:"team",...data};')

# 8) 시작: 로그인 확인 → 팀원 확인 → 실시간 불러오기
start = out.index("async function load(){")
end = out.index("})();\n</script>", start)
out = out[:start] + r"""const noteHtml=m=>'<div class="note warn">'+esc(m)+'</div>';
function gate(kind,msg){
  document.body.classList.add("gated");readOnly=true;
  const g=$("#gate");g.hidden=false;
  const H={
    login:`<div class="panel-card"><h2>파트 WBS 로그인</h2><p>관리자가 등록한 이메일로 로그인하세요. 처음이면 같은 이메일로 계정을 만든 뒤 메일 인증을 해 주세요.</p>
      <form id="gForm" autocomplete="on"><input id="gEmail" type="email" placeholder="이메일" autocomplete="username" required>
      <input id="gPw" type="password" placeholder="비밀번호 (6자 이상)" autocomplete="current-password" required>
      <div class="err" id="gErr" role="alert">${esc(msg||"")}</div>
      <button class="btn primary" type="submit" data-g="in">로그인</button>
      <div class="row"><button class="btn" type="button" data-g="up">처음이에요 (계정 만들기)</button></div>
      <button class="linkbtn" type="button" data-g="reset">비밀번호를 잊었어요</button>
      <div class="or">또는</div><button class="btn" type="button" data-g="google">Google 계정으로 로그인</button></form></div>`,
    verify:`<div class="panel-card"><h2>메일 인증이 필요해요</h2><p><b>${esc(me)}</b>(으)로 보낸 인증 메일의 링크를 누른 뒤 아래 버튼을 눌러 주세요. 메일이 안 보이면 스팸함도 확인해 주세요.</p>
      <div class="err" id="gErr" role="alert">${esc(msg||"")}</div>
      <button class="btn primary" type="button" data-g="verified">인증했어요</button>
      <div class="row"><button class="btn" type="button" data-g="resend">인증 메일 다시 받기</button><button class="btn" type="button" data-g="out">다른 계정</button></div></div>`,
    denied:`<div class="panel-card"><h2>아직 팀원으로 등록되지 않았어요</h2><p><b>${esc(me)}</b> 주소를 관리자에게 알려 주고 등록을 요청하세요. 등록되면 아래 버튼으로 다시 확인할 수 있어요.</p>
      <div class="err" id="gErr" role="alert">${esc(msg||"")}</div>
      <button class="btn primary" type="button" data-g="recheck">다시 확인</button><button class="btn" type="button" data-g="out">다른 계정으로 로그인</button></div>`,
    error:`<div class="panel-card"><h2>파트 WBS를 열 수 없어요</h2><p>${esc(msg||"")}</p><button class="btn primary" type="button" data-g="recheck">다시 시도</button></div>`,
    wait:`<div class="panel-card"><p>확인하는 중…</p></div>`
  };
  g.innerHTML=H[kind]||H.error;$("#sync").textContent=kind==="wait"?"불러오는 중":"로그인 필요";
  const f=$("#gEmail");if(f)setTimeout(()=>f.focus(),30);
}
function ungate(){document.body.classList.remove("gated");$("#gate").hidden=true;$("#gate").innerHTML=""}
const gErr=m=>{const e=$("#gErr");if(e)e.textContent=m;else toast(m)};
async function gAct(k,btn){
  const em=()=>($("#gEmail")||{}).value||"",pw=()=>($("#gPw")||{}).value||"";
  if(btn)btn.disabled=true;
  try{
    if(k==="in")await FB.signIn(em(),pw());
    else if(k==="up"){if(!em()||pw().length<6){gErr("이메일과 6자 이상 비밀번호를 넣어 주세요.");return}await FB.signUp(em(),pw());}
    else if(k==="reset"){if(!em()){gErr("위 칸에 이메일을 넣고 다시 눌러 주세요.");return}await FB.resetPw(em());gErr("비밀번호 재설정 메일을 보냈어요. 메일의 링크로 새 비밀번호를 정해 주세요.")}
    else if(k==="google")await FB.googleSignIn();
    else if(k==="resend"){await FB.resendVerify();gErr("인증 메일을 다시 보냈어요.")}
    else if(k==="verified"){const u=await FB.reloadUser();if(!u.emailVerified){gErr("아직 인증되지 않았어요. 메일의 링크를 먼저 눌러 주세요.");return}await enter(u)}
    else if(k==="recheck")await enter(FB.currentUser());
    else if(k==="out")await FB.signOut();
  }catch(e){gErr(e.message)}finally{if(btn&&btn.isConnected)btn.disabled=false}
}
document.addEventListener("submit",e=>{if(e.target.id==="gForm"){e.preventDefault();gAct("in",e.submitter)}},true);
document.addEventListener("click",e=>{const b=e.target.closest("[data-g]");if(b&&b.type!=="submit"){gAct(b.dataset.g,b)}});
async function enter(u){
  if(unwatch){unwatch();unwatch=null}
  me=FB.emailOf(u);isOwner=false;drawMenu();
  if(!u){gate("login");return}
  if(!u.emailVerified){gate("verify");return}
  gate("wait");
  let acc;try{acc=await FB.access()}catch(e){gate("error",FB.errMsg(e));return}
  if(!acc.member){gate("denied");return}
  if(!acc.owner){try{await FB.claimOwner();acc.owner=true}catch(e){}} /* 보안 규칙상 관리자만 성공 */
  isOwner=acc.owner;drawMenu();ungate();
  unwatch=FB.watch(data=>{snap=data;if(busy)return;applyData(clone(data));loadedT=loadedP=true;readOnly=false;$("#notice").innerHTML="";setSync();render()},
    e=>{$("#notice").innerHTML=noteHtml(e.message);if(e.code==="permission-denied")enter(FB.currentUser())});
}
/* 계정 메뉴 */
function drawMenu(){const m=$("#sysMenu");if(!m)return;
  m.innerHTML=me?`<div class="who">${esc(me)}${isOwner?" · 관리자":""}</div>`+(isOwner?`<button type="button" class="sys-item" role="menuitem" data-menu="members"><span><b>팀원 관리</b><small>로그인할 수 있는 이메일 추가·삭제</small></span></button>`:"")+
    `<button type="button" class="sys-item" role="menuitem" data-menu="out"><span><b>로그아웃</b><small>이 기기에서 나가기</small></span></button>`
    :`<div class="who">로그인하지 않았어요</div>`}
document.addEventListener("click",async e=>{const b=e.target.closest("[data-menu]");if(!b)return;
  $("#sysMenu").hidden=true;$("#sysBtn").setAttribute("aria-expanded","false");
  if(b.dataset.menu==="out"){await FB.signOut();toast("로그아웃했습니다.")}
  else if(b.dataset.menu==="members")openMembers()});
async function openMembers(){
  panel("팀원 관리",`<div class="fld full"><p class="sub" style="margin:0">여기 등록된 이메일만 파트 WBS에 들어올 수 있어요. 팀원은 그 이메일로 계정을 만들고 메일 인증을 하면 됩니다. 관리자(${esc(me)})는 등록하지 않아도 들어올 수 있어요.</p></div>
    <div class="fld"><label for="m_email">이메일</label><input id="m_email" type="email" placeholder="name@company.com" required></div>
    <div class="fld"><label for="m_name">이름 (선택)</label><input id="m_name" placeholder="홍길동"></div>
    <div class="fld full"><span class="lbl">등록된 팀원</span><div id="memList" class="sub">불러오는 중…</div></div>`,
    `<div class="spacer"></div><button class="btn" type="button" data-close>닫기</button><button class="btn primary" type="submit" form="edForm">추가</button>`);
  const draw=async()=>{try{const l=await FB.listMembers();const box=$("#memList");if(!box)return;
    box.innerHTML=l.length?l.map(x=>`<div class="mem"><b>${esc(x.email)}</b><span class="sub">${esc(x.name||"")}</span><button type="button" class="btn danger" data-rm="${esc(x.email)}">삭제</button></div>`).join(""):"아직 없어요.";
    box.querySelectorAll("[data-rm]").forEach(btn=>armDelete(btn,async()=>{try{await FB.removeMember(btn.dataset.rm);toast("삭제했습니다.");draw()}catch(e){toast(FB.errMsg(e))}}))}
    catch(e){const box=$("#memList");if(box)box.textContent=FB.errMsg(e)}};
  draw();setTimeout(()=>{const el=$("#m_email");el&&el.focus()},30);
  $("#edForm").addEventListener("submit",async ev=>{ev.preventDefault();const em=$("#m_email").value.trim().toLowerCase();
    if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)){toast("이메일 주소를 확인해 주세요.");return}
    try{await FB.addMember(em,$("#m_name").value.trim());$("#m_email").value="";$("#m_name").value="";toast("추가했습니다.");draw()}catch(e){toast(FB.errMsg(e))}});
}
async function boot(){
  gate("wait");drawMenu();
  try{FB=await import("./fb.js?v=202612140920");if(!FB.configured())throw new Error("파트 WBS가 아직 준비 중입니다. 관리자에게 문의해 주세요.");await FB.init()}
  catch(e){gate("error",e.message||String(e));return}
  FB.onUser(u=>enter(u));
}
boot();
""" + out[end:]

dst = ROOT / "wbs-team/index.html"
dst.parent.mkdir(exist_ok=True)
dst.write_text(out, encoding="utf-8")
print("만듦:", dst.relative_to(ROOT), len(out.encode()), "bytes")
