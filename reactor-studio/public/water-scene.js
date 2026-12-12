// Orbitable teaching assembly. Source dimensions are entered in mm; model units are 100 mm.
// Numeric reference measurements never enter this renderer.
const TAU = Math.PI * 2;
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
const subtract = (a, b) => a.map((n, i) => n-b[i]);
const dot = (a,b) => a.reduce((n,x,i)=>n+x*b[i],0);
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const unit = v => { const l=Math.hypot(...v)||1;return v.map(n=>n/l); };
function shape() {
  const vertices=[];
  function vertex(v,n){vertices.push(...v,...n);}
  function triangle(a,b,c,n){vertex(a,n);vertex(b,n);vertex(c,n);}
  return {vertices,vertex,triangle};
}
function lathe(points, segments=48) {
  const s=shape();
  for(let row=1;row<points.length;row++){
    const [r0,y0]=points[row-1],[r1,y1]=points[row], slope=unit([y1-y0,r0-r1,0]);
    for(let col=0;col<segments;col++){
      const t=col*TAU/segments,u=(col+1)*TAU/segments;
      function point(r,y,a){s.vertex([r*Math.cos(a),y,r*Math.sin(a)],[slope[0]*Math.cos(a),slope[1],slope[0]*Math.sin(a)]);}
      point(r0,y0,t);point(r1,y1,t);point(r1,y1,u);point(r0,y0,t);point(r1,y1,u);point(r0,y0,u);
    }
  }
  return s.vertices;
}
function cube(){
  const s=shape();
  for(const [axis,other,last] of [[0,1,2],[1,2,0],[2,0,1]])for(const k of [-1,1]){
    const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>{const v=[0,0,0];v[axis]=k*.5;v[other]=a*.5;v[last]=b*.5;return v;});
    const n=[0,0,0];n[axis]=k;s.triangle(corners[0],corners[1],corners[2],n);s.triangle(corners[0],corners[2],corners[3],n);
  }
  return s.vertices;
}
function bagHousing(){
  const s=shape(),steps=72;
  // A front aperture exists in the solid sleeve. The remainder occludes the bag.
  for(let i=0;i<steps;i++){
    const a=i*TAU/steps,b=(i+1)*TAU/steps;
    const window=Math.abs((a+b)/2-Math.PI/2)<.32;
    const bands=window?[[0,.38],[.81,1]]:[[0,1]];
    for(const [lo,hi] of bands){
      const pt=(t,y)=>[Math.cos(t),y,Math.sin(t)],normal=unit([Math.cos((a+b)/2),0,Math.sin((a+b)/2)]);
      s.triangle(pt(a,lo),pt(a,hi),pt(b,hi),normal);s.triangle(pt(a,lo),pt(b,hi),pt(b,lo),normal);
    }
  }
  return s.vertices;
}
const identity=[[1,0,0],[0,1,0],[0,0,1]];
function transform(pos, scale, basis=identity){
  return new Float32Array([...basis[0].map(x=>x*scale[0]),0,...basis[1].map(x=>x*scale[1]),0,...basis[2].map(x=>x*scale[2]),0,...pos,1]);
}
function beam(a,b){
  const d=subtract(b,a),y=unit(d),x=unit(cross(Math.abs(y[0])>.85?[0,0,1]:[1,0,0],y));return {basis:[x,y,cross(x,y)],length:Math.hypot(...d)};
}
const metal=[.64,.66,.66],polish=[.83,.85,.84],charcoal=[.11,.13,.135],rubber=[.065,.08,.084],brass=[.68,.49,.29],warm=[.87,.84,.76],teal=[.20,.40,.39];
const vertexSource='attribute vec3 position,normal; uniform mat4 model,view; varying vec3 N,P; void main(){P=(model*vec4(position,1.)).xyz; vec3 x=model[0].xyz,y=model[1].xyz,z=model[2].xyz; N=normalize(x*normal.x/max(dot(x,x),.00001)+y*normal.y/max(dot(y,y),.00001)+z*normal.z/max(dot(z,z),.00001));gl_Position=view*vec4(P,1.);}';
const fragmentSource='precision mediump float; varying vec3 N,P;uniform vec3 color,eye,light;uniform float alpha,shine,material;void main(){vec3 n=normalize(N),v=normalize(eye-P),l=normalize(light-P);float diffuse=max(dot(n,l),0.);float sky=.5+.5*n.y;float fres=pow(1.-abs(dot(n,v)),3.);float spec=pow(max(dot(n,normalize(v+l)),0.),mix(18.,90.,shine));float soft=pow(max(dot(n,normalize(v+normalize(vec3(-.8,.35,.4)))),0.),20.);vec3 c=color*(.39+.42*sky+.48*diffuse)+shine*(spec*vec3(1.,.90,.72)+.43*soft)+.22*shine*fres;float a=alpha;if(material>1.5){c=color;}else if(material>.5){c=mix(color,vec3(.93,.97,.96),.5*fres)+vec3(spec*.65+soft*.4);a=alpha+(1.-alpha)*fres*.63;}gl_FragColor=vec4(c,a);}';
function renderer(canvas){
  const gl=canvas.getContext('webgl',{antialias:true,alpha:true,preserveDrawingBuffer:false,premultipliedAlpha:false});
  if(!gl)return null;
  const prog=gl.createProgram();
  for(const [kind,src] of [[gl.VERTEX_SHADER,vertexSource],[gl.FRAGMENT_SHADER,fragmentSource]]){
    const shader=gl.createShader(kind);gl.shaderSource(shader,src);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));gl.attachShader(prog,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(prog);if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));gl.useProgram(prog);
  const loc=Object.fromEntries(['model','view','color','eye','light','alpha','shine','material'].map(k=>[k,gl.getUniformLocation(prog,k)]));
  const pos=gl.getAttribLocation(prog,'position'),norm=gl.getAttribLocation(prog,'normal');
  gl.enableVertexAttribArray(pos);gl.enableVertexAttribArray(norm);
  const cyl=lathe([[0,0],[1,0],[1,1],[0,1]]);
  const meshes={box:cube(),cyl,hex:lathe([[0,0],[1,0],[1,1],[0,1]],6),jar:lathe([[.12,0],[.57,.025],[.81,.065],[.95,.12],[1,.19],[1,1]]),tube:lathe([[1,0],[1,1]]),disk:lathe([[1,0],[0,0]]),shade:lathe([[.22,0],[.34,.12],[1,.84],[1,.93],[.96,1]]),sleeve:bagHousing()};
  const buffers={};for(const [name,arr] of Object.entries(meshes)){const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(arr),gl.STATIC_DRAW);buffers[name]={buf,len:arr.length/6};}
  gl.enable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  function start(w,h,target,yaw,pitch,zoom,lit){
    gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    const dir=unit([Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)]);
    const right=unit(cross([0,1,0],dir)),up=cross(dir,right),eye=target.map((v,i)=>v+dir[i]*14);
    const halfWidth=Math.max(3.30,2.14*w/h)/zoom,halfHeight=halfWidth*h/w;
    const rows=[right.map(v=>v/halfWidth),up.map(v=>v/halfHeight),dir.map(v=>-v/16)];
    const [x,y,z]=rows;const mat=new Float32Array([x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,target),-dot(y,target),-dot(z,target),1]);
    gl.useProgram(prog);gl.uniformMatrix4fv(loc.view,false,mat);gl.uniform3fv(loc.eye,eye);gl.uniform3fv(loc.light,lit);
  }
  function draw(it){const {buf,len}=buffers[it.mesh];gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.vertexAttribPointer(pos,3,gl.FLOAT,false,24,0);gl.vertexAttribPointer(norm,3,gl.FLOAT,false,24,12);gl.uniformMatrix4fv(loc.model,false,it.matrix);gl.uniform3fv(loc.color,it.color);gl.uniform1f(loc.shine,it.shine);gl.uniform1f(loc.alpha,it.alpha);gl.uniform1f(loc.material,it.material);gl.depthMask(it.alpha===1);gl.drawArrays(gl.TRIANGLES,0,len);}
  return {start,draw,end(){gl.depthMask(true);},destroy(){for(const b of Object.values(buffers))gl.deleteBuffer(b.buf);gl.deleteProgram(prog);}};
}
function assembly(d,f){
  const opaque=[],clear=[],isBag=d.origin==='cytiva',blank=d.origin==='blank';
  const parts=d.assembly||{},present=name=>parts[name] ?? !blank;
  const rad=clamp(Number(d.vesselDiameter_mm)||(isBag?203.2:130),50,350)/200, h=clamp(Number(d.vesselHeight_mm)||(isBag?305:250),80,500)/100;
  const x=0,y=.34,z=0,top=y+h;const lamp=clamp(Number(f?.appearance?.lamp??f?.lamp??d.lamp??45),0,100)/100;
  const camY=clamp(1.62+Number(d.cameraHeight_mm||0)/100,.63,4.2);
  function item(mesh,p,scale,color,shine=.2,alpha=1,material=0,basis){(alpha<1?clear:opaque).push({mesh,matrix:transform(p,scale,basis),color,shine,alpha,material});}
  const box=(p,s,c,sh)=>item('box',p,s,c,sh),cyl=(p,r,height,c,sh)=>item('cyl',p,[r,height,r],c,sh);
  function rod(a,b,r,c,sh=.65,mesh='cyl'){const aim=beam(a,b); item(mesh,a,[r,aim.length,r],c,sh,1,0,aim.basis);}
  function wire(points,r=.018,c=rubber){for(let j=1;j<points.length;j++)rod(points[j-1],points[j],r,c,.18);}
  box([0,-.11,0],[22,.21,18],[.39,.41,.41],.02);
  for(let j=-8;j<=8;j++){box([j,-.001,0],[.009,.003,15],[.34,.36,.36],0);box([0,-.001,j],[19,.003,.009],[.34,.36,.36],0);}
  if(present('vessel')){
    cyl([0,.015,0],rad*1.34,.065,charcoal,.7);
    cyl([0,.08,0],rad*1.28,.085,polish,.9);
    const railRadius=rad*(isBag?1.18:1.16);
    for(let i=0;i<(isBag?4:3);i++){const theta=TAU*i/(isBag?4:3)+.4,px=Math.sin(theta)*railRadius,pz=Math.cos(theta)*railRadius;
      cyl([px,.14,pz],.042,top-.03,metal,.96);cyl([px,.15,pz],.066,.10,charcoal,.4);
      cyl([px,top-.02,pz],.075,.085,polish,.8);}
    // A wetted glass or bag surface sits inside the separate support.
    const fraction=clamp(Number.isFinite(f?.appearance?.surfaceBand)?f.appearance.surfaceBand/16:
      Number(d.fill_L??(isBag?7:1.4))*1000/(Math.PI*(rad*10)**2*(h*10)),0,.97);
    const liquidH=h*fraction;
    if(present('heater')&&!isBag) cyl([0,.19,0],rad*1.08,.095,charcoal,.6);
    if(isBag){
      item('sleeve',[0,y+.1,0],[rad*1.035,h*.9,rad*1.035],[.9,.89,.83],.18);
      box([rad*.72,y+h*.36,rad*.76],[.19,.20,.08],metal,.75);
      cyl([0,top+.1,0],.18,.14,[.64,.36,.19],.38);
    }else{
      cyl([0,top+.07,0],.15,.11,metal,.86);cyl([0,top+.18,0],.14,.29,charcoal,.62);
      rod([0,y+.20,0],[0,top,0],.021,polish,.95);
      const turn=d.processView ? (d.processView.progress||0)*.12 : 0;
      for(const level of [.27,.57]){for(let i=0;i<3;i++){const a=TAU*i/3+.4+turn,end=[.22*Math.sin(a),y+h*level+.045,.22*Math.cos(a)];
        rod([0,y+h*level,0],end,.062,polish,.9,'hex');}}
    }
    if(present('probe'))rod([rad*.48,y+h*.30,-.1],[rad*.48,top+.18,-.1],.024,metal,.85);
    for(let i=0;i<8;i++){const a=i*TAU/8;const px=Math.cos(a)*rad*.77,pz=Math.sin(a)*rad*.77;
      item('hex',[px,top+.071,pz],[.065,.05,.065],polish,.86);
      if(i%3===1){cyl([px,top+.10,pz],.035,.16,metal,.83);wire([[px,top+.24,pz],[px+.06,top+.37,pz],[px+.18,top+.41,pz-.13],[px+.33,top+.26,pz-.22]],.023,[.66,.68,.65]);}}
    cyl([0,top-.045,0],rad*1.09,.085,metal,.98);cyl([0,top+.04,0],rad*1.035,.032,polish,.93);
    // Draw the contained fluid before the enclosing glass so both surfaces blend.
    if(liquidH>0){
      const liquidColor=d.processView ? [.74,.49,.26] : [.20,.54,.55];
      item('jar',[x,y,z],[rad*.95,liquidH,rad*.95],liquidColor,.6,.42,1);
      item('disk',[x,y+liquidH,z],[rad*.955,1,rad*.955],d.processView ? [.85,.64,.36] : [.46,.74,.73],.75,.65,1);
      item('tube',[x,y+liquidH-.009,z],[rad*.962,.017,rad*.962],[.84,.94,.91],.85,.64,1);
    }
    item('jar',[x,y,z],[rad,h,rad],[.77,.86,.86],.93,.12,1);
  }
  if(d.processView){
    const feed=[.27,.57,.56], harvest=[.85,.53,.21];
    function processLine(points,color,active){
      wire(points,.033,color);
      if(!active)return;
      const step=((d.processView.progress||0)%18)/18*(points.length-1);
      const index=Math.floor(step), a=points[index], b=points[index+1];
      const position=t=>a.map((v,i)=>v+(b[i]-v)*t);
      const start=Math.min(.84,step-index);
      rod(position(start),position(start+.15),.046,[.99,.90,.71],.75);
    }
    function reservoir(px, fraction, color){
      const radius=.42, height=1.12;
      cyl([px,.02,.05],radius*1.16,.07,charcoal,.42);
      const liquid=clamp(fraction,0,1)*height;
      if(liquid>.001){
        item('cyl',[px,.10,.05],[radius*.94,liquid,radius*.94],color,.55,.55,1);
        item('disk',[px,.10+liquid,.05],[radius*.95,1,radius*.95],color,.4,.78,1);
      }
      item('jar',[px,.09,.05],[radius,height+.08,radius],[.78,.88,.86],.68,.16,1);
      cyl([px,1.29,.05],radius,.06,[.68,.73,.71],.72);
      cyl([px,1.35,.05],radius*.51,.11,color,.55);
      for(let i=0;i<4;i++)box([px-.18,.34+.20*i,.43],[.11,.012,.02],[.61,.70,.66],.2);
    }
    reservoir(-2.05,d.processView.feedFraction,feed);
    reservoir(2.05,d.processView.harvestFraction,harvest);
    processLine([[-2.05,1.46,.05],[-2.05,1.70,.05],[-1.49,1.80,-.10],[-1.16,top+.40,-.07],[-.23,top+.49,0],[-.23,top+.14,0]],feed,d.processView.feedActive);
    if(isBag){
      const fx=1.32;
      box([fx,.09,-.05],[.34,.16,.48],charcoal,.4);
      cyl([fx,.14,-.05],.034,1.70,polish,.81);
      cyl([fx,1.42,.16],.11,.72,[.78,.82,.78],.55);
      for(const level of [1.43,2.07])cyl([fx,level,.16],.14,.08,teal,.55);
      processLine([[rad*.76,.77,.03],[fx,.67,.16],[fx,1.42,.16]],feed,d.processView.exchangeActive);
      processLine([[fx,2.14,.16],[fx,top+.26,.17],[.31,top+.32,.08],[.31,top+.09,.08]],feed,d.processView.exchangeActive);
      processLine([[fx,1.79,.18],[1.66,1.82,.25],[2.05,1.60,.12],[2.05,1.46,.05]],harvest,d.processView.exchangeActive);
    }else{
      wire([[.31,top+.14,.09],[.31,top+.38,.09],[.98,top+.39,.10],[1.50,1.75,.18],[2.05,1.60,.12],[2.05,1.46,.05]],.033,harvest);
    }
    return {opaque,clear,light:[2.1,5.3,3.1],height:top};
  }
  if(present('mount')){
    box([-1.91,.075,.48],[.73,.12,.53],charcoal,.58);cyl([-1.92,.14,.48],.085,.37,metal,.85);
    rod([-1.92,.46,.48],[-1.62,camY-.32,.45],.068,metal,.91);
    cyl([-1.62,camY-.34,.45],.084,.22,charcoal,.68);
    for(const dx of [-.22,.22])for(const dz of [-.15,.15])cyl([-1.91+dx,.138,.48+dz],.031,.012,polish,.8);
  }
  if(present('camera')){
    box([-1.62,camY,.45],[.42,.38,.41],charcoal,.64);
    const tip=[-1.20,camY,.36];rod([-1.43,camY,.45],tip,.14,rubber,.52);
    rod(tip,[-1.18,camY,.35],.105,[.10,.32,.33],.98);
    box([-1.67,camY+.05,.661],[.055,.021,.009],teal,.12);
    wire([[-1.84,camY,.45],[-2.12,camY-.04,.48],[-2.38,.63,.50],[-2.39,.08,.59],[-2.84,.035,.82]]);
  }
  const lx=2.02, lz=-.38, head=[1.24+lamp*.74,2.15+lamp*.64,-.08+lamp*.36];
  cyl([lx,.015,lz],.34,.12,charcoal,.7);cyl([lx,.13,lz],.15,.075,metal,.74);
  rod([lx,.18,lz],[lx-.06,1.25,lz],.048,metal);
  rod([lx-.06,1.25,lz],head,.047,metal);
  const aim=beam(head,[0,1.3,0]);item('shade',head,[.27,.36,.27],brass,.78,1,0,aim.basis);
  const face=head.map((n,i)=>n+aim.basis[1][i]*.355);item('disk',face,[.25,.1,.25],[1,.91,.69],0,1,2,aim.basis);
  return {opaque,clear,light:[head[0]+.8,head[1]+2,head[2]+3],height:top};
}
function drawFallback(canvas, d, f, yaw, zoom){
  const ctx=canvas.getContext('2d');if(!ctx)return;
  const w=canvas.width,h=canvas.height;ctx.clearRect(0,0,w,h);const k=Math.min(w/6.3,h/4.4)*zoom;const y=h*.85;
  ctx.save();ctx.translate(w*.50,y);ctx.scale(k,k);
  ctx.fillStyle='#8d9793';ctx.fillRect(-10,0,20,10);
  const bag=d.origin==='cytiva', blank=d.origin==='blank';
  const r=clamp(Number(d.vesselDiameter_mm)||(bag?203.2:130),50,350)/200;
  const th=clamp(Number(d.vesselHeight_mm)||(bag?305:250),80,500)/100;
  const frac=Number.isFinite(f?.appearance?.surfaceBand)?f.appearance.surfaceBand/16:
    clamp(Number(d.fill_L??(bag?7:1.35))*1000/(Math.PI*(r*10)**2*(th*10)),0,1);
  const visible=name=>d.assembly?.[name] ?? !blank;
  const rect=(x,y,a,b,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,a,b)};
  if(visible('vessel')){
    ctx.strokeStyle='#4a5657';ctx.lineWidth=.04;ctx.strokeRect(-r,-th,r*2,th-.22);
    rect(-r+.03,-.22-frac*(th-.22),r*2-.06,frac*(th-.22),d.processView?'#bd975f':'#8dbeb9');rect(-r-.08,-th-.05,r*2+.16,.12,'#526061');
    if(bag){rect(-r,-th+.14,r*.70,th-.40,'#ebece6');rect(r*.36,-th+.14,r*.64,th-.40,'#ebece6');}
    for(const a of [.3,2.4,4.5])rect(Math.cos(a+yaw)*r*1.18,-th,.035,th,'#647070');
  }
  if(d.processView){
    for(const [px,fraction,color] of [[-2.05,d.processView.feedFraction,'#398279'],[2.05,d.processView.harvestFraction,'#b97d39']]){
      ctx.strokeStyle=color;ctx.lineWidth=.035;
      ctx.beginPath();ctx.moveTo(px,-1.30);ctx.lineTo(px,-1.62);
      if(bag && px>0){ctx.lineTo(1.34,-1.62);}
      else{ctx.lineTo(px*.60,-th-.14);ctx.lineTo(px*.10,-th-.14);}
      ctx.stroke();
      ctx.strokeRect(px-.40,-1.20,.80,1.16);
      const liquid=clamp(fraction,0,1)*1.13;
      rect(px-.38,-.05-liquid,.76,liquid,color);rect(px-.22,-1.33,.44,.13,color);
    }
    if(bag){
      ctx.strokeStyle='#398279';ctx.lineWidth=.035;
      ctx.beginPath();ctx.moveTo(r*.76,-.77);ctx.lineTo(1.34,-.67);ctx.lineTo(1.34,-th-.20);
      ctx.lineTo(.31,-th-.20);ctx.lineTo(.31,-th);ctx.stroke();
      rect(1.26,-1.91,.16,.67,'#49746a');
    }
    ctx.restore();return;
  }
  const camY=clamp(1.62+Number(d.cameraHeight_mm||0)/100,.63,4.2);
  if(visible('mount')){rect(-2.08,-.08,.7,.08,'#3e4747');rect(-1.81,-camY,.065,camY-.08,'#647070');}
  if(visible('camera'))rect(-1.96,-camY-.12,.47,.32,'#343b3a');
  const lamp=clamp(Number(f?.appearance?.lamp??d.lamp??45),0,100)/100;
  rect(1.77,-.09,.57,.09,'#444b49');rect(2.01,-2.03,.055,2.0,'#66716e');
  rect(1.45+lamp*.5,-2.20,.62-lamp*.22,.24,'#887453');
  ctx.restore();
}
export function createWaterScene(canvas) {
  let gl=null, fallback=null;
  let d={},f=null,yaw=-.22,pitch=.23,scale=1,raf=0,last=null,alive=true,model=null;
  canvas.style.background='linear-gradient(165deg,#d8ded8 0%,#aeb8b4 55%,#83918c 100%)';
  function useSchematic(){
    gl=null;
    canvas.dataset.renderer='schematic';
    if(fallback)return;
    // A canvas that acquired WebGL cannot acquire a 2D context after GPU loss.
    // Keep the original focus and pointer target and paint directly over it.
    fallback=document.createElement('canvas');
    fallback.setAttribute('aria-hidden','true');
    fallback.dataset.sceneFallback='';
    Object.assign(fallback.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',background:canvas.style.background});
    canvas.after(fallback);
  }
  function initializeRenderer(){
    try{gl=renderer(canvas);}catch(err){console.warn('Workbench renderer:',err.message);}
    if(!gl){useSchematic();return;}
    fallback?.remove();fallback=null;
    canvas.dataset.renderer='webgl';
  }
  function paint(){
    raf=0;if(!alive||!canvas.isConnected)return;
    const rect=canvas.getBoundingClientRect(),ratio=Math.min(window.devicePixelRatio||1,1.7);
    const w=Math.max(1,Math.round(rect.width*ratio)),h=Math.max(1,Math.round(rect.height*ratio));
    if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
    if(fallback){
      if(fallback.width!==w)fallback.width=w;
      if(fallback.height!==h)fallback.height=h;
      drawFallback(fallback,d,f,yaw,scale);return;
    }
    const scene=model??=assembly(d,f);
    gl.start(w,h,[0,scene.height*.50+.04,0],yaw,pitch,scale,scene.light);
    for(const item of scene.opaque)gl.draw(item);for(const item of scene.clear)gl.draw(item);gl.end();
  }
  function refresh(){if(alive&&!raf)raf=requestAnimationFrame(paint);}
  const api={update(design,frame){d=design||{};f=frame||null;model=null;refresh();},orbit(dx,dy=0){yaw+=dx*.01;pitch=clamp(pitch+dy*.008,-.08,1.1);refresh();},zoom(factor){scale=clamp(scale*factor,.6,2.2);refresh();},reset(){yaw=-.22;pitch=.23;scale=1;refresh();},destroy(){alive=false;cancelAnimationFrame(raf);observer.disconnect();abort.abort();gl?.destroy();fallback?.remove();}};
  const observer=new ResizeObserver(refresh);observer.observe(canvas);
  const abort=new AbortController(),opts={signal:abort.signal};
  canvas.addEventListener('webglcontextlost', e=>{e.preventDefault();useSchematic();refresh();},opts);
  canvas.addEventListener('webglcontextrestored', ()=>{initializeRenderer();refresh();},opts);
  initializeRenderer();
  canvas.addEventListener('pointerdown',e=>{last=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);},opts);
  canvas.addEventListener('pointermove',e=>{if(last){api.orbit(last[0]-e.clientX,e.clientY-last[1]);last=[e.clientX,e.clientY];}},opts);
  for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,()=>{last=null},opts);
  canvas.addEventListener('wheel',e=>{e.preventDefault();api.zoom(e.deltaY>0?.94:1.06)},{passive:false,signal:abort.signal});
  canvas.addEventListener('keydown',e=>{if(e.key==='ArrowLeft')api.orbit(-8);else if(e.key==='ArrowRight')api.orbit(8);else if(e.key==='ArrowUp')api.orbit(0,8);else if(e.key==='ArrowDown')api.orbit(0,-8);else if(e.key==='+')api.zoom(1.1);else if(e.key==='-')api.zoom(.9);else if(e.key==='Home')api.reset();else return;e.preventDefault();},opts);
  refresh();return api;
}
