/* Review pages use the selected journal day boundary, including after midnight. */
(() => {
  const metrics={
    walk:['Morning walk','binary'],late:['Caffeine after 4 PM','binary'],caffeine:['Last caffeine','clock'],
    medication:['Medication','binary'],alcohol:['Drank alcohol','binary'],
    screen:['Screen time','duration'],social:['Social media','duration'],
    sleep:['Total sleep','duration'],awake:['Awake during sleep','minutes'],latency:['Time to fall asleep','minutes'],
    score:['Sleep score','score'],productive:['Productivity','rating'],satisfaction:['Day satisfaction','rating'],
    first:['Time to first productivity','minutes']
  };
  const sleepKeys=['sleep','awake','latency','score'];
  const nextNight=(x,y)=>sleepKeys.includes(y)&&!sleepKeys.includes(x);
  const mean=values=>values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
  function compare(days,x,y){
    const next=nextNight(x,y);
    const points=days.map(d=>({day:d.day,x:d[x],y:d[(next?'next_':'')+y],label:next?d.day+' → '+(d.night||'—'):d.day}))
      .filter(d=>Number.isFinite(d.x)&&Number.isFinite(d.y));
    const a=mean(points.map(p=>p.x)),b=mean(points.map(p=>p.y));
    let xx=0,yy=0,xy=0;
    for(const p of points){xx+=(p.x-a)**2;yy+=(p.y-b)**2;xy+=(p.x-a)*(p.y-b);}
    const r=points.length>=5&&xx>0&&yy>0?xy/Math.sqrt(xx*yy):null;
    const binary=metrics[x][1]==='binary';
    const ordered=points.map(p=>p.x).sort((a,b)=>a-b);
    const cut=binary?0:ordered[Math.floor((points.length-1)/2)];
    const groups=[points.filter(p=>p.x<=cut),points.filter(p=>p.x>cut)];
    return {points,a,b,r,groups,binary,cut,next};
  }
  if(typeof module!=='undefined'){module.exports={compare,mean};return;}
  const {esc,today,openDay,stamp,bringBack,notify}=PersonalUI;
  const {shift,name,group}=TaskBoard;
  const format=(key,value)=>{
    if(!Number.isFinite(value))return '—';
    const num=Math.round(value),mins=String(num%60).padStart(2,'0');
    switch(metrics[key][1]){
      case 'binary':return value===1?'Yes':value===0?'No':Math.round(value*100)+'% yes';
      case 'clock':return (Math.floor(num/60)%12||12)+':'+mins+(num<720?' AM':' PM');
      case 'duration':return num<60?num+'m':Math.floor(num/60)+'h '+mins+'m';
      case 'minutes':return num+' min';
      case 'rating':return value.toFixed(1)+'/10';
      default:return value.toFixed(1);
    }
  };
  const stat=(value,label)=>`<div><strong>${esc(value)}</strong><small>${esc(label)}</small></div>`;
  const full=day=>stamp(day,{weekday:'long',month:'short',day:'numeric',year:'numeric'});
  let week=today(),requestId=0,observations,firstVisit=true;
  function upcoming(data,box){
    let last='';
    box.innerHTML=data.tasks.map((task,i)=>{
      const header=last===task.due?'':`<h2>${esc(full(task.due))}</h2>`;
      last=task.due;
      const info=task.postponed?'Postponed · From '+task.source:'Scheduled · '+(group(task.text)==='priority'?'Priority':'Secondary');
      return header+`<div class="future-row"><button class="listitem" data-open="${i}"><span class="dot">${icon(task.postponed?'clock':'calendar')}</span>
        <div>${esc(name(task.text))}<small>${esc(info)}</small></div>${icon('right')}</button>
        ${task.postponed?`<button class="std" data-bring="${i}">Bring to today</button>`:''}</div>`;
    }).join('')||'<p class="neutral">No scheduled or postponed tasks ahead.</p>';
    box.querySelectorAll('[data-open]').forEach(button=>{
      const task=data.tasks[button.dataset.open];
      button.onclick=()=>openDay(task.postponed?task.due:task.source);
    });
    box.querySelectorAll('[data-bring]').forEach(button=>{
      button.onclick=async()=>{
        button.disabled=true;
        try{await bringBack(data.tasks[button.dataset.bring]);}
        catch(error){button.disabled=false;notify(error.message);}
      };
    });
  }
  function weekly(data,box){
    const {days,repeated}=data;
    el('week-title').textContent=stamp(data.start)+' – '+stamp(data.end,{month:'short',day:'numeric',year:'numeric'});
    const ratings=days.map(d=>d.productive).filter(Number.isFinite);
    const completed=days.flatMap(d=>d.completed.map(text=>({text,day:d.day})));
    box.innerHTML=`<div class="review-stats">
      ${stat(format('productive',mean(ratings)),'Productivity · '+ratings.length+' rated days')}
      ${stat(completed.length,'Completed tasks')}
      ${stat(repeated.length,'Repeatedly deferred')}
      </div>
      <table class="review-table"><thead><tr><th>Day</th><th>Productivity</th><th>Planned</th><th>Done</th><th>Deferred</th></tr></thead>
      <tbody>${days.map(d=>`<tr ${d.day===today()?'class="current-day"':''}>
        <td><button data-day="${d.day}" title="${full(d.day)}">${stamp(d.day,{weekday:'short'})} ${Number(d.day.slice(-2))}</button></td>
        <td>${d.productive??'—'}<progress value="${d.productive||0}" max="10"></progress></td>
        <td>${d.planned}</td><td>${d.completed.length}</td><td>${d.deferred}</td></tr>`).join('')}</tbody></table>
      <h2>Repeatedly deferred</h2>
      <p class="small">Tasks postponed this week and on at least one other journal day through Sunday.</p>
      ${repeated.map(task=>`<button class="listitem" data-day="${task.last}"><div>${esc(task.text)}<small>${task.week} this week · Last deferred ${stamp(task.last)}</small></div><strong>${task.count} times</strong></button>`).join('')||'<p class="neutral">No repeat deferrals this week.</p>'}
      <h2>Completed tasks</h2>
      ${completed.map(t=>`<button class="listitem" data-day="${t.day}">${icon('done')}<div>${esc(t.text)}</div><small>${stamp(t.day)}</small></button>`).join('')||'<p class="neutral">No tasks completed this week.</p>'}`;
    for(const button of box.querySelectorAll('[data-day]'))button.onclick=()=>openDay(button.dataset.day);
  }
  const xSelect=el('insight-x'),ySelect=el('insight-y'),range=el('insight-range');
  for(const [key,[label,kind]] of Object.entries(metrics)){
    xSelect.add(new Option(label,key));
    if(!['binary','clock'].includes(kind))ySelect.add(new Option(label,key));
  }
  function choices(){
    const x=xSelect.value;
    for(const option of ySelect.options){
      option.disabled=option.value===x;
      option.textContent=metrics[option.value][0]+(nextNight(x,option.value)?' · following night':'');
    }
    ySelect.value=['late','caffeine','alcohol'].includes(x)?'awake':x==='productive'?'satisfaction':'productive';
  }
  function insights(data,box){
    metrics.medication[0]=el('medication-label').textContent;
    xSelect.querySelector('option[value="medication"]').textContent=metrics.medication[0];
    if(firstVisit){
      firstVisit=false;
      // Start with a usable comparison even when a newly added habit has no logs.
      const suggestions=[['walk','productive'],['late','awake'],['alcohol','awake'],
        ['screen','sleep'],['sleep','productive'],['social','productive']];
      const preferred=suggestions.find(([x,y])=>{
        const sample=compare(data.days,x,y);
        return sample.points.length>=5 && sample.groups.every(group=>group.length);
      })||suggestions.find(([x,y])=>compare(data.days,x,y).points.length);
      if(preferred){xSelect.value=preferred[0];choices();ySelect.value=preferred[1];}
    }
    const x=xSelect.value,y=ySelect.value;
    const {points,a,b,r,groups,binary,cut,next}=compare(data.days,x,y);
    const pairs=points.length,yes=groups[1].length;
    const [xlabel]=metrics[x],[ylabel]=metrics[y];
    const sleepPair=next?'Each log is paired with the following sleep, even when bedtime was after midnight.':
      sleepKeys.includes(x)?'Sleep is matched to the day you woke up.':'Both values are from the same journal day.';
    const device=[x,y].some(key=>['screen','social'].includes(key))&&data.device?' Screen time uses '+esc(data.device)+'.':'';
    const groupsHtml=groups.map((rows,i)=>{
      const value=mean(rows.map(d=>d.y));
      const label=binary?(i?'Yes':'No'):(i?'Above ':'Up to ')+format(x,cut);
      const max=Math.max(...groups.map(group=>mean(group.map(d=>d.y))||0),1);
      return `<div class="comparison-row"><div>${esc(label)}<small>${rows.length} ${rows.length===1?'day':'days'}</small></div>
        <progress max="${max}" value="${value||0}"></progress><strong>${esc(format(y,value))}</strong></div>`;
    }).join('');
    box.innerHTML=`<p class="small">${sleepPair} Missing values are excluded.${device}</p>
      <div class="review-stats">${stat(pairs+' / '+range.value,'Paired days')}
      ${stat(binary?yes+' yes · '+(pairs-yes)+' no':format(x,a),binary?xlabel:'Average · '+xlabel)}
      ${stat(format(y,b),'Average · '+ylabel)}</div>`;
    if(!pairs){
      box.insertAdjacentHTML('beforeend','<h2>No paired days yet</h2><p class="neutral">Choose a longer period or another comparison.</p>');
      return;
    }
    box.insertAdjacentHTML('beforeend',`<h2>${esc(ylabel)} · ${esc(xlabel)}</h2>
      ${groupsHtml}
      <p class="small">${binary?'Only logged yes and no answers count.':'Groups split at the lower median of the paired days.'}
      ${r===null?'A correlation needs five or more pairs and variation in both measures.':'Pearson correlation r = '+r.toFixed(2)+'.'} These patterns cannot establish cause.</p>
      <h2>Daily pairs</h2><div id="paired-trend"></div>
      <details class="observations"><summary>View paired days (${pairs})</summary>
      <table><thead><tr><th>Date${next?' → Sleep':''}</th><th>${esc(xlabel)}</th><th>${esc(ylabel)}</th></tr></thead>
      <tbody>${points.slice().reverse().map(p=>`<tr><td>${esc(p.label)}</td><td>${format(x,p.x)}</td><td>${format(y,p.y)}</td></tr>`).join('')}</tbody></table></details>`);
    const series=[['x',x,'var(--chart-asleep)'],['y',y,'var(--chart-wake)']].map(([key,metric,color])=>({
      key,color,name:metrics[metric][0],format:v=>format(metric,v),
      axisFormat:v=>metrics[metric][1]==='binary'?(v===0?'No':v===1?'Yes':''):format(metric,v),
      domain:metrics[metric][1]==='binary'?[0,1]:metrics[metric][1]==='rating'?[0,10]:undefined
    }));
    JournalCharts.chart(el('paired-trend'),points,series,{label:xlabel+' and '+ylabel,separateScales:true,
      caption:'Gaps are days without both values. Select the chart to enlarge.'});
  }
  async function refresh(){
    const id=++requestId;
    let box,render,url;
    if(location.hash==='#weekly'){
      box=el('week-results');render=weekly;url='/api/weekly-review?date='+week;
    }else if(location.hash==='#upcoming'){
      box=el('upcoming-results');render=upcoming;url='/api/upcoming?date='+today();
    }else if(location.hash==='#insights'){
      box=el('insight-results');render=insights;observations=null;
      url='/api/insights?start='+shift(today(),1-Number(range.value))+'&end='+today();
    }else return;
    box.textContent='Loading…';
    try{
      const data=await request(url);
      if(id!==requestId)return;
      if(render===insights)observations=data;
      render(data,box);
    }catch(error){if(id===requestId)box.textContent=error.message;}
  }
  el('week-prev').onclick=()=>{week=shift(week,-7);refresh();};
  el('week-next').onclick=()=>{week=shift(week,7);refresh();};
  el('week-reset').onclick=()=>{week=today();refresh();};
  ySelect.onchange=()=>{firstVisit=false;if(observations)insights(observations,el('insight-results'));};
  xSelect.onchange=()=>{choices();ySelect.onchange();};
  range.onchange=refresh;choices();
  window.addEventListener('hashchange',refresh);
  window.addEventListener('tasksaved',refresh);
  refresh();
})();
