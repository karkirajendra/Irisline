import {measure,fit} from './math.mjs'
const $=s=>document.querySelector(s),v=$('video'),c=$('canvas'),g=c.getContext('2d'),start=$('#start'),open=$('#open'),cal=$('#cal'),flip=$('#flip'),dot=$('#dot'),input=$('input')
let model,mode='',url,run=0,color,curve,sm,step=-1,samples,points,since,prev,last=-1,warning=''
for(const [i,hex] of ['#cbff66','#ff466b','#53eaff','#b299ff'].entries()){
 let b=document.createElement('button');b.style.background=hex;b.ariaLabel=['Lime','Red','Cyan','Purple'][i];$('#colors').append(b)
 b.onclick=()=>{color=hex;for(let k of $('#colors').children)k.setAttribute('aria-pressed',k===b)};if(!i)b.click()
}
function say(s){$('#state').hidden=!s;$('#state').textContent=s}
function reset(){curve=sm=null;step=-1;dot.hidden=true;cal.textContent='Calibrate';warning=''}
function stop(msg=''){
 run++;mode='';v.srcObject?.getTracks().forEach(t=>t.stop());v.srcObject=null;v.removeAttribute('src');v.load();if(url)URL.revokeObjectURL(url);url=null
 reset();last=-1;g.clearRect(0,0,c.width,c.height);$('#intro').hidden=$('#controls').hidden=false;$('#controls').hidden=true;$('#tag').textContent='●  CAMERA OFF';start.textContent='Start camera';open.textContent='Open video';say(msg)
}
async function launch(m,file){
 stop();let id=run;mode=m;start.textContent='Stop';say('Opening '+(file?'video':'camera')+'…')
 try{
 if(!document.createElement('canvas').getContext('webgl2'))throw Error('WebGL 2 is unavailable. Try Chrome with graphics acceleration enabled.')
 if(file){v.src=url=URL.createObjectURL(file);v.loop=true}
 else{
 if(!navigator.mediaDevices?.getUserMedia)throw Error('Open this link directly in Chrome and allow camera access.')
 let stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:m},width:{ideal:1280},height:{ideal:720}},audio:false})
 if(id!==run){stream.getTracks().forEach(t=>t.stop());return}
 v.srcObject=stream;let track=stream.getVideoTracks()[0];track.onended=()=>{if(id===run)stop('Camera disconnected.')};mode=track.getSettings().facingMode||m
 }
 await v.play();if(id!==run)return
 $('#intro').hidden=true;v.style.transform=mode==='user'?'scaleX(-1)':'none';$('#tag').textContent=file?'●  VIDEO':mode==='user'?'●  FRONT':'●  REAR'
 say('Loading eye tracker…')
 if(!model){
 const {FaceLandmarker,FilesetResolver}=await import('./vision_bundle.mjs')
 const files=await FilesetResolver.forVisionTasks('./wasm')
 model=await FaceLandmarker.createFromOptions(files,{baseOptions:{modelAssetPath:'./face.task'},runningMode:'VIDEO',numFaces:1})
 }
 if(id!==run)return
 $('#controls').hidden=false;flip.textContent=file?'Pause':'Flip camera';cal.hidden=mode!=='user';tick(id)
 }catch(e){if(id===run)stop(e.name==='NotAllowedError'?'Allow camera access in browser settings or open a video.':e.name==='NotFoundError'?'No camera found. Try Open video.':e.name==='NotReadableError'?'Close other camera apps and try again.':e.message.slice(0,110))}
}
start.onclick=()=>mode?stop():launch('user')
open.onclick=()=>input.click()
input.onchange=()=>{let f=input.files[0];if(f)launch('video',f);input.value=''}
flip.onclick=()=>{if(mode==='video'){if(v.paused)v.play();else v.pause();flip.textContent=v.paused?'Resume':'Pause'}else launch(mode==='user'?'environment':'user')}
window.onpagehide=()=>stop()
document.onvisibilitychange=()=>{if(document.hidden&&mode&&mode!=='video')stop()}
const targets=[[50,50],[9,50],[91,50],[50,9],[50,91]]
function next(){step++;since=performance.now();samples=[];dot.hidden=false;dot.style.left=targets[step][0]+'%';dot.style.top=targets[step][1]+'%'}
cal.onclick=()=>{if(step>=0)return reset();reset();cal.textContent='Cancel';points=[];next()}
function tick(id){
 if(id!==run)return
 try{
 if(v.readyState>=2&&v.currentTime!==last){
 last=v.currentTime
 let now=performance.now(),w=c.clientWidth,h=c.clientHeight,W=v.videoWidth,H=v.videoHeight,s=Math.min(w/W,h/H),mirror=mode==='user'
 if(c.width!==w*2||c.height!==h*2){c.width=w*2;c.height=h*2;g.scale(2,2);reset()}
 g.clearRect(0,0,w,h)
 const p=model.detectForVideo(v,now).faceLandmarks[0]
 const q=p&&measure(p.map(o=>({x:o.x*W,y:o.y*H})))
 if(!q){sm=null;since=now;samples=[];say(p?'Keep both eyes open and move closer':'Bring one face into view')}
 else if(step>=0){
 say('Follow the dot • Hold still '+(step+1)+'/5')
 if(now-since>650)samples.push(q)
 if(now-since>1450&&samples.length>=6){
 const median=k=>samples.map(o=>o[k]).sort((a,b)=>a-b)[Math.floor(samples.length/2)]
 points.push({x:median('x'),y:median('y')})
 if(step<4)next()
 else{reset();curve=fit(points);warning=curve?'':'Too little movement. Try calibration again.'}
 }
 }else{
 let alpha=sm?1-Math.exp(-(now-prev)/100):1;prev=now
 sm={x:q.x*alpha+(sm?.x||0)*(1-alpha),y:q.y*alpha+(sm?.y||0)*(1-alpha)}
 let [x,y]=curve?curve(sm):[.5+(mirror?-1:1)*sm.x*4,.5+sm.y*6]
 const clamp=n=>Math.max(.025,Math.min(.975,n))
 let X=w*clamp(x),Y=h*clamp(y)
 say(warning||(curve?'Calibrated':'Uncalibrated')+' · '+(x<.35?'Left':x>.65?'Right':'Center')+(y<.35?' / Up':y>.65?' / Down':''))
 g.lineWidth=2.4;g.shadowBlur=7;g.shadowColor=g.strokeStyle=g.fillStyle=color
 for(let e of q.eyes){let a=w/2+(e.x-W/2)*s*(mirror?-1:1),b=h/2+(e.y-H/2)*s;g.beginPath();g.moveTo(a,b);g.lineTo(X,Y);g.stroke();g.beginPath();g.arc(a,b,3,0,7);g.fill()}
 g.beginPath();g.arc(X,Y,8,0,7);g.stroke();g.beginPath();g.arc(X,Y,2,0,7);g.fill()
 }
 }
 requestAnimationFrame(()=>tick(id))
 }catch(e){stop('Tracking stopped. '+e.message.slice(0,90))}
}
