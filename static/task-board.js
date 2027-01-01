/* One task list for Morning and Evening. Produce small patches, never a journal submission. */
(function(root, plans){
  const secondary='[If time] ';
  const name=text=>text.replace(/^\[If time\] /,'');
  const group=text=>text.startsWith(secondary)?'secondary':'priority';
  const title=(text,list)=> (list==='secondary'?secondary:'')+text.trim();
  const shift=(day,count)=>{
    const date=new Date(day+'T12:00:00Z');
    date.setUTCDate(date.getUTCDate()+count);
    return date.toISOString().slice(0,10);
  };
  function board(entry,carry){
    const {date,sections}=entry;
    const choices=plans.review(sections.morning).choices;
    const tasks=plans.reconcile(plans.morning(sections.morning),plans.split(sections.evening).tasks);
    const buckets={priority:[],secondary:[],done:[],carry:[]};
    tasks.forEach((task,index)=>{
      const key=date+':'+task.text,action=choices[key]||choices[date+':'+(task.original||task.text)];
      if(task.deleted || action==='Deleted')return;
      if(!task.done && (task.cooldown>date || action?.startsWith('Skipped until ') && action.slice(14)>date))return;
      buckets[task.done?'done':group(task.text)].push({...task,index,key});
    });
    const sources=carry.entries??(carry.items||[]).map(text=>({text,key:carry.source+':'+text,source:carry.source}));
    for(const item of sources){
      const action=choices[item.key];
      if(!action)buckets.carry.push({...item,carry:true});
    }
    for(const [key,action] of Object.entries(choices)){
      if(action==='Completed')buckets.done.push({text:key.slice(11),source:key.slice(0,10),carry:true,done:true,key});
    }
    return {date,tasks,choices,buckets};
  }
  function change(model,item,action,value={}){
    const tasks=model.tasks.map(task=>({...task}));
    const patch={},date=model.date;
    const decide=(key,value)=>{(patch.decisions??={})[key]=value;};
    const checklist=()=>({...patch,checklist:plans.serialize(tasks)});
    const add=(text,fields={})=>{
      if(!name(text).trim()||/[\r\n]|<!--/.test(text))throw Error('Enter a single-line task name without Markdown comments.');
      const found=tasks.find(t=>!t.deleted && name(t.text).toLowerCase()===name(text).toLowerCase());
      if(found){
        if(action!=='plan')throw Error('A task with this name is already on the list.');
        if(found.cooldown){delete found.cooldown;delete found.submitted;}
        if(model.choices[date+':'+found.text])decide(date+':'+found.text,null);
        return found;
      }
      if(!fields.followup)patch.append=text;
      const task={text,done:false,...fields};
      tasks.push(task);
      return task;
    };
    const details=()=>({
      ...(value.time?{time:value.time}:{}),
      ...(value.note?.trim()?{note:value.note.trim()}:{}),
    });
    if(action==='new'||action==='followup'){
      const fields=details();
      if(action==='followup')Object.assign(fields,{followup:crypto.randomUUID(),parent:item.original||item.text});
      add(title(value.name,value.group),fields);
      // A plain addition needs no evening check-in until a task is acted on.
      return Object.keys(fields).length?checklist():patch;
    }
    if(action==='schedule' && (!/^\d{4}-\d{2}-\d{2}$/.test(value.due)||value.due<=date))throw Error('Choose a later day.');
    if(item.carry && item.source!==date){
      if(action==='plan'){
        const extra={};
        if(item.note)extra.note=item.note;
        if(item.time)extra.time=item.time;
        const task=add(title(name(item.text),value.group||group(item.text)),extra);
        decide(item.key,group(task.text)==='priority'?'Added to Priority Tasks':'Added to Secondary Tasks');
        return patch.append&&!Object.keys(extra).length?patch:checklist();
      }
      const decision={complete:'Completed',reopen:null,remove:'Deleted',schedule:'Skipped until '+value.due};
      if(!Object.hasOwn(decision,action))throw Error('Choose a carry-over action.');
      decide(item.key,decision[action]);
      return patch;
    }
    const task=item.carry?tasks.find(t=>t.text===item.text):tasks[item.index];
    if(!task || task.text!==item.text)throw Error('The task changed. Refresh and try again.');
    const key=date+':'+task.text;
    if(model.choices[key])decide(key,null);
    if(action==='plan'){
      delete task.cooldown;
      delete task.submitted;
    }else if(action==='complete'||action==='reopen'){
      task.done=action==='complete';
      delete task.cooldown;
      delete task.submitted;
    }else if(action==='remove')task.deleted=true;
    else if(action==='schedule')task.cooldown=value.due;
    else if(action==='edit'||action==='move'){
      const next=title(value.name??name(task.text),value.group||group(task.text));
      if(!name(next).trim()||/[\r\n]|<!--/.test(next))throw Error('Enter a single-line task name without Markdown comments.');
      if(next!==task.text){
        if(tasks.some(t=>!t.deleted && t!==task && t.text===next))throw Error('That task already exists.');
        task.original ||= task.text;
        task.text=next;
      }
      if(action==='edit'){
        delete task.note;delete task.time;
        Object.assign(task,details());
      }else{
        const destination=tasks[value.index];
        tasks.splice(tasks.indexOf(task),1);
        const index=destination?tasks.indexOf(destination)+Number(Boolean(value.after)):tasks.length;
        tasks.splice(index,0,task);
      }
    }else throw Error('Unknown task action.');
    return checklist();
  }

  // Rebase only when the disk changed in task regions and the draft didn't edit them.
  // A competing edit elsewhere must still go through normal conflict recovery.
  function regions(text,period){
    let value=text.replace(/\r\n/g,'\n');
    if(period==='evening'){
      const match=value.match(/^### Morning plans — evening check-in\n(?:[ \t]*\n|- \[[ xX]\] [^\n]+\n)*/);
      const block=match?.[0]||'';
      return {body:value.slice(block.length),values:[block]};
    }
    const {body,choices}=plans.review(value),values=[JSON.stringify(choices)];
    const rest=body.replace(/^### (?:Priority Tasks|Secondary Tasks|What would make today feel like a good day\?|What would be great to do today, if I have time\?)[ \t]*\n[\s\S]*?(?=^### |^<!-- |(?![\s\S]))/gm,block=>{
      values.push(block);
      return '\u0000';
    });
    return {body:rest,values};
  }
  function rebase(period,base,saved,draft){
    if(base===saved)return draft;
    if(typeof base!=='string')return null;
    const before=regions(base,period),after=regions(saved,period),edit=regions(draft,period);
    if(before.body.trim()!==after.body.trim()||before.values.length!==after.values.length)return null;
    const canonical=s=>s.trim().replace(/\n+/g,'\n');
    if(edit.values.length!==before.values.length||edit.values.some((v,i)=>canonical(v)!==canonical(before.values[i])))return null;
    if(period==='evening')return after.values[0]+edit.body;
    let i=1;
    return '<!-- carry-review: '+encodeURIComponent(after.values[0])+' -->\n'+edit.body.replace(/\u0000/g,()=>after.values[i++]);
  }
  const api={board,change,shift,name,group,rebase,regions};
  if(typeof module!=='undefined')module.exports=api;else root.TaskBoard=api;
})(globalThis,typeof module!=='undefined'?require('./plans.js'):JournalPlans);
