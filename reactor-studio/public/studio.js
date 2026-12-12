(() => {
  'use strict';
  const L=window.ReactorLearning, E=window.ReactorExperiment;
  const el=id=>document.getElementById(id);
  const node=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n};
  const action=(txt,fn,cls='secondary')=>{const b=node('button',txt,cls);b.type='button';b.addEventListener('click',fn);return b};
  const tracks={instruments:'Camera and sensors',controls:'Control algorithms',actuators:'Actuators and motion',application:'Product quality'};
  const parts={vessel:'The clear vessel provides an independent view of the waterline.',camera:'The external camera measures level from pixels in the selected scan strip.',agitator:'The drive and impeller can be inspected in section view. Their geometry is illustrative.',valve:'The valve model compares commanded travel with the observed position.',probe:'A removable instrument sits in the lid. Inspect the service position to check access.',stand:'The frame supports the vessel and the external instrument mount.'};
  const choices={mount:[['low','Low'],['mid','Middle'],['high','High']],strip:[['left','Left edge'],['center','Center']],light:[['diffuse','Diffuse'],['glare','Side glare']],proxy:[['appearance','Visual appearance'],['compression','Compression reading']]};
  const names={mount:'Camera mount',strip:'Image scan strip',light:'Lamp',proxy:'Quality indicator',level:'Target water level',gain:'Feedback gain',threshold:'Valve command'};
  const knobs={instruments:['mount','strip','light'],controls:['level','gain'],actuators:['threshold','gain'],application:['proxy','threshold']};
  const labels={focus:'Choose focus',strength:'Starting point',probe:'Prior knowledge',design:'Prototype',prediction:'Prediction',test:'Test',evidence:'Evidence',reason:'Interpretation',retry:'Fresh case',extensions:'Design research'};
  const newProject=()=>({id:crypto.randomUUID(),created:Date.now(),learning:L.newState(1+crypto.getRandomValues(new Uint32Array(1))[0]%999990),config:E.resolveConfig(),notes:'',runs:[],designs:[],asked:[]});
  const blankBook=()=>{const p=newProject();return {version:1,projects:[p],current:p.id}};
  function validBook(raw) {
    if(raw?.version!==1||!Array.isArray(raw.projects)||!raw.projects.length)return null;
    const projects=raw.projects.filter(p=>p&&typeof p.id==='string').map(p=>({...p,learning:L.restore(p.learning),config:E.resolveConfig(p.config),notes:String(p.notes||''),runs:Array.isArray(p.runs)?p.runs:[],designs:Array.isArray(p.designs)?p.designs:[],asked:Array.isArray(p.asked)?p.asked:[]}));
    return projects.length?{version:1,projects,current:projects.some(p=>p.id===raw.current)?raw.current:projects[0].id}:null;
  }
  let book,user=null,revision=0,storageKey='reactor-studio.guest.v1',dirty=false,sending=false,conflict=false,timer,saveSeq=0;
  let scene,activeRun=null,idx=0,playTimer=null,part='vessel',probeInstalled=true,runningDrive=false,sessionReady=false,localCLI=false;
  const current=()=>book.projects.find(p=>p.id===book.current);
  const activeTrack=()=>current().learning.track||'instruments';
  const status=txt=>{el('save-state').textContent=txt};
  function readLocal(){try{return JSON.parse(localStorage.getItem(storageKey)||'null')}catch{return null}}
  function writeLocal(){try{localStorage.setItem(storageKey,JSON.stringify({book,revision,dirty}));return true}catch{return false}}
  function save(){
    if(!sessionReady)return;
    dirty=true;saveSeq++; const local=writeLocal();
    status(conflict?'Account changed elsewhere · local copy kept':user?'Saving notebook…':local?'Saved on this device':'Storage full · export notebook');
    if(user&&!conflict){clearTimeout(timer);timer=setTimeout(flush,280)}
  }
  async function flush(){
    if(sending||!dirty||!user||conflict)return;
    sending=true;const seq=saveSeq;let ok=false;
    try {
      const res=await fetch('/api/notebook',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,notebook:book})});
      if(res.status===409){conflict=true;status('Account changed elsewhere · export your local copy');return}
      if(!res.ok)throw Error('save');revision=(await res.json()).revision;dirty=seq!==saveSeq;writeLocal();ok=true;status(dirty?'Saving notebook…':'Saved to your account');
    }catch{status('Local draft · account sync pending')}finally{sending=false;if(ok&&dirty)flush()}
  }
  function stop(){if(playTimer)clearInterval(playTimer);playTimer=null;el('play').textContent='Play run'}
  function selectPart(id){if(!parts[id])return;part=id;el('component').value=id;el('part-detail').textContent=parts[id];updateScene();drawInspectorActions()}
  function drawInspectorActions(){
    const old=el('service-action');if(old)old.remove();
    if(part!=='probe'&&part!=='agitator')return;
    const btn=action(part==='probe'?(probeInstalled?'Lift probe':'Reseat probe'):(runningDrive?'Stop drive':'Turn drive'),()=>{
      if(part==='probe')probeInstalled=!probeInstalled;else runningDrive=!runningDrive;updateScene();drawInspectorActions();
    });btn.id='service-action';el('part-detail').after(btn);
  }
  function updateScene(){
    if(!scene||!book)return;const c=activeRun?.config||current().config;
    let level=c.level, valve=c.threshold,light=c.light;
    if(activeRun){const s=activeRun.trace[idx];if(activeRun.track==='instruments')level=s.reference;if(activeRun.track==='controls')level=s.measured;if(activeRun.track==='actuators')valve=s.measured;if(activeRun.fault==='side-glare'&&idx>=12)light='glare'}
    scene.update({...c,level,light,valve,selected:part,probeInstalled,speed:40,running:runningDrive});
  }
  function monitor(){
    const cfg=activeRun?.config||{...current().config,track:activeTrack(),scenario:'baseline'};
    const track=cfg.track;
    el('monitor-title').textContent=track==='instruments'?'Optical monitor':track==='controls'?'Controller trace':track==='actuators'?'Valve travel':'Sample observations';
    el('monitor-state').textContent=activeRun?'Recorded run':'Design preview';
    E.drawFrame(el('monitor'),cfg,activeRun?.seed||1,activeRun?idx:track==='instruments'?0:23);
    el('monitor').classList.toggle('optical',track==='instruments');
    el('playback').hidden=!activeRun;el('sample-out').value=String(idx+1)+' / 24';el('sample').value=idx;
    const point=activeRun?.trace[idx];
    el('monitor-detail').textContent=point?'Reference '+point.reference+' '+activeRun.unit+'  ·  Observed '+point.measured+' '+activeRun.unit:(track==='instruments'?'Dashed box = scan strip. Horizontal mark = detected edge.':'Dashed line = reference. Solid line = observed response.');
    updateScene();
  }
  function fields(){
    const p=current(),t=activeTrack(),view=L.view(p.learning),box=el('design-fields');box.replaceChildren();el('design-actions').replaceChildren();
    const locked=Boolean(view.revision)&&!view.allowDesignEdit&&view.phase!=='extensions';
    el('design-state').textContent=locked?'Version '+view.revision+' locked':view.revision?'Version '+view.revision:'Editable setup';
    const renderField=key=>{
      const label=node('label');let title=names[key];if(t==='application'&&key==='threshold')title='Firmness alert threshold';if(t==='actuators'&&key==='gain')title='Drive responsiveness';
      const text=node('span',title);label.append(text);let input;
      if(choices[key]){input=node('select');for(const [value,name] of choices[key]){const o=node('option',name);o.value=value;input.append(o)}input.value=p.config[key]}
      else {input=node('input');input.type='range';input.min=0;input.max=100;input.value=p.config[key];const out=node('output',' '+input.value+(key==='level'?' mm':key==='threshold'&&t==='actuators'?' %':''));text.append(out);input.addEventListener('input',()=>{out.value=' '+input.value+(key==='level'?' mm':key==='threshold'&&t==='actuators'?' %':'')})}
      input.disabled=locked;input.name=key;
      input.addEventListener('input',()=>{p.config[key]=choices[key]?input.value:Number(input.value);activeRun=null;stop();monitor();save()});
      label.append(input);box.append(label);
    };knobs[t].forEach(renderField);
    el('design-info').textContent=locked?'The saved settings are held fixed for the baseline and independent test.':view.phase==='design'?'Choose the settings for your first test, then save this version.':view.canInnovate?'Change one setting and repeat a recorded condition to test your hypothesis.':'Explore the assembly while choosing your project focus.';
    if(view.allowDesignEdit)el('design-actions').append(action(view.runAction,commit,'primary'));
    if(view.canInnovate){el('design-actions').append(action('Test this variation',runVariation,'primary'))}
  }
  function commit(){
    const p=current(),before=p.learning.revision;p.learning=L.commitDesign(p.learning,{...p.config,track:activeTrack()});
    if(p.learning.revision>before)p.designs.push({revision:p.learning.revision,config:{...p.config,track:activeTrack()},savedAt:Date.now()});
    activeRun=null;stop();save();render();
  }
  function record(run,kind){
    const p=current();p.runs.push({id:crypto.randomUUID(),when:Date.now(),revision:p.learning.revision,kind,prediction:p.learning.prediction||null,run});activeRun=run;idx=23;stop();
  }
  function runLesson(){const p=current(),v=L.view(p.learning),c=v.runConditions;if(!v.needRun||!c)return;
    const run=E.run({...p.config,...c.config,track:c.track,scenario:c.scenario},c.seed);
    record(run,c.scenario);p.learning=L.recordRun(p.learning,run);save();render();
  }
  function runVariation(){const p=current();if(!L.view(p.learning).canInnovate)return;const ref=p.runs.findLast(x=>x.kind==='transfer');if(!ref)return;
    const run=E.run({...p.config,track:activeTrack(),scenario:ref.run.scenario},ref.run.seed);record(run,'variation');save();render();
  }
  function guide(){
    const p=current(),v=L.view(p.learning),box=el('guide-content');box.replaceChildren();
    el('guide-phase').textContent=labels[v.phase]||'Investigation';el('progress-fill').style.width=(100*v.progress.done/v.progress.total)+'%';
    box.append(node('h3',v.title),node('p',v.prompt));if(v.feedback)box.append(node('p',v.feedback,'feedback'));if(v.evidence)box.append(node('p',v.evidence,'evidence'));
    if(v.evidenceInput){const f=node('form',undefined,'guide-form'),label=node('label',v.evidenceInput.label+' ('+v.evidenceInput.unit+')');const i=node('input');i.type='number';i.step='any';i.min='0';i.required=true;i.id='evidence-value';label.htmlFor=i.id;const bt=node('button','Check my measurement','primary');f.append(label,i,bt);f.onsubmit=e=>{e.preventDefault();p.learning=L.submitEvidence(p.learning,i.value);save();render()};box.append(f)}
    const opts=node('div',undefined,'options');
    for(const o of v.options){const btn=action(o.label,()=>{const prior=p.learning.phase;p.learning=L.answer(p.learning,o.id);
        if(prior==='focus'){p.config.track=p.learning.track;activeRun=null;part={instruments:'camera',controls:'vessel',actuators:'valve',application:'probe'}[p.learning.track]||'vessel';}
        if(p.learning.phase==='design'){activeRun=null;stop()}
        save();render();
      },'option');if('selected' in o)btn.setAttribute('aria-pressed',String(o.selected));opts.append(btn)}box.append(opts);
    if(v.allowDesignEdit)box.append(action('Open design settings',()=>{el('design-fields').scrollIntoView({behavior:'smooth',block:'center'});el('design-fields').querySelector('select,input')?.focus({preventScroll:true})}));
    if(v.needRun)box.append(action(v.runAction,runLesson,'primary'));
    if(!['focus','extensions'].includes(v.phase))box.append(action('Give me a hint',()=>{p.learning=L.hint(p.learning);save();guide()},'hint-button'));
    const last=p.asked.at(-1),replyBox=el('ask-answer');replyBox.replaceChildren();if(last){const item=node('div',last.text,'ask-reply');item.append(node('small',last.source));replyBox.append(item)}
  }
  function notebook(){
    const p=current(),wrap=el('notebook-content');wrap.replaceChildren();
    const projectPicker=node('div',undefined,'actions project-picker'),select=node('select');select.setAttribute('aria-label','Select investigation');
    for(const [i,pr] of book.projects.entries()){const o=node('option',(i+1)+'. '+(tracks[pr.learning.track]||'New investigation'));o.value=pr.id;select.append(o)}select.value=book.current;
    select.onchange=()=>{book.current=select.value;activeRun=null;stop();save();render()};
    projectPicker.append(select,action('New investigation',()=>{const fresh=newProject();book.projects.push(fresh);book.current=fresh.id;activeRun=null;stop();save();render();location.hash='workbench'}));wrap.append(projectPicker);
    if(!p.runs.length){wrap.append(node('p',p.designs.length?'Your design version is saved. Commit a prediction and run your first test.':'Your first saved design and test will appear here.','panel empty'))}
    for(const entry of [...p.runs].reverse()){
      if(!entry?.run?.trace?.length)continue;const r=entry.run,card=node('article',undefined,'panel run-card');
      card.append(node('div','Version '+entry.revision+' · '+new Date(entry.when).toLocaleString(),'note-meta'),node('h3',(tracks[r.track]||r.track)+' · '+entry.kind),node('p',r.summary,'note-body'));
      if(entry.prediction)card.append(node('p','Prediction: '+(entry.prediction==='within'?'within tolerance':'outside tolerance'),'note-meta'));
      const controls=node('div',undefined,'actions');controls.append(action('Replay this run',()=>{activeRun=r;idx=0;stop();location.hash='workbench';render();el('monitor').scrollIntoView({block:'center'})}));card.append(controls);wrap.append(card);
    }
    el('notes').value=p.notes;
  }
  function render(){guide();fields();selectPart(part);monitor();notebook()}
  function navigate(){
    const name=location.hash.slice(1);const page=['workbench','notebook','model'].includes(name)?name:'workbench';
    document.querySelectorAll('.page').forEach(p=>p.hidden=p.id!==page);document.querySelectorAll('nav a').forEach(a=>{if(a.hash==='#'+page)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
    if(page!=='workbench')stop();else requestAnimationFrame(updateScene);
  }
  function bind(){
    scene=window.ReactorScene.mount(el('reactor'),{onSelect:selectPart});el('component').onchange=e=>selectPart(e.target.value);
    el('view').onchange=e=>{scene.setView(e.target.value);el('view-tag').textContent=e.target.options[e.target.selectedIndex].text.toUpperCase()+' VIEW'};
    el('sample').oninput=e=>{stop();idx=Number(e.target.value);monitor()};
    el('play').onclick=()=>{if(playTimer){stop();return}if(idx>=23)idx=0;el('play').textContent='Pause';monitor();playTimer=setInterval(()=>{if(idx>=23){stop();return}idx++;monitor()},240)};
    el('notes').oninput=e=>{current().notes=e.target.value;save()};
    el('download').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(book,null,2)],{type:'application/json'}));const a=node('a');a.href=url;a.download='reactor-studio-notebook.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
    el('ask-form').onsubmit=async ev=>{ev.preventDefault();const p=current(),field=el('ask-text'),question=field.value.trim();if(!question)return;
      const view=L.view(p.learning);const context={view,state:p.learning,run:view.phase==='test'||view.phase==='prediction'?null:p.runs.at(-1)?.run||null,ideaNotes:p.notes};
      const reply=window.ReactorCoach.reply(question,context);const button=ev.currentTarget.querySelector('button');button.disabled=true;
      try {if(localCLI)await enrichLocally(question,view,reply)}finally{button.disabled=false}
      if(view.phase===p.learning.phase&&p.learning.round==='transfer'&&!view.canInnovate)p.learning=L.hint(p.learning);
      p.asked.push({question,text:reply.text,source:reply.source,when:Date.now()});field.value='';save();guide();
    };
    window.addEventListener('hashchange',navigate);window.addEventListener('online',flush);
  }
  async function enrichLocally(question,view,reply){
    const sources={evidence:'Which recorded observation supports that?',prediction:'What do you expect to see if your explanation is correct?',comparison:'Which single variable would you change for a comparison?',scope:'Which part of this question could the current model test?'};
    try{const res=await fetch('/api/guide',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question,allowedCards:Object.keys(sources)})});if(!res.ok)throw Error('unavailable');
      const result=await res.json();if(!Object.hasOwn(sources,result.id))throw Error('card');
      reply.text+=' '+sources[result.id];reply.source+=' · Codex CLI follow-up';
    }catch{reply.source+=' · built-in guide (CLI unavailable)'}
  }
  async function start(){
    if(!L||!E||!window.ReactorScene||!window.ReactorCoach){status('The studio could not load. Reload to try again.');return}
    let remote=null;
    try{const r=await fetch('/api/notebook',{cache:'no-store'});if(!r.ok)throw Error('account');remote=await r.json();user=remote.user;if(user)storageKey='reactor-studio.user.'+user.id}
    catch{status('Account service unavailable · device mode')}
    const cached=readLocal();revision=remote?.revision||0;
    const offlineDraft=cached?.dirty && (!user||cached.revision===revision);
    book=(offlineDraft?validBook(cached.book):null)||validBook(remote?.notebook)||validBook(cached?.book)||blankBook();
    dirty=Boolean(offlineDraft);if(user&&cached?.dirty&&cached.revision!==revision){conflict=true;book=validBook(cached.book)||book}
    sessionReady=true;
    if(user){el('identity').textContent=user.name||'Signed in';status(conflict?'Account changed elsewhere · local copy kept':dirty?'Syncing local changes…':'Account notebook');if(dirty&&!conflict)flush()}
    else {const isLocal=['localhost','127.0.0.1','[::1]'].includes(location.hostname);el('identity').textContent=isLocal?'Local studio':'Device workspace';if(!isLocal){const a=node('a','Sign in');a.href='/signin-with-chatgpt?return_to=%2F';a.target='_top';el('identity').append(' · ',a)}status('Notebook on this device');localCLI=isLocal}
    bind();const p=current();activeRun=p.runs.at(-1)?.run||null;if(activeRun)idx=23;render();navigate();
  }
  start().catch(e=>{console.error('Studio initialization failed',e);status('Studio initialization failed. Reload to retry.')});
})();
