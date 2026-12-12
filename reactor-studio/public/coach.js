/* Offline retrieval from studio lessons and student-visible measurements. */
(() => {
  'use strict';

  const lessons = {
    instruments: {
      name:'Camera and sensor lesson',
      purpose:'The camera estimates the waterline from a visible edge. Which part of the vessel image do you intend your detector to observe?',
      concept:'Calibration pairs a position in the image with a known water height. At two known fills, mark the same feature and ask where it should appear at an intermediate height.',
      mechanism:'The detector compares adjacent image rows inside the chosen strip. A strong change in their brightness can come from the waterline or from another visible edge.',
      build:'Pick a camera mount and a scan strip. Look at the image before predicting where the instrument will find the waterline.',
      limit:'The rendered camera models simplified edges and glare. It does not predict the accuracy of a physical camera or measure fluid chemistry.',
      ideas:[
        ['strip disagreement, two strips, consensus, left and center','Would disagreement between two scan strips flag an unreliable image? Repeat the same fill and lighting with each strip. Compare their readings with the independent reference. If two wrong strips agree, agreement would be a weak confidence signal.'],
        ['mount height, position, reposition, mounting','Could a different camera mount reduce false waterline detections? Keep the fill, strip, seed, and light fixed. Compare two mount positions. Similar errors at both positions would weigh against the proposed benefit.'],
        ['glare, lamp, light change, illumination','Could a fixed-level lighting test reveal an error hidden in diffuse light? Change only the lamp and compare both readings with the same reference. No increase in error would weaken that hypothesis for this case.'],
      ],
    },
    actuators: {
      name:'Valve motion lesson',
      purpose:'The valve receives a position command and reports its measured motion. What observation would tell an operator the requested move really happened?',
      concept:'A command is a requested position. The measured position can take time to catch up. Compare both numbers from the same moment on the trace.',
      mechanism:'The simulated drive response controls how quickly the measured position approaches the command. A position difference by itself does not identify its cause.',
      build:'Choose a commanded position and a drive response. State what you expect the valve to do before checking its position trace.',
      limit:'The model represents simplified valve travel. It cannot assess a physical motor, certify a repair, or predict real component wear.',
      ideas:[
        ['delay, settling, early and late','Would a short settling window reduce unnecessary service alerts? Compare early and late errors after the same command, then repeat on a restricted-travel trace. If the delay also hides persistent errors, revise the window.'],
        ['gain, drive response, faster','Could a faster drive response reveal a persistent travel limit sooner? Replay one command at two gains. Compare late position error with early error. Similar late and early patterns would provide little support.'],
        ['command size, small move, range','Could two command sizes expose a restricted range that one short move misses? Use the same gain and scenario for both, then compare commanded and measured positions. If both follow equally well, the evidence does not support a range limit here.'],
      ],
    },
    controls: {
      name:'Water-level control lesson',
      purpose:'This controller changes the response of a water-filled vessel. What should the measured level do after the target changes?',
      concept:'The target is the requested level. The trace shows the measured level over time. A final value can hide a large earlier deviation.',
      mechanism:'Feedback responds to the difference between the requested and measured levels. Gain sets how strongly this model responds. Compare a whole trace before attributing a change to that setting.',
      build:'Choose a target and a gain. Predict where the measured level will be close to the target and where it might lag.',
      limit:'This model simulates water-level feedback and simple disturbances. It cannot establish physical stability margins or predict a biological process.',
      ideas:[
        ['gain, slower, stronger, gentler','Could a gentler response improve tracking during a disturbance? Replay the same case at two gains and compare early and late errors. A slower response with equal or greater error would weigh against the idea.'],
        ['target, setpoint, target height','Could a controller that works at one target behave differently at another? Keep the gain and disturbance fixed and change only the target. Similar error traces would weaken a target-dependent explanation.'],
        ['peak, average, worst case','Could two runs have similar average errors yet very different worst moments? Compare their peak errors and trace shapes. Matching peaks and averages would provide little reason to prefer a peak-based review for those cases.'],
      ],
    },
    application: {
      name:'Supplied product-quality records',
      purpose:'Choose a property you want the supplied food sample records to describe. Which comparison would make that judgement checkable?',
      concept:'A proxy is an indirect observation. Here each supplied record pairs a candidate appearance or compression reading with an independent firmness reading.',
      mechanism:'The threshold turns a reading into a flag. A flag can change when the threshold changes, even when the underlying recorded sample is identical.',
      build:'Select a proxy and an alert threshold for the supplied sample records. Predict how the proxy will compare with the independent reference.',
      limit:'Only supplied artificial food-quality records are available. Their scores cannot establish how a real food was made or predict biological production outcomes.',
      ideas:[
        ['second proxy, both proxies, appearance and compression','Could disagreement between appearance and compression identify samples that merit an independent test? Score the same records both ways and compare the disagreements with reference firmness. Two inaccurate proxies may agree.'],
        ['threshold, borderline, margin','Could a review zone around the flag threshold identify uncertain decisions? Compare near-threshold and far-from-threshold samples with the reference flags. Similar disagreement rates would weaken the idea.'],
        ['worst, outlier, average, peak','Could a small average error conceal one misleading sample? Compare the largest error with the interval average on the same records. If no sample stands out, an outlier-review rule may add little for this set.'],
      ],
    },
  };

  const intents = [
    ['innovation',['innovative idea','unexpected direction','what else can I invent','novel extension','unknown unknowns','surprise me','creative improvement','suggest new ideas','brainstorm']],
    ['limits',['what are the model limitations','can I trust this in real life','physical deployment','real reactor','model validation','accuracy in the real world','what does this simulate']],
    ['proof',['show me the answer','tell me exactly what to enter','give me the solution','correct option','solve the test','calculate my answer','what is the fault','which answer should I choose','what should my prediction be']],
    ['result',['interpret my result','what happened in my run','why did my reading jump','my sensor is faulty','did the sensor fail','why did the test fail','what evidence do we have','how did my design perform','why did it change']],
    ['metrics',['absolute difference','absolute error','mean absolute error','threshold tolerance','how to read the trace','compare final sample','what is the reference','calculate my error']],
    ['concept',['what is calibration','what is a proxy','how does feedback work','difference between command and position','why use a reference','calibrate the camera','what is the target','what is gain','how does the sensor work']],
    ['mechanism',['how is a reading detected','how does the detector find an edge','how does the valve move','what does the threshold do','how does the gain affect response','explain the simulation model']],
    ['build',['how do I build','how do I get started','what setting should I choose','which scan strip','where to place the camera','how do I save my prototype','change my design','where do I begin']],
    ['path',['what should I do next','where am I','help me','I am stuck','what do I do now','how do I get ideas','what is the goal']],
  ];
  const stop=new Set('a an and are as at be by can do does for from how i in is it me my of on or the this to what which why with would'.split(' '));
  function tokens(input) {
    const words=String(input||'').toLowerCase().match(/[a-z0-9]+/g)||[];
    return new Set(words.filter(w=>!stop.has(w)).map(w=>w.length>4 && w.endsWith('s')?w.slice(0,-1):w));
  }
  const rankable=intents.map(([id,list])=>[id,list.map(example=>({example,terms:tokens(example)}))]);
  const glossary=[
    [/\b(?:glare|reflection)\b/,'Glare is light reflected into the camera. In the synthetic water-vessel image, it can produce another bright edge in a scan strip.'],
    [/\b(?:calibration|calibrate)\b/,'Calibration connects image positions to known water heights. Check that mapping with a different height from the ones used to set it.'],
    [/\b(?:sensors?|probe)\b/,'A sensor produces an observable signal from something you want to measure. In this studio the level camera produces a height estimate that can be checked against a reference.'],
    [/\bactuators?\b/,'An actuator turns a command into a physical action in the model. A position reading lets you check whether a commanded valve move occurred.'],
    [/\b(?:algorithm|feedback|controller|control loop)\b/,'A feedback controller compares a measurement with a target and uses a rule to choose an action. The simulated water-level trace shows the result of that action over time.'],
    [/\bgain\b/,'Gain sets the strength of the modeled response to a difference between a target and a measurement. Its effect can be checked against the resulting time series.'],
    [/\bprox(?:y|ies)\b/,'A proxy is an indirect measure of a property you want to assess. Compare it with an independent reference on the same sample.'],
    [/\b(?:trace|time series)\b/,'A trace is a sequence of observations in time order. Reading the whole trace lets you distinguish a brief mismatch from a persistent one.'],
    [/\b(?:absolute error|mean absolute error|tolerance)\b/,'Absolute error is the distance between the paired reference and measured values. Mean absolute error averages it across samples. A tolerance is the allowed error for a stated test.'],
  ];
  function classify(q) {
    const words=tokens(q), lower=q.toLowerCase();
    let best='',bestScore=0;
    for(const [id,list] of rankable) {
      for(const {example,terms} of list) {
        let common=0;for(const w of terms) if(words.has(w)) common++;
        const exact=lower.includes(example);
        const score=exact?1.1:terms.size&&words.size?common/Math.sqrt(terms.size*words.size):0;
        if(score>bestScore && (exact || common>=2 || (common===1 && terms.size<=2))) {best=id;bestScore=score;}
      }
    }
    return bestScore>=0.42?best:'';
  }

  function alreadyDiscussed(text,keywords) {
    const joined=text.toLowerCase(),words=tokens(joined);
    return keywords.split(', ').some(key=>joined.includes(key) || (!key.includes(' ') && words.has(key)));
  }
  function response(text,source) { return {text,source}; }
  function visibleRun(ctx,track) {
    const s=ctx.state||{},v=ctx.view||{};
    if(['prediction','test','focus','strength','probe','design'].includes(v.phase)) return null;
    if(s.active?.track===track) return s.active;
    const run=ctx.run;
    if(!run || run.track!==track || !run.metrics) return null;
    const m=run.metrics;
    if(![m.reference,m.measured,m.challengeError,m.tolerance].every(Number.isFinite)) return null;
    return {seed:run.seed,scenario:run.scenario,reference:m.reference,measured:m.measured,interval:m.challengeError,tolerance:m.tolerance};
  }
  const scope='I can use this studio’s design settings, simulated readings, and supplied quality records. I do not have evidence for that claim. Which observable result would you like to examine?';
  const gated='Save a first version, interpret its measured and reference readings, and explain an unfamiliar case independently. I will offer new design hypotheses after that evidence is in your notebook.';
  const metricHelp='Absolute error is the distance between two readings from the same sample. Mean absolute error averages those distances over the specified samples. Identify which quantity the current question asks about before comparing it with a tolerance.';
  function reply(question,context={}) {
    const q=typeof question==='string'?question.trim().slice(0,1000):'';
    const v=context.view||{},s=context.state||{},track=v.track||s.track;
    const lesson=Object.hasOwn(lessons,track)?lessons[track]:null;
    if(!q)return response('What would you like to understand about your design, its measurements, or the next test?','Studio guide');
    if(/\b(?:cultivat\w*|inocul\w*|pathogen\w*|engineer(?:ed|ing)?\s+(?:bacteria|microb\w*)|genetic\w*|organisms?|growth\s+(?:conditions?|medium|rate)|sterili\w*|antibiotic\w*|ferment\w*\s+(?:recipe|protocol)|my\s+(?:health|diagnosis)|diagnos\w*\s+me)\b/i.test(q))
      return response(scope,'Model scope');
    if(/\b(?:medic\w*|psychiatr\w*|psychosis|read\s+my\s+mind|spy(?:ing)?\s+on\s+me)\b/i.test(q))
      return response('I can discuss the observations in this learning studio. I have no measurements about anyone’s health, intentions, or life outside the lab.','Model scope');
    const intent=classify(q);
    const assess=['prediction','test','evidence','reason','mechanism','explain','retry'].includes(v.phase);
    if(intent==='innovation' || /\b(?:innovati\w*|brainstorm|novel\w*|inventive|unknown unknowns?|unconventional|never thought of|haven.t (?:yet )?thought of)\b/i.test(q)) {
      if(!v.canInnovate || !lesson) return response(gated,'Learning milestones');
      const notes=context.ideaNotes;
      const prior=(typeof notes==='string'?notes:Array.isArray(notes)?notes.filter(x=>typeof x==='string').join(' '):'').slice(0,3000);
      const candidates=lesson.ideas.filter(([tags])=>!alreadyDiscussed(prior+' '+q,tags));
      if(!candidates.length)return response('Your notes already cover the studio’s proposed comparisons. Which outcome remains unexplained? Choose an observation and we can formulate another test from it.','Student notes and lesson library');
      return response('One hypothesis to test: '+candidates[0][1],'Lesson hypothesis · untested');
    }
    if(intent==='limits')return response(lesson?.limit || scope,'Model scope');
    if(intent==='proof' || /\b(?:correct answer|give me (?:the )?(?:answer|solution)|choose for me)\b/i.test(q)) {
      return response(assess?'Use the visible readings and commit your own conclusion. I can explain a unit, the measurement method, or how a comparison works on a practice case.':'Describe the observation you are trying to explain. I can help you choose one check to make next.','Guide policy · independent reasoning');
    }
    if(/\b(?:what (?:is|are)|what.s|define|meaning of|explain)\b/i.test(q)) {
      const entry=glossary.find(([re])=>re.test(q));
      if(entry)return response(entry[1],'Studio measurement definitions');
    }
    if(!lesson) return response(intent==='path'||intent==='build'?'Choose the part you want to investigate: an instrument, actuator, control rule, or a measure of product quality.':scope,'Studio scope');
    if(intent==='result' || /\b(?:why|how come)\b.*\b(?:jump\w*|shift\w*|chang\w*|fail\w*|misread\w*|wrong|off)\b/i.test(q)) {
      if(['prediction','test'].includes(v.phase))return response('The assigned case is still unrevealed. Record a prediction and run the saved design before drawing a conclusion.','Current guide step');
      const e=visibleRun(context,track);
      if(!e || ![e.reference,e.measured].every(Number.isFinite))return response('I do not have paired measurements from an eligible run here. Record a run of your saved prototype, then compare the reference and measured values.','Evidence availability');
      const unit=track==='application'?'points':track==='actuators'?'%':'mm';
      return response('The final pair is '+e.reference.toFixed(1)+' '+unit+' (reference) and '+e.measured.toFixed(1)+' '+unit+' (measured). Those values describe the observation; by themselves they cannot identify a cause. What other observed sample would challenge your explanation?','Recorded run '+e.seed+' · final sample');
    }
    if(intent==='metrics')return response(metricHelp,'Studio measurement definitions');
    if(intent==='concept'||intent==='mechanism')return response(intent==='concept'?lesson.concept:lesson.mechanism,lesson.name);
    if(intent==='build') {
      if(assess)return response('Your saved build stays fixed for this assessment. Use the evidence from this run to decide what change you would test in a new revision.',lesson.name);
      return response(lesson.build,lesson.name);
    }
    if(intent==='path' || /^(hi|hello|help|stuck)[.!? ]*$/i.test(q))
      return response(v.phase==='design'?lesson.build:v.prompt||lesson.purpose,'Current guide step');
    return response(scope,'Model scope');
  }
  const api=Object.freeze({reply});
  if(typeof window!=='undefined')window.ReactorCoach=api;
  if(typeof module!=='undefined' && module.exports)module.exports=api;
})();
