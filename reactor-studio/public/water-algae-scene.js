import { measure } from './water-algae-model.js';

// Orthographic rendering on a 2D canvas keeps the lab usable without a GPU.
// X runs along the optical axis, Y points up, and Z spans the panel face.
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const range = (n, low, high, fallback) => Number.isFinite(n) ? clamp(n, low, high) : fallback;
const steel = ['#c1cecb', '#829391', '#f0f5f3'];
const graphite = ['#384846', '#20302f', '#637370'];
const rubber = ['#24312f', '#15211f', '#3c4d49'];
const casing = ['#edf1ea', '#c2cdc5', '#ffffff'];
const copper = ['#ca8744', '#995e26', '#f4ba69'];
const initialView = { yaw: 0.64, pitch: 0.29 };

function render(ctx, width, height, view, sample) {
  const {yaw, pitch} = view;
  const sx = Math.sin(yaw), cx = Math.cos(yaw);
  const sy = Math.sin(pitch), cy = Math.cos(pitch);
  const side = Math.sign(sx) || 1, front = Math.sign(cx) || 1;
  const {led, biomass, depth, dual, position} = sample;
  const power = led / 100;
  const {incident, transmitted} = measure(sample);
  const receiverY = {upper: 2.04, middle: 1.55, lower: 1.06}[position] ?? 1.55;
  const half = depth / 200;
  // Fit both the rear lamp and the highest tube as the viewing angle changes.
  const along = Math.abs(sx), across = Math.abs(cx);
  const bottom = (2.76 * along + 1.02 * across) * sy;
  const top = Math.max(3.23 * cy + .45 * across * sy,
    2.69 * cy + (2.39 * along + 1.03 * across) * sy);
  const center = (top - bottom) / 2;
  const scale = Math.min(width / 6.75, height / (top + bottom + .38));
  const project = ([x, y, z]) => [
    width / 2 + scale * (cx * x - sx * z),
    height / 2 + scale * (center - y * cy + (sx * x + cx * z) * sy)
  ];

  function gradient(from, to, colors) {
    const fill = ctx.createLinearGradient(...project(from), ...project(to));
    colors.forEach((color, index) => fill.addColorStop(index / (colors.length - 1), color));
    return fill;
  }
  function path(points, fill, stroke, weight = 0.009) {
    ctx.beginPath();
    for (const point of points) ctx.lineTo(...project(point));
    if (fill) {
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.lineWidth = Math.max(0.55, weight * scale);
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  }
  function box(x, y, z, length, h, width, colors, border = '#142f2928') {
    const dx = side * length / 2, dz = front * width / 2;
    const a = x - dx, b = x + dx, l = z - dz, r = z + dz;
    const top = y + h / 2, bottom = y - h / 2;
    path([[a, bottom, r], [b, bottom, r], [b, top, r], [a, top, r]], colors[0], border);
    path([[b, bottom, l], [b, bottom, r], [b, top, r], [b, top, l]], colors[1], border);
    path([[a, top, l], [b, top, l], [b, top, r], [a, top, r]], colors[2], border);
  }
  function face(x, y, z, h, w, fill, stroke) {
    path([[x, y-h/2, z-w/2], [x, y-h/2, z+w/2],
      [x, y+h/2, z+w/2], [x, y+h/2, z-w/2]], fill, stroke);
  }
  function glow(point, radius, color, fade) {
    const [x, y] = project(point), r = radius * scale;
    const fill = ctx.createRadialGradient(x, y, 0, x, y, r);
    fill.addColorStop(0, color);
    fill.addColorStop(1, fade);
    ctx.fillStyle = fill;
    ctx.fillRect(x-r, y-r, 2*r, 2*r);
  }
  function ellipse(center, radius, fill, stroke, axis = 'y') {
    const [x, y, z] = center;
    const points = [];
    for (let n = 0; n < 32; n++) {
      const t = Math.PI * n / 16;
      const a = Math.cos(t) * radius, b = Math.sin(t) * radius;
      points.push(axis === 'y' ? [x+a,y,z+b] : [x,y+a,z+b]);
    }
    path(points, fill, stroke);
  }
  function post(x, y, z, h, r, dark = false) {
    const [left, base] = project([x,y,z]);
    const [right, top] = project([x,y+h,z]);
    const radius = r * scale;
    const fill = ctx.createLinearGradient(left-radius,base,right+radius,base);
    const colors = dark
      ? ['#17221f', '#364745', '#4b5e59', '#22312e', '#15201f']
      : ['#53635e', '#afc0ba', '#f7fcfa', '#94a7a2', '#627471'];
    colors.forEach((color,index) => fill.addColorStop(index/4,color));
    ellipse([x,y,z],r,fill);
    ctx.fillStyle = fill;
    ctx.fillRect(left-radius,top,radius*2,base-top);
    ellipse([x,y+h,z], r, dark ? '#485a56' : '#e6eeec', '#1c433631');
  }
  function cable(points, size, color, highlight) {
    const [start, ...rest] = points;
    ctx.beginPath();
    ctx.moveTo(...project(start));
    for (let index = 0; index < rest.length; index += 3) {
      ctx.bezierCurveTo(...project(rest[index]), ...project(rest[index+1]), ...project(rest[index+2]));
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = scale * size;
    ctx.stroke();
    ctx.strokeStyle = highlight;
    ctx.lineWidth = scale * size * 0.44;
    ctx.stroke();
  }
  function screw(x, y, z) {
    ellipse([x,y,z], .036, '#768783', '#fbffffa0');
    ellipse([x,y,z], .015, '#253b38');
  }

  function bench() {
    const floor = ctx.createLinearGradient(0,0,0,height);
    floor.addColorStop(0, '#eef3ed');
    floor.addColorStop(1, '#dce6df');
    ctx.fillStyle = floor;
    ctx.fillRect(0,0,width,height);
    for (let i=-10; i<=10; i++) {
      const d = i * .73;
      path([[d,0,-8],[d,0,8]], null, '#698b7a1b');
      path([[-8,0,d],[8,0,d]], null, '#698b7a1b');
    }
    // Soft contact shadow in the projected bench plane.
    ctx.save();
    ctx.translate(...project([.08,0,-.08]));
    ctx.transform(cx, sx*sy, -sx, cx*sy, 0, 0);
    ctx.scale(3.95 * scale, 1.82 * scale);
    const shade = ctx.createRadialGradient(0,0,0,0,0,1);
    shade.addColorStop(0,'#223b32a1');
    shade.addColorStop(.65,'#314b3e65');
    shade.addColorStop(1,'#314b3e00');
    ctx.fillStyle = shade;
    ctx.fillRect(-1,-1,2,2);
    ctx.restore();
    for (const x of [-2.52,2.52]) {
      for (const z of [-.83,.83]) post(x,0,z,.135,.14,true);
    }
    box(0,.16,0,5.67,.115,2.12,graphite);
    box(0,.258,0,5.74,.12,2.18,steel);
    box(0,.313,0,5.69,.035,2.13,casing);
    for (const z of [-.63,.63]) {
      box(0,.345,z,5.37,.03,.065,graphite);
      box(0,.36,z,5.35,.02,.012,steel);
    }
    for (const x of [-2.68,2.68]) {
      for (const z of [-.89,.89]) screw(x,.34,z);
    }
    for (let n=0; n<=40; n++) {
      const x = -2 + n*.1;
      path([[x,.34,.9], [x,.34,n%5===0 ? 1.01 : .96]], null, '#526c668f');
    }
  }
  function lamp() {
    box(-2.12,.39,0,.63,.1,1.72,graphite);
    for (const z of [-.64,.64]) {
      box(-2.13,.52,z,.2,.2,.18,steel);
      screw(-1.92,.445,z);
    }
    if (side > 0) {
      for (let i=-4; i<=4; i++) box(-2.37,1.58,i*.215,.14,1.92,.04,graphite);
    }
    box(-2.18,1.595,0,.29,2.12,2.06,graphite);
    if (side < 0) {
      for (let i=-4; i<=4; i++) box(-2.37,1.58,i*.215,.14,1.92,.04,graphite);
    } else {
      const plate = gradient([-2,2.57,0],[-2,.58,0],['#dadeda','#abb6af']);
      face(-2.03,1.595,0,1.99,1.93,plate);
      if (power > 0) face(-2.025,1.595,0,1.97,1.91,`rgba(255,238,176,${power * .73})`);
      for (let col=-3; col<=3; col++) {
        const z = col * .258;
        for (let row=-4; row<=4; row++) {
          const y = 1.595 + row*.213;
          face(-2.02,y,z,.138,.162,'#ac9e77','#fffae7');
          face(-2.01,y,z,.11,.136,power ? '#ffe284' : '#b9b59d');
          if (power) {
            glow([-2,y,z],.158,`rgba(255,239,140,${power * .86})`,'#ffe69b00');
            face(-2,y,z,.096,.119,`rgba(255,255,236,${Math.sqrt(power)})`);
          }
        }
      }
    }
    box(-2.18,2.667,0,.3,.036,2.05,steel);
    for (const z of [-.89,.89]) screw(-2.18,2.69,z);
    for (let n=0; n<6; n++) {
      const y = .82 + n * .095;
      path([[-2.25,y,front*1.033],[-2.11,y,front*1.033]],null,'#11221f',.028);
    }
    cable([[-2.32,.87,front*.81],[-2.93,.8,front*.82],[-2.91,.32,front*.32],[-2.54,.32,front*.31]],.048,'#293633','#65736e');
  }
  function panel() {
    const w = half + .045;
    box(0,.408,0,2*w + .32,.15,2.04,graphite);
    box(0,.509,0,2*w + .21,.075,2.05,steel);
    for (const z of [-.94,.94]) box(0,1.57,z,2*w+.042,2.04,.074,steel);
    const density = clamp((biomass-.1)/1.9,0,1);
    const lightness = 52 - density * 27 + power * 5;
    const liquid = gradient([0,2.44,0],[0,.53,0],[
      `hsl(82 59% ${lightness+10}%)`,
      `hsl(93 56% ${lightness}%)`,
      `hsl(105 59% ${lightness-8}%)`
    ]);
    const glass = gradient([0,2.62,0],[0,.51,0],['#eefbfba3','#cce7e44a','#97b8b47d']);
    face(-side*w,1.56,0,2.08,1.86,glass,'#b2c5bb');
    box(0,1.468,0,2*half,1.814,1.83,[
      `hsl(107 58% ${lightness-14}%)`, liquid, `hsl(77 65% ${lightness+13}%)`
    ]);
    // Deterministic flecks and tiny bubbles add depth without implying new measurements.
    for (let i=1; i<115; i++) {
      const z = Math.sin(i * 54.11) * .849, y = .61+((i*71)%168)/100;
      const p = project([side * half,y,z]);
      ctx.beginPath();
      ctx.arc(...p,scale*(i%5===0 ? .016 : .008),0,2*Math.PI);
      ctx.fillStyle = i%4===0 ? '#1b550f37' : '#f5ffca58';
      ctx.fill();
    }
    face(side*half,2.368,0,.019,1.82,'#e4f5bbcb');
    box(0,1.56,0,2*w,2.04,1.86,['#c7e4db3d','#d7ffdf11','#dbf3eb49'],'#f4fff6aa');
    face(side*w,1.56,-front*.762,1.99,.075,'#ffffff38');
    face(side*w,1.56,-front*.687,1.99,.022,'#ffffff69');
    for (let i=0; i<17; i++) {
      face(side*w, .73+i*.093, front*.72, .013, i%4===0 ? .17 : .088, '#faffeee0');
    }
    for (const z of [-front*.95,front*.95]) {
      post(side*(w+.02),.51,z,2.13,.045);
      for (const y of [.57,2.49]) {
        // The far edge of each collar sits behind the sample.
        if (z * front < 0) box(side*(w+.05),y,z,.09,.103,.14,graphite);
        else box(0,y,z,2*w+.19,.103,.14,graphite);
        ellipse([side*(w+.1),y,z],.033,'#b1bfba');
      }
    }
    box(0,2.599,0,2*w+.14,.097,2.077,graphite);
    box(0,2.668,0,2*w+.155,.062,2.085,steel);
    for (const z of [-.91,.91]) {
      for (const x of [-w,w]) screw(x,2.705,z);
    }
    cable([[0,2.82,-.62],[.03,3.33,-.62],[.02,3.34,.25],[0,2.82,.25]],.071,'#75928d','#c1d6cf');
    for (const z of [-.62,.25,.7]) {
      post(0,2.70,z,.052,.115,true);
      post(0,2.752,z,.08,.085);
      post(0,2.832,z,.065,.065,z===.7);
    }
  }
  function detector(x, direction, incident) {
    const y = receiverY;
    const size = incident ? .68 : 1;
    const support = x + direction * .13;
    box(support,.407,0,.6*size,.13,1.56,graphite);
    for (const z of [-.64,.64]) screw(support,.48,z);
    post(support,.47,0,.105,.153*size);
    post(support,.575,0,y-.565,.061*size);
    post(support,y-.302*size,0,.151*size,.118*size,true);
    const lens = () => {
      const tip = x - direction*.534*size;
      box(x-direction*.349*size,y,0,.227*size,.304*size,.327*size,rubber);
      box(x-direction*.464*size,y,0,.052*size,.312*size,.343*size,copper);
      box(x-direction*.514*size,y,0,.056*size,.273*size,.30*size,graphite);
      if (side !== direction) {
        ellipse([tip,y,0],.116*size,'#102323','#8fafa7');
        ellipse([tip,y,0],.083*size,'#236458','#1d423a');
      }
    };
    if (side === direction) lens();
    box(x,y,0,.564*size,.438*size,.53*size,graphite);
    box(x+direction*.25*size,y,0,.108*size,.45*size,.54*size,rubber);
    box(x,y+.224*size,0,.35*size,.014,.28*size,steel);
    box(x,y+.236*size,0,.223*size,.014,.152*size,graphite);
    if (side !== direction) lens();
    const status = [x,y+.04*size,front*.269*size];
    if (power) glow(status,.088,'#ceffa8','#91fd5000');
    box(status[0],status[1],status[2],.072*size,.036*size,.014,power ? ['#bbff9f','#b0f370','#d0ffb4'] : rubber);
    const end = x + direction*.35*size;
    box(end,y,0,.126*size,.13*size,.135*size,steel);
    cable([[end,y,0],[end+direction*.48*size,y,0],[end+direction*.27*size,.50,.13],
      [end+direction*.16*size,.42,.13]],.047*size,'#192925','#52645e');
  }
  function lightPath(start, end, intensity) {
    if (!intensity || start >= end) return;
    const a = [start,receiverY,0], b = [end,receiverY,0];
    path([a,b],null,`rgba(255,206,60,${.29*intensity})`,.112);
    path([a,b],null,`rgba(255,246,172,${.9*intensity})`,.043);
    path([a,b],null,`rgba(255,255,248,${intensity})`,.018);
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  bench();
  // The optical components are separated along X. Paint the far side first.
  const groups = [
    lamp,
    () => lightPath(-2, -.05-half, incident / 100),
    () => { if (dual) detector(-1.35, -1, true); },
    panel,
    () => lightPath(half+.05, 1.35, transmitted / 100),
    () => detector(1.89,1,false)
  ];
  if (side < 0) groups.reverse();
  for (const draw of groups) draw();
}

export function createAlgaeScene(canvas) {
  const ctx = canvas.getContext('2d');
  const view = {...initialView};
  let sample = {depth: 40, led: 80, biomass: .5, dual: false, position: 'middle'};
  let frame = 0;
  function schedule() {
    if (frame || !ctx) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const width = canvas.clientWidth, height = canvas.clientHeight;
      if (!width || !height) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio,0,0,ratio,0,0);
      render(ctx, width, height, view, sample);
    });
  }
  function reset() {
    Object.assign(view, initialView);
    schedule();
  }
  function orbit(yaw, pitch) {
    view.yaw += yaw;
    view.pitch = clamp(view.pitch + pitch, .09, .65);
    schedule();
  }
  canvas.tabIndex = 0;
  canvas.style.touchAction = 'pan-y';
  let drag;
  canvas.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    drag = event;
  });
  canvas.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.pointerId) return;
    orbit((drag.clientX - event.clientX)*.009, (event.clientY - drag.clientY)*.007);
    drag = event;
  });
  canvas.addEventListener('lostpointercapture', () => { drag = null; });
  canvas.addEventListener('keydown', event => {
    const delta = {ArrowLeft:[.13,0], ArrowRight:[-.13,0], ArrowUp:[0,.08], ArrowDown:[0,-.08]}[event.key];
    if (event.key === 'Home') reset();
    else if (delta) orbit(...delta);
    else return;
    event.preventDefault();
  });
  new ResizeObserver(schedule).observe(canvas);
  schedule();
  return {
    update({depth, led, biomass, dual, position}) {
      sample = {
        depth: range(depth,20,60,40), led: range(led,0,100,0),
        biomass: range(biomass,0,2,.5), dual: Boolean(dual),
        position: ['lower','upper'].includes(position) ? position : 'middle'
      };
      const sensors = sample.dual ? 'detectors on both sides' : 'a detector on the exit side';
      canvas.setAttribute('aria-label',
        `3D algae panel, ${sample.depth} mm deep, with ${sensors} at the ${sample.position} position. Drag or use arrow keys to rotate. Home resets the view.`);
      schedule();
    },
    reset
  };
}
