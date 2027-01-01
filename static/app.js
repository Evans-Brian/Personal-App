const el = id => document.getElementById(id);
const initialNow = new Date();
let period = initialNow.getHours()>=2 && initialNow.getHours()<15 ? 'morning' : 'evening';
let entry = null, dirty = false, busy = false;
let guided = false, parts = [];
let yesterdayReflection="";
let reviewTasks=[];
let carryChoices={}, carryData={items:[]};
let vaultId='', draftStored=false, activeDraftKey=null, recoveredDraftKey=null;
let draftBase=null;
const draftSession=crypto.randomUUID();
function draftPrefix(){return `journal-draft:${vaultId}:${entry.date}:${period}:`;}
function storeDraft(){
  if(!entry || !dirty) return true;
  try {
    // Each tab owns its own draft; another tab cannot silently replace it.
    activeDraftKey=activeDraftKey || draftPrefix()+draftSession;
    localStorage.setItem(activeDraftKey,JSON.stringify({content:content(),revision:entry.revision,baseContent:draftBase,updated:Date.now()}));
    draftStored=true; return true;
  } catch {draftStored=false;status('Draft recovery is unavailable. Save to your vault before closing this tab.',true);return false;}
}
function recoverDraft(){
  try {
    const drafts=Object.keys(localStorage).filter(key=>key.startsWith(draftPrefix())).map(key=>{
      try{return {key,...JSON.parse(localStorage.getItem(key))};}catch{return null;}
    }).filter(d=>d && typeof d.content==='string' && typeof d.revision==='string').sort((a,b)=>b.updated-a.updated);
    const draft=drafts[0];
    if(!draft) return;
    if(draft.content.trim()===entry.sections[period].trim()) {localStorage.removeItem(draft.key);return;}
    if(typeof TaskBoard!=='undefined' && draft.baseContent!==entry.sections[period]){
      let updated=TaskBoard.rebase(period,draft.baseContent,entry.sections[period],draft.content);
      if(updated===null && period==='evening'){
        updated=JournalPlans.mergeHabitDraft(draft.baseContent,entry.sections.evening,draft.content);
      }
      if(updated!==null){
        draft.content=updated;
        draft.baseContent=entry.sections[period];
        draft.revision=entry.revision;
      }
    }
    const changedOnDisk=entry.revision!==draft.revision && draft.baseContent!==entry.sections[period];
    draftBase=draft.baseContent ?? null;
    const latest=entry;
    entry={...entry,revision:changedOnDisk?draft.revision:entry.revision}; showEditor(draft.content); dirty=true;draftStored=true;
    // Keep the source draft until this tab successfully saves; new edits get a new key.
    activeDraftKey=null;
    recoveredDraftKey=draft.key;
    if(changedOnDisk)showConflict(latest);
    else status('Unsaved draft recovered. Save when ready.');
  } catch {status('Could not recover browser drafts. Your saved vault note is loaded.',true);}
}
function clearDrafts(){
  // Clear this editor's drafts only; other tabs retain their own copies.
  const matching=Object.keys(localStorage).filter(key=>key.startsWith(draftPrefix())).filter(key=>{
    try{const draft=JSON.parse(localStorage.getItem(key));return draft.revision===entry.revision && draft.content.trim()===content().trim();}catch{return false;}
  });
  for(const key of new Set([activeDraftKey,recoveredDraftKey,...matching].filter(Boolean))){
    localStorage.removeItem(key);
  }
  activeDraftKey=null; recoveredDraftKey=null;
}
// Keep a downloadable copy of both versions before retiring recovery keys.
function showConflict(latest){
  el('journal-conflict')?.remove();
  el('save').disabled=true;
  const panel=document.createElement('section');panel.id='journal-conflict';panel.className='card';
  const title=document.createElement('h3');title.textContent='Review your recovered draft';panel.append(title);
  const help=document.createElement('p');help.textContent='Your draft is still in the editor. Compare it with the saved version below. Both versions will be backed up before you choose.';panel.append(help);
  const label=document.createElement('label');label.textContent='Currently saved note';
  const saved=document.createElement('textarea');saved.readOnly=true;saved.value=latest.sections[period];saved.rows=10;label.append(saved);panel.append(label);
  const download=document.createElement('a');download.textContent='Download both versions';download.download=`journal-recovery-${entry.date}-${period}.json`;
  const snapshot=()=>({date:entry.date,period,draft:content(),saved:latest.sections[period],revision:latest.revision,updated:Date.now()});
  let url=null;
  download.addEventListener('click',()=>{if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(new Blob([JSON.stringify(snapshot(),null,2)],{type:'application/json'}));download.href=url;});panel.append(download);
  const choose=useDraft=>{
    if(busy)return;
    try{
      const backup=snapshot();
      const keys=Object.keys(localStorage).filter(key=>key.startsWith(draftPrefix()));
      backup.browserDrafts=keys.map(key=>({key,value:localStorage.getItem(key)}));
      localStorage.setItem(`journal-archive:${vaultId}:${entry.date}:${period}:${crypto.randomUUID()}`,JSON.stringify(backup));
      for(const item of backup.browserDrafts)if(localStorage.getItem(item.key)===item.value)localStorage.removeItem(item.key);
      entry=latest;draftBase=latest.sections[period];activeDraftKey=null;recoveredDraftKey=null;
      dirty=useDraft;draftStored=false;showEditor(useDraft?backup.draft:latest.sections[period]);
      if(useDraft)storeDraft();panel.remove();el('save').disabled=false;
      status(useDraft?'Draft kept. Review your edits, then save. Both versions are backed up in this browser.':'Saved note loaded. Your previous draft is backed up in this browser.');
    }catch{status('Could not back up both versions. Download them before continuing; your draft has been kept.',true);}
  };
  for(const [text,keep] of [['Keep my edited draft',true],['Use saved note',false]]){
    const button=document.createElement('button');button.type='button';button.textContent=text;button.addEventListener('click',()=>choose(keep));panel.append(button);
  }
  el('status').closest('.actions').after(panel);
  status('Your draft and saved note differ. Review the versions below to continue.',true);
}
const firstProductivityTitle = 'Time to first productivity (minutes)';
const prompts = {
  morning: ['How am I feeling this morning?', 'Priority Tasks', 'Secondary Tasks', 'What might get in the way, and what could help?', firstProductivityTitle],
  evening: [JournalPlans.combinedEveningTitle, JournalPlans.negativeEveningTitle, 'What am I proud of today?', 'What would I do differently if I replayed today?']
};
const hints = {
  morning: ['Notice your mood, energy, sleep, or whatever is on your mind.', 'The tasks that matter most today. Keep the list focused and realistic.', 'Lower-priority tasks to tackle after your priorities, if time and energy allow.', 'Think about practical obstacles, feelings, distractions, or support you might need.'],
  evening: ['A small pleasure, a connection, a memorable moment, or something you learned. Anything you want to keep from today belongs here.', 'Anything upsetting, frustrating, anxious, or heavy. Describe it in your own words.', 'An effort, a choice, or how you handled something. Small things count.', 'One thing you might approach differently, knowing what you know now.']
};
function parsePrompts(text) {
  if(period==='evening')text=JournalPlans.split(JournalPlans.withNegativeFeelings(JournalPlans.combineEvening(text))).body;
  else text=JournalPlans.sleep(JournalPlans.upgrade(text)).body;
  const matches = [...text.matchAll(/^### (.+)\r?\n/gm)];
  const legacyMorning = period==='morning' && matches.length===prompts.morning.length-1;
  if ((!legacyMorning && matches.length!==prompts[period].length) || text.slice(0,matches[0].index).trim() || matches.some((m,i)=>m[1].trim()!==prompts[period][i])) return null;
  const parsed=matches.map((m,i)=>({title:prompts[period][i], answer:text.slice(m.index+m[0].length, matches[i+1]?.index ?? text.length).trim()}));
  if(period==='morning'){
    if(JournalPlans.items(parsed[1].answer)===null || JournalPlans.items(parsed[2].answer,Infinity)===null)return null;
    if(legacyMorning)parsed.push({title:firstProductivityTitle,answer:''});
    const minutes=parsed.at(-1).answer;
    if(minutes && (!/^[0-9]{1,4}$/.test(minutes) || Number(minutes)>1440))return null;
  }
  return parsed;
}
function caffeinePicker(parent,habits){
  const state=JournalPlans.caffeine(habits),box=document.createElement('section');box.className='prompt caffeine-picker';
  const label=document.createElement('label');label.htmlFor='last-caffeine-intake';label.textContent='Last caffeine intake';
  const hint=document.createElement('p');hint.textContent='Choose a time, use a quick choice, or mark no caffeine today.';
  const input=document.createElement('input');input.type='time';input.id='last-caffeine-intake';input.step='60';input.value=state.intake && state.intake!=='none'?state.intake:'';input.dataset.intake=state.intake||'';input.dataset.edited='false';
  const choices=document.createElement('div');choices.className='caffeine-choices';choices.setAttribute('role','group');choices.setAttribute('aria-label','Quick caffeine times');
  const status=document.createElement('p');status.id='caffeine-intake-status';status.className='small';status.setAttribute('role','status');input.setAttribute('aria-describedby',status.id);
  const format=time=>{const [hour,minute]=time.split(':').map(Number);return `${hour%12||12}:${String(minute).padStart(2,'0')} ${hour<12?'a.m.':'p.m.'}`;};
  const buttons=[];
  const refresh=()=>{
    const intake=input.dataset.intake,legacy=input.dataset.edited==='false' && state.legacy;
    status.textContent=legacy?`Earlier entry: ${state.after4pm?'caffeine after 4 p.m.':'no caffeine after 4 p.m.'}; exact time not recorded.`:intake==='none'?'No caffeine today.':intake?`Last caffeine at ${format(intake)}`:'Not logged.';
    for(const [button,value] of buttons)button.setAttribute('aria-pressed',String(!legacy && intake===value));
  };
  const choose=(intake,fromInput=false)=>{if(!fromInput)input.value=intake==='none'?'':intake;input.dataset.intake=intake;input.dataset.edited='true';refresh();changed();};
  input.addEventListener('input',()=>choose(input.value,true));
  for(const [value,text] of [['15:00','3 p.m.'],['16:00','4 p.m.'],['17:00','5 p.m.'],['18:00','6 p.m.'],['19:00','7 p.m.'],['none','No caffeine'],['','Not logged']]){
    const button=document.createElement('button');button.type='button';button.textContent=text;button.addEventListener('click',()=>choose(value));choices.append(button);buttons.push([button,value]);
  }
  box.append(label,hint,input,choices,status);parent.append(box);refresh();
}
function habitChoice(box,initial,onAnswer){
  const current=typeof initial==='boolean'?initial:null;
  box.replaceChildren();box.className='habit-answer';
  box.dataset.edited='false';box.dataset.answer=String(current);
  for(const [value,text] of [[null,'—'],[false,'No'],[true,'Yes']]){
    const label=document.createElement('label'),input=document.createElement('input');
    input.type='radio';input.name=box.id;input.value=String(value);input.checked=value===current;
    input.setAttribute('aria-label',value===null?'Unlogged':text);
    label.title=value===null?'Clear answer · Unlogged':text;
    input.addEventListener('change',()=>{
      if(!input.checked)return;
      box.dataset.edited='true';box.dataset.answer=input.value;
      onAnswer(value);
    });
    label.append(input,text);box.append(label);
  }
}
function showIntake(habits){
  el('caffeine-field').replaceChildren();
  caffeinePicker(el('caffeine-field'),habits);
  habitChoice(el('medication'),habits.medication_taken,changed);
  const drank=el('drank-alcohol'),amount=el('alcohol-amount');
  el('drink-count').hidden=habits.drank_alcohol!==true;
  amount.value=habits.drank_alcohol===true ? habits.alcohol_amount || '' : '';
  if(amount.selectedIndex<0)amount.value='';
  habitChoice(drank,habits.drank_alcohol,value=>{
    el('drink-count').hidden=value!==true;
    if(value!==true)amount.value='';
    changed();
  });
  amount.onchange=()=>{drank.dataset.edited='true';changed();};
}
function showPrivateHabits(text){
  const {value}=JournalPlans.jo(text),why=el('jo-why'),extra=el('jo-details');
  const jo=el('jo'),worth=el('jo-worth');
  extra.hidden=value.jo!==true;
  habitChoice(jo,value.jo,answer=>{extra.hidden=answer!==true;changed();});
  habitChoice(worth,value.worth_it,changed);
  why.value=value.why;
  why.oninput=()=>{jo.dataset.edited='true';changed();};
}

function enableTaskDrag(list, dropTask) {
  let drag=null, target=null, frame=0;

  function updateTarget(x,y) {
    target?.row.classList.remove('drop-before','drop-after');
    target=null;
    const bounds=list.getBoundingClientRect();
    if(x<bounds.left || x>bounds.right || y<bounds.top || y>bounds.bottom)return;
    for(const row of list.querySelectorAll('.taskrow[data-index]')){
      if(row.hidden)continue;
      const rect=row.getBoundingClientRect();
      if(y>rect.bottom)continue;
      if(row===drag.row)return;
      const after=y>rect.top+rect.height/2;
      row.classList.add(after?'drop-after':'drop-before');
      target={row,after};
      return;
    }
  }

  function stopDrag() {
    cancelAnimationFrame(frame);
    frame=0;
    target?.row.classList.remove('drop-before','drop-after');
    drag.row.classList.remove('task-dragging');
    drag=null;
    target=null;
  }

  function updateDrag() {
    frame=0;
    if(!list.isConnected || busy){stopDrag();return;}
    const {x,y}=drag;
    const {left,right,top,bottom}=list.getBoundingClientRect();
    if(x>=left && x<=right){
      // Keep long checklists reachable while the handle has pointer capture.
      const edge=56;
      const scroll=y<edge && top<0?-10:y>window.innerHeight-edge && bottom>window.innerHeight?10:0;
      if(scroll){
        window.scrollBy(0,scroll);
        frame=requestAnimationFrame(updateDrag);
      }
    }
    updateTarget(x,y);
  }

  list.addEventListener('pointerdown',event=>{
    const handle=event.target.closest('.task-drag');
    if(!handle || busy || drag || !event.isPrimary || event.button!==0)return;
    const {pointerId,clientX,clientY}=event;
    handle.setPointerCapture(pointerId);
    drag={row:handle.closest('.taskrow'),pointerId,startX:clientX,startY:clientY,moved:false};
  });
  list.addEventListener('pointermove',event=>{
    if(drag?.pointerId!==event.pointerId)return;
    const {clientX:x,clientY:y}=event;
    if(!drag.moved && Math.hypot(x-drag.startX,y-drag.startY)<5)return;
    drag.moved=true;
    drag.x=x;
    drag.y=y;
    drag.row.classList.add('task-dragging');
    if(!frame)updateDrag();
  });
  list.addEventListener('pointerup',event=>{
    if(drag?.pointerId!==event.pointerId)return;
    if(drag.moved && !busy)updateTarget(event.clientX,event.clientY);
    const source=drag.row, destination=target;
    stopDrag();
    if(destination && !busy)dropTask(source,destination.row,destination.after);
  });
  const cancel=event=>{if(drag?.pointerId===event.pointerId)stopDrag();};
  list.addEventListener('pointercancel',cancel);
  list.addEventListener('lostpointercapture',cancel);
}

function content() {
  if (!guided) return el('entry').value;
  const prefix=period==='evening'?JournalPlans.serialize(reviewTasks)+`### Daily ratings\n\nDay satisfaction: ${el('rating-good').value || 'unrated'}\nDay satisfaction scale: 10\nProductive day: ${el('rating-productive').value || 'unrated'}\nProductivity scale: 10\n\n`:'';
  // Retain historical morning metadata without collecting a new daily sleep report.
  let metadata;
  if(period==='morning')metadata=JournalPlans.sleep(el('entry').value).metadata;
  else{
    let habits=JournalPlans.workHabits(JournalPlans.habits(el('entry').value).value,entry.date);
    const caffeine=el('last-caffeine-intake'),drank=el('drank-alcohol'),med=el('medication');
    const answer=box=>box.dataset.answer==='true'?true:box.dataset.answer==='false'?false:null;
    if(caffeine.dataset.edited==='true')habits=JournalPlans.withCaffeine(habits,caffeine.dataset.intake);
    if(med.dataset.edited==='true')habits.medication_taken=answer(med);
    if(drank.dataset.edited==='true'){
      habits.drank_alcohol=answer(drank);
      habits.alcohol_amount=habits.drank_alcohol ? el('alcohol-amount').value || null : null;
    }
    const jo=el('jo'),worth=el('jo-worth');
    const privateHabits=jo.dataset.edited==='true'||worth.dataset.edited==='true'
      ? JournalPlans.serializeJO({jo:answer(jo),worth_it:answer(jo)===true?answer(worth):null,why:el('jo-why').value})
      : JournalPlans.jo(el('entry').value).metadata;
    metadata=JournalPlans.serializeHabits(habits)+privateHabits;
  }
  return (period==='morning'?'<!-- carry-review: '+encodeURIComponent(JSON.stringify(carryChoices))+' -->\n':'')+prefix+parts.map((p,i)=>{
    let answer;
    if(period==='morning' && (i===1 || i===2)){
      answer=p.answer;
    }else{
      const field=el(`answer-${i}`);
      answer=field.value.trim();
      if(field.name==='first-productivity-minutes' && answer && field.validity.valid)answer=String(field.valueAsNumber);
    }
    return `### ${p.title}\n\n${answer}\n\n`;
  }).join('')+metadata;
}
function showEditor(text, preferGuided=true) {
  if(period==='evening')text=JournalPlans.withNegativeFeelings(JournalPlans.combineEvening(JournalPlans.cleanWeekendWorkHabits(text,entry.date)));
  // Refresh only an entirely blank old template; preserve answers when upgrading current headings.
  const oldMorning = ['How am I feeling this morning?', 'What matters most today?', 'What is one small thing I can do for myself?'];
  const oldEvening = ['What stood out today?', 'What felt difficult, and what helped?', 'What do I want to carry into tomorrow?'];
  const oldPrompts = period==='morning' ? oldMorning : oldEvening;
  if (text.replace(/\s/g,'')===oldPrompts.map(title=>`### ${title}`).join('').replace(/\s/g,'')) {
    text=prompts[period].map(title=>`### ${title}\n\n`).join('');
  }
  if(period==='morning')carryChoices=JournalPlans.review(text).choices;
  parts=parsePrompts(text) || []; guided=preferGuided && parts.length===prompts[period].length;
  el('guided').replaceChildren();
  el('plan-review').replaceChildren();
  el('evening-intake').hidden=!guided || period!=='evening';
  if(guided && period==='evening'){
    showIntake(JournalPlans.habits(text).value);
    reviewTasks=JournalPlans.split(text).tasks;
    const ratings=JournalPlans.split(text).ratings;

    for(const [key,question] of [['good','How satisfying was today overall?'],['productive','Was this a productive day? Grade on a curve for weekends']]){
      const label=document.createElement('label');label.className='rating-label';label.textContent=question;
      const select=document.createElement('select');select.id=`rating-${key}`;
      const blank=document.createElement('option');blank.value='';blank.textContent='Not rated';select.append(blank);
      const options=key==='good'
        ? [['1','Awful — overwhelmingly negative'],['2','Very difficult — little felt good'],['3','Difficult — more bad than good'],['4','Below average — noticeably unsatisfying'],['5','Mixed — good and bad felt balanced'],['6','Decent — somewhat satisfying'],['7','Good — clearly positive'],['8','Very good — happy and fulfilling'],['9','Excellent — deeply satisfying'],['10','Exceptional — about as good as a day gets']]
        : [['1','No meaningful progress'],['2','Minimal progress'],['3','A little progress'],['4','Some progress'],['5','Moderate progress'],['6','Solid progress'],['7','Productive'],['8','Very productive'],['9','Highly productive'],['10','Exceptional progress']];
      for(const [score,description] of options){const option=document.createElement('option');option.value=score;option.textContent=`${score} — ${description}`;select.append(option);}
      select.value=ratings[key] || '';select.addEventListener('change',changed);label.append(select);el('plan-review').append(label);
    }
  }
  el('yesterday').replaceChildren();
  el('first-time').replaceChildren();
  if(period==='morning' && yesterdayReflection){
    const reflection=document.createElement('section');reflection.className='note';
    const title=document.createElement('h3');title.textContent='From yesterday: what I would do differently';
    const answer=document.createElement('p');answer.textContent=yesterdayReflection;answer.style.whiteSpace='pre-wrap';reflection.append(title,answer);el('yesterday').append(reflection);
  }
  if(guided) parts.forEach((part,i)=>{
    const group=document.createElement('div'); group.className='prompt';
    const label=document.createElement('label'); label.htmlFor=`answer-${i}`; label.textContent=part.title;
    const isProductivityTime=period==='morning' && part.title===firstProductivityTitle;
    const hint=document.createElement('p');
    hint.id=`answer-hint-${i}`;
    hint.textContent=isProductivityTime
      ? 'Minutes from waking up to starting your first productive activity. Leave blank if you haven’t started yet.'
      : hints[period][i];
    if(period==='morning' && (i===1 || i===2))return;
    const answer=document.createElement(isProductivityTime?'input':'textarea');
    answer.id=`answer-${i}`;
    if(isProductivityTime){
      answer.type='number';
      answer.name='first-productivity-minutes';
      answer.inputMode='numeric';
      answer.min='0';
      answer.max='1440';
      answer.step='1';
    }else{
      answer.rows=1;
    }
    answer.value=part.answer;
    answer.setAttribute('aria-describedby',hint.id); answer.addEventListener('input',changed);
    group.append(label,hint,answer);
    if(isProductivityTime)el('first-time').append(group);
    else el('guided').append(group);
  });
  if(guided && period==='evening')showPrivateHabits(text);
  el('guided').hidden=!guided; el('freeform').hidden=guided; el('entry').value=text;
  el('mode').disabled=busy || !entry || (!guided && !parts.length);
  el('mode-hint').hidden=guided;
  el('mode-hint').textContent=parts.length?'Markdown · Save edits to update the lists.':'This custom note stays in Markdown to preserve its structure.';
  window.PersonalUI?.editor();
}
function changed(){dirty=true;if(storeDraft())status('Draft saved on this device');}
el('date').value = JournalPlans.journalDay(initialNow);
function status(message, error=false) {
  el('status').textContent=message;
  el('status').className=error?'error':'';
  el('save').hidden=el('revert').hidden=!dirty;
  if(error)window.PersonalUI?.pane('notes');
}
function controls(value) {
  busy=value;
  for(const id of ['date','previous-day','next-day','morning','evening','reload'])el(id).disabled=value;
  el('entry').disabled=value||!entry;
  el('save').disabled=value||!entry||Boolean(el('journal-conflict'));
  for(const area of document.querySelectorAll('#daily-habits input, #daily-habits select, #daily-habits button, #guided textarea, #guided input, #guided button, #task-board button, #extra-habits textarea'))area.disabled=value||!entry;
  el('mode').disabled=value||!entry||(!guided&&!parsePrompts(el('entry').value));
  window.PersonalUI?.board();
}
function render() {
  habitChoice(el('morning-walk'),entry.morning_walk,saveMorningWalk);
  el('walk-status').textContent='';
  for(const name of ['morning','evening']) el(name).setAttribute('aria-pressed', String(period===name));

  el('save').textContent='Save entry';
  showEditor(entry.sections[period]); el('file').textContent=entry.path;
}
async function request(url, options) { const response=await fetch(url,options); const data=await response.json(); if(!response.ok) {const error=new Error(data.error || 'Could not complete the request.');error.status=response.status;throw error;} return data; }
async function load() {
  controls(true);
  try { entry=await request(`/api/entry?date=${encodeURIComponent(el('date').value)}`); carryData=await request(`/api/carryover?date=${encodeURIComponent(entry.date)}`); yesterdayReflection='';
    if(period==='morning'){
      const previous=new Date(entry.date+'T12:00:00Z');previous.setUTCDate(previous.getUTCDate()-1);
      const prior=await request('/api/entry?date='+previous.toISOString().slice(0,10));
      const {body}=JournalPlans.split(prior.sections.evening);
      const match=body.match(/^### What would I do differently if I replayed today\?[^\S\r\n]*\r?\n([\s\S]*?)(?=^### |$(?![\s\S]))/m);
      yesterdayReflection=match?match[1].trim():'';
    }
    dirty=false; draftBase=entry.sections[period]; el('journal-conflict')?.remove(); activeDraftKey=null; recoveredDraftKey=null; draftStored=false; render(); status('');recoverDraft();loadOuraDay(); }
  catch(error) { entry=null; status(error.message,true); }
  finally { controls(false); }
}
function mayLeave() { return !dirty || storeDraft() || confirm('Draft recovery failed. Leave without saving your changes?'); }
// The metrics script replaces this reload once the dashboard can refresh its data.
el('screen-time-refresh').onclick = () => window.location.reload();
el('date').addEventListener('change',()=>{if(mayLeave()) load(); else if(entry) el('date').value=entry.date;});
for(const [id,offset] of [['previous-day',-1],['next-day',1]]){
  el(id).addEventListener('click',()=>{
    if(busy || !el('date').value || !mayLeave())return;
    // UTC calendar arithmetic avoids daylight-saving shifts between dates.
    const date=new Date(el('date').value+'T12:00:00Z');
    date.setUTCDate(date.getUTCDate()+offset);
    const next=date.toISOString().slice(0,10);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(next) || next<'0001-01-01')return;
    el('date').value=next;load();
  });
}

for(const name of ['morning','evening']) el(name).addEventListener('click',()=>{if(name===period || busy || !mayLeave())return; period=name; window.PersonalUI?.pane(period==='morning'?'tasks':'notes');load();});
el('entry').addEventListener('input',()=>{changed(); el('mode').disabled=!parsePrompts(el('entry').value);});
el('mode').addEventListener('click',()=>showEditor(content(), !guided));
el('reload').addEventListener('click',async()=>{
  if(busy || !entry)return;
  if(dirty){try{showConflict(await request(`/api/entry?date=${encodeURIComponent(entry.date)}`));}catch(error){status(error.message,true);}return;}
  load();
});
el('save').addEventListener('click',async()=>{
  if(busy || !entry)return;
  const firstProductivity=document.querySelector('#first-time input[name="first-productivity-minutes"]');
  if(firstProductivity && !firstProductivity.reportValidity())return;
  controls(true); status('Saving…');
  try { const saved=await request('/api/entry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({date:entry.date,period,content:content(),revision:entry.revision})}); try{clearDrafts();}catch{} entry=saved; draftBase=saved.sections[period];el('journal-conflict')?.remove(); dirty=false;draftStored=false;render();status(saved.warning || 'Saved to your vault.',Boolean(saved.warning));loadHistory(); }
  catch(error) {
    if(error.status===409){try{showConflict(await request(`/api/entry?date=${encodeURIComponent(entry.date)}`));}catch(refreshError){status(refreshError.message,true);}}
    else status(error.message,true);
  }
  finally { controls(false); }
});
window.addEventListener('beforeunload',event=>{if(dirty && !storeDraft()){event.preventDefault();event.returnValue='';}});
document.addEventListener('visibilitychange',()=>{if(document.hidden && dirty)storeDraft();});

async function loadHistory(){
  try{
    const data=await request('/api/entries'); el('history').replaceChildren();
    renderTrends(data.entries);loadTaskHistory();
    const dates=new Map(data.entries.map(item=>[item.date,{...item}]));
    try{
      const prefix=`journal-draft:${vaultId}:`;
      for(const key of Object.keys(localStorage).filter(key=>key.startsWith(prefix))){
        const match=key.slice(prefix.length).match(/^(\d{4}-\d{2}-\d{2}):(morning|evening):/);
        if(!match)continue;
        const draft=JSON.parse(localStorage.getItem(key));if(typeof draft.content!=='string')continue;
        const item=dates.get(match[1]) || {date:match[1],morning:'missing',evening:'missing'};
        item[match[2]]='draft';dates.set(item.date,item);
      }
    }catch{}
    if(!dates.size){el('history').textContent='Your saved entries and browser drafts will appear here.';return;}
    for(const item of [...dates.values()].sort((a,b)=>b.date.localeCompare(a.date))){
      const row=document.createElement('button');row.className='history-row';
      row.textContent=`${item.date} · Morning: ${item.morning} · Evening: ${item.evening}`;
      row.addEventListener('click',()=>window.PersonalUI.openDay(item.date,'notes'));el('history').append(row);
    }
    window.PersonalUI?.filter('history');
  }catch(error){el('history').textContent=error.message;}
}
function renderTrends(entries){
  const key=date=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  const days=new Map(entries.map(row=>[row.date,row]));
  const written=day=>{const row=days.get(key(day));return row && (row.morning==='written' || row.evening==='written');};
  const today=new Date(JournalPlans.journalDay()+'T12:00:00');
  let cursor=new Date(today),streak=0;if(!written(cursor))cursor.setDate(cursor.getDate()-1);
  while(written(cursor)){streak++;cursor.setDate(cursor.getDate()-1);}
  el('streak').textContent=`${streak} day${streak===1?'':'s'} journaling streak`;
  el('trends').replaceChildren();
  for(let offset=29;offset>=0;offset--){
    const day=new Date(today);day.setDate(day.getDate()-offset);const date=key(day),row=days.get(date);
    const line=document.createElement('div');line.className='trend-row';const label=document.createElement('span');label.textContent=date;line.append(label);
    for(const [metric,title] of [['good','Day satisfaction'],['productive','Productive']]){
      const cell=document.createElement('div');cell.className=metric;const value=row?.[metric];
      const text=document.createElement('span');text.textContent=`${title}: ${value ?? '—'}`;cell.append(text);
      if(value!=null){const max=10;const bar=document.createElement('progress');bar.max=max;bar.value=value;bar.setAttribute('aria-label',`${date} ${title}: ${value} out of ${max}`);cell.append(bar);}line.append(cell);
    }
    const firstProductivity=document.createElement('span');
    firstProductivity.className='trend-first-productivity';
    const minutes=row?.first_productivity_minutes;
    firstProductivity.textContent=minutes==null?'First productivity: —':`First productivity: ${minutes} min`;
    line.append(firstProductivity);
    el('trends').append(line);
  }
}

function renderOuraScores(records,day){
  el('oura-day').textContent=new Date(day+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric'});el('oura-day').title=day;
  el('oura-stats').replaceChildren();
  for(const [kind,label] of [['daily_sleep','Sleep'],['daily_readiness','Readiness'],['daily_activity','Activity']]){
    const score=records.find(record=>record.kind===kind)?.data?.score,known=typeof score==='number' && Number.isFinite(score) && score>=0 && score<=100;
    const card=document.createElement('div');card.className='dial';card.setAttribute('role','group');card.setAttribute('aria-label',`${label}: ${known?score+' out of 100':'no score'} for ${day}`);card.title=card.getAttribute('aria-label');
    const title=document.createElement('span');title.textContent=label;
    const value=document.createElement('strong');value.textContent=known?String(score):'—';card.append(title,value);
    if(value.style){
      value.className='ring';
      value.style.setProperty('--score', (known?score:0)+'%');
    }
    el('oura-stats').append(card);
  }
}
function ouraMessage(message='',error=false){el('oura-status').textContent=message;el('oura-status').hidden=!message;el('oura-status').className=error?'error':'';}
async function loadOuraDay(){
  const day=el('date').value;
  try{
    const data=await request(`/api/oura/day?date=${encodeURIComponent(day)}`);
    if(day!==el('date').value)return;
    renderOuraScores(data.records,day);
  }catch(error){if(day===el('date').value)el('oura-stats').textContent=error.message;}
}
async function ouraStatus(){
  const state=await request('/api/oura/status');
  el('oura-redirect').textContent=state.redirect_uri;
  el('oura-connect').textContent=state.connected?'Reconnect Oura':'Connect Oura';
  el('oura-sync').disabled=!state.connected || state.syncing || state.history_running;
  el('oura-sync').textContent=state.syncing?'Syncing…':'Sync';
  el('oura-sync').title=state.last_sync?`Last synced ${new Date(state.last_sync).toLocaleString()}. Sync Oura now.`:'Sync Oura now';
  el('oura-disconnect').hidden=!state.connected;
  el('oura-connection-status').textContent=state.connected?(state.last_sync?`Last synced ${new Date(state.last_sync).toLocaleString()}. Checks hourly while the app is running.`:'Connected. The first sync imports the past 90 days.'):'Connect Oura to import your scores. Previously imported data stays available.';
  ouraMessage(state.error || (state.history_running?'Importing history…':state.syncing?'Syncing…':!state.connected?'Not connected. Open Settings to connect.':''),Boolean(state.error));
  return state;
}
const post=(url,data={})=>request(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
async function saveMorningWalk(checked){
  if(busy || !entry)return;
  const box=el('morning-walk'),notice=el('walk-status');
  controls(true);notice.className='small';notice.textContent='Saving…';
  try{
    // Share only this flag across periods. Don't submit or re-render an unfinished draft.
    entry=await post('/api/morning-walk',{date:entry.date,checked,revision:entry.revision});
    if(dirty)storeDraft();
    notice.textContent='';
  }catch(error){
    habitChoice(box,entry.morning_walk,saveMorningWalk);
    notice.className='small error';
    notice.textContent=error.status===409?'Note changed. Reload the note and try again.':'Walk not saved. '+error.message;
  }finally{controls(false);}
}
el('oura-form').addEventListener('submit',async event=>{
  event.preventDefault();
  try{await post('/api/oura/setup',{client_id:el('oura-client-id').value,client_secret:el('oura-client-secret').value});el('oura-client-secret').value='';await ouraStatus();ouraMessage('Settings saved. Click Connect Oura to authorize.');}
  catch(error){ouraMessage(error.message,true);}
});
el('oura-connect').addEventListener('click',async()=>{
  if(!mayLeave())return;
  try{const state=await ouraStatus();if(!state.configured){el('oura-setup').open=true;el('oura-client-id').focus();return;}const result=await post('/api/oura/connect');window.location.assign(result.url);}
  catch(error){ouraMessage(error.message,true);}
});
el('oura-sync').addEventListener('click',async()=>{
  el('oura-sync').disabled=true;el('oura-sync').textContent='Syncing…';ouraMessage('Syncing…');
  let state=null;
  try{await post('/api/oura/sync');state=await ouraStatus();await loadOuraDay();ouraMessage('Synced.');}
  catch(error){ouraMessage(error.message,true);}
  finally{el('oura-sync').textContent='Sync';el('oura-sync').disabled=state?(!state.connected || state.syncing || state.history_running):false;}
});
el('oura-disconnect').addEventListener('click',async()=>{
  try{await post('/api/oura/disconnect');await ouraStatus();}catch(error){ouraMessage(error.message,true);}
});
document.addEventListener('click',event=>{const tools=el('oura-tools');if(tools.open && !tools.contains(event.target))tools.open=false;});
el('oura-tools').addEventListener('keydown',event=>{if(event.key==='Escape' && el('oura-tools').open){event.preventDefault();el('oura-tools').open=false;el('oura-tools').querySelector('summary').focus();}});
setInterval(()=>{if(!document.hidden && vaultId){ouraStatus().then(state=>{if(state.connected)loadOuraDay();}).catch(()=>{});}},60000);
window.addEventListener('focus',()=>{if(vaultId){loadHistory();ouraStatus().then(()=>loadOuraDay()).catch(()=>{});}});
request('/api/config').then(async config=>{
  vaultId=config.vault;
  el('vault').textContent=`Vault: ${config.vault}`;
  el('medication-label').textContent=config.medication_label||'Medication';
  await load();loadHistory();ouraStatus().catch(error=>ouraMessage(error.message,true));
}).catch(error=>status(error.message,true));



async function loadTaskHistory(){
  try{
    const data=await request('/api/tasks');const panel=el('task-history');panel.replaceChildren();
    if(!data.tasks.length){panel.textContent='Completed tasks will appear here after you save a check-in.';return;}
    for(const task of data.tasks){
      const row=document.createElement('p');const name=document.createElement('strong');name.textContent='✓ '+task.text;
      const dates=document.createElement('small');dates.textContent=`Created ${task.created} · Completed ${task.completed}`;
      row.append(name,document.createElement('br'),dates);panel.append(row);
    }
    window.PersonalUI?.filter('task-history');
  }catch(error){el('task-history').textContent=error.message;}
}

async function celebrateTask(row,button){
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const bounds=button.getBoundingClientRect(),burst=document.createElement('div');burst.className='completion-burst';burst.setAttribute('aria-hidden','true');document.body.append(burst);
  const animations=[];
  try{
    for(let i=0;i<18;i++){
      const bit=document.createElement('i');burst.append(bit);const angle=i*Math.PI*2/18,distance=45+Math.random()*55;
      bit.style.cssText=`left:${bounds.left+bounds.width/2}px;top:${bounds.top+bounds.height/2}px;background:${['#55b88a','#e5b95c','#87c9df','#a698d5'][i%4]};border-radius:${i%2?'50%':'2px'}`;
      animations.push(bit.animate([{opacity:0,transform:'scale(0)'},{offset:.15,opacity:1,transform:'scale(1.2)'},{opacity:0,transform:`translate(${Math.cos(angle)*distance}px,${Math.sin(angle)*distance+25}px) rotate(${i*55}deg) scale(.4)`}],{duration:700,easing:'cubic-bezier(.15,.7,.3,1)'}));
    }
    animations.push(button.animate([{transform:'scale(1)'},{transform:'scale(1.22)',offset:.35},{transform:'scale(1)'}],{duration:380,easing:'ease-out'}));
    await row.animate([{transform:'scale(1)',opacity:1},{offset:.28,transform:'scale(1.018)',backgroundColor:'#dcebdd',opacity:1},{offset:.55,transform:'scale(.99)',opacity:1},{transform:'scale(.92) translateY(-8px)',opacity:0}],{duration:650,easing:'ease-in-out'}).finished;
    await row.animate([{height:row.offsetHeight+'px',opacity:0,overflow:'hidden'},{height:'0px',opacity:0,overflow:'hidden'}],{duration:180,easing:'ease-out'}).finished;
  }catch{}finally{animations.forEach(animation=>animation.cancel());burst.remove();}
}
