/* Interactive, orthographic water-test assembly. All geometry is generated locally. */
(() => {
  'use strict';

  const TAU = Math.PI * 2;
  const parts = {
    vessel: 'Glass vessel', camera: 'External camera', agitator: 'Agitator',
    valve: 'Outlet valve', probe: 'Removable probe', stand: 'Instrument stand'
  };
  const materials = {
    steel: { rgb: [150, 168, 173], metal: true },
    polished: { rgb: [185, 199, 200], metal: true },
    graphite: { rgb: [53, 69, 75], metal: true },
    rubber: { rgb: [48, 62, 63] },
    motor: { rgb: [56, 103, 107], metal: true },
    red: { rgb: [179, 82, 51], metal: true },
    amber: { rgb: [229, 168, 71] },
    shell: { rgb: [125, 172, 178], alpha: 0.09 },
    lip: { rgb: [152, 198, 200], alpha: 0.30 },
    water: { rgb: [74, 165, 174], alpha: 0.34 },
    surface: { rgb: [94, 194, 198], alpha: 0.67 },
    lens: { rgb: [23, 88, 99], metal: true }
  };
  const plus = (a, b) => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
  const minus = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
  const times = (a, k) => [a[0]*k, a[1]*k, a[2]*k];
  const dot = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const unit = a => times(a, 1/(Math.hypot(...a)||1));
  const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
  const positive = value => Math.max(0, value);
  const safeNumber = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  const sun = unit([-0.65, 1, 0.82]);
  const rimLight = unit([0.96, 0.54, -0.23]);
  const defaultState = { level: 53, temp: 24, speed: 0, valve: 65, mount: 'mid', selected: '', light: 'diffuse', strip: 'left', running: false, probeInstalled: true };

  class Geometry {
    constructor() { this.items = []; }
    face(id, material, points, normal, opts = {}) {
      const center = times(points.reduce(plus, [0, 0, 0]), 1 / points.length);
      this.items.push({ id, material, points, normal: unit(normal), center, ...opts });
    }
    line(id, points, color, width = 1, opts = {}) {
      const center = times(points.reduce(plus, [0,0,0]), 1/points.length);
      this.items.push({kind:'line',id,points,center,color,width,...opts});
    }
    label(id, text, center) {
      this.items.push({kind:'label', id, text, center, points:[center]});
    }
    box(id, mat, center, size, yaw = 0) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const rotate = ([x,y,z]) => [x*c+z*s,y,-x*s+z*c];
      const [w,h,d] = size.map(v=>v/2);
      const points = [[-w,-h,-d],[w,-h,-d],[w,h,-d],[-w,h,-d],[-w,-h,d],[w,-h,d],[w,h,d],[-w,h,d]].map(p=>plus(rotate(p),center));
      for(const [indices,n] of [[[0,3,2,1],[0,0,-1]],[[4,5,6,7],[0,0,1]],[[0,4,7,3],[-1,0,0]],[[1,2,6,5],[1,0,0]],[[3,7,6,2],[0,1,0]],[[0,1,5,4],[0,-1,0]]]) {
        this.face(id,mat,indices.map(i=>points[i]),rotate(n));
      }
    }
    tube(id, mat, start, end, r1, r2 = r1, count = 20) {
      const delta=minus(end,start), axis=unit(delta);
      const u=unit(cross(Math.abs(axis[1])<0.9 ? [0,1,0] : [0,0,1],axis)), v=cross(axis,u);
      const axes=[], lower=[], upper=[];
      for(let i=0;i<count;i++) {
        const a=i/count*TAU, rad=plus(times(u,Math.cos(a)),times(v,Math.sin(a)));
        axes.push(rad);lower.push(plus(start,times(rad,r1)));upper.push(plus(end,times(rad,r2)));
      }
      for(let i=0;i<count;i++) {
        const j=(i+1)%count;
        const radial=unit(plus(axes[i],axes[j]));
        const n=plus(radial,times(axis,(r1-r2)/(Math.hypot(...delta)||1)));
        this.face(id,mat,[lower[i],lower[j],upper[j],upper[i]],n);
      }
      this.face(id,mat,upper,axis); this.face(id,mat,lower,times(axis,-1));
    }
    lathe(id, material, profile, count = 52, opts = {}) {
      const rings=profile.map(([r,y]) => Array.from({length:count},(_,i)=>[r*Math.cos(TAU*i/count),y,r*Math.sin(TAU*i/count)]));
      for(let k=1;k<rings.length;k++) {
        const [r0,y0]=profile[k-1], [r1,y1]=profile[k];
        for(let i=0;i<count;i++) {
          const j=(i+1)%count, a=TAU*(i+0.5)/count;
          const n=[Math.cos(a)*(y1-y0),r0-r1,Math.sin(a)*(y1-y0)];
          this.face(id,material,[rings[k-1][i],rings[k-1][j],rings[k][j],rings[k][i]],n,opts);
        }
      }
    }
  }

  function makeAssembly(state) {
    const g=new Geometry();
    const rod=(id,mat,a,b,r,segments=14)=>g.tube(id,mat,a,b,r,r,segments);
    const cyl=(id,mat,x,z,y0,y1,r,segments=22)=>rod(id,mat,[x,y0,z],[x,y1,z],r,segments);
    const cable=(id,mat,path,r)=>{for(let i=1;i<path.length;i++)rod(id,mat,path[i-1],path[i],r,8);};

    // Skid frame and adjustable feet.
    for(const z of [-0.77,0.77]) g.box('stand','graphite',[0,0.16,z],[2.36,0.15,0.14]);
    for(const x of [-1.11,1.11]) g.box('stand','steel',[x,0.17,0],[0.13,0.12,1.66]);
    for(const x of [-1.08,1.08]) for(const z of [-0.76,0.76]) {
      cyl('stand','rubber',x,z,0.01,0.09,0.12,14);
      cyl('stand','polished',x,z,0.09,0.21,0.05,12);
      cyl('stand','steel',x,z,0.22,0.25,0.061,6);
    }
    for(const a of [0.48, 2.66, 4.75]) {
      const x=Math.cos(a)*0.87,z=Math.sin(a)*0.87;
      rod('stand','steel',[x*1.17,0.2,z*1.17],[x,0.98,z],0.052);
      cyl('stand','graphite',x,z,0.88,0.99,0.076);
    }
    // Lower flanges, rounded glass bowl, upper gasket and bolted lid.
    g.lathe('vessel','steel',[[0.32,0.46],[0.43,0.48],[0.62,0.58],[0.78,0.69],[0.94,0.83],[0.98,0.90]],52);
    g.lathe('vessel','graphite',[[0.92,0.83],[1.01,0.85],[1.01,0.90],[0.96,0.91]],56);
    g.lathe('vessel','polished',[[0.94,0.90],[1.01,0.912],[1.01,0.947],[0.96,0.956]],56);
    g.lathe('vessel','shell',[[0.955,0.954],[0.958,1.06],[0.958,2.7]],64,{shell:true});
    g.lathe('vessel','lip',[[0.957,2.68],[0.98,2.70],[0.98,2.735]],60,{shell:true});
    g.lathe('vessel','graphite',[[0.955,2.725],[1.017,2.736],[1.017,2.775],[0.965,2.785]],56);
    g.lathe('vessel','steel',[[0.956,2.765],[1.055,2.78],[1.066,2.805],[1.065,2.849],[1.02,2.864],[0.87,2.88],[0.65,2.942],[0.25,2.982],[0,2.984]],64);
    for(let i=0;i<12;i++) {
      const a=TAU*i/12+0.08, x=Math.cos(a)*0.965,z=Math.sin(a)*0.965;
      cyl('vessel','polished',x,z,2.851,2.873,0.051,12);
      cyl('vessel','graphite',x,z,2.872,2.914,0.039,6);
    }
    const height=0.955+state.level*0.01708;
    if(state.level>0) {
      g.lathe('vessel','water',[[0.942,0.951],[0.942,height]],64,{shell:true,liquid:true});
      g.lathe('vessel','surface',[[0.942,height],[0.915,height-0.009],[0,height-0.009]],64,{liquid:true});
    }
    // Graduations are etched in the wall. Their occlusion follows the glass.
    const gaugeAngle=1.01, r=0.965;
    for(let tick=0;tick<=20;tick++) {
      const y=0.956+tick*0.0854, major=tick%5===0;
      const a1=gaugeAngle+(major?0.18:0.085);
      const p=[r*Math.cos(gaugeAngle),y,r*Math.sin(gaugeAngle)], q=[r*Math.cos(a1),y,r*Math.sin(a1)];
      g.line('vessel',[p,q],major?'rgba(39,71,78,.7)':'rgba(49,79,85,.5)',major?1.2:0.7,{shell:true});
      if(major) g.label('vessel',String(tick*5),[r*Math.cos(a1+0.08),y,r*Math.sin(a1+0.08)]);
    }
    // A serviceable overhead drive and two blade cartridges.
    g.lathe('agitator','polished',[[0.25,2.975],[0.31,2.986],[0.30,3.025],[0.18,3.046],[0.17,3.14]],40);
    cyl('agitator','graphite',0,0,3.085,3.22,0.14);
    g.lathe('agitator','steel',[[0.16,3.19],[0.25,3.22],[0.26,3.27],[0.245,3.31]],32);
    g.lathe('agitator','motor',[[0.23,3.302],[0.246,3.32],[0.246,3.66],[0.205,3.71],[0.12,3.73],[0,3.73]],36);
    for(let i=0;i<12;i++) {
      const a=TAU*i/12,x=Math.cos(a)*0.247,z=Math.sin(a)*0.247;
      g.box('agitator','motor',[x,3.49,z],[0.038,0.26,0.016],-a);
    }
    cyl('agitator','polished',0,0,0.99,2.976,0.029,16);
    cyl('agitator','polished',0,0,1.08,1.2,0.08);
    cyl('agitator','polished',0,0,1.76,1.86,0.075);
    // Probe represented as a removable top-entry cartridge.
    const probeX=0.52,probeZ=0.12;
    cyl('probe','polished',probeX,probeZ,2.946,2.984,0.123);
    cyl('probe','graphite',probeX,probeZ,2.984,3.034,0.096,6);
    const raise=state.probeInstalled===false?0.86:0;
    const probeTube=(mat,y0,y1,r,n)=>cyl('probe',mat,probeX,probeZ,y0+raise,y1+raise,r,n);
    probeTube('polished',1.37,3.07,0.03,14);
    probeTube('graphite',1.32,1.39,0.037,14);
    probeTube('steel',3.034,3.15,0.061,16);
    probeTube('red',3.10,3.21,0.07,16);
    probeTube('graphite',3.21,3.28,0.049,12);
    cable('probe','rubber',[[0.52,3.245+raise,.12],[.55,3.32+raise,.13],[.62,3.35+raise,.14],[.72,3.34+raise,.15],[.82,3.27+raise,.16],[.91,3.08+raise,.16],[1.03,2.91+raise,.18]],.015);
    for(const [x,z] of [[-.56,-.23],[-.15,.57],[.25,-.66]]) {
      cyl('vessel','polished',x,z,2.925,2.985,.113);
      cyl('vessel','steel',x,z,2.984,3.065,.072);
      cyl('vessel','graphite',x,z,3.063,3.082,.079,18);
    }
    // A ball valve with a recognizable stem and lever.
    const outlet=[[.59,.64,.1],[1.0,.64,.1],[1.36,.64,.1]];
    cable('valve','polished',outlet,.085);
    rod('valve','steel',[1.04,.64,.1],[1.13,.64,.1],.137,6);
    rod('valve','steel',[1.21,.64,.1],[1.44,.64,.1],.15,16);
    rod('valve','polished',[1.44,.64,.1],[1.58,.64,.1],.108,12);
    rod('valve','steel',[1.56,.64,.1],[1.60,.64,.1],.138,16);
    rod('valve','rubber',[1.599,.64,.1],[1.608,.64,.1],.08,16);
    cyl('valve','steel',1.32,.10,.74,.92,.054,10);
    cyl('valve','graphite',1.32,.1,.83,.875,.079,6);
    // Stationary position plate under the quarter-turn handle.
    cyl('valve','polished',1.32,.1,.891,.902,.15,24);
    for(let tick=0;tick<=4;tick++) {
      const a=Math.PI*tick/8;
      const mark=r=>[1.32+r*Math.cos(a),.904,.1+r*Math.sin(a)];
      g.line('valve',[mark(.106),mark(.143)],'rgba(54,75,73,.85)',1);
    }
    cyl('valve','polished',1.32,.1,.941,.969,.044,6);
    // External camera, mounting rail, lens rings and data cable.
    const cx=-1.74,cz=.58, cy=state.mount==='high'?2.32:state.mount==='low'?1.24:1.77;
    g.box('camera','graphite',[cx,.078,cz],[.65,.09,.48]);
    cyl('camera','polished',cx,cz,.12,2.58,.042,16);
    cyl('camera','graphite',cx,cz,2.57,2.61,.05,14);
    g.box('camera','steel',[cx,cy-.19,cz],[.17,.13,.17]);
    g.box('camera','graphite',[cx+.055,cy-.11,cz],[.17,.12,.12]);
    g.box('camera','graphite',[cx+.035,cy+.005,cz],[.38,.23,.31]);
    g.box('camera','steel',[cx-.159,cy+.005,cz],[.018,.20,.27]);
    for(let i=0;i<5;i++) g.box('camera','rubber',[cx-.09+i*.057,cy+.005,cz+.157],[.016,.16,.012]);
    const lensAxis=unit([1,0,-.31]), start=[cx+.222,cy+.01,cz];
    const barrel=(mat,a,b,r)=>rod('camera',mat,plus(start,times(lensAxis,a)),plus(start,times(lensAxis,b)),r,18);
    barrel('steel',0,.035,.111);barrel('graphite',.035,.17,.097);barrel('rubber',.075,.109,.108);barrel('graphite',.155,.188,.105);barrel('lens',.187,.19,.077);
    g.box('camera','amber',[cx-.08,cy+.063,cz+.163],[.045,.018,.015]);
    const wire=[[cx-.17,cy+.01,cz],[cx-.27,cy+.01,cz],[cx-.31,cy-.045,cz],[cx-.33,cy-.24,cz],[cx-.30,cy-.42,cz],[cx-.22,cy-.50,cz],[cx-.09,cy-.50,cz],[cx,cy-.43,cz],[cx,cy-.37,cz]];
    cable('camera','rubber',wire,.012);
    return {items:g.items,height,cy};
  }

  function rotor(angle) {
    const g=new Geometry();
    for(const [y,r,count] of [[1.14,.50,3],[1.80,.37,3]]) {
      for(let i=0;i<count;i++) {
        const a=angle+i*TAU/count+(y>1.5 ? .5 : 0), c=Math.cos(a),s=Math.sin(a);
        const blade=(r,t,h)=>[r*c-t*s,y+h,r*s+t*c];
        const points=[blade(.04,-.035,0),blade(r,-.092,.035),blade(r,.07,.124),blade(.075,.039,.038)];
        g.face('agitator','polished',points,cross(minus(points[2],points[0]),minus(points[1],points[0])),{double:true});
      }
    }
    return g.items;
  }

  function valveLever(travel) {
    const g=new Geometry();
    // At full travel the lever follows the outlet. At zero it is perpendicular.
    const angle=(100-travel)*Math.PI/200;
    const place=offset=>[1.32+offset*Math.cos(angle),.925,.1+offset*Math.sin(angle)];
    g.box('valve','red',place(.205),[.53,.057,.088],-angle);
    g.box('valve','red',place(.40),[.19,.069,.106],-angle);
    return g.items;
  }

  function shade(item,view,halfLight,selection) {
    const mat=materials[item.material], n=item.normal;
    const facing=dot(n,view);
    const fresnel=Math.pow(1-Math.abs(facing),2);
    const diffuse=positive(dot(n,sun)), rim=positive(dot(n,rimLight));
    let intensity=.68+.29*diffuse+.14*rim;
    if(mat.metal) intensity+=.21*Math.pow(positive(dot(n,halfLight)),12)+.12*fresnel;
    if(mat.alpha) intensity=.86+.14*diffuse+.10*fresnel;
    const mix=selection===item.id ? .11 : 0;
    const rgb=mat.rgb.map((v,i)=>clamp(Math.round(v*intensity*(1-mix)+[35,126,147][i]*mix),0,255));
    if(!mat.alpha) return {color:'rgb('+rgb.join(',')+')',opaque:true};
    const alpha=item.material==='shell' ? mat.alpha+.18*fresnel : mat.alpha+.06*fresnel;
    return {color:'rgba('+rgb.join(',')+','+alpha+')',opaque:false};
  }

  function hitPolygon(x,y,points) {
    let inside=false;
    for(let i=0,j=points.length-1;i<points.length;j=i++) {
      const a=points[i],b=points[j];
      if((a[1]>y)!==(b[1]>y) && x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]) inside=!inside;
    }
    return inside;
  }

  function mount(canvas, options={}) {
    const ctx=canvas.getContext('2d');
    if(!ctx) throw new Error('Canvas rendering is unavailable.');
    let state={...defaultState}, assembly=makeAssembly(state), lever=valveLever(state.valve);
    let yaw=.45, pitch=.19, zoom=1, view='orbit', time=0, angle=.23;
    let width=0,height=0,raf=0,disposed=false,hitList=[],hover='',pointer=null,drawRequested=true;
    let anchors={};
    const motionOK=!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const listeners=[];
    function listen(name,fn,opts) { canvas.addEventListener(name,fn,opts); listeners.push([name,fn,opts]); }
    if(!canvas.hasAttribute('tabindex')) canvas.tabIndex=0;
    canvas.style.touchAction='none';
    canvas.style.cursor='grab';
    canvas.setAttribute('aria-label','Water reactor assembly. Drag to orbit, scroll to zoom, or click a component. Arrow keys rotate; plus and minus zoom. Tab reaches the component controls.');
    function resize() {
      const rect=canvas.getBoundingClientRect(), dpi=Math.min(window.devicePixelRatio||1,2);
      width=Math.max(1,rect.width); height=Math.max(1,rect.height);
      const w=Math.round(width*dpi),h=Math.round(height*dpi);
      if(canvas.width!==w||canvas.height!==h) {canvas.width=w;canvas.height=h;}
      ctx.setTransform(dpi,0,0,dpi,0,0);
      schedule();
    }
    function schedule() { drawRequested=true;if(!raf&&!disposed) raf=requestAnimationFrame(frame); }
    function frame(t) {
      raf=0;if(disposed)return;
      const animate=state.running&&motionOK&&state.speed>0;
      if(drawRequested||(animate&&t-time>=55)) {
        if(animate&&time) angle+=Math.min(.16,(t-time)/1000)*(.8+state.speed*.036);
        time=t;drawRequested=false;draw();
      }
      if(animate) raf=requestAnimationFrame(frame);
    }
    function draw() {
      const right=[Math.cos(yaw),0,-Math.sin(yaw)];
      const toward=[Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)];
      const up=cross(toward,right);
      const halfLight=unit(plus(toward,sun));
      const target=[-.16,1.83,0];
      // Keep the complete assembly legible across tall, square, and widescreen panes.
      const scale=Math.min(width/(4.65*Math.abs(right[0])+2.75*Math.abs(right[2])),height/(3.99*Math.cos(pitch)+2.90*Math.sin(Math.abs(pitch))))*.92*zoom;
      const centerX=width*.5-dot(target,right)*scale, centerY=height*.50+dot(target,up)*scale;
      const project=p=>[centerX+dot(p,right)*scale,centerY-dot(p,up)*scale];
      ctx.clearRect(0,0,width,height); ctx.lineJoin='round';ctx.lineCap='round';
      // Faint floor grid and layered contact shadows ground the separate components.
      const gridSize=3.6,spacing=.44;
      for(let i=-8;i<=8;i++) {
        const a=i*spacing, alpha=(1-Math.abs(a)/4.0)*.13;
        ctx.strokeStyle='rgba(82,110,119,'+alpha+')';ctx.lineWidth=.7;
        for(const path of [[[a,0,-gridSize],[a,0,gridSize]],[[-gridSize,0,a],[gridSize,0,a]]]) {
          const q=path.map(project);ctx.beginPath();ctx.moveTo(...q[0]);ctx.lineTo(...q[1]);ctx.stroke();
        }
      }
      function shadow(x,z,rx,rz,strength) {
        for(let j=5;j>0;j--) {
          const size=.58+j*.13;
          ctx.beginPath();
          for(let i=0;i<40;i++) {
            const a=TAU*i/40,q=project([x+rx*size*Math.cos(a),.011,z+rz*size*Math.sin(a)]);
            if(i===0) ctx.moveTo(...q);else ctx.lineTo(...q);
          }
          ctx.closePath();ctx.fillStyle='rgba(44,67,70,'+strength+')';ctx.fill();
        }
      }
      shadow(.14,.12,1.34,1.13,.024);shadow(-1.74,.58,.39,.31,.032);
      const sorted=[];
      for(const item of assembly.items.concat(rotor(angle),lever)) {
        const n=item.normal, mat=materials[item.material];
        if(view==='section'&&(item.shell||item.liquid)) {
          if(item.center[0]*Math.sin(yaw)+item.center[2]*Math.cos(yaw)>0.03) continue;
        }
        if(n&&!mat.alpha&&!item.double&&dot(n,toward)<-.002) continue;
        if(item.kind==='label' && (scale<77 || view==='top' || item.center[0]*toward[0]+item.center[2]*toward[2]<.22)) continue;
        const depthOffset=item.kind==='line'||item.kind==='label' ? .018 : 0;
        sorted.push({item,depth:dot(item.center,toward)+depthOffset});
      }
      sorted.sort((a,b)=>a.depth-b.depth);
      hitList=[];
      for(const {item} of sorted) {
        const q=item.points.map(project);
        if(item.kind==='label') {
          ctx.font='500 9px system-ui,sans-serif';ctx.fillStyle='rgba(43,70,74,.78)';ctx.textAlign='right';ctx.fillText(item.text,q[0][0],q[0][1]+3);continue;
        }
        ctx.beginPath();ctx.moveTo(...q[0]);for(let i=1;i<q.length;i++)ctx.lineTo(...q[i]);
        if(item.kind==='line') {ctx.strokeStyle=item.color;ctx.lineWidth=item.width;ctx.stroke();continue;}
        ctx.closePath();
        const color=shade(item,toward,halfLight,state.selected);
        ctx.fillStyle=color.color;ctx.fill();
        // Matching antialias seam strokes make curved metallic parts read as one body.
        if(color.opaque) {ctx.lineWidth=.58;ctx.strokeStyle=color.color;ctx.stroke();}
        if(q.length>=3) hitList.push({id:item.id,points:q,through:!!materials[item.material].alpha&&item.material!=='surface'});
      }
      const surfaceY=assembly.height, cameraY=assembly.cy;
      anchors={vessel:project([.70,surfaceY,.68]),camera:project([-1.65,cameraY,.65]),agitator:project([0,3.51,0]),valve:project([1.46,.90,.1]),probe:project([.52,state.probeInstalled===false?4.02:3.20,.12]),stand:project([.73,.2,.77])};
      if(state.light==='glare') {
        const a=.92, x=.962*Math.cos(a),z=.962*Math.sin(a);
        if(x*toward[0]+z*toward[2]>.15&&view!=='section') {
          const t=project([x,2.41,z]),b=project([x,1.26,z]);ctx.beginPath();ctx.moveTo(...t);ctx.lineTo(...b);
          ctx.strokeStyle='rgba(255,255,246,.62)';ctx.lineWidth=Math.max(2,scale*.06);ctx.stroke();
        }
      }
      const tag=hover||state.selected;
      if(parts[tag]&&anchors[tag]) drawTag(tag,anchors[tag]);
    }
    function drawTag(tag,anchor) {
      const [x,y]=anchor,font='500 12px system-ui,sans-serif';
      const name=tag==='valve' ? parts[tag]+' · '+Math.round(state.valve)+'% travel' : parts[tag];
      ctx.font=font;
      const tw=ctx.measureText(name).width+20, sign=x>width*.57?-1:1;
      const lx=clamp(sign>0?x+25:x-tw-25,6,Math.max(6,width-tw-6));
      const ly=clamp(y-39,4,Math.max(4,height-29)),end=sign>0?lx:lx+tw;
      ctx.strokeStyle='rgba(35,74,79,.76)';ctx.lineWidth=1;
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(end,ly+13);ctx.stroke();
      ctx.fillStyle='#126875';ctx.beginPath();ctx.arc(x,y,2.5,0,TAU);ctx.fill();
      ctx.fillStyle='rgba(247,251,250,.97)';ctx.beginPath();
      if(ctx.roundRect)ctx.roundRect(lx,ly,tw,25,5);else ctx.rect(lx,ly,tw,25);
      ctx.fill();ctx.strokeStyle='rgba(83,114,117,.45)';ctx.stroke();
      ctx.textAlign='left';ctx.fillStyle='#204146';ctx.font=font;ctx.fillText(name,lx+10,ly+16.5);
    }
    function pick(x,y) {
      let glass=null;
      for(let i=hitList.length-1;i>=0;i--) {
        const hit=hitList[i];
        if(!hitPolygon(x,y,hit.points))continue;
        if(!hit.through)return hit.id;
        if(!glass)glass=hit.id;
      }
      return glass;
    }
    function local(e) {const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];}
    function select(id) {if(!parts[id])return;state.selected=id;schedule();options.onSelect?.(id);}
    listen('pointerdown',e=>{
      if(pointer||e.button!==0)return;const q=local(e);
      pointer={id:e.pointerId,x:q[0],y:q[1],sx:q[0],sy:q[1],moved:false};
      canvas.setPointerCapture?.(e.pointerId);canvas.style.cursor='grabbing';
    });
    listen('pointermove',e=>{
      const q=local(e);
      if(!pointer) {
        const next=pick(...q)||'';if(next!==hover){hover=next;canvas.style.cursor=next?'pointer':'grab';schedule();}return;
      }
      if(pointer.id!==e.pointerId)return;
      if(Math.hypot(q[0]-pointer.sx,q[1]-pointer.sy)>4)pointer.moved=true;
      if(pointer.moved) {
        const dx=q[0]-pointer.x,dy=q[1]-pointer.y;hover='';yaw-=dx*.009;pitch=clamp(pitch+dy*.007,-.12,1.45);schedule();
      }
      pointer.x=q[0];pointer.y=q[1];
    });
    listen('pointerup',e=>{
      if(!pointer||e.pointerId!==pointer.id)return;
      if(!pointer.moved)select(pick(...local(e)));
      pointer=null;canvas.style.cursor='grab';
      if(canvas.hasPointerCapture?.(e.pointerId))canvas.releasePointerCapture(e.pointerId);
    });
    listen('pointercancel',()=>{pointer=null;hover='';canvas.style.cursor='grab';schedule();});
    listen('pointerleave',()=>{if(!pointer&&hover){hover='';canvas.style.cursor='grab';schedule();}});
    listen('wheel',e=>{e.preventDefault();zoom=clamp(zoom*Math.exp(-e.deltaY*.0016),.62,2.3);schedule();},{passive:false});
    listen('keydown',e=>{
      switch(e.key) {
        case 'ArrowLeft':yaw-=.14;break;case 'ArrowRight':yaw+=.14;break;
        case 'ArrowUp':pitch=clamp(pitch+.1,-.12,1.45);break;case 'ArrowDown':pitch=clamp(pitch-.1,-.12,1.45);break;
        case '+':case '=':zoom=clamp(zoom*1.13,.62,2.3);break;
        case '-':zoom=clamp(zoom/1.13,.62,2.3);break;
        case 'Home':setView('orbit');break;
        case 'Enter':case ' ': {
          const ids=Object.keys(parts);select(ids[(ids.indexOf(state.selected)+1)%ids.length]);break;
        }
        default:return;
      }
      e.preventDefault();schedule();
    });
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(resize):null;
    observer?.observe(canvas);window.addEventListener('resize',resize);
    function update(config) {
      if(!config||disposed)return;
      const previous={level:state.level,mount:state.mount,probeInstalled:state.probeInstalled,valve:state.valve};
      state={...state,...config};
      state.level=clamp(safeNumber(state.level,defaultState.level),0,100);
      state.speed=clamp(safeNumber(state.speed,0),0,100);
      state.valve=clamp(safeNumber(state.valve,defaultState.valve),0,100);
      if(previous.valve!==state.valve) lever=valveLever(state.valve);
      if(previous.level!==state.level||previous.mount!==state.mount||previous.probeInstalled!==state.probeInstalled) assembly=makeAssembly(state);
      schedule();
    }
    function setView(mode) {
      const poses={orbit:[.45,.19],front:[0,.06],top:[.10,1.43],section:[.56,.22],camera:[-1.27,.04]};
      if(!poses[mode]||disposed)return;
      [yaw,pitch]=poses[mode];view=mode;zoom=1;hover='';schedule();
    }
    function destroy() {
      disposed=true;cancelAnimationFrame(raf);observer?.disconnect();
      window.removeEventListener('resize',resize);for(const [n,f,o] of listeners)canvas.removeEventListener(n,f,o);
    }
    resize();
    return {update,setView,destroy};
  }
  window.ReactorScene={mount};
})();
