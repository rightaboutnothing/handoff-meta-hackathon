import {useEffect,useId,useState} from 'react';
import {applyStage8Answer,stage8Scenarios} from './stage8Demo';
import {HandoffBrand} from '../components/HandoffBrand';
import './Stage8.css';

type Scenario=(typeof stage8Scenarios)[number];
const verdictLabels:Record<string,string>={pass:'Illustrative pass',redacted:'Illustrative redaction',blocked:'Illustrative block',not_run:'Illustrative skip'};
const verdict=(status:string)=>verdictLabels[status]??'Illustrative state';
const stopAt=(scenario:Scenario)=>{const blocked=scenario.layers.findIndex(layer=>layer.status==='blocked');return scenario.blocked&&blocked>=0?blocked+1:scenario.layers.length;};

function GeneralQuestion({text}:{text:string}){
  return <p className="s8-question-text">{text.split(/(\[[A-Z_]+\])/g).map((part,index)=>/^\[[A-Z_]+\]$/.test(part)?<mark key={index}>{part}</mark>:<span key={index}>{part}</span>)}</p>;
}

export function Stage8App(){
  const uid=useId(),first=stage8Scenarios[0];
  const [scenarioId,setScenarioId]=useState(first?.id??''),[step,setStep]=useState(first?stopAt(first):0),[playing,setPlaying]=useState(false);
  const scenario=stage8Scenarios.find(item=>item.id===scenarioId)??first,limit=scenario?stopAt(scenario):0;
  useEffect(()=>{
    if(!playing)return;
    if(step>=limit){setPlaying(false);return;}
    const timer=setTimeout(()=>setStep(value=>Math.min(limit,value+1)),850);
    return()=>clearTimeout(timer);
  },[playing,step,limit,scenarioId]);
  if(!scenario)return <main className="s8-app"><h1>Local demonstration unavailable.</h1><p>No synthetic fixture is loaded. No request can be sent.</p></main>;
  const complete=step>=limit,applied=complete&&!scenario.blocked?applyStage8Answer(scenario):'',active=step>0?scenario.layers[Math.min(step,scenario.layers.length)-1]:undefined;
  const selectScenario=(id:string)=>{setPlaying(false);setScenarioId(id);setStep(0);};
  const reset=()=>{setPlaying(false);setStep(0);};
  const replay=()=>{setStep(0);setPlaying(true);};
  const advance=()=>{setPlaying(false);setStep(value=>Math.min(limit,value+1));};
  return <div className="s8-app" data-stage8-demo="synthetic-local-only">
    <header className="s8-header"><div className="s8-brand"><HandoffBrand/><span>Private AI gateway</span></div><div className="s8-header-status"><span className="s8-local-pill"><i aria-hidden="true"/>Local demonstration</span><div className="s8-dispatch"><span id={`${uid}-dispatch`}>Live dispatch</span><button type="button" role="switch" aria-checked={false} aria-labelledby={`${uid}-dispatch`} disabled><span aria-hidden="true"/><b>Off</b></button></div></div></header>
    <main className="s8-main">
      <section className="s8-intro" aria-labelledby={`${uid}-title`}><span className="s8-eyebrow">Synthetic workspace · interactive illustration</span><h1 id={`${uid}-title`}>The answer moves.<br/><span>Your records stay here.</span></h1><p>Explore a fictional request through a simulated privacy boundary. Every verdict is illustrative. Answers come from deterministic local templates, with no model or dispatch request.</p><div className="s8-demo-notice"><span aria-hidden="true">Demo</span><p>All names, contacts and company records are fake. This is a UI demonstration, not a live Guard run or an evaluation result.</p></div></section>
      <section className="s8-workbench" aria-label="Three-pane private gateway demonstration">
        <div className="s8-toolbar"><label htmlFor={`${uid}-scenario`}><span>Choose a fictional example</span><select id={`${uid}-scenario`} value={scenario.id} onChange={event=>selectScenario(event.target.value)}>{stage8Scenarios.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></label><p>{scenario.summary}</p><div className="s8-controls" aria-label="Local demonstration controls"><button type="button" className="s8-replay" onClick={playing?()=>setPlaying(false):replay}>{playing?'Pause':'Replay'}</button><button type="button" onClick={advance} disabled={complete}>Next step <span aria-hidden="true">→</span></button><button type="button" className="s8-reset" onClick={reset}>Reset</button></div></div>
        <div className="s8-workspace">
          <article className="s8-pane s8-original" aria-labelledby={`${uid}-original`}><header><span className="s8-pane-kicker">On this device · fake data</span><h2 id={`${uid}-original`}>The local record.</h2><p>The full fictional context stays in this pane.</p></header><pre>{scenario.originalText}</pre><div className="s8-pane-foot"><i aria-hidden="true"/><span>Read-only synthetic fixture. No upload or send action.</span></div></article>
          <article className="s8-pane s8-question" aria-labelledby={`${uid}-question`}><header><span className="s8-pane-kicker">Muse Spark · preview only · illustrative</span><h2 id={`${uid}-question`}>Only the question.</h2><p>General guidance can be separated from local details.</p></header><div className="s8-question-card"><span>Prepared general question</span>{scenario.redactedQuestion?<GeneralQuestion text={scenario.redactedQuestion}/>:<p className="s8-empty-copy">No outgoing question is available in this fictional example.</p>}</div><div className={`s8-boundary-state ${complete&&scenario.blocked?'blocked':''}`}><span className="s8-state-symbol" aria-hidden="true">{complete&&scenario.blocked?'×':'→'}</span><div><strong>{complete&&scenario.blocked?'Illustrative boundary block':'Preview only. Nothing leaves.'}</strong><p>{complete&&scenario.blocked?'The simulated check stops this example. No request is sent.':'Muse Spark is not called. Live dispatch stays disabled in this demonstration.'}</p></div></div><div className="s8-pane-foot"><span>Any placeholders shown are demo labels, not real encryption or anonymisation.</span></div></article>
          <article className="s8-pane s8-answer" aria-labelledby={`${uid}-answer`}><header><span className="s8-pane-kicker">Applied on this device · illustrative</span><h2 id={`${uid}-answer`}>Back to the real task.</h2><p>A local template applies guidance to the fake record.</p></header><div className={`s8-answer-card ${applied?'applied':''}`}><span className="s8-answer-label">{applied?'Deterministic local answer':complete&&scenario.blocked?'Local application held':'Local application pending'}</span>{applied?<p>{applied}</p>:complete&&scenario.blocked?<p className="s8-empty-copy">This illustrative path was blocked, so no answer is applied to the local record.</p>:<p className="s8-empty-copy">Step through the simulated checks to apply the answer locally.</p>}</div><div className="s8-pane-foot"><span>{applied?'This text is computed from the selected fixture by local code. It is not an AI-generated answer.':'The demonstration cannot call a cloud or local model.'}</span></div></article>
        </div>
      </section>
      <section className="s8-boundary" aria-labelledby={`${uid}-layers`} data-active-layer={active?.id??'none'}>
        <header className="s8-boundary-heading"><div><span className="s8-eyebrow">Boundary replay · simulated events</span><h2 id={`${uid}-layers`}>Follow each local check.</h2></div><div className="s8-progress-label"><strong>{step} <span>/ {scenario.layers.length}</span></strong><span>illustrative steps revealed</span></div></header>
        <ol className="s8-layers">{scenario.layers.map((layer,index)=>{const revealed=index<step,skipped=complete&&scenario.blocked&&index>=limit,state=skipped?'not_run':revealed?layer.status:'pending',isActive=index===step-1;return <li key={layer.id} className={`s8-layer ${state} ${isActive?'active':''}`} data-layer-id={layer.id} data-layer-status={state}><span className="s8-layer-number" aria-hidden="true">{index+1}</span><h3>{layer.label}</h3><strong>{revealed||skipped?verdict(state):'Not replayed'}</strong><p>{revealed||skipped?layer.detail:'Advance the local replay to reveal this illustrative event.'}</p>{isActive&&<span className="s8-active-tag">Latest simulated event</span>}</li>;})}</ol>
        <div className="s8-event-line" role="status" aria-live="polite" aria-atomic="true">{active?<><span className={`s8-event-dot ${active.status}`} aria-hidden="true"/><p><strong>Illustrative event: {active.label}.</strong> {verdict(active.status)}. {active.detail}</p></>:<p>Ready to replay. Every step runs as local UI state; no model or service is contacted.</p>}</div>
      </section>
      <footer className="s8-footer"><strong>Send the question, never the data.</strong><p>Synthetic illustration only. No live model calls, Guard verdicts, receipts or privacy certification are produced.</p><span>Stage 8 · synthetic local demo · dispatch off.</span></footer>
    </main>
  </div>;
}

export default Stage8App;
