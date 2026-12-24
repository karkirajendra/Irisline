export function measure(p){
 const eyes=[[33,133,159,145,468],[362,263,386,374,473]].map(ids=>{
 const [a,b,t,d,i]=ids.map(k=>p[k]),u=b.x-a.x,v=b.y-a.y,w=u*u+v*v
 const x=((i.x-a.x)*u+(i.y-a.y)*v)/w-.5
 const y=((i.y-(t.y+d.y)/2)*u-(i.x-(t.x+d.x)/2)*v)/w
 return {x,y,i,open:((d.y-t.y)*u-(d.x-t.x)*v)/w,width:Math.sqrt(w)}
 })
 if(eyes.some(e=>e.width<14||e.open<.105||!Number.isFinite(e.x+e.y)))return
 return {x:(eyes[0].x+eyes[1].x)/2,y:(eyes[0].y+eyes[1].y)/2,eyes:eyes.map(e=>e.i)}
}
export function fit([c,l,r,t,b]){
 let a=(r.x-l.x)/2,d=(b.y-t.y)/2,h=(b.x-t.x)/2,v=(r.y-l.y)/2,D=a*d-h*v
 if(Math.abs(a)<.012||Math.abs(d)<.006||Math.abs(D)<.0001)return
 return q=>{let x=q.x-c.x,y=q.y-c.y;return [.5+.41*(d*x-h*y)/D,.5+.41*(a*y-v*x)/D]}
}
