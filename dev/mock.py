"""테스트용 목업 사이트 만들기 (가짜 데이터만 사용, 실제 개인 데이터·토큰 없음)

    python3 dev/mock.py
    python3 -m http.server 8765 -d .mock     # → http://localhost:8765/#home

- 브라우저 안에서 GitHub API 호출을 가로채 가짜 data.json·prices.json·history.json·apt.json·gcal.json 을 돌려준다.
- 뉴스(data/news.json)·투자 가이드(data/guide.json)는 저장소의 실제 공개 파일을 그대로 쓴다.
- 메일 탭은 암호화된 목업 메일이 없어 '연결된 계정 없음'으로 보인다.
- .mock/ 폴더는 .gitignore 에 들어 있다. 테스트가 끝나면 지워도 된다.
"""
import datetime, json, os, random, re, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, ".mock")
shutil.rmtree(OUT, ignore_errors=True)
os.makedirs(OUT)
for f in ["app.js", "app.css", "keywords.json", "holidays.json", "favicon.svg", "favicon-32.png", "apple-touch-icon.png"]:
    if os.path.exists(os.path.join(ROOT, f)):
        shutil.copy(os.path.join(ROOT, f), OUT)
shutil.copytree(os.path.join(ROOT, "data"), os.path.join(OUT, "data"))

MOCK = r"""<script>
(function(){
  localStorage.setItem('token','mock'); localStorage.setItem('repo','grandaise/news-feed');
  const b64=s=>{const b=new TextEncoder().encode(s);let r="";for(let i=0;i<b.length;i+=32768)r+=String.fromCharCode(...b.subarray(i,i+32768));return btoa(r)};
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
  let data={events:[{id:'e1',date:today,time:'14:00',title:'거래처 미팅',cat:'업무'}],todos:[{id:'t1',title:'견적서 회신',note:'단가표 첨부',due:'',done:false}],holdings:[
   {id:'h1',type:'kr',symbol:'005930',name:'',qty:10,avg:150000,dps:1444,divMonths:[2,5,8,11]},
   {id:'h2',type:'us',symbol:'SCHD',name:'',qty:30,avg:30,dps:1.0,divMonths:[3,6,9,12]},
   {id:'h3',type:'gold',symbol:'gold',name:'',qty:20,avg:130000,dps:0,divMonths:[]},
   {id:'h4',type:'coin',symbol:'BTC',name:'비트코인',qty:0.02,avg:90000000,dps:0,divMonths:[]}],settings:{}};
  const real=window.fetch.bind(window);
  window.fetch=async(url,opts={})=>{
    url=String(url);
    if(!url.includes('api.github.com')) return real(url,opts);
    const j=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{'Content-Type':'application/json'}});
    const file=async p=>j({content:b64(await (await real(p)).text()),sha:'x'});
    if(url.includes('/contents/data.json')){
      if(opts.method==='PUT'){data=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(JSON.parse(opts.body).content),c=>c.charCodeAt(0))));return j({});}
      return j({content:b64(JSON.stringify(data)),sha:'s'});
    }
    if(url.includes('my-data/contents/mail/')) return j({message:'Not Found'},404);
    for(const f of ['gcal','history','apt','prices','movers','fx']) if(url.includes(`/contents/${f}.json`)) return file(`mock-${f}.json`);
    if(url.includes('news-feed/contents/')) return file(url.split('/contents/')[1].split('?')[0]);
    if(url.includes('/dispatches')) return new Response(null,{status:204});
    return j({permissions:{push:true}});
  };
})();
</script>
"""
html = open(os.path.join(ROOT, "index.html"), encoding="utf-8").read()
html = re.sub(r"(app\.(?:js|css))\?v=\d+", r"\1?v=mock", html)
html = html.replace("</head>", MOCK + "</head>", 1)
open(os.path.join(OUT, "index.html"), "w", encoding="utf-8").write(html)

today = datetime.date.today()
def dump(name, obj):
    json.dump(obj, open(os.path.join(OUT, name), "w", encoding="utf-8"), ensure_ascii=False)

dump("mock-prices.json", {"updatedAt": datetime.datetime.utcnow().isoformat() + "Z", "fx": {"USD": 1400}, "prices": {
    "kr:005930": {"price": 197000, "name": "삼성전자", "changePct": 0.5},
    "us:SCHD": {"price": 28, "name": "Schwab U.S. Dividend Equity ETF", "changePct": -0.3},
    "gold:gold": {"price": 160000, "name": "국내 금 (원/g)", "changePct": 0.2},
    "coin:BTC": {"price": 84000000, "name": "BTC", "changePct": -2.0}},
    "divs": {"SCHD": [{"d": "2025-12-10", "amt": 0.278}, {"d": "2026-03-25", "amt": 0.257}, {"d": "2026-06-24", "amt": 0.253}, {"d": "2026-09-23", "amt": 0.267}]}})
