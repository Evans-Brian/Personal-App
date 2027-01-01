/* Pure Markdown helpers shared by the editor and regression checks. */
(function(root){
  function journalDay(now=new Date()){
    // Use the device's local calendar, including month/year and DST boundaries.
    const day=new Date(now.getFullYear(),now.getMonth(),now.getDate(),12);
    if(now.getHours()<2)day.setDate(day.getDate()-1);
    return `${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`;
  }
  const heading='### Morning plans — evening check-in';
  function items(answer, limit=Infinity){
    const lines=answer.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    if(lines.length>limit)return null;
    return lines.map(s=>s.replace(/^(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/,''));
  }
  const priorityTitle='Priority Tasks';
  const secondaryTitle='Secondary Tasks';
  const legacyPriorityTitle='What would make today feel like a good day?';
  const legacySecondaryTitle='What would be great to do today, if I have time?';
  const combinedEveningTitle='What made me happy, grateful, engaged, or connected?';
  const negativeEveningTitle='Negative feelings today';
  function eveningBlocks(text){
    const boundaries=[];let offset=0,fence=null;
    for(const line of text.match(/[^\n]*\n|[^\n]+$/g)||[]){
      const plain=line.replace(/\r?\n$/,'');
      if(fence){
        if(new RegExp('^ {0,3}'+fence.char+'{'+fence.length+',}[ \\t]*$').test(plain))fence=null;
      }else{
        const opening=plain.match(/^ {0,3}(`{3,}|~{3,})/),heading=plain.match(/^### (.+)$/);
        if(opening)fence={char:opening[1][0],length:opening[1].length};
        else if(heading || /^<!-- (?:evening-habits|evening-jo): .*? -->[ \t]*$/.test(plain))
          boundaries.push({start:offset,body:offset+line.length,title:heading?heading[1].trim():null});
      }
      offset+=line.length;
    }
    return boundaries.map((block,index)=>({...block,end:boundaries[index+1]?.start??text.length}));
  }
  function withNegativeFeelings(text,fallback=''){
    const blocks=eveningBlocks(text),titles=new Set(blocks.map(block=>block.title));
    if(titles.has(negativeEveningTitle)||![combinedEveningTitle,'What am I proud of today?','What would I do differently if I replayed today?'].every(title=>titles.has(title)))return text;
    const start=blocks.find(block=>block.title==='What am I proud of today?').start,nl=text.includes('\r\n')?'\r\n':'\n';
    const section='### '+negativeEveningTitle+nl+nl+(fallback.trim()?fallback.trim()+nl+nl:nl);
    return text.slice(0,start)+section+text.slice(start);
  }
  function combineEvening(text){
    const labels=new Map([
      ['What made me happy or grateful today?','Happy / grateful'],
      ['When did I feel most engaged or connected today?','Engaged / connected'],
      ['What moment would I like to remember?','Memory'],
      ['What did I learn today—about myself, someone else, or the world?','Something learned']
    ]);
    const boundaries=eveningBlocks(text);
    const selected=boundaries.filter(block=>block.title===combinedEveningTitle||labels.has(block.title));
    if(!selected.length || (selected.length===1&&selected[0].title===combinedEveningTitle))return text;
    const combined=[],answers=new Map([...labels.keys()].map(title=>[title,[]]));
    for(let i=0;i<boundaries.length;i++){
      const block=boundaries[i];block.end=boundaries[i+1]?.start??text.length;
      const answer=text.slice(block.body,block.end).trim();
      if(!answer)continue;
      if(block.title===combinedEveningTitle)combined.push(answer);
      else if(answers.has(block.title))answers.get(block.title).push(answer);
    }
    const nl=text.includes('\r\n')?'\r\n':'\n';
    for(const [title,label] of labels)if(answers.get(title).length)combined.push(label+':'+nl+answers.get(title).join(nl+nl));
    const merged='### '+combinedEveningTitle+nl+nl+combined.join(nl+nl)+nl+nl;
    const output=[text.slice(0,boundaries[0].start)];let inserted=false;
    for(const block of boundaries){
      if(block.title===combinedEveningTitle||labels.has(block.title)){
        if(!inserted){output.push(merged);inserted=true;}
      }else output.push(text.slice(block.start,block.end));
    }
    return output.join('');
  }
  function optional(text){
    const match=text.match(/^### (?:Secondary Tasks|What would be great to do today, if I have time\?)\s*\r?\n([\s\S]*?)(?=^### |$(?![\s\S]))/m);
    return match?items(match[1],Infinity):[];
  }
  function morning(text){
    const match=text.match(/^### (?:Priority Tasks|What would make today feel like a good day\?)\s*\r?\n([\s\S]*?)(?=^### |$(?![\s\S]))/m);
    return [...(match?items(match[1]) || []:[]),...(optional(text) || []).map(s=>'[If time] '+s)];
  }
  function review(text){
    const match=text.match(/^<!-- carry-review: (.*?) -->\r?\n/);
    if(!match)return {body:text,choices:{}};
    try{return {body:text.slice(match[0].length),choices:JSON.parse(decodeURIComponent(match[1]))};}catch{return {body:text,choices:{}};}
  }
  function upgrade(text){
    let value=review(text).body
      .replace('### '+legacyPriorityTitle, '### '+priorityTitle)
      .replace('### '+legacySecondaryTitle, '### '+secondaryTitle);
    if(!value.includes('### '+secondaryTitle) && value.includes('### '+priorityTitle) && value.includes('### What might get in the way, and what could help?'))
      return value.replace('### What might get in the way, and what could help?', '### '+secondaryTitle+'\n\n\n### What might get in the way, and what could help?');
    return value;
  }
  function jo(text){
    const match=text.match(/<!-- evening-jo: (.*?) -->/);
    let raw={};
    if(match){try{raw=JSON.parse(decodeURIComponent(match[1]))||{};}catch{}}
    // The original form wrote false even if a checkbox was never touched.
    const answer=v=>v===true?true:raw.v===2 && v===false?false:null;
    const value={jo:answer(raw.jo),worth_it:answer(raw.worth_it),why:raw.why||''};
    return {body:text.replace(/\n?<!-- evening-jo: .*? -->\s*$/,''),value,metadata:match?'\n'+match[0]+'\n':''};
  }
  function serializeJO(value){return '\n<!-- evening-jo: '+encodeURIComponent(JSON.stringify({...value,v:2}))+' -->\n';}
  function habits(text){
    const match=text.match(/<!-- evening-habits: (.*?) -->/);
    let value={};
    if(match){try{value={...value,...JSON.parse(decodeURIComponent(match[1]))};}catch{}}
    return {body:text.replace(/\n?<!-- evening-habits: .*? -->\s*$/,''),value};
  }
  function serializeHabits(value){return '\n<!-- evening-habits: '+encodeURIComponent(JSON.stringify(value))+' -->\n';}
  // Recover writing alongside a saved check-in. Require a common base and
  // unchanged text on disk, and treat each habit's related fields as one edit.
  function mergeHabitDraft(base,saved,draft){
    if(typeof base!=='string')return null;
    function read(text){
      const matches=[...text.matchAll(/^<!-- evening-habits: (.*?) -->\r?$/gm)];
      if(matches.length!==1)return null;
      try{
        const [marker,encoded]=matches[0],data=JSON.parse(decodeURIComponent(encoded));
        return data && typeof data==='object' && !Array.isArray(data)?{marker,data}:null;
      }catch{return null;}
    }
    const old=read(base),disk=read(saved),edit=read(draft);
    if(!old || !disk || !edit || base.replace(old.marker,()=>disk.marker)!==saved)return null;
    const groups=[['medication_taken'],['drank_alcohol','alcohol_amount'],['caffeine_last_intake','caffeine_after_4pm']];
    const same=(a,b,key)=>JSON.stringify(a.data[key])===JSON.stringify(b.data[key]);
    const known=new Set(groups.flat());
    for(const key of new Set([...Object.keys(old.data),...Object.keys(disk.data)])){
      if(!known.has(key) && !same(old,disk,key))return null;
    }
    for(const keys of groups){
      if(keys.every(key=>same(old,disk,key)) || keys.every(key=>same(edit,disk,key)))continue;
      if(keys.some(key=>!same(old,edit,key)))return null;
      for(const key of keys){
        if(Object.hasOwn(disk.data,key))edit.data[key]=disk.data[key];
        else delete edit.data[key];
      }
    }
    return draft.replace(edit.marker,()=>serializeHabits(edit.data).trim()+(edit.marker.endsWith('\r')?'\r':''));
  }
  function isWeekend(day){
    const weekday=new Date(day+'T12:00:00').getDay();
    return weekday===0||weekday===6;
  }
  function workHabits(value,day){
    const result={...value};
    if(isWeekend(day)){delete result.phone_game_before_morning_work;delete result.phone_game_before_afternoon_work;}
    return result;
  }
  function cleanWeekendWorkHabits(text,day){
    if(!isWeekend(day))return text;
    return text.replace(/<!-- evening-habits: (.*?) -->/g,(match,encoded)=>{
      try{
        const value=JSON.parse(decodeURIComponent(encoded));
        if(!value||typeof value!=='object'||Array.isArray(value))return match;
        if(!Object.hasOwn(value,'phone_game_before_morning_work')&&!Object.hasOwn(value,'phone_game_before_afternoon_work'))return match;
        const cleaned=workHabits(value,day);
        return Object.keys(cleaned).length?'<!-- evening-habits: '+encodeURIComponent(JSON.stringify(cleaned))+' -->':'';
      }catch{return match;}
    });
  }
  function caffeine(value){
    const intake=value.caffeine_last_intake;
    if(intake==='none')return {intake,after4pm:false,legacy:false};
    if(typeof intake==='string' && intake.length===5 && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(intake))return {intake,after4pm:intake>'16:00',legacy:false};
    const legacy=!Object.hasOwn(value,'caffeine_last_intake') && typeof value.caffeine_after_4pm==='boolean';
    return {intake:null,after4pm:legacy?value.caffeine_after_4pm:null,legacy};
  }
  function withCaffeine(value,intake){
    const result={...value,caffeine_last_intake:caffeine({caffeine_last_intake:intake}).intake};
    delete result.caffeine_after_4pm;
    return result;
  }
  function sleep(text){
    const match=text.match(/<!-- morning-sleep: (.*?) -->/);
    let value={woke_up:false,awake_20_minutes:false,awake_1_hour:false,awake_2_hours:false};
    if(match){try{value={...value,...JSON.parse(decodeURIComponent(match[1]))};}catch{}}
    return {body:text.replace(/\n?<!-- morning-sleep: .*? -->\s*$/,''),value,metadata:match?'\n'+match[0]+'\n':''};
  }
  function serializeSleep(value){return '\n<!-- morning-sleep: '+encodeURIComponent(JSON.stringify(value))+' -->\n';}
  function split(text){
    text=habits(jo(text).body).body;
    const ratings={};
    text=text.replace(/^### Daily ratings\r?\n\s*(?:Good day|Day satisfaction): (10|[1-9]|unrated)(?:\r?\nDay satisfaction scale: (10))?\r?\nProductive day: (10|[1-9]|unrated)(?:\r?\nProductivity scale: (10))?\s*(?=^### |$(?![\s\S]))/m,(_,good,goodScale,productive,productiveScale)=>{
      const legacy={1:'1',2:'3',3:'6',4:'8',5:'10'};
      ratings.good=good==='unrated'?'':(!goodScale && legacy[good] || good);
      ratings.productive=productive==='unrated'?'':(!productiveScale && legacy[productive] || productive);
      return '';
    });
    const marker=heading+'\n';const normalized=text.replace(/\r\n/g,'\n');
    if(!normalized.startsWith(marker))return {body:text,tasks:[],ratings};
    const end=normalized.indexOf('\n### ',marker.length);
    const block=normalized.slice(marker.length,end<0?undefined:end);
    const lines=block.split('\n').filter(s=>s.trim());
    if(lines.some(s=>!/^[-] \[[ xX]\] .+$/.test(s)))return {body:text,tasks:[],ratings};
    return {body:end<0?'':normalized.slice(end+1),tasks:lines.map(s=>{let text=s.slice(6),meta={};const match=text.match(/ <!-- task-meta: (.*?) -->$/);if(match){try{meta=JSON.parse(decodeURIComponent(match[1]));text=text.slice(0,match.index);}catch{}}return {...meta,text,done:s[3].toLowerCase()==='x'};}),ratings};
  }
  function reconcile(plans,previous){
    const remaining=[...(plans || [])];
    // The saved checklist is the user's order; append only new morning items.
    const tasks=previous.map(task=>{
      const index=task.followup?-1:remaining.indexOf(task.original || task.text);
      if(index>=0)remaining.splice(index,1);
      return {...task,earlier:index<0 && !task.followup && !task.eveningAdded};
    });
    return tasks.concat(remaining.map(text=>({text,done:false})));
  }
  function serialize(tasks){
    if(!tasks.length)return '';
    return heading+'\n\n'+tasks.map(t=>{
      const {text,done,earlier,...meta}=t;
      if(!meta.original && Object.keys(meta).length)meta.original=text;
      const marker=Object.keys(meta).length?' <!-- task-meta: '+encodeURIComponent(JSON.stringify(meta))+' -->':'';
      return `- [${done?'x':' '}] ${text}`+marker;
    }).join('\n')+'\n\n';
  }
  const api={journalDay,combineEvening,combinedEveningTitle,negativeEveningTitle,withNegativeFeelings,jo,serializeJO,habits,serializeHabits,mergeHabitDraft,isWeekend,workHabits,cleanWeekendWorkHabits,caffeine,withCaffeine,sleep,serializeSleep,items,morning,split,reconcile,serialize,optional,priorityTitle,secondaryTitle,review,upgrade};
  if(typeof module!=='undefined')module.exports=api;else root.JournalPlans=api;
})(typeof globalThis!=='undefined'?globalThis:this);
