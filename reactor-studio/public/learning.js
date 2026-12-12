/* An evidence-led tutor for the four simulated commissioning exercises. */
(() => {
  'use strict';

  const tracks = {
    instruments: {
      name: 'Camera and sensors', skill: 'instrumentation',
      probe: 'The camera reports a higher waterline. Which observation would help you check the reading?',
      choices: [['reference', 'Compare it with an independent mark on the vessel.'], ['refresh', 'Increase the display refresh rate.'], ['trust', 'Accept the larger number because it is newer.']],
      correct: 'reference',
      lesson: 'A second reading from the same camera can repeat the same error. An independent waterline reference gives you another way to check it.',
      build: 'Choose a camera mount and the image strip your detector will inspect. Decide where you expect the waterline to remain visible.',
      knobs: ['strip', 'mount', 'light'],
      pair: ['Reference waterline', 'Camera estimate'], unit: 'mm', tolerance: 3,
      nextTest: 'Hold the reference waterline fixed and change only the lighting. Compare the camera error.',
      hypothesis: 'Could a second scan strip help the instrument tell an operator when to distrust a reading?',
      experiment: 'Repeat the same frame with the left and center strips. Compare their disagreement in diffuse light and glare. A disagreement that is equally large in both conditions weakens the idea.',
    },
    actuators: {
      name: 'Actuators and motion', skill: 'instrumentation',
      probe: 'The controller sends a valve command. What evidence shows whether the valve moved?',
      choices: [['log', 'The command appeared twice in the log.'], ['position', 'An independent position reading changed after the command.'], ['target', 'The requested opening is above zero.']],
      correct: 'position',
      lesson: 'A command records an intention. Compare it with the measured position over time to check the motion.',
      build: 'Choose a commanded valve position and drive response. Decide what measured position you expect after the move.',
      knobs: ['threshold', 'gain'], pair: ['Commanded position', 'Measured position'], unit: 'percentage points', tolerance: 6,
      nextTest: 'Repeat one command with the same starting position and compare the measured motion over time.',
      hypothesis: 'Could a brief settling delay help the maintenance panel distinguish slow motion from a persistent position error?',
      experiment: 'Compare early and late position errors in two saved traces. If waiting hides a persistent fault as often as it suppresses a transient alert, the proposed delay needs revision.',
    },
    controls: {
      name: 'Control algorithms', skill: 'control',
      probe: 'Two controllers reach the same final water level. What would reveal how they got there?',
      choices: [['final', 'Compare their final readings only.'], ['labels', 'Count their configuration fields.'], ['trace', 'Compare the measured levels against the target throughout each run.']],
      correct: 'trace',
      lesson: 'A final reading can hide a delay or an overshoot. The trace shows when the measured level approached or crossed the target.',
      build: 'Set a target water level and choose a feedback gain. Predict how closely the water level will follow the target.',
      knobs: ['level', 'gain'], pair: ['Target level', 'Measured level'], unit: 'mm', tolerance: 5,
      nextTest: 'Keep the target and disturbance fixed, change only the gain, and compare both response traces.',
      hypothesis: 'Could a gentler response give better tracking across a disturbance even if it takes longer to reach the target?',
      experiment: 'Replay the same disturbance with two gain settings. Compare peak error, later tracking error, and time to settle. A slower response with no reduction in error would weigh against the idea.',
    },
    application: {
      name: 'Product quality', skill: 'observation',
      probe: 'Two simulated food samples look similar. Which comparison could test your idea that their texture also matches?',
      choices: [['photo', 'Look at the same image again.'], ['reference', 'Compare each candidate reading with its independent texture test.'], ['label', 'Use the sample names as the quality score.']],
      correct: 'reference',
      lesson: 'Appearance is a candidate indicator. A paired independent texture measurement lets you test how well that indicator describes this sample.',
      build: 'Choose a quality indicator and an alert threshold for the supplied food sample records. Decide what result would make you reconsider the indicator.',
      knobs: ['proxy', 'threshold'], pair: ['Reference firmness', 'Proxy firmness'], unit: 'points', tolerance: 8,
      nextTest: 'Score the same sample records with the other proxy while keeping the reference measurements fixed.',
      hypothesis: 'Could two quality indicators expose a sample that one indicator alone would classify too confidently?',
      experiment: 'Compare appearance and compression on the same supplied sample records. Check large disagreements against the independent firmness result. Agreement between two inaccurate proxies would weaken this idea.',
    },
  };
  const strengthNames = { design:'3D design', code:'Coding', observation:'Interpreting measurements', control:'Feedback controls' };
  const transferEnvelope = {
    instruments:'The waterline or its appearance under the lamp may change.',
    actuators:'The command or available valve travel may change.',
    controls:'The level target or the outflow may change.',
    application:'The sample mix or the relation between appearance and reference firmness may change.',
  };
  const interventions = {
    instruments:{
      prompt:'A classmate thinks a moving waterline explains a changed camera reading. You suspect a reflection. Which comparison could distinguish those explanations?',
      correct:'lamp',
      options:[
        ['level','Change both the fill and the lamp. Attribute any camera change to the lamp.'],
        ['lamp','Hold the independent waterline fixed and move only the lamp. A camera shift without a reference shift supports a lighting effect.'],
        ['frame','Take two copies of the same image. Agreement between them proves the water moved.'],
      ],
    },
    actuators:{
      prompt:'A valve is short of its commanded position. It may be slow or its travel may be restricted. Which test would distinguish those explanations?',
      correct:'settle',
      options:[
        ['command','Send a larger command and increase drive gain together. A larger movement proves the original valve was slow.'],
        ['snapshot','Inspect the final command record twice. Two matching commands establish that the valve reached its target.'],
        ['settle','Hold the same command and inspect early and late positions. An error that decays suggests lag; a sustained plateau warrants testing for a travel limit.'],
      ],
    },
    controls:{
      prompt:'A controller appears to track better on its second run. The gain changed, and the run faced a different disturbance. Which comparison tests whether gain contributed?',
      correct:'paired',
      options:[
        ['paired','Replay the same target, initial conditions and disturbance with each gain. A repeated change in the error trace supports a gain effect in this model.'],
        ['final','Use only the smallest final error from any saved run. Its gain must be the best for all disturbances.'],
        ['confound','Change the target and the gain together and compare the peak errors. Any difference isolates gain.'],
      ],
    },
    application:{
      prompt:'A different proxy gave fewer disagreements on a different set of sample records. What would separate the choice of proxy from the choice of samples?',
      correct:'matched',
      options:[
        ['more','Add more records to the second set. A larger set proves the second proxy caused the improvement.'],
        ['matched','Score the same records with both proxies at the same threshold. Compare each result with the paired independent firmness value.'],
        ['threshold','Lower the second proxy’s threshold and choose easier samples. A drop in disagreements isolates the proxy effect.'],
      ],
    },
  };
  const phases = new Set(['focus','strength','probe','design','prediction','test','evidence','reason','mechanism','retry','extensions']);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const option = ([id, label]) => ({id, label});
  const labels = Object.entries(tracks).map(([id,t]) => ({id,label:t.name}));
  const finite = Number.isFinite;
  const rounded = n => Math.round((n + Number.EPSILON) * 10) / 10;
  const number = n => rounded(n).toFixed(1);
  const displayValue = (n,t) => number(n) + (t.unit === 'percentage points' ? '%' : ' ' + t.unit);
  const copy = value => JSON.parse(JSON.stringify(value));

  function newState(seed = 1) {
    return {
      version:1, phase:'focus', track:null, strengths:{}, demonstrated:{}, revision:0,
      design:null, history:[], active:null, round:'baseline', transferIndex:0,
      firstSeed:Number.isSafeInteger(seed) && seed > 0 && seed < 1000000 ? seed : 1,
      feedback:'', bridge:false, aid:false, extensionOpen:false,
    };
  }

  function designValues(track, config) {
    const design = {};
    for (const key of tracks[track].knobs) {
      const value = config?.[key];
      if ((typeof value === 'string' && value.length && value.length < 60) || finite(value)) design[key] = value;
    }
    return design;
  }

  function validEvidence(e, track, revision) {
    return e && e.track === track && e.revision === revision && e.prediction &&
      ['within','outside'].includes(e.prediction) && finite(e.reference) && finite(e.measured) &&
      finite(e.interval) && finite(e.tolerance) && e.tolerance > 0 &&
      Number.isSafeInteger(e.seed) && e.seed > 0;
  }

  function mastery(s) {
    if (!s.design || !own(tracks,s.track) || !s.revision) return false;
    const current = s.history.filter(e => validEvidence(e,s.track,s.revision) && e.arithmetic && e.reasoned);
    const baseline = current.find(e => e.scenario === 'baseline');
    return Boolean(baseline && current.some(e => e.scenario === 'transfer' && e.mechanistic && !e.assisted && e.seed !== baseline.seed));
  }

  function restore(raw) {
    if (!raw || raw.version !== 1 || !phases.has(raw.phase)) return newState();
    try {
      const fresh = newState(raw.firstSeed);
      const s = {...fresh, ...copy(raw)};
      s.strengths = Object.fromEntries(Object.keys(strengthNames).filter(k => raw.strengths?.[k] === true).map(k=>[k,true]));
      s.demonstrated = raw.demonstrated && typeof raw.demonstrated === 'object' ? {...raw.demonstrated} : {};
      if (!own(tracks,s.track)) return fresh;
      s.history = Array.isArray(s.history) ? s.history.filter(e=>e && own(tracks,e.track)).slice(-50) : [];
      s.design = s.design && typeof s.design === 'object' ? designValues(s.track,s.design) : null;
      s.firstSeed = fresh.firstSeed;
      s.transferIndex = Number.isSafeInteger(s.transferIndex) && s.transferIndex >= 0 ? s.transferIndex : 0;
      s.revision = Number.isSafeInteger(s.revision) && s.revision >= 0 ? s.revision : 0;
      if (['prediction','test','evidence','reason','mechanism','retry','extensions'].includes(s.phase) && (!s.design || !s.revision)) s.phase='design';
      if (s.phase==='test' && !['within','outside'].includes(s.prediction)) s.phase='prediction';
      if (['evidence','reason','mechanism'].includes(s.phase) && !validEvidence(s.active,s.track,s.revision)) { s.active=null; s.phase='prediction'; }
      if (s.phase==='extensions' && !mastery(s)) { s.round='transfer';s.phase='prediction';s.extensionOpen=false; }
      return s;
    } catch { return newState(); }
  }

  function startTrack(s,id) {
    if (!own(tracks,id)) return s;
    const next = newState(s.firstSeed);
    next.track = id; next.phase='strength'; next.strengths={...s.strengths}; next.demonstrated={...s.demonstrated};
    return next;
  }

  function runConditions(s) {
    const transfer = s.round === 'transfer';
    return {
      track:s.track, scenario:transfer ? 'transfer' : 'baseline',
      seed:transfer ? s.firstSeed + 2 + s.transferIndex : s.firstSeed,
      lockedControls:[...tracks[s.track].knobs], config: s.design ? {...s.design} : null,
      predictionId:s.prediction || null,
    };
  }

  function strengthBridge(s) {
    if (s.bridge) return 'Start by changing one setting. Predict what would look different in the trace.';
    if (s.strengths.code) return 'Use your coding experience: name the input, expected output, and observation that would challenge the result.';
    if (s.strengths.design) return 'Use your design experience: picture the assembly and decide which measurement would verify your choice.';
    if (s.strengths.control) return 'Use your controls experience: decide which quantity is a target and which is independently observed.';
    if (s.strengths.observation) return 'Use your measurement experience: choose one quantity to vary and one reference to keep fixed.';
    return 'You can request a practice hint at any point.';
  }

  function evidenceText(s) {
    const e=s.active, t=tracks[s.track];
    if (!e || !t) return '';
    return t.pair[0]+' '+displayValue(e.reference,t)+' · '+t.pair[1]+' '+displayValue(e.measured,t)+
      '. Second-half mean absolute error '+String(e.interval)+' '+t.unit+'. Tolerance '+number(e.tolerance)+' '+t.unit+'.';
  }

  function reasonOptions(s) {
    const e=s.active, t=tracks[s.track];
    const opts=[
      {id:'within',label:'The mean error met the tolerance in this run. '+t.nextTest},
      {id:'outside',label:'The mean error exceeded tolerance. '+t.nextTest},
      {id:'overclaim',label:'This run establishes the cause and applies to every future run.'},
    ];
    const shift=e.seed % opts.length;
    return opts.slice(shift).concat(opts.slice(0,shift));
  }

  function view(input) {
    const s=restore(input), t=tracks[s.track];
    const v={
      phase:s.phase, track:s.track, strength:Object.keys(s.strengths).map(k=>strengthNames[k]).join(', '),
      title:'Studio guide', prompt:'', feedback:s.feedback, options:[], evidence:'',
      evidenceInput:null, needRun:false, runAction:'', runConditions:null, allowDesignEdit:s.phase==='design',
      canInnovate:mastery(s), revision:s.revision, progress:{done:0,total:4},
    };
    const answeredBaseline=s.history.some(e=>e.revision===s.revision && e.scenario==='baseline' && e.reasoned);
    v.progress.done=(s.revision>0?1:0)+(answeredBaseline?1:0)+(v.canInnovate?2:0);
    if (s.round==='transfer' && s.active && !v.canInnovate && ['evidence','reason','mechanism'].includes(s.phase)) v.progress.done=3;
    switch(s.phase) {
      case 'focus':
        v.title='What would you like to design?';
        v.prompt='Which part of your reactor project do you want to investigate first?';
        v.options=labels.map(x=>({...x}));break;
      case 'strength':
        v.title='What can you draw on?';
        v.prompt='Choose any experience you bring. You can also start fresh. Your first experiment will help me adjust the guidance.';
        v.options=Object.entries(strengthNames).map(([id,label])=>({id,label,selected:Boolean(s.strengths[id])}));
        v.options.push({id:'continue',label:Object.keys(s.strengths).length?'Use these strengths':'Start with the basics'});break;
      case 'probe':
        v.title='A first prediction';v.prompt=t.probe;v.options=t.choices.map(option);break;
      case 'design':
        v.title='Build your first version';v.prompt=t.build+' '+strengthBridge(s);
        v.runAction='Save prototype design';break;
      case 'prediction':
        v.title=s.round==='transfer'?'Predict a fresh case':'Commit a prediction';
        v.prompt=(s.round==='transfer'?'Your saved design will face an unfamiliar case. '+transferEnvelope[s.track]+' Consider how your settings would respond. ':'Your first version is ready. ')+
          'Will its mean absolute error in the second half of this run stay within '+t.tolerance+' '+t.unit+'? Your prediction is recorded before the result.';
        v.options=[{id:'within',label:'I expect it to stay within tolerance'},{id:'outside',label:'I expect it to exceed tolerance'}];
        v.runConditions=runConditions(s);break;
      case 'test':
        v.title=s.round==='transfer'?'Independent transfer test':'Test your first version';
        v.prompt='Your prediction is saved. Run the committed design to collect the reference and measured trace.';
        v.needRun=true;v.runAction=s.round==='transfer'?'Run fresh case':'Run prototype';v.runConditions=runConditions(s);break;
      case 'evidence':
        v.title='Read the evidence';v.evidence=evidenceText(s);
        v.prompt='Use the final pair of readings shown here. How far apart are they? Enter the absolute difference to the nearest tenth.';
        v.evidenceInput={label:'Absolute difference',unit:t.unit,placeholder:'Enter a number'};break;
      case 'reason':
        v.title='Explain your result';v.evidence=evidenceText(s);
        v.prompt='Look at the second-half average and the stated tolerance. Which conclusion and next test can you defend?';
        v.options=reasonOptions(s);break;
      case 'mechanism': {
        const q=interventions[s.track],start=s.active.seed%q.options.length;
        v.title='Design a distinguishing test';v.prompt=q.prompt;v.evidence=evidenceText(s);
        v.options=q.options.slice(start).concat(q.options.slice(0,start)).map(option);
        break;
      }
      case 'retry':
        v.title='Try a fresh case independently';
        v.prompt='You have practiced interpreting this result. Keep your design and apply that reasoning to a different hidden case.';
        v.options=[{id:'again',label:'Try a fresh case'}];break;
      case 'extensions':
        v.title=s.extensionOpen?'An idea to investigate':'Your prototype is tested';
        v.prompt=s.extensionOpen?(s.extensionText || t.hypothesis+' '+t.experiment):'You interpreted measurements and justified a controlled test on an unfamiliar run. You can now explore a design hypothesis or revise your prototype.';
        v.options=s.extensionOpen?[{id:'revise',label:'Build a revision'}]:[{id:'idea',label:'Explore a new hypothesis'},{id:'revise',label:'Build a revision'}];break;
    }
    return v;
  }

  function finishAssessment(s) {
    const e=s.active, result=e.interval<=e.tolerance?'within':'outside';
    e.assisted=s.aid;s.history.push(e);
    // Keep the current baseline through a long sequence of coached retries.
    if (s.history.length>48) {
      const keep=s.history.find(h=>h.revision===s.revision && h.scenario==='baseline');
      s.history=s.history.slice(-40);
      if (keep && !s.history.includes(keep)) s.history.unshift(keep);
    }
    s.feedback=e.prediction===result?'The trace supported your prediction.':'You used the trace to revise your initial prediction.';
    s.active=null;s.prediction=null;s.aid=false;
    if (e.scenario==='baseline') {s.phase='prediction';s.round='transfer';}
    else if (e.assisted || !mastery(s)) s.phase='retry';
    else {s.phase='extensions';s.demonstrated[tracks[s.track].skill]='Justified an independent transfer case and a controlled test';}
    return s;
  }

  function answer(input,id,ideaNotes) {
    const s=restore(input), t=tracks[s.track];
    if (s.phase==='focus') return startTrack(s,id);
    if (s.phase==='strength') {
      if (id==='continue') { s.phase='probe';s.feedback=''; }
      else if (own(strengthNames,id)) { if (s.strengths[id]) delete s.strengths[id];else s.strengths[id]=true; }
    } else if(s.phase==='probe' && t.choices.some(([key])=>id===key)) {
      s.bridge=id!==t.correct;s.phase='design';
      s.feedback=s.bridge?t.lesson:'Your answer identifies an independent check. Apply that reasoning to your own design.';
      if (!s.bridge) s.demonstrated[t.skill]='Identified a relevant observation';
    } else if(s.phase==='prediction' && ['within','outside'].includes(id)) {
      s.prediction=id;s.phase='test';s.feedback='';
    } else if(s.phase==='reason' && reasonOptions(s).some(o=>o.id===id)) {
      const e=s.active, result=e.interval<=e.tolerance?'within':'outside';
      if (id!==result) {
        s.aid=true;e.assisted=true;
        s.feedback=id==='overclaim'?'One run does not isolate a cause. Compare its measured error with the tolerance, then choose a test that changes one variable.':'Compare the second-half mean error with the tolerance. Consider whether your trace supports your chosen conclusion.';
        return s;
      }
      e.reasoned=true;
      if(e.scenario==='baseline') return finishAssessment(s);
      s.phase='mechanism';s.feedback='Now consider a competing explanation. Choose a test whose outcome would separate the possibilities.';
    } else if(s.phase==='mechanism') {
      const q=interventions[s.track];
      if(!q.options.some(([key])=>key===id))return s;
      if(id!==q.correct) {
        s.aid=true;s.active.assisted=true;
        s.feedback='Consider which observation would differ under the two explanations. A comparison that changes multiple factors leaves the cause unresolved.';
        return s;
      }
      s.active.mechanistic=true;return finishAssessment(s);
    } else if(s.phase==='retry' && id==='again') {
      s.transferIndex++;s.round='transfer';s.phase='prediction';s.feedback='';
    } else if(s.phase==='extensions' && mastery(s)) {
      if(id==='idea'){
        const coach=typeof window==='undefined'?null:window.ReactorCoach;
        s.extensionOpen=true;s.feedback='';
        if(coach) s.extensionText=coach.reply('Suggest a new idea',{view:{track:s.track,canInnovate:true,phase:s.phase},state:s,ideaNotes}).text;
      }
      if(id==='revise'){s.phase='design';s.extensionOpen=false;s.feedback='Keep your first version and test one revision.';}
    }
    return s;
  }

  function commitDesign(input,config) {
    const s=restore(input);
    if(s.phase!=='design' || !config || typeof config!=='object') return s;
    const d=designValues(s.track,config);
    if(!Object.keys(d).length){s.feedback='Choose a prototype setting in the workbench before saving a version.';return s;}
    s.design=d;s.revision++;s.round='baseline';s.transferIndex=0;s.active=null;s.aid=false;s.prediction=null;s.phase='prediction';
    s.feedback='Version '+s.revision+' saved. Its settings stay fixed for the baseline and transfer tests.';return s;
  }

  function recordRun(input,run) {
    const s=restore(input);
    if(s.phase!=='test' || !run) return s;
    const expected=runConditions(s);
    const settingsMatch=Object.entries(s.design).every(([k,v])=>run.config?.[k]===v);
    if(run.track!==s.track || run.scenario!==expected.scenario || run.seed!==expected.seed || !settingsMatch) {
      s.feedback='This run differs from the committed design or test case. Use the saved settings and assigned case.';return s;
    }
    const m=run.metrics;
    if(!m || ![m.reference,m.measured,m.challengeError,m.tolerance].every(finite) || m.tolerance<=0 || m.challengeError<0) {
      s.feedback='The run did not provide a complete pair of readings and a tolerance. Repeat the experiment.';return s;
    }
    s.active={
      track:s.track,scenario:run.scenario,seed:run.seed,revision:s.revision,prediction:s.prediction,
      reference:m.reference, measured:m.measured,interval:m.challengeError,tolerance:m.tolerance,
      assisted:s.aid,arithmetic:false,reasoned:false,
    };
    s.phase='evidence';s.feedback='';return s;
  }

  function submitEvidence(input,value) {
    const s=restore(input);
    if(s.phase!=='evidence' || (typeof value!=='string' && typeof value!=='number')) return s;
    const cleaned=String(value).trim();
    if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(cleaned)) {s.feedback='Enter a nonnegative number in the displayed units.';return s;}
    const delta=rounded(Math.abs(rounded(s.active.reference)-rounded(s.active.measured)));
    if (Math.abs(Number(cleaned)-delta)>0.051) {
      s.aid=true;s.active.assisted=true;s.feedback='Use the final displayed pair. Subtract the smaller reading from the larger, keeping the displayed units.';return s;
    }
    s.active.arithmetic=true;s.phase='reason';s.feedback='You have quantified the last sample. Now interpret the interval as a whole.';return s;
  }

  function hint(input) {
    const s=restore(input), t=tracks[s.track];
    if(!t) {s.feedback='Choose something you want the operator to learn about the device or the supplied samples.';return s;}
    if(s.phase==='extensions') {s.feedback=s.extensionOpen?'Decide what result would weaken this hypothesis before running another experiment.':'You can choose a hypothesis and design a comparison to test it.';return s;}
    if(s.round==='transfer' && ['prediction','test','evidence','reason','mechanism'].includes(s.phase)){s.aid=true;if(s.active)s.active.assisted=true;}
    if(s.phase==='evidence') s.feedback='Use the displayed reference and measured value from the same final sample. Absolute difference is the distance between those numbers.';
    else if(s.phase==='reason') s.feedback='A small error in one reading can coexist with a large average error. Compare the interval average with its stated tolerance.';
    else if(s.phase==='mechanism') s.feedback='State two possible explanations and identify one observable prediction on which they differ.';
    else if(s.phase==='design') s.feedback=t.build+' Start with one choice you can test.';
    else if(s.phase==='strength') s.feedback='Every experience here is optional. You can demonstrate what you know during the run.';
    else s.feedback=t.lesson;
    return s;
  }

  const api=Object.freeze({newState,restore,view,answer,commitDesign,recordRun,submitEvidence,hint});
  if(typeof window!=='undefined') window.ReactorLearning=api;
  if(typeof module!=='undefined' && module.exports) module.exports=api;
})();