dump("mock-gcal.json", {"events": [{"date": today.isoformat(), "time": "09:30", "endTime": "10:30", "title": "주간회의"}]})
v = 8_000_000; days = []
for i in range(60, -1, -1):
    v *= 1 + random.uniform(-0.015, 0.017)
    days.append({"d": (today - datetime.timedelta(days=i)).isoformat(), "value": round(v), "cost": 7_100_000, "pnl": round(v) - 7_100_000,
                 "groups": {"주식·ETF": round(v * .45), "금": round(v * .35), "코인": round(v * .2)}})
dump("mock-history.json", {"v": 1, "days": days})
u, j, fxu, fxj = 1380.0, 905.0, [], []
for i in range(60, -1, -1):
    d = today - datetime.timedelta(days=i)
    if d.weekday() >= 5: continue
    u *= 1 + random.uniform(-0.006, 0.007); j *= 1 + random.uniform(-0.007, 0.006)
    fxu.append([d.isoformat(), round(u, 2)]); fxj.append([d.isoformat(), round(j, 2)])
dump("mock-fx.json", {"updatedAt": datetime.datetime.utcnow().isoformat() + "Z", "start": days[0]["d"], "USD": fxu, "JPY": fxj})
deals = [{"apt": f"테스트 {random.choice([1, 2])}단지", "date": (today - datetime.timedelta(days=i * 9)).isoformat(), "area": random.choice([84.909, 84.982]),
          "price": random.randint(118, 135) * 10_000_000, "floor": random.randint(2, 25), "dong": "", "kind": "중개거래", "canceled": i == 3, "firstSeen": "init"} for i in range(20)]
dump("mock-apt.json", {"updatedAt": datetime.datetime.utcnow().isoformat() + "Z", "targets": [{"name": "테스트단지", "found": True, "minArea": 80, "maxArea": 90,
     "avg1m": {"avg": 1265000000, "n": 3, "since": (today - datetime.timedelta(days=30)).isoformat()}, "avg1mByArea": {}, "deals": deals}]})
dump("mock-movers.json", {"updatedAt": datetime.datetime.utcnow().isoformat() + "Z", "priceAt": datetime.datetime.utcnow().isoformat() + "Z", "threshold": 1,
     "market": {"코스피": 0.97, "코스닥": 0.7, "나스닥": 1.45, "S&P500": 0.65},
     "items": [{"key": "kr:000001", "type": "kr", "symbol": "000001", "name": "테스트전자", "changePct": 3.21,
                "summary": "테스트전자가 +3.21% 상승했습니다. 같은 기준 코스피 +0.97%, 코스닥 +0.70%로, 시장 흐름보다 종목 자체의 움직임이 큽니다. 관련 기사에서는 '테스트전자, 대규모 수주 공시' 등이 거론됐습니다. 최근 증권사 리포트(가나증권, 11/28) '실적 개선 본격화' — 목표주가 상향.",
                "news": [{"title": "테스트전자, 대규모 수주 공시에 강세", "office": "가짜일보", "url": "https://example.com/1", "time": ""}, {"title": "외국인, 테스트전자 3거래일 연속 순매수", "office": "목업경제", "url": "https://example.com/2", "time": ""}],
                "reports": [{"title": "실적 개선 본격화", "broker": "가나증권", "date": "2026-11-28", "url": "https://example.com/r"}]},
               {"key": "coin:BTC", "type": "coin", "symbol": "BTC", "name": "비트코인", "changePct": -2.4,
                "summary": "비트코인이 -2.40% 하락했습니다. 관련 기사에서는 '비트코인 ETF 순유출 이어져' 등이 거론됐습니다.",
                "news": [{"title": "비트코인 ETF 순유출 이어져…8주 연속 약세", "office": "코인뉴스", "url": "https://example.com/3", "time": ""}], "reports": []},
               {"key": "us:TEST", "type": "us", "symbol": "TEST", "name": "TEST", "changePct": 1.12, "summary": "TEST가 +1.12% 상승했습니다. 최근 3일 안에 이 종목을 직접 다룬 기사를 찾지 못했습니다.", "news": [], "reports": []},
               {"key": "gold:gold", "type": "gold", "symbol": "gold", "name": "국내 금", "changePct": -1.05, "summary": "국내 금이 -1.05% 하락했습니다.", "news": [], "reports": []}]})
print(f"목업 준비 완료: python3 -m http.server 8765 -d {os.path.relpath(OUT, os.getcwd())}")
