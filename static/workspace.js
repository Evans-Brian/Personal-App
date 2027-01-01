/* Journal workspace, navigation, and the task dialogs shared by both periods. */
(() => {
  const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const {shift,group,name}=TaskBoard, today=()=>JournalPlans.journalDay();
  const stamp=(day,options={month:'short',day:'numeric'})=>new Date(day+'T12:00:00').toLocaleDateString('en-US',options);
  const when=day=>day===today()?'Today':day===shift(today(),-1)?'Yesterday':day===shift(today(),1)?'Tomorrow':stamp(day,{weekday:'short',month:'short',day:'numeric'});
  const time=t=>t?(+t.slice(0,2)%12||12)+t.slice(2,5)+(+t.slice(0,2)>11?' PM':' AM'):'';
  const msg=$('.toast'),dialog=el('dialog');
  const btn=(action,label,symbol,cls='ib')=>`<button type="button" class="${cls}" data-do="${action}" title="${esc(label)}" aria-label="${esc(label)}">${symbol?icon(symbol):''}${cls.startsWith('ib')?'':esc(label)}</button>`;
  const action=(id,label,symbol)=>btn(id,label,symbol,'action');
  const setting=key=>{try{return localStorage.getItem('personal-'+key);}catch{return null;}};
  const set=(key,value)=>{try{localStorage.setItem('personal-'+key,value);}catch{notify('Preferences are unavailable in this browser.');}};
  let timer,selected,model,objects=[],undo=null,filters=[],submitBusy=false;
  const folded=new Set(['done']);

  function notify(message,handler){
    clearTimeout(timer);
    undo=handler;
    msg.hidden=false;
    msg.textContent=message;
    if(handler)msg.insertAdjacentHTML('beforeend',btn('undo','Undo',null,'undo'));
    timer=setTimeout(()=>{msg.hidden=true;undo=null;},handler?10000:5500);
  }
  function popup(title,body,accept,submit){
    if(dialog.open)dialog.close();
    dialog.innerHTML=`<div class="bar"><h2 id="dialog-title">${esc(title)}</h2>${btn('close','Close','close')}</div>
      <form>${body}<p class="error" role="alert"></p>${accept?`<footer class="dialogfoot">${btn('close','Cancel',null,'std')}<button class="primary" type="submit">${esc(accept)}</button></footer>`:''}</form>`;
    const form=dialog.querySelector('form');
    form.onsubmit=async e=>{
      e.preventDefault();
      if(!submit||submitBusy)return;
      submitBusy=true;
      try{
        const values=Object.fromEntries(new FormData(form));
        const button=form.querySelector('[type=submit]');
        if(button)button.disabled=true;
        if(await submit(values)!==false)dialog.close();
      }catch(error){form.querySelector('[role=alert]').textContent=error.message;}
      finally{submitBusy=false;const button=form.querySelector('[type=submit]');if(button)button.disabled=false;}
    };
    dialog.showModal();dialog.scrollTop=0;
    dialog.querySelector('[autofocus]')?.focus();
  }
  function pane(value){
    el('panes').dataset.pane=value;
    for(const tab of all('.modes button')){
      tab.classList.toggle('here',tab.dataset.do===value);
      tab.setAttribute('aria-pressed',String(tab.dataset.do===value));
    }
  }
  function navigate(){
    document.body.classList.remove('open');
    $('.scrim').hidden=true;
    const link=$('.nav[aria-current=page]');
    $('#mobile span').textContent=link?.dataset.title||'Journal';
    if(['#past','#completed','#progress'].includes(location.hash))loadHistory();
    window.scrollTo(0,0);
  }
  async function openDay(day,tab='tasks'){
    if(busy||!mayLeave())return;
    if(dialog.open)dialog.close();
    location.hash='journal';
    el('date').value=day;pane(tab);await load();window.scrollTo(0,0);
  }
  function filter(id){
    const query=$('[data-filter="'+id+'"]')?.value.toLowerCase()||'';
    for(const row of el(id).children)row.hidden=!row.textContent.toLowerCase().includes(query);
  }

  function row(item,carry=false){
    const key=objects.push(item)-1;
    const text=name(item.text);
    const info=carry?`<span class="previous">${icon('calendar')}${esc(when(item.source))}</span>`:
      item.time?`<span class="time">${icon('clock')}${esc(time(item.time))}</span>`:'';
    const desc=item.note?`<span>${esc(item.note)}</span>`:'';
    const sub=item.followup?`<span>Follow-up to ${esc(name(item.parent||''))}</span>`:'';
    const active=!item.done&&!carry;
    return `<div class="taskrow" data-key="${key}" ${active?'data-index="'+item.index+'"':''}>
      ${active?btn('reorder','Change task order','grip','ib grip fade task-drag'):''}
      <button class="check ${carry?'':group(item.text)} ${item.done?'checked':''}" data-do="${item.done?'reopen':'complete'}" aria-label="${item.done?'Reopen':'Complete'} ${esc(text)}">${icon('check')}</button>
      <button class="tasktext" data-do="${active?'edit':'taskOptions'}">${esc(text)}${!item.done&&(info||desc||sub)?`<span class="meta">${info}${desc}${sub}</span>`:''}</button>
      <div class="tasktools">
        ${carry?btn('plan',when(model.date),'plus','label'):active?btn('schedule','Reschedule','calendar','ib fade')+btn('edit','Edit task','edit','ib fade'):''}
        ${btn('taskOptions','Options for '+text,'more')}
      </div></div>`;
  }
  function list(key,title){
    const items=model.buckets[key],carry=key==='carry',expanded=!folded.has(key);
    if(!items.length&&carry)return '';
    return `<section class="group" data-group="${key}"><div class="grouphead">
      <button class="fold" aria-expanded="${expanded}" data-do="fold">${icon('down')}<h2>${title}</h2><span class="count">${items.length}</span></button>
      ${carry?btn('upcoming','View postponed tasks','calendar'):expanded?'':btn('new','Add task','plus')}</div>
      <div ${expanded?'':'hidden'}>${items.map(t=>row(t,carry)).join('')}${carry?'':btn('new','Add task','plus','add')}</div></section>`;
  }
  function board(){
    const area=el('task-board');
    if(!entry){area.textContent=busy?'Loading tasks…':'Open a journal date to load tasks.';return;}
    if(busy)return;
    model=TaskBoard.board(entry,carryData);objects=[];
    const {priority,secondary,done}=model.buckets;
    const n=priority.length+secondary.length,total=n+done.length;
    $('#nav-journal .count').textContent=n||'';
    area.innerHTML=list('carry','Carry over')+list('priority','Priority tasks')+list('secondary','Secondary tasks')+
      `<button class="donebar" data-do="fold" aria-expanded="${!folded.has('done')}">${icon('done')}Completed ${done.length} of ${total}${total?'<span class="track"><span></span></span>':''}${icon(folded.has('done')?'right':'down')}</button>`+
      (folded.has('done')?'':done.map(t=>row(t)).join('')||'<p class="neutral">No completed tasks yet.</p>');
    if(total)area.querySelector('.track span').style.width=100*done.length/total+'%';
  }

  function taskDirty(){
    if(!dirty)return false;
    if(el('journal-conflict'))return true;
    const saved=entry.sections[period],edited=content();
    if(period==='evening')return JSON.stringify(JournalPlans.split(saved).tasks)!==JSON.stringify(JournalPlans.split(edited).tasks);
    return JSON.stringify(JournalPlans.morning(saved))!==JSON.stringify(JournalPlans.morning(edited))||
      JSON.stringify(JournalPlans.review(saved).choices)!==JSON.stringify(JournalPlans.review(edited).choices);
  }
  function adopt(saved){
    const before=entry.sections[period];
    const after=saved.sections[period];
    const draft=dirty?content():null;
    entry=saved;
    if(before===after){
      if(dirty)storeDraft();
      return;
    }
    if(!dirty){
      draftBase=after;
      showEditor(after,guided);
      return;
    }
    const merged=TaskBoard.rebase(period,before,after,draft);
    if(merged===null){
      showConflict(saved);
      el('save').disabled=true;
      return;
    }
    // Keep the input elements (and the caret and active dictation) intact.
    draftBase=after;
    el('entry').value=merged;
    if(guided && period==='morning'){
      const updated=parsePrompts(merged);
      carryChoices=JournalPlans.review(merged).choices;
      if(updated){parts[1]=updated[1];parts[2]=updated[2];}
      else showEditor(merged,false);
    }else if(guided)reviewTasks=JournalPlans.split(merged).tasks;
    storeDraft();
  }
  async function commit(date,build,message,prior=null){
    if(busy||!entry)throw Error('Wait for the journal to finish loading.');
    if(entry.date===date && taskDirty())throw Error('Save or revert your Markdown task edits first. Your draft is still here.');
    controls(true);
    try{
      const current=date===entry.date?entry:await request('/api/entry?date='+encodeURIComponent(date));
      const updates=build(TaskBoard.board(current,date===entry.date?carryData:{}));
      const saved=await post('/api/task-change',{date,revision:prior?.revision||current.revision,...updates});
      if(date===entry.date)adopt(saved);
      if(date<entry.date)carryData=await request('/api/carryover?date='+entry.date);
      if(dialog.open)dialog.close();
      notify(saved.warning||message,saved.undo?()=>commit(date,()=>({undo:saved.undo}),'Change undone',saved):null);
      window.dispatchEvent(new Event('tasksaved'));
      if(['#past','#completed','#progress'].includes(location.hash))loadHistory();
    }catch(error){
      if(error.status===409)throw Error('This day changed. Reload the note before changing tasks.');
      throw error;
    }finally{controls(false);}
  }
  const messages={new:'Task added',complete:'Task completed',reopen:'Task reopened',plan:'Task added to the day',remove:'Task dismissed',edit:'Task updated',move:'Task order updated',followup:'Follow-up added'};
  function apply(task,op,values={},date=entry.date){
    return commit(date,state=>TaskBoard.change(state,task,op,values),op==='schedule'?'Task postponed to '+stamp(values.due):messages[op]);
  }
  function taskForm(op,item,list,day){
    const edit=op==='edit',fresh=op==='new',previous=edit?item:{};
    const initial=list||(item?group(item.text):'priority');
    popup(edit?'Edit task':fresh?'Add task':'Add follow-up',
      (op==='followup'?`<p>${esc(name(item.text))}</p>`:'')+
      `<label class="field">Task<input class="dictate" type="text" name="name" required maxlength="1000" autofocus value="${esc(edit?name(item.text):'')}" placeholder="Task name"></label>
      <label class="field">Description<textarea class="dictate" name="note" maxlength="4000" rows="2" placeholder="Optional">${esc(previous.note)}</textarea></label>
      <div class="cols"><label class="field">List<select name="group"><option value="priority">Priority</option><option value="secondary" ${initial==='secondary'?'selected':''}>Secondary</option></select></label>
      <label class="field">Time<input type="time" name="time" value="${esc(previous.time)}"></label></div>
      ${fresh?`<label class="field">Date<input type="date" name="day" required value="${esc(day)}"></label>`:''}`,
      edit?'Save task':'Add task',values=>apply(item,op,values,values.day||entry.date));
  }
  function taskOptions(item){
    const carry=item.carry;
    popup(name(item.text),
      (carry?`<p>From ${esc(item.source)}${item.done?'':item.reviewed?' · Not checked off':' · Completion unknown'}</p>`:'')+
      (item.done?action('reopen','Reopen task','back'):action('complete','Complete task','done'))+
      (item.done?'':(carry?action('priority','Add to Priority Tasks','flag')+action('secondary','Add to Secondary Tasks','flag'):
        action('edit','Edit task','edit')+action('reorder','Reorder or change list','grip'))+
        action('schedule','Do later','calendar'))+
      (!carry?action('followup','Add follow-up','plus'):'')+
      (item.done?'':'<hr class="hr">'+btn('remove','Dismiss without completing','trash','action danger')));
  }
  function schedule(item){
    popup('Do later',`<p>${esc(name(item.text))}</p>
      ${action('tomorrow','Tomorrow','calendar')}${action('week','In a week','calendar')}
      <div class="cols"><label class="field">Days to skip<input type="number" id="days-skip" min="1" max="3650" step="1" value="1"></label>
      <label class="field">Return date<input type="date" name="due" id="return-date" required min="${shift(entry.date,1)}" value="${shift(entry.date,1)}"></label></div>`,
      'Postpone',value=>apply(item,'schedule',value));
    el('days-skip').oninput=event=>{
      if(event.target.validity.valid && event.target.value)el('return-date').value=shift(entry.date,Number(event.target.value));
    };
    el('return-date').onchange=event=>{el('days-skip').value=Math.round((Date.parse(event.target.value)-Date.parse(entry.date))/86400000);};
  }
  function reorder(item){
    const key=group(item.text),items=model.buckets[key],index=items.indexOf(item);
    popup('Reorder task',`<p>${esc(name(item.text))}</p>`+
      (index>0?action('up','Move up','arrowup'):'')+(index<items.length-1?action('down','Move down','arrowdown'):'')+
      action('swap','Move to '+(key==='priority'?'Secondary':'Priority')+' Tasks','flag'));
  }

  function settings(){
    popup('Settings',`<label class="field">Appearance<select id="appearance"><option value="auto">Automatic · Dark from 9 PM to 7 AM</option><option value="day">Light</option><option value="night">Dark</option></select></label>
      <label class="habit">Oura summary<input id="pref-scores" type="checkbox"></label>
      <label class="habit">Writing hints<input id="pref-hints" type="checkbox"></label>
      ${action('oura','Oura connection','settings')}
      <details class="storage"><summary>Journal storage</summary><p>Unsaved drafts stay in this browser. Save entries to write them to your vault.</p><p>${esc(el('vault').textContent)}</p><p>${esc(el('file').textContent)}</p></details>`);
    el('appearance').value=setting('appearance')||'auto';
    el('appearance').onchange=e=>{set('appearance',e.target.value);window.dispatchEvent(new Event('appearancechange'));};
    for(const key of ['hints','scores']){
      const input=el('pref-'+key);
      input.checked=setting(key)!=='off';
      input.onchange=()=>{set(key,input.checked?'on':'off');preferences();};
    }
  }
  function preferences(){
    $('.oura-panel').hidden=setting('scores')==='off';
    const hints=period==='morning'?['How’s your energy?','','','A challenge or a plan…']:['A moment to remember…','What felt hard?','Something you did well…','One thing for tomorrow…'];
    for(const field of all('#guided textarea')){
      const hint=el('answer-hint-'+field.id.split('-')[1]);
      field.placeholder=setting('hints')==='off'?'Write…':hints[field.id.split('-')[1]]||'Write…';
      field.title=setting('hints')==='off'?'':hint?.textContent||'';
    }
  }
  function rating(select,title){
    const section=select.parentElement,outer=document.createElement('div');
    outer.className='rate';
    outer.innerHTML=`<div class="bar"><span>${title}</span><small></small></div><div class="scale" role="group" aria-label="${title}"></div>`;
    const scale=outer.querySelector('.scale'),hint=outer.querySelector('small');
    const refresh=()=>{
      hint.textContent=select.value?select.selectedOptions[0].textContent.split(' — ')[1]:'';
      for(const button of scale.children)button.setAttribute('aria-pressed',String(button.textContent===select.value));
    };
    for(const option of [...select.options].slice(1)){
      const button=document.createElement('button');
      button.type='button';button.title=option.textContent;button.textContent=option.value;
      button.setAttribute('aria-label',option.textContent);
      button.onclick=()=>{
        select.value=select.value===option.value?'':option.value;
        refresh();changed();
      };
      button.onmouseenter=button.onfocus=()=>{hint.textContent=option.textContent.split(' — ')[1];};
      button.onmouseleave=button.onblur=refresh;
      scale.append(button);
    }
    section.hidden=true;section.after(outer);outer.title=section.firstChild.textContent;refresh();
  }
  function editor(){
    el('heading').textContent=when(entry.date);
    el('date-label').textContent=stamp(entry.date,{weekday:'long',month:'long',day:'numeric',...(entry.date.slice(0,4)!==today().slice(0,4)?{year:'numeric'}:{})});
    el('landscape').innerHTML=landscape(period==='evening');
    const label=guided?'Write in Markdown':'Use guided prompts';
    el('mode').title=label;el('mode').setAttribute('aria-label',label);
    el('mode').innerHTML=icon(guided?'code':'journal');
    el('caffeine-picker').open=false;
    if(guided && period==='morning'){
      const line=$('#first-time .prompt'),field=$('#first-time input');
      line.className='habit';
      const label=line.querySelector('label');label.className='row';label.innerHTML=icon('clock')+'Time to first productivity';
      const help=line.querySelector('p');help.className='sr-only';line.title=help.textContent;
      field.placeholder='—';field.setAttribute('aria-label','Minutes to first productivity');
      const unit=document.createElement('span');unit.className='row';unit.innerHTML='<small>min</small>';unit.prepend(field);line.append(unit);
    }
    if(guided && period==='evening'){
      const jo=$('#extra-habits .prompt');
      jo.className='private-habit';
      for(const label of jo.querySelectorAll('.plan-check')){
        label.className='habit';
        const text=document.createElement('span');text.className='row';
        text.innerHTML=icon('check')+esc(label.textContent);
        label.replaceChildren(text,label.querySelector('input'));
      }
      rating(el('rating-good'),'Day satisfaction');rating(el('rating-productive'),'Productivity');
      const summary=()=>{
        const input=el('last-caffeine-intake');
        const value=input.dataset.intake;
        el('coffee-time').textContent=value==='none'?'None':value?time(value):'Set time';
      };
      const box=el('caffeine-field');
      box.onclick=e=>{if(e.target.closest('button')){summary();el('caffeine-picker').open=false;}};
      box.oninput=summary;summary();
      const drink=el('drank-alcohol'),no=el('no-drink');
      const updateDrink=()=>{
        no.hidden=drink.checked;
        no.textContent=drink.dataset.edited==='true'||JournalPlans.habits(el('entry').value).value.drank_alcohol===false?'No':'Log no';
      };
      drink.addEventListener('change',updateDrink);updateDrink();
      no.onclick=()=>{drink.checked=false;drink.dispatchEvent(new Event('change'));};
    }
    if(!guided)pane('notes');
    preferences();board();
  }
  function search(){
    popup('Search',`<input class="searchbox" autofocus type="search" aria-label="Search pages and tasks" placeholder="Search pages, tasks or journal dates…"><div id="results" class="dialogbody"></div>`);
    const links=all('.app-nav a').map(link=>({label:link.dataset.title,icon:link.dataset.symbol,link:link.hash}));
    const tasks=model?Object.values(model.buckets).flat().map(t=>({label:name(t.text),icon:t.done?'done':'flag',item:t})):[];
    const input=dialog.querySelector('input'),results=el('results');
    const render=()=>{
      const query=input.value.toLowerCase();
      filters=[...links,...tasks,...all('#history button').map(b=>({label:b.textContent,icon:'history',day:b.textContent.slice(0,10)})),
        ...all('#task-history p').map(b=>({label:b.innerText||b.textContent,icon:'done',day:b.querySelector('small')?.textContent.slice(-10)}))]
        .filter(row=>row.label.toLowerCase().includes(query)).slice(0,60);
      results.innerHTML=filters.map((result,i)=>`<button type="button" class="action" data-do="result" data-result="${i}">${icon(result.icon)}${esc(result.label)}</button>`).join('')||'<p>No matches</p>';
    };
    input.oninput=render;render();
    request('/api/upcoming?date='+today()).then(data=>{
      tasks.push(...data.tasks.map(t=>({label:name(t.text)+' · '+t.due,day:t.source,icon:'calendar'})));
      if(input.isConnected)render();
    }).catch(()=>{});
  }
  const handlers={
    close:()=>dialog.close(),settings,search,
    menu:()=>{
      if(matchMedia('(max-width:920px)').matches){
        $('.scrim').hidden=!document.body.classList.toggle('open');
      }else set('folded',String(document.body.classList.toggle('folded')));
    },
    tasks:()=>pane('tasks'),notes:()=>pane('notes'),
    options:()=>popup('Journal options',action('today','Go to today','calendar')+
      action('markdown',guided?'Write in Markdown':'Use guided prompts','code')+action('reload','Reload note','sync')+action('settings','Settings','settings')),
    today:()=>openDay(today()),
    reload:()=>{dialog.close();pane('notes');el('reload').click();},
    markdown:()=>{dialog.close();pane('notes');el('mode').click();},
    oura:()=>{
      dialog.close();location.hash='journal';pane('notes');$('.oura-panel').hidden=false;
      el('oura-tools').open=true;el('oura-tools').querySelector('summary').focus();
    },
    result:button=>{
      const result=filters[button.dataset.result];dialog.close();
      if(result.link)location.hash=result.link;
      else if(result.item){selected=result.item;taskOptions(selected);}
      else if(result.day)openDay(result.day,result.icon==='history'?'notes':'tasks');
    },
    fold:button=>{
      const key=button.closest('.group')?.dataset.group||'done';
      if(folded.has(key))folded.delete(key);else folded.add(key);
      board();
    },
    new:button=>{
      const upcoming=location.hash==='#upcoming';
      const day=upcoming?shift(today(),1):(!location.hash||location.hash==='#journal')?entry.date:today();
      taskForm('new',null,button.closest('.group')?.dataset.group,day);
    },
    taskOptions:()=>taskOptions(selected),edit:()=>taskForm('edit',selected),followup:()=>taskForm('followup',selected),
    complete:()=>apply(selected,'complete'),reopen:()=>apply(selected,'reopen'),remove:()=>apply(selected,'remove'),
    plan:()=>apply(selected,'plan'),priority:()=>apply(selected,'plan',{group:'priority'}),secondary:()=>apply(selected,'plan',{group:'secondary'}),
    schedule:()=>schedule(selected),tomorrow:()=>apply(selected,'schedule',{due:shift(entry.date,1)}),week:()=>apply(selected,'schedule',{due:shift(entry.date,7)}),
    reorder:()=>reorder(selected),
    swap:()=>apply(selected,'move',{group:group(selected.text)==='priority'?'secondary':'priority'}),
    upcoming:()=>{location.hash='upcoming';},
    undo:()=>{msg.hidden=true;return undo?.();}
  };
  for(const [key,n] of [['up',-1],['down',1]])handlers[key]=()=>{
    const items=model.buckets[group(selected.text)],to=items[items.indexOf(selected)+n];
    return apply(selected,'move',{index:to.index,after:n>0});
  };
  function reportError(error){
    if(dialog.open)dialog.querySelector('[role=alert]').textContent=error.message;
    else notify(error.message);
  }
  document.addEventListener('click',async event=>{
    const button=event.target.closest('[data-do]');
    if(!button || !Object.hasOwn(handlers,button.dataset.do))return;
    if((!entry||busy)&&!['menu','close','settings'].includes(button.dataset.do))return;
    const row=button.closest('.taskrow');
    if(row)selected=objects[row.dataset.key];
    try{
      if(button.dataset.do==='complete' && row && !taskDirty())celebrateTask(row,button);
      await handlers[button.dataset.do](button);
    }catch(error){reportError(error);}
  });
  dialog.addEventListener('click',event=>{
    if(event.target!==dialog)return;
    const rect=dialog.getBoundingClientRect();
    if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close();
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&document.body.classList.contains('open')&&!dialog.open)handlers.menu();
    if(!entry||busy||document.querySelector('dialog[open]')||event.target.closest('input,textarea,select,[contenteditable=true]'))return;
    if((event.ctrlKey||event.metaKey) && event.key.toLowerCase()==='k'){event.preventDefault();search();}
    if(!event.ctrlKey&&!event.metaKey&&!event.altKey&&event.key.toLowerCase()==='q'){event.preventDefault();handlers.new($('.quick'));}
  });
  el('no-walk').onclick=()=>{el('morning-walk').checked=false;saveMorningWalk();};
  el('revert').onclick=()=>{
    if(busy||!dirty||!confirm('Discard this unsaved reflection and restore the saved entry?'))return;
    if(el('journal-conflict')){notify('Choose a version in the draft comparison first.');return;}
    clearDrafts();dirty=false;draftBase=entry.sections[period];render();status('Saved entry restored.');
  };
  for(const input of all('[data-filter]'))input.oninput=()=>filter(input.dataset.filter);
  for(const node of all('[data-icon]'))node.insertAdjacentHTML('afterbegin',icon(node.dataset.icon));
  const symbols={journal:'journal',sleep:'moon','screen-time':'screen',weight:'weight',bjj:'bjj',restaurants:'restaurants',people:'people',games:'games',upcoming:'calendar',past:'history',completed:'done',progress:'progress',weekly:'calendar',insights:'progress'};
  const colors=['red','violet','blue','green','amber','red','green','violet','blue'];
  all('.app-nav a').forEach((link,index)=>{
    link.dataset.title=link.textContent;
    link.dataset.symbol=symbols[link.hash.slice(1)];
    link.style.setProperty('--nav-color','var(--'+(colors[index]||'mid')+')');
    link.insertAdjacentHTML('afterbegin',icon(link.dataset.symbol));
    link.onclick=()=>{document.body.classList.remove('open');$('.scrim').hidden=true;};
  });
  el('nav-journal').insertAdjacentHTML('beforeend','<span class="count"></span>');
  document.body.classList.toggle('folded',setting('folded')==='true');
  el('date').onclick=function(){if(this.showPicker)try{this.showPicker();}catch{}};
  window.addEventListener('hashchange',navigate);
  for(const select of all('.metrics-page .sleep-controls select[name=range]')){
    select.addEventListener('change',()=>{if(select.value!=='custom')select.form.requestSubmit();});
  }
  enableTaskDrag(el('task-board'),(from,to,after)=>{
    const item=objects[from.dataset.key],target=objects[to.dataset.key];
    apply(item,'move',{index:target.index,after,group:group(target.text)}).catch(reportError);
  });
  window.PersonalUI={board,editor,openDay,notify,esc,stamp,when,pane,filter,today,
    bringBack:item=>apply({...item,carry:true},'plan',{},today())};
  pane(period==='morning'?'tasks':'notes');navigate();
  if(entry)editor();
})();
