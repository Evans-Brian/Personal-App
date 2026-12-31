/* Private Oura dashboard. All analysis and rendering run on this computer. */
(() => {
  const $=id=>document.getElementById(id);
  const colors={asleep:'var(--chart-asleep, #355977)',awake:'var(--chart-awake, #b67c30)',onset:'var(--chart-rem, #7e8fbb)',wake:'var(--chart-wake, #345b47)',hrv:'var(--chart-rem, #7e8fbb)',deep:'var(--chart-deep, #355977)',light:'var(--chart-light, #b5cbd2)',rem:'var(--chart-rem, #7e8fbb)'};
  let data=null, selected=null, visibleNights=60, loading=0, polling=null, analysisStart=null;
  const node=(tag,text,cls)=>{const item=document.createElement(tag);if(text!=null)item.textContent=text;if(cls)item.className=cls;return item;};
  const valid=value=>typeof value==='number' && Number.isFinite(value);
  const duration=value=>valid(value)?`${Math.floor(Math.round(value)/60)}h ${Math.round(value)%60}m`:'—';
  const mins=value=>valid(value)?`${Math.round(value)}m`:'—';
  function awakeningNote(night){
    if(!night.awakening_timing_unknown)return null;
    const awake=valid(night.awake_minutes)?night.awake_minutes:night.waso_minutes;
    const total=valid(awake)?`Self-reported awake time: ${mins(awake)}. `:'';
    const placement=night.stages?.some(run=>run.stage==='4')
      ? ' The dashed awake segments show estimated positions. Hourly wake analysis uses known times.'
      : '';
    return total+'Exact times of overnight waking are unknown.'+placement;
  }
  const metric=(value,unit='')=>valid(value)?`${Number(value.toFixed(1))}${unit}`:'—';
  const clock=value=>typeof value==='string'?clockNumber(Number(value.slice(11,13))*60+Number(value.slice(14,16))+Number(value.slice(17,19)||0)/60):'—';
  const clockNumber=value=>{if(!valid(value))return '—';const time=((Math.round(value)%1440)+1440)%1440,h=Math.floor(time/60);return `${h%12||12}:${String(time%60).padStart(2,'0')} ${h<12?'a.m.':'p.m.'}`;};
  const dateKey=value=>`${value.getFullYear()}-${String(value.getMonth()+1).padStart(2,'0')}-${String(value.getDate()).padStart(2,'0')}`;
  const {chart, enlargePlot, plotTools, interactivePlot, svgNode} = window.JournalCharts;
  async function api(url,body){const response=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const value=await response.json();if(!response.ok)throw Error(value.error||'Sleep data could not load.');return value;}
  function overview(){const box=$('sleep-overview');box.replaceChildren();const s=data.summary;
    for(const [name,value,detail] of [
      ['Typical first start',clockNumber(s.first_bedtime_clock.median),`All recorded periods · ${s.first_bedtime_clock.n} nights`],
      ['Typical first sleep onset',clockNumber(s.first_onset_clock.median),`Estimated or self-reported · ${s.first_onset_clock.n} nights`],
      ['Typical last wake / end',clockNumber(s.last_wake_clock.median),`All recorded periods · ${s.last_wake_clock.n} nights`],
      ['Total time asleep',duration(s.all_sleep_minutes.median),`Median across all periods · ${s.all_sleep_minutes.n} nights`],
      ['Main session awake during sleep',mins(s.waso_minutes.median),`Median · ${s.waso_minutes.n} nights`],
      ['Main session awake in bed',mins(s.awake_minutes.median),`Median including session’s edges · ${s.awake_minutes.n} nights`]
    ]){const item=node('div');item.append(node('span',name),node('strong',value),node('small',detail));box.append(item);}
  }
  function timeline(){const container=$('sleep-timeline');container.replaceChildren();const inner=node('div',null,'sleep-timeline-inner');
    // Show 10 p.m. through 2 p.m. the following day; clip only the display.
    const left=22*60,right=38*60;const axis=node('div',null,'sleep-axis');for(let hour=22;hour<=38;hour+=4)axis.append(node('span',clockNumber(hour*60)));inner.append(axis);
    for(const night of [...data.nights].reverse().slice(0,visibleNights)){
      const button=node('button',null,'sleep-night-row'),label=node('span',null,'sleep-night-label');
      const periods=data.sessions?.filter(item=>item.day===night.day)||[night],manual=periods.some(item=>item.data_source==='manual'),oura=periods.some(item=>item.data_source!=='manual');
      const asleep=Object.hasOwn(night,'all_sleep_minutes')?night.all_sleep_minutes:night.asleep_minutes,total=duration(asleep),guessed=periods.some(item=>item.stages_estimated);
      button.type='button';button.setAttribute('aria-pressed',String(night.id===selected));
      button.setAttribute('aria-label',`Inspect sleep on ${night.day}; ${valid(asleep)?total+' asleep':'total sleep unknown'}${manual?(oura?'; Oura and manual periods':'; manual entry'):''}${guessed?'; light, deep and REM stages are guesses':''}${night.awakening_timing_unknown?'; overnight awakening clock time unknown':''}`);
      label.append(node('span',night.day.slice(5)),node('strong',total,'sleep-night-total'));
      if(manual||guessed)label.append(node('small',manual?(oura?'Oura + manual':guessed?'Manual · guessed stages':'Manual entry'):'Guessed stages'));
      if(night.overlapping_periods)label.append(node('small','Overlapping periods · total unknown'));
      if(night.awakening_timing_unknown)label.append(node('small','Night waking time unknown'));
      button.append(label);
      const tracks=node('span',null,'sleep-tracks');
      const position=value=>{const day=Date.parse(night.day+'T00:00:00Z'),date=Date.parse(value.slice(0,10)+'T00:00:00Z');return 1440+(date-day)/60000+Number(value.slice(11,13))*60+Number(value.slice(14,16))+Number(value.slice(17,19)||0)/60;};
      for(const source of ['oura','manual']){
        const group=periods.filter(item=>(item.data_source==='manual'?'manual':'oura')===source);if(!group.length)continue;
        const track=node('span',null,'sleep-track');track.setAttribute('aria-label',source==='manual'?'Manual, self-reported periods':'Oura periods');
        const segment=(start,end,stage,title,reported=false)=>{const clippedStart=Math.max(left,start),clippedEnd=Math.min(right,end);if(clippedEnd<=clippedStart)return;const item=node('span',null,'sleep-segment'+(stage?' stage-'+stage:'')+(reported?' sleep-manual-segment':''));item.style.left=`${(clippedStart-left)/(right-left)*100}%`;item.style.width=`${(clippedEnd-clippedStart)/(right-left)*100}%`;item.title=`${night.day} · ${title} · ${clockNumber(start)}–${clockNumber(end)}`;track.append(item);};
        for(const period of group){
          const reported=source==='manual',base=period.bedtime?position(period.bedtime):period.bedtime_clock;
          const before=period.reported_awake_before_sleep;if(before)segment(position(before.start),position(before.end),'awake','Manual · awake (self-reported)',true);
          const runs=period.stages.length?period.stages:[{stage:'unknown',start_seconds:0,end_seconds:period.in_bed_minutes*60}];
          for(const run of runs){const stage={'1':'deep','2':'light','3':'rem','4':'awake'}[run.stage],provenance=stage==='awake'&&period.awakening_timing_unknown?' (illustrative placement; actual awakening time unknown)':period.stages_estimated&&stage&&stage!=='awake'?' (illustrative guess)':reported?' (self-reported)':'';
            const activity=stage||(reported?'Reported window; stages unavailable':'In bed; stages unavailable');
            segment(base+run.start_seconds/60,base+run.end_seconds/60,stage||(reported?'unknown':null),`${reported?'Manual':'Oura'} · ${activity}${provenance}`,reported);
          }
        }
        tracks.append(track);
      }
      button.append(tracks);button.addEventListener('click',()=>selectNight(night.id,true));inner.append(button);
    }
    container.append(inner);$('sleep-timeline-more').hidden=visibleNights>=data.nights.length;
  }
  function selectNight(id,scroll=false){selected=id;$('sleep-night').value=id;renderNight();timeline();if(scroll)$('sleep-night-detail').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});}
  function nightMetrics(parent,values){const box=node('div',null,'sleep-night-metrics');for(const [name,value] of values){const item=node('div');item.append(node('span',name),node('strong',value));box.append(item);}parent.append(box);}
  function samples(target,night,key,title,color,{expanded=false,initialIndex}={}){const value=night.samples[key];
    target.replaceChildren();if(!expanded)target.append(node('h3',title));
    if(!value || !Array.isArray(value.items) || !valid(value.interval)){target.append(node('p',`No ${title} samples for this period.`,'small'));return;}
    const w=expanded?920:600,h=expanded?370:180,l=40,t=14,b=28,values=value.items.filter(valid);if(!values.length){target.append(node('p',`No ${title} samples for this period.`,'small'));return;}
    const label=`${title} through the night (${night.day})`,open=index=>enlargePlot(label,(box,selectedIndex)=>samples(box,night,key,title,color,{expanded:true,initialIndex:selectedIndex}),index);
    plotTools(target,label,open,expanded);
    const min=Math.max(0,Math.min(...values)-5),max=Math.max(...values)+5,svg=svgNode('svg',{viewBox:`0 0 ${w} ${h}`,class:'sleep-svg',role:'img','aria-label':`${title} through the night`});let path='',previous=false;
    const px=index=>l+index/Math.max(value.items.length-1,1)*(w-l-10),py=v=>t+(max-v)/(max-min)*(h-t-b);
    value.items.forEach((v,index)=>{if(!valid(v)){previous=false;return;}path+=`${previous?'L':'M'}${px(index)},${py(v)} `;previous=true;});
    svg.append(svgNode('path',{d:path,stroke:color}),svgNode('text',{x:0,y:t+5},Math.round(max)),svgNode('text',{x:0,y:h-b},Math.round(min)),svgNode('text',{x:l,y:h-5},clock(value.timestamp||night.bedtime)),svgNode('text',{x:w-10,y:h-5,'text-anchor':'end'},clock(new Date(Date.parse(value.timestamp||night.bedtime)+(value.items.length-1)*value.interval*1000).toISOString())));
    // Last axis label uses the recorded offset, not the viewer device's timezone.
    const base=clockNumber(Number((value.timestamp||night.bedtime).slice(11,13))*60+Number((value.timestamp||night.bedtime).slice(14,16))+(value.items.length-1)*value.interval/60);svg.lastChild.textContent=base;
    const start=value.timestamp||night.bedtime,startMinutes=Number(start.slice(11,13))*60+Number(start.slice(14,16));
    const rows=value.items.map((item,index)=>({label:`${night.day} · ${clockNumber(startMinutes+index*value.interval/60)}`,value:item}));
    interactivePlot(target,svg,rows,[{key:'value',name:title,color}],{px,py,width:w,top:t,bottom:h-b,format:v=>metric(v),label,expanded,initialIndex,open});
  }
  function wakeHours(target,rows,{expanded=false,initialIndex}={}){
    target.replaceChildren();const label='Awake minutes by local clock hour',open=index=>enlargePlot(label,(box,selectedIndex)=>wakeHours(box,rows,{expanded:true,initialIndex:selectedIndex}),index);
    plotTools(target,label,open,expanded);
    const w=expanded?920:620,h=expanded?370:220,left=36,base=h-35,step=(w-left-8)/24,max=Math.max(1,...rows.map(item=>item.awake_minutes));
    const px=index=>left+(index+.5)*step,py=value=>base-value/max*(base-20),svg=svgNode('svg',{viewBox:`0 0 ${w} ${h}`,role:'img','aria-label':label,class:'sleep-svg'});
    rows.forEach((item,index)=>{const height=base-py(item.awake_minutes);svg.append(svgNode('rect',{x:left+index*step+2,y:base-height,width:step-6,height,fill:colors.awake}));if(index%4===0)svg.append(svgNode('text',{x:left+index*step,y:h-13},String(item.hour).padStart(2,'0')));});
    const labeled=rows.map(item=>({...item,label:clockNumber(item.hour*60)}));
    interactivePlot(target,svg,labeled,[{key:'awake_minutes',name:'Total awake minutes',color:colors.awake}],{px,py,width:w,top:15,bottom:base,format:mins,label,expanded,initialIndex,open});
  }
  function renderNight(){const box=$('sleep-night-detail');box.replaceChildren();const night=data.nights.find(item=>item.id===selected);if(!night){box.append(node('p','Choose a night with a main sleep session.','sleep-empty'));return;}
    nightMetrics(box,[['Total sleep · all periods',duration(night.all_sleep_minutes)],['First recorded start',clock(night.first_bedtime)],['First sleep onset',clock(night.first_onset)],['Last wake / end',clock(night.last_wake)]]);
    if(night.overlapping_periods)box.append(node('p','Recording windows overlap. Both sources are shown, but the combined total is unknown to avoid double counting.','small'));
    box.append(node('h3','Sleep and awake periods'));
    const periods=data.sessions.filter(item=>item.day===night.day);
    for(const item of periods){
      const awake=item.reported_awake_before_sleep;
      if(awake)box.append(node('p',`Manual awake: ${clock(awake.start)}–${clock(awake.end)} (${mins(awake.minutes)}, self-reported).`,'small'));
      const manual=item.data_source==='manual',source=manual?'Manual sleep':'Oura sleep';
      const stageNote=item.stages_estimated?' Light, deep and REM stages are guesses.':!item.stages.length?' Stages unavailable.':'';
      box.append(node('p',`${source}: ${clock(item.onset||item.bedtime)}–${clock(item.final_wake||item.out_of_bed)}, ${duration(item.asleep_minutes)} asleep.${stageNote}`,'small'));
    }
    box.append(node('h3','Main session measurements'));
    if(night.data_source==='manual')box.append(node('p',night.stages_estimated?'Manual entry: sleep and wake times are self-reported and may be approximate. Light, deep and REM intervals are illustrative guesses, not Oura measurements, and are excluded from stage-duration trends. The reported sleep window is used for time in bed; actual bedtime and sleep latency are unknown.':'Manual entry: self-reported sleep times.','small'));
    box.append(node('p',`${night.day} · ${night.stages_estimated?'Illustrative guessed stages':night.stage_resolution_seconds?night.stage_resolution_seconds+'-second stages':'Stages unavailable'} · ${night.period_count} recorded sleep period${night.period_count===1?'':'s'}`,'small'));
    nightMetrics(box,[['In bed',clock(night.bedtime)],['Estimated sleep onset',clock(night.onset)],['Final wake',clock(night.final_wake)],['Out of bed',clock(night.out_of_bed)],['Time asleep',duration(night.asleep_minutes)],['Time to fall asleep',mins(night.latency_minutes)],['Awake during sleep',mins(night.waso_minutes)],['Longest awakening',mins(night.longest_wake_minutes)],['Awakenings ≥5 min',metric(night.awakenings_5m)],['Awake in bed · main session',mins(night.awake_minutes)],['Sleep efficiency',metric(night.efficiency,'%')],['Sleep score',metric(night.sleep_score,' / 100')],['Average HRV',metric(night.hrv,' ms')],['Average heart rate',metric(night.heart_rate,' bpm')],['Lowest heart rate',metric(night.lowest_heart_rate,' bpm')],['Breathing rate',metric(night.breathing_rate,' / min')],['SpO₂ average',metric(night.spo2,'%')],['Breathing disturbance index',metric(night.breathing_disturbance_index)],['Temperature deviation',metric(night.temperature_deviation,' °C')],['Restless periods',metric(night.restless_periods)]]);
    const warnings=[];if(night.low_battery)warnings.push('Oura flagged a low battery.');if(night.offset_changed)warnings.push('The UTC offset changed during this session. Stage times retain the starting offset.');if(night.main_period_count>1)warnings.push('Multiple main-sleep sessions: nightly trends use the longest; other sessions are listed above.');if(!night.stages.length)warnings.push('Usable stages are missing. Awakening timings are unknown.');if(warnings.length)box.append(node('p',warnings.join(' '),'small'));
    box.append(node('h3','Main session awakenings lasting at least five minutes'));
    const events=night.awakenings.filter(item=>item.minutes>=5);
    const timingNote=awakeningNote(night);
    if(timingNote)box.append(node('p',timingNote,'small'));
    else if(!events.length)box.append(node('p',night.waso_minutes===null?'No usable sleep-stage series.':'No continuous awake interval of five minutes detected between first and last sleep.','small'));
    for(const event of events){const row=node('div',null,'sleep-event');row.append(node('strong',`${clock(event.start)}–${clock(event.end)}`),node('span',duration(event.minutes)));box.append(row);}
    const clusters=night.disrupted_windows.filter(item=>item.span_minutes>item.awake_minutes);
    if(clusters.length){box.append(node('h3','Long disrupted stretches with brief sleep between awakenings'));box.append(node('p','These group awake episodes separated by at most five minutes of detected sleep. The entire stretch is not counted as awake.','small'));for(const item of clusters){const row=node('div',null,'sleep-event');row.append(node('strong',`${clock(item.start)}–${clock(item.end)}`),node('span',`${mins(item.awake_minutes)} awake across ${mins(item.span_minutes)}`));box.append(row);}}
    const reported=night.reported_sleep;
    const reportText=Object.keys(reported).length?' Historical morning report: '+(Object.entries(reported).filter(([,v])=>v===true).map(([key])=>({woke_up:'woke up',awake_20_minutes:'20+ minutes',awake_30_minutes:'30+ minutes (older option)',awake_1_hour:'1+ hour',awake_2_hours:'2+ hours'}[key]||key)).join(', ')||'no interruptions checked')+'.':'';
    const intake=night.caffeine_last_intake,caffeineText=intake==='none'?'no caffeine':intake?`last intake at ${clockNumber(Number(intake.slice(0,2))*60+Number(intake.slice(3)))}`:night.caffeine_after_4pm===null?'not logged':`${night.caffeine_after_4pm?'after 4 p.m.':'none after 4 p.m.'} (exact time not recorded)`;
    box.append(node('p',`Evening caffeine log (${night.caffeine_day}): ${caffeineText}${caffeineText.endsWith('.')?'':'.'}${reportText}`,'small'));
    const curves=node('div',null,'sleep-physiology-night');for(const [key,title,color] of [['heart_rate','Heart rate (bpm)',colors.asleep],['hrv','HRV (ms)',colors.hrv]]){const cell=node('div');samples(cell,night,key,title,color);curves.append(cell);}box.append(curves);
    const rec=night.bedtime_recommendation;if(rec?.recommendation)box.append(node('p','Oura bedtime recommendation: '+rec.recommendation.replaceAll('_',' ')+'.','small'));
    const stress=night.daytime_stress;if(stress)box.append(node('p',`Daytime stress context on ${stress.day}: ${mins(valid(stress.stress_high)?stress.stress_high/60:null)} high stress; ${mins(valid(stress.recovery_high)?stress.recovery_high/60:null)} recovery.`,'small'));
  }
  function table(){const box=$('sleep-table');box.replaceChildren();const table=node('table',null,'sleep-table'),head=node('tr');for(const title of ['Night','First start','First onset','Last wake / end','Total asleep','Main awake in bed','Main awake during sleep','Main longest wake','Main latency','Main efficiency'])head.append(node('th',title));table.append(head);
    for(const night of [...data.nights].reverse()){const row=node('tr'),cell=node('td'),button=node('button',night.day);button.addEventListener('click',()=>selectNight(night.id,true));cell.append(button);row.append(cell);for(const value of [clock(night.first_bedtime),clock(night.first_onset),clock(night.last_wake),duration(night.all_sleep_minutes),mins(night.awake_minutes),mins(night.waso_minutes),mins(night.longest_wake_minutes),mins(night.latency_minutes),metric(night.efficiency,'%')])row.append(node('td',value));table.append(row);}box.append(table);
  }
  function elapsed(value){
    const seconds=Math.round(value*60);
    const hours=Math.floor(seconds/3600), minutes=Math.floor(seconds/60)%60;
    return [hours && hours+'h',minutes && minutes+'m',seconds%60 && seconds%60+'s'].filter(Boolean).join(' ') || '0m';
  }
  const trendGroups=[
    {
      id:'sleep-duration-chart',label:'Falling asleep and staying asleep',format:elapsed,
      caption:'Awake overnight adds recorded waking between falling asleep and your final wake-up.',
      series:[
        {key:'latency_minutes',name:'Time to fall asleep',color:colors.asleep},
        {key:'overnight_awake_minutes',name:'Awake overnight',color:colors.awake}
      ]
    },
    {
      id:'sleep-timing-chart',label:'Sleep onset and wake-up',format:clockNumber,
      caption:'Fell asleep marks your first sleep onset. Final wake-up uses the last recorded wake or end time.',
      series:[
        {key:'first_onset_clock',name:'Fell asleep',color:colors.onset},
        {key:'last_wake_clock',name:'Final wake-up',color:colors.wake}
      ]
    }
  ];
  let trendMode='average', trendDay=null, trendPlots=[];
  const modeControl=$('sleep-trend-mode');

  function trendDomain(values,isClock){
    if(!values.length)return;
    const peak=Math.max(...values);
    if(!isClock){
      const interval=peak>60?60:10;
      return [0,Math.max(interval,Math.ceil(peak/interval)*interval)];
    }
    const low=Math.min(...values);
    const center=Math.round((low+peak)/60)*30;
    const half=Math.max(30,Math.ceil(Math.max(peak-center,center-low)/30)*30);
    return [center-half,center+half];
  }
  function inspectTrend(index){
    trendDay=data.nights[index].day;
    for(const plot of trendPlots)plot?.select(index);
  }
  function setTrendMode(mode){
    if(!mode || mode===trendMode)return;
    trendMode=mode;
    for(const button of document.querySelectorAll('[data-sleep-mode]')){
      button.setAttribute('aria-pressed',String(button.dataset.sleepMode===mode));
    }
    if(data)renderSleepTrends();
  }
  modeControl.addEventListener('click',event=>setTrendMode(event.target.dataset.sleepMode));

  function drawTrend(target,group,expanded=false){
    const average=trendMode==='average';
    const rows=average?data.nights.map(night=>({
      ...night.seven_day_average,day:night.day,label:'7-day average ending '+night.day
    })):data.nights;
    const selectedIndex=rows.findIndex(row=>row.day===trendDay);
    const series=group.series.map(line=>({
      ...line,
      domain:trendDomain(rows.map(row=>row[line.key]).filter(valid),group.format===clockNumber),
      format(value,row){
        const count=average && row.counts?.[line.key];
        const text=group.format(value);
        return count && count<7 ? `${text} (${count} ${count===1?'night':'nights'})` : text;
      }
    }));
    return chart(target,rows,series,{
      label:group.label,format:group.format,fitWidth:true,separateScales:true,expanded,
      initialIndex:selectedIndex<0?rows.length-1:selectedIndex,onInspect:inspectTrend,
      caption:group.caption,
      drawExpanded(box,index){
        inspectTrend(index);
        const controls=modeControl.cloneNode(true), content=node('div');
        controls.removeAttribute('id');
        box.replaceChildren(controls,content);
        controls.addEventListener('click',event=>{
          setTrendMode(event.target.dataset.sleepMode);
          drawTrend(content,group,true);
        });
        drawTrend(content,group,true);
      }
    });
  }
  function renderSleepTrends(){
    trendPlots=trendGroups.map(group=>drawTrend($(group.id),group));
  }
  function render(){overview();const choices=$('sleep-night');choices.replaceChildren();for(const night of [...data.nights].reverse()){const option=node('option',night.day);option.value=night.id;choices.append(option);}if(!data.nights.some(item=>item.id===selected))selected=data.nights.at(-1)?.id;choices.value=selected||'';timeline();renderNight();
    const insights=$('sleep-insights');insights.replaceChildren();for(const text of data.insights)insights.append(node('p',text,'sleep-insight'));
    const monthly=node('table',null,'sleep-table'),heading=node('tr');for(const name of ['Month','Nights','Mean asleep','Mean awake during sleep','Mean latency'])heading.append(node('th',name));monthly.append(heading);for(const month of data.monthly){const row=node('tr');for(const value of [month.month,month.n,duration(month.asleep.mean),mins(month.awake.mean),mins(month.latency.mean)])row.append(node('td',value));monthly.append(row);}const monthlyScroll=node('div',null,'sleep-chart-scroll');monthlyScroll.append(monthly);insights.append(monthlyScroll);
    renderSleepTrends();
    chart($('sleep-wake-chart'),data.nights,[{key:'longest_wake_minutes',name:'Longest awakening',color:colors.awake},{key:'latency_minutes',name:'Latency',color:colors.asleep}],{format:v=>`${Math.round(v)}m`,label:'Longest awakening and time to fall asleep in minutes'});
    chart($('sleep-physiology-chart'),data.nights,[{key:'heart_rate',name:'Heart rate (bpm)',color:colors.asleep},{key:'hrv',name:'HRV (ms)',color:colors.hrv}],{format:v=>String(Math.round(v)),label:'Average sleeping heart rate in bpm and HRV in milliseconds'});
    chart($('sleep-stages-chart'),data.nights,[{key:'deep_minutes',name:'Deep',color:colors.deep},{key:'light_minutes',name:'Light',color:colors.light},{key:'rem_minutes',name:'REM',color:colors.rem}],{format:v=>`${Math.round(v)}m`,label:'Deep, light and REM sleep minutes by night'});
    wakeHours($('sleep-hours-chart'),data.wake_hours);table();$('sleep-method').textContent=data.method;
  }
  function range(){const value=$('sleep-range').value,to=new Date(JournalPlans.journalDay()+'T12:00:00');if(value==='custom')return;const from=new Date(to);if(value==='all')from.setFullYear(2015,0,1);else from.setDate(to.getDate()-Number(value)+1);$('sleep-from').value=analysisStart && dateKey(from)<analysisStart?analysisStart:dateKey(from);$('sleep-to').value=dateKey(to);}
  async function load(){
    const id=++loading;$('sleep-status').textContent='Loading sleep history…';
    try{
      const result=await api(`/api/oura/sleep-analysis?start=${encodeURIComponent($('sleep-from').value)}&end=${encodeURIComponent($('sleep-to').value)}`);
      if(id!==loading)return;
      data=result;analysisStart=data.analysis_start||null;
      $('sleep-from').value=data.start;
      for(const field of ['sleep-from','sleep-to']){if(analysisStart)$(field).min=analysisStart;else $(field).removeAttribute('min');}
      render();const inventory=data.inventory.find(item=>item.kind==='sleep');
      $('sleep-status').textContent=`${data.coverage.nights} recorded nights · ${data.coverage.stage_nights} with usable main-session stages · ${data.coverage.missing_days} calendar days without a night record. ${inventory?`Included sleep history: ${inventory.start} through ${inventory.end}.`:''}`;
    }catch(error){if(id===loading)$('sleep-status').textContent=error.message;}
  }
  async function importStatus(){
    try{
      const state=await api('/api/oura/status');$('sleep-import').disabled=state.history_running||!state.connected;
      const names={daily_sleep:'sleep summaries',daily_readiness:'readiness',daily_activity:'activity',sleep:'sleep stages',daily_spo2:'blood oxygen',sleep_time:'bedtime guidance',daily_stress:'daytime stress'};
      const notes=[];
      if(state.error)notes.push('Import stopped: '+state.error);
      if(state.optional_unavailable.length)notes.push('Unavailable with this connection: '+state.optional_unavailable.map(kind=>names[kind]||kind).join(', ')+'.');
      if(state.optional_unavailable.includes('daily_spo2'))notes.push('Use Reconnect Oura on the Journal tab to grant SpO₂ access.');
      if(!state.connected)notes.push('Connect Oura from the Journal tab to import more data.');
      if(state.history_imported_at)notes.push('Full history last checked '+new Date(state.history_imported_at).toLocaleString()+'.');
      $('sleep-connection-status').textContent=notes.join(' ');
      if(state.history_running){$('sleep-status').textContent=`Importing full history: ${names[state.history_progress?.collection]||'starting'} · ${state.history_progress?.records||0} records.`;if(!polling)polling=setInterval(importStatus,4000);}
      else if(polling){clearInterval(polling);polling=null;await load();}
    }catch(error){$('sleep-connection-status').textContent=error.message;}
  }
  $('sleep-import').addEventListener('click',async()=>{try{$('sleep-import').disabled=true;await api('/api/oura/history',{});await importStatus();}catch(error){$('sleep-import').disabled=false;$('sleep-status').textContent=error.message;}});
  $('sleep-apply').addEventListener('click',()=>{visibleNights=60;load();});$('sleep-range').addEventListener('change',()=>{range();if($('sleep-range').value!=='custom')load();});for(const id of ['sleep-from','sleep-to'])$(id).addEventListener('change',()=>{$('sleep-range').value='custom';});$('sleep-night').addEventListener('change',()=>selectNight($('sleep-night').value));$('sleep-timeline-more').addEventListener('click',()=>{visibleNights+=60;timeline();});
  range();window.addEventListener('hashchange',()=>{if(location.hash==='#sleep'){load();importStatus();}});if(location.hash==='#sleep'){load();importStatus();}
})();
