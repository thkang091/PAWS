"""Local video/result viewer made solely from the frozen montage and actual receipt."""
import base64
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "docs/qa/solo-sit-montage-2026-11-14"
RUN = OUT / "live-run-1"
fixture = json.loads((OUT / "fixture.json").read_text(encoding="utf-8"))
video = (ROOT / fixture["videoPath"]).read_bytes()
assert hashlib.sha256(video).hexdigest() == fixture["sha256"]
receipt = json.loads((RUN / "response.raw.json").read_text(encoding="utf-8"))
transport = json.loads((RUN / "response-transport.json").read_text(encoding="utf-8"))
if transport["httpStatus"] == 200:
    assert receipt["videoSha256"] == fixture["sha256"]
    assert receipt["context"]["configuration"] == {"gameId": "longest-sit", "stance": "sit"}

template = r'''<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Longest Sit · 20초 편집 영상 테스트</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f5ef;color:#26352d;font:16px/1.65 system-ui,"Malgun Gothic",sans-serif}
main{max-width:1080px;margin:auto;padding:32px 22px 70px}h1{font-size:30px;line-height:1.3;margin:10px 0}h2{font-size:20px;margin-top:30px}
p{margin:10px 0}.muted{color:#58675f}.tag{font-size:13px;padding:5px 11px;border-radius:20px;background:#e7ece2;display:inline-block;margin-right:6px}
.grid{display:grid;grid-template-columns:1.4fr 1fr;gap:24px;margin-top:24px}.panel{background:#fff;border:1px solid #dce2d8;border-radius:16px;padding:20px}
video{display:block;width:100%;background:#101a14;border-radius:10px;aspect-ratio:4/3}.score{font-size:62px;letter-spacing:-3px;font-weight:750;line-height:1.2;color:#246f55}.score small{font-size:20px;letter-spacing:0;color:#58675f}
.row{display:flex;justify-content:space-between;gap:16px;border-bottom:1px solid #e8ece5;padding:12px 0}.notice{background:#f0e9d8;padding:16px 20px;border-radius:12px;margin-top:22px}
#timeline{position:relative;height:30px;border-radius:6px;overflow:hidden;margin-top:18px;background:#d5d9d4}button.seg{position:absolute;top:0;height:100%;border:1px solid white;cursor:pointer;padding:0}.ticks{display:flex;justify-content:space-between;font-size:12px;color:#58675f}#now{min-height:82px;font-size:14px}
table{border-collapse:collapse;width:100%;font-size:14px}th,td{padding:12px 9px;text-align:left;vertical-align:top;border-bottom:1px solid #e1e6dd}th{white-space:nowrap}td button{background:#e7ece2;border:0;border-radius:6px;padding:6px;cursor:pointer;white-space:nowrap;color:#26352d}
pre{white-space:pre-wrap;word-break:break-all;background:#fff;padding:18px;font-size:12px}summary{cursor:pointer}.scroll{overflow:auto}@media(max-width:720px){.grid{grid-template-columns:1fr}h1{font-size:25px}}
</style><main>
<span class="tag">PAWS · Longest Sit</span><span class="tag">실제 서버 검증</span>
<h1>앉기 영상 20초를 넣었을 때의 점수</h1>
<p class="muted">정면 손촬영 원본의 2.000–4.500초 구간을 8회 반복했습니다. 프롬프트·채점 규칙은 변경하지 않았습니다.</p>
<div class="grid"><section class="panel"><video id="video" controls preload="metadata" src="data:video/mp4;base64,__VIDEO__"></video>
<div id="timeline" aria-label="API 자세 구간"></div><div class="ticks"><span>0초</span><span>5초</span><span>10초</span><span>15초</span><span>20초</span></div>
<p id="now" class="muted"></p></section><section class="panel"><p id="status"></p><div class="score" id="score"></div>
<p id="reason"></p><div class="row"><span>사전 높은 점수 기준</span><strong>19–20초</strong></div>
<div class="row"><span>실제 결과</span><strong id="passed"></strong></div><div class="row"><span>전체 요청 시간</span><strong id="elapsed"></strong></div>
<div class="row"><span>판정 구간</span><strong id="range"></strong></div><p class="muted" id="capped"></p></section></div>
<div class="notice"><strong>편집 영상 테스트입니다.</strong> 고유한 원본 장면은 2.5초이며 7개의 반복 연결 지점이 있습니다. 높은 점수는 이 입력에 대한 판정·채점 경로가 동작한다는 뜻이고, 실제 강아지가 연속 20초 앉아 있었다는 증거는 아닙니다.</div>
<h2>API가 관찰한 구간</h2><p class="muted">시간을 누르면 해당 장면으로 이동합니다. 아래 설명은 실제 API 응답입니다.</p>
<div class="scroll"><table><thead><tr><th>시간</th><th>자세 / 움직임</th><th>관찰 근거</th></tr></thead><tbody id="rows"></tbody></table></div>
<details style="margin-top:28px"><summary>원본 응답과 요청 기록 확인</summary><pre id="raw"></pre></details>
</main><script>
const data=__DATA__, a=data.receipt.assessment, segments=data.receipt.evidence?.segments||[];
const names={sit:'앉기',down:'엎드리기',stand:'서기',unknown:'판정 보류'}, motions={stationary:'몸 정지',moving:'몸 이동',transitioning:'자세 전환',unknown:'움직임 불명확'};
const colors={sit:'#4e9b75',down:'#6c94bd',stand:'#c2a65e',unknown:'#9fa7a1'};
const $=id=>document.getElementById(id), seconds=ms=>(ms/1000).toFixed(2)+'초';
$('status').textContent=a?.status==='verified'?'검증 완료':a?.status==='unclear'?'판정 보류':a?.status==='not_performed'?'조건 미달':'API 오류';
$('score').textContent=a?.scoreMs!=null?(a.scoreMs/1000).toFixed(2)+'초':'점수 없음';
$('reason').textContent=a?.reason||data.receipt.error?.message||'';
$('passed').textContent=a?.status==='verified'&&a.scoreMs>=19000&&a.scoreMs<=20000?'충족':'미충족';
$('elapsed').textContent=seconds(data.transport.roundTripLatencyMs);
$('range').textContent=a?.startMs!=null?seconds(a.startMs)+' – '+seconds(a.endMs):'—';
$('capped').textContent=a?.capped?'라운드 끝까지 유지된 구간의 최소 시간으로 표시합니다.':'';
const video=$('video');
for(const s of segments){
 const b=document.createElement('button');b.className='seg';b.style.left=(s.startMs/200)+'%';b.style.width=((s.endMs-s.startMs)/200)+'%';b.style.background=colors[s.posture];b.title=seconds(s.startMs)+' '+names[s.posture];b.onclick=()=>video.currentTime=s.startMs/1000;$('timeline').appendChild(b);
 const tr=document.createElement('tr'), time=document.createElement('td'), pose=document.createElement('td'), evidence=document.createElement('td'), seek=document.createElement('button');seek.textContent=seconds(s.startMs)+' – '+seconds(s.endMs);seek.onclick=()=>video.currentTime=s.startMs/1000;time.appendChild(seek);pose.textContent=names[s.posture]+' / '+motions[s.bodyMotion];evidence.textContent=s.evidence+(s.visibilityLimitations.length?' · '+s.visibilityLimitations.join('; '):'');tr.append(time,pose,evidence);$('rows').appendChild(tr);
}
function sync(){const ms=video.currentTime*1000,s=segments.find(s=>s.startMs<=ms&&s.endMs>ms)||segments.at(-1);$('now').textContent=s?seconds(ms)+' · '+names[s.posture]+' · '+motions[s.bodyMotion]+'\n'+s.evidence:'API 관찰 결과 없음';}video.addEventListener('timeupdate',sync);sync();
$('raw').textContent=JSON.stringify({fixture:data.fixture,transport:data.transport,receipt:data.receipt},null,2);
</script></html>'''
data = {"fixture": fixture, "receipt": receipt, "transport": transport}
page = template.replace("__VIDEO__", base64.b64encode(video).decode("ascii")).replace("__DATA__", json.dumps(data, ensure_ascii=False).replace("<", "\\u003c"))
(OUT / "review.html").write_text(page, encoding="utf-8")
print(json.dumps({"review": str(OUT / "review.html"), "status": receipt.get("assessment", {}).get("status"),
                  "scoreMs": receipt.get("assessment", {}).get("scoreMs")}, ensure_ascii=False))
