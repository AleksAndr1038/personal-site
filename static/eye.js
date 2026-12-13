'use strict';
(() => {
 const canvas=document.getElementById('eye'), ctx=canvas.getContext('2d');
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 let w=0,h=0,cols=0,rows=0,cell=9,dx=0,dy=0,tx=0,ty=0,blinkStart=-10000,last=0;
 let nextBlink=performance.now()+3500;
 const glyphs=' .,:;+=xX#@';
 function resize(){w=innerWidth;h=innerHeight;const dpr=Math.min(devicePixelRatio||1,2);canvas.width=w*dpr;canvas.height=h*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);cell=w<600?7:9;cols=Math.ceil(w/cell);rows=Math.ceil(h/(cell*1.35));draw(performance.now());}
 function aim(x,y){tx=Math.max(-1,Math.min(1,(x/w-.5)*2));ty=Math.max(-1,Math.min(1,(y/h-.44)*2));}
 addEventListener('pointermove',e=>aim(e.clientX,e.clientY),{passive:true});
 document.addEventListener('pointerleave',()=>{tx=0;ty=0;});
 addEventListener('resize',resize);
 function draw(t){
  ctx.fillStyle='#050306';ctx.fillRect(0,0,w,h);ctx.font=`${cell}px monospace`;ctx.textBaseline='middle';
  const scale=Math.min(w*.46,h*.64),cy=h*.43,cx=w*.5,age=(t-blinkStart)/1000;
  const blink=age>=0&&age<.34?Math.sin(age/.34*Math.PI):0;
  const opening=.41*(1-blink)+.008,ix=dx*.22,iy=dy*.11;
  for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
   const px=col*cell,py=row*cell*1.35,x=(px-cx)/scale,y=(py-cy)/scale;
   const edge=opening*Math.pow(Math.max(0,1-x*x),.65),inside=Math.abs(x)<1&&Math.abs(y)<edge;
   let light=0,red=false;
   const noise=(Math.sin(col*127.1+row*311.7)*43758.5453)%1;
   if(inside){
    const rx=x-ix,ry=y-iy,r=Math.hypot(rx,ry),a=Math.atan2(ry,rx);
    // The pupil is solid black; no ASCII glyphs or text highlights inside it.
    if(r<.135)continue;
    else if(r<.325){const fibers=Math.sin(a*83+Math.sin(a*19)*3+r*33)*.15+Math.sin(a*141-r*16)*.12;light=.29+fibers+.23*Math.sin((r-.135)/.19*Math.PI);red=true;}
    else{light=.72-.27*Math.abs(x)-.22*Math.abs(y)/opening;const vein=Math.sin(a*23+r*26+Math.sin(a*7));if(vein>.96){light=.35;red=true;}}
    light*=Math.min(1,(edge-Math.abs(y))*27);
   }else{
    const lidDist=Math.abs(Math.abs(y)-edge);
    if(Math.abs(x)<1.07&&lidDist<.055){light=(1-lidDist/.055)*.5;red=true;}
    else if(Math.abs(x)<1.15&&Math.abs(y)<.65){light=Math.max(0,.1+noise*.1-Math.abs(y)*.12);red=true;}
   }
   if(light<.055)continue;
   light=Math.max(0,Math.min(1,light+Math.abs(noise)*.11));
   const char=glyphs[Math.min(glyphs.length-1,Math.floor(light*(glyphs.length-1)))];
   ctx.fillStyle=red?`rgb(${Math.floor(100+light*155)},${Math.floor(17+light*50)},${Math.floor(28+light*55)})`:`rgb(${Math.floor(light*250)},${Math.floor(light*238)},${Math.floor(light*225)})`;
   ctx.fillText(char,px,py);
  }
  // Erase glyph edges crossing the pupil. Clip to the eyelids so blinking
  // still covers the pupil instead of leaving a circle over a closed eye.
  ctx.save();
  ctx.beginPath();
  for(let i=0;i<=100;i++){
   const x=-1+i/50,edge=opening*Math.pow(Math.max(0,1-x*x),.65);
   if(i===0)ctx.moveTo(cx+x*scale,cy-edge*scale);
   else ctx.lineTo(cx+x*scale,cy-edge*scale);
  }
  for(let i=100;i>=0;i--){
   const x=-1+i/50,edge=opening*Math.pow(Math.max(0,1-x*x),.65);
   ctx.lineTo(cx+x*scale,cy+edge*scale);
  }
  ctx.closePath();ctx.clip();ctx.beginPath();
  ctx.arc(cx+ix*scale,cy+iy*scale,.135*scale,0,Math.PI*2);
  ctx.fillStyle='#000000';ctx.fill();ctx.restore();
 }
 function loop(t){requestAnimationFrame(loop);if(document.hidden||t-last<40)return;last=t;dx+=(tx-dx)*.11;dy+=(ty-dy)*.11;if(t>nextBlink){blinkStart=t;nextBlink=t+3000+Math.random()*4000;}draw(t);}
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){last=0;nextBlink=performance.now()+3000;}});
 resize();if(!reduced)requestAnimationFrame(loop);
})();
