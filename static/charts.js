/* Shared, keyboard-accessible trend charts and enlarged views. */
(() => {
  const $=id=>document.getElementById(id);
  const node=(tag,text,cls)=>{const item=document.createElement(tag);if(text!=null)item.textContent=text;if(cls)item.className=cls;return item;};
  const valid=value=>typeof value==='number' && Number.isFinite(value);
  const svgNode=(tag,attrs={},text)=>{const item=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [key,value] of Object.entries(attrs))item.setAttribute(key,String(value));if(text!=null)item.textContent=text;return item;};
  function legend(parent,series,focus,onSelect){
    const box=node('div',null,focus?'sleep-legend trend-controls':'sleep-legend');
    function control(key,name,color,pressed){
      const button=node('button',name);
      button.type='button';
      button.dataset.series=key;
      button.style.setProperty('--color',color);
      button.setAttribute('aria-pressed',String(pressed));
      button.addEventListener('click',()=>onSelect(key));
      return button;
    }
    for(const line of series){
      if(focus){
        box.append(control(line.key,line.name,line.color,focus.key===line.key));
        continue;
      }
      const label=node('span',line.name);
      label.style.setProperty('--color',line.color);
      box.append(label);
    }
    if(focus){
      const current=series.find(line=>line.key===focus.key);
      box.append(control('average','7-day average',current.color,focus.average));
    }
    parent.append(box);
    return box;
  }
  function enlargePlot(label,draw,index){
    let dialog=$('sleep-chart-dialog');
    if(!dialog){
      dialog=node('dialog',null,'sleep-chart-dialog');dialog.id='sleep-chart-dialog';dialog.setAttribute('aria-labelledby','sleep-chart-dialog-title');
      const heading=node('div',null,'sleep-dialog-heading'),title=node('h2');title.id='sleep-chart-dialog-title';
      const close=node('button','Close');close.type='button';close.setAttribute('aria-label','Close enlarged chart');close.addEventListener('click',()=>dialog.close());heading.append(title,close);
      const content=node('div');content.id='sleep-chart-dialog-content';dialog.append(heading,content);document.body.append(dialog);
      dialog.addEventListener('click',event=>{if(event.target===dialog){const box=dialog.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)dialog.close();}});
    }
    $('sleep-chart-dialog-title').textContent=label;
    draw($('sleep-chart-dialog-content'),index);
    dialog.showModal();
    dialog.querySelector('svg[tabindex]')?.focus();
  }
  function plotTools(target,label,open,expanded){
    if(expanded)return;
    const tools=node('div',null,'sleep-chart-tools'),button=node('button','Enlarge');button.type='button';button.setAttribute('aria-label','Enlarge '+label);button.addEventListener('click',()=>open());tools.append(button);target.append(tools);
  }
  function interactivePlot(target,svg,rows,series,{px,py,width,top,bottom,format=String,label,expanded=false,initialIndex,open,onInspect}){
    let active=-1;
    const selection=svgNode('g',{'pointer-events':'none'}),guide=svgNode('line',{y1:top,y2:bottom,class:'sleep-chart-guide'});selection.append(guide);
    const dots=series.map(line=>{const dot=svgNode('circle',{r:4,fill:line.color,stroke:'var(--surface, #fffefb)','stroke-width':2,opacity:line.muted?0.2:1});selection.append(dot);return dot;});
    const hit=svgNode('rect',{x:0,y:top,width,height:bottom-top,fill:'transparent','pointer-events':'all'});svg.append(hit,selection);
    svg.classList.add('sleep-interactive-plot');svg.setAttribute('tabindex','0');svg.setAttribute('aria-label',label+'. Use left and right arrow keys to inspect values.'+(expanded?'':' Press Enter to enlarge.'));
    const readout=node('div',null,'sleep-chart-readout');readout.setAttribute('role','status');readout.setAttribute('aria-live','polite');readout.setAttribute('aria-atomic','true');
    const show=(index,notify=true)=>{
      index=Math.max(0,Math.min(rows.length-1,index));if(index===active)return;active=index;
      const row=rows[index];guide.setAttribute('x1',px(index));guide.setAttribute('x2',px(index));readout.replaceChildren(node('strong',row.label||row.day));
      series.forEach((line,i)=>{
        const value=row[line.key];
        dots[i].setAttribute('cx',px(index));
        dots[i].setAttribute('cy',valid(value)?py(value,i):top);
        dots[i].style.display=valid(value)?'':'none';
        const item=node('span',`${line.name}: ${valid(value)?(line.format||format)(value,row):'—'}`);
        item.style.setProperty('--color',line.color);
        if(line.focused) item.classList.add('trend-focused');
        if(line.dashed) item.classList.add('trend-average');
        readout.append(item);
      });
      if(notify) onInspect?.(index);
    };
    const point=event=>{
      const box=svg.getBoundingClientRect(),x=(event.clientX-box.left)/box.width*width;
      let nearest=0;for(let i=1;i<rows.length;i++)if(Math.abs(px(i)-x)<Math.abs(px(nearest)-x))nearest=i;
      show(nearest);
    };
    svg.addEventListener('pointermove',point);svg.addEventListener('pointerdown',point);
    svg.addEventListener('click',event=>{point(event);if(!expanded)open(active);});
    svg.addEventListener('keydown',event=>{
      if(['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){event.preventDefault();show(event.key==='Home'?0:event.key==='End'?rows.length-1:active+(event.key==='ArrowLeft'?-1:1));}
      else if(!expanded && ['Enter',' '].includes(event.key)){event.preventDefault();open(active);}
    });
    const scroll=node('div',null,'sleep-plot-scroll'),frame=node('div',null,'sleep-plot-frame');frame.append(svg);scroll.append(frame);target.append(scroll,readout);
    target.append(node('p',expanded?'Hover or tap anywhere on the plot for values. Use ← / → to move between points; press Escape to close.':'Hover over the plot for values. Click the graph or Enlarge for a larger view. Arrow keys move between points.','sleep-chart-caption'));
    const lastKnown=rows.findLastIndex(row=>series.some(line=>valid(row[line.key])));
    show(initialIndex??(lastKnown>=0?lastKnown:rows.length-1),false);
    return {get index(){return active;},select:index=>show(index,false)};
  }
  function chart(target,rows,series,options={}){
    const {format=String,axisFormat=format,zero=true,domain,label='Trend',x='day',expanded=false,initialIndex,focus,
      gapDays=1.5,caption='Gaps indicate missing nights. Values are shown for the nearest recorded night.'}=options;
    target.replaceChildren();
    if(focus && !series.some(line=>line.key===focus.key)) focus.key=series[0].key;
    const lines=focus?series.map(line=>({...line,focused:line.key===focus.key,muted:line.key!==focus.key})):series;
    if(focus?.average){
      const selected=lines.find(line=>line.focused);
      lines.push({key:selected.averageKey,name:'7-day average',color:selected.color,dashed:true,
        format:(value,row)=>{
          const count=row.averageCount;
          return count<7 ? `${format(value)} (${count} ${count===1?'day':'days'})` : format(value);
        }});
    }
    const values=rows.flatMap(row=>lines.map(line=>row[line.key])).filter(valid);
    if(!values.length){target.append(node('p','No measurements for this range.','sleep-empty'));return;}
    // Both views share the selection. Keep the inspected date and the keyboard focus when redrawing.
    const onSelect=key=>{
      const index=plot.index;
      if(key==='average') focus.average=!focus.average;
      else focus.key=key;
      if(expanded) chart(options.original,rows,series,{...options,expanded:false,initialIndex:index});
      chart(target,rows,series,{...options,initialIndex:index});
      target.querySelector(`button[data-series="${key}"]`).focus({preventScroll:true});
    };
    const separateScales=options.separateScales;
    const controls=separateScales?null:legend(target,series,focus,onSelect);
    const drawExpanded=options.drawExpanded || ((box,selectedIndex)=>chart(box,rows,series,
      {...options,original:target,expanded:true,initialIndex:selectedIndex}));
    const open=index=>enlargePlot(label,drawExpanded,index??plot.index);
    plotTools(focus && controls?controls:target,label,open,expanded);
    const w=expanded?920:options.fitWidth?Math.max(280,Math.min(620,target.clientWidth)):620;
    const h=separateScales?(expanded?450:290):(expanded?370:w<480?190:230);
    const l=expanded||separateScales?75:57,r=12,t=separateScales?30:15,b=32,plotW=w-l-r;
    const bands=separateScales?lines.map(line=>({line,values:rows.map(row=>row[line.key]).filter(valid)})):[{values}];
    const gap=separateScales?42:0,plotH=(h-t-b-gap*(bands.length-1))/bands.length;
    const svg=svgNode('svg',{viewBox:`0 0 ${w} ${h}`,role:'img','aria-label':label,class:'sleep-svg'});
    const dates=rows.map(row=>new Date(row[x]+'T12:00:00Z').getTime());
    const xMin=Math.min(...dates),xMax=Math.max(...dates),px=index=>l+(xMax===xMin?plotW/2:(dates[index]-xMin)/(xMax-xMin)*plotW);
    const scales=bands.map(({line,values},index)=>{
      const top=t+index*(plotH+gap);
      if(line){
        svg.append(svgNode('rect',{x:l,y:top-24,width:10,height:10,rx:2,fill:line.color}),
          svgNode('text',{x:l+16,y:top-15,class:'sleep-series-name'},line.name));
        if(!values.length){
          svg.append(svgNode('text',{x:w/2,y:top+plotH/2,'text-anchor':'middle'},'No recorded values'));
          return ()=>top;
        }
      }
      let [min,max]=line?.domain || domain || (zero ? [Math.min(0,...values),Math.max(...values)*1.08] :
        [Math.floor(Math.min(...values)/30)*30,Math.ceil(Math.max(...values)/30)*30]);
      if(max===min)max=min+1;
      const scale=value=>top+(max-value)/(max-min)*plotH;
      const ticks=separateScales?2:4;
      for(let i=0;i<=ticks;i++){
        const value=min+(max-min)*i/ticks,y=scale(value);
        svg.append(svgNode('line',{x1:l,x2:w-r,y1:y,y2:y,class:'grid'}),
          svgNode('text',{x:l-8,y:y+4,'text-anchor':'end'},(line?.axisFormat||axisFormat)(value)));
      }
      return scale;
    });
    const py=(value,index)=>scales[separateScales?index:0](value);
    const last=rows.length-1,mid=Math.floor(last/2);
    for(const index of new Set([0,mid,last])){
      if(index!==0 && index!==last && Math.min(px(index)-l,w-r-px(index))<70)continue;
      const anchor=last===0?'middle':index===0?'start':index===last?'end':'middle';
      svg.append(svgNode('text',{x:px(index),y:h-6,'text-anchor':anchor},rows[index][x].slice(5)));
    }
    for(const [lineIndex,line] of lines.entries()){
      const group=svgNode('g',{'data-series':line.key,opacity:line.muted?0.2:1});
      let path='',previous=-1;
      rows.forEach((row,index)=>{
        const value=row[line.key];
        if(!valid(value)){previous=-1;return;}
        const y=py(value,lineIndex);
        path+=`${previous<0 || dates[index]-dates[previous]>gapDays*86400000?'M':'L'}${px(index)},${y} `;
        previous=index;
        if(!line.dashed){
          const dot=svgNode('circle',{cx:px(index),cy:y,r:2.4,fill:line.color});
          dot.append(svgNode('title',{},`${row[x]} · ${line.name}: ${(line.format||format)(value,row)}`));
          group.append(dot);
        }
      });
      const stroke=svgNode('path',{d:path,stroke:line.color});
      if(line.dashed) stroke.setAttribute('stroke-dasharray','7 5');
      group.append(stroke);
      svg.append(group);
    }
    const plot=interactivePlot(target,svg,rows,lines,{px,py,width:w,top:t,bottom:h-b,format,label,expanded,initialIndex,open,onInspect:options.onInspect});
    if(caption)target.append(node('p',caption,'sleep-chart-caption'));
    return plot;
  }
  window.JournalCharts = {chart, enlargePlot, plotTools, interactivePlot, svgNode};
})();
