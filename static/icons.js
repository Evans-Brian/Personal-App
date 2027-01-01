const paths={
 pill:'M4.5 12.5 12.5 4.5a5 5 0 0 1 7 7l-8 8a5 5 0 1 1-7-7ZM8.5 8.5l7 7',
 menu:'M4 6h16M4 12h16M4 18h16',
 rail:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M9 4v16',
 plus:'M12 4v16M4 12h16', check:'m5 12 4 4L19 6',close:'M6 6l12 12M18 6 6 18',
 down:'m6 9 6 6 6-6',left:'m15 6-6 6 6 6',right:'m9 6 6 6-6 6',
 up:'m6 15 6-6 6 6',back:'M4 10h11a5 5 0 0 1 0 10h-4M9 5l-5 5 5 5',
 search:'M18 10.7A7.3 7.3 0 1 1 3.4 10.7a7.3 7.3 0 1 1 14.6 0M16 16l5 5',
 calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M3 10h18M8 3v4M16 3v4',
 journal:'M7 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3ZM8.4 3v18M12 8h4M12 12h3',
 moon:'M20.9 13.2A9.1 9.1 0 1 1 10.8 3.1 7.6 7.6 0 0 0 20.9 13.2Z',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19',
 screen:'M7 2.5h10a1.8 1.8 0 0 1 1.8 1.8v15.4a1.8 1.8 0 0 1-1.8 1.8H7a1.8 1.8 0 0 1-1.8-1.8V4.3A1.8 1.8 0 0 1 7 2.5ZM10 18h4',
 weight:'M7 3h10q4 0 4 4v10q0 4-4 4H7q-4 0-4-4V7q0-4 4-4ZM7 8.5q5-4.2 10 0L15 12H9ZM12 12l1.3-3',
 bjj:'M9 3h6l6 4 1 8-4 .8-.9-4V21H7v-9.2l-1 4L2 15l1-8ZM9 3l4 6m2-6-7 11m-1 1h10m-5 0-2 4m2-4 2 3',
 restaurants:'M4 3v6a3 3 0 1 0 6 0V3M7 3v18M19 3q-5 2-5 10h5m0-10v18',
 people:'M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 20v-1a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v1M16 4a4 4 0 0 1 0 8m2 2q4 1 4 6',
 games:'M7 6h10q3 0 4 5l1 6a2.4 2.4 0 0 1-4 2l-3-3H9l-3 3a2.4 2.4 0 0 1-4-2l1-6q1-5 4-5ZM6 11h4M8 9v4m8-1h.1m2-2h.1',
 history:'M3 10A9 9 0 1 1 4 16M3 5v5h5m4-3v5l3 2',
 done:'M21 12a9 9 0 1 1-9-9q3 0 5.2 1.6M8 11l4 4L21 6',
 progress:'M4 19V5m0 14h16m-12-4v-4m5 4V6m5 9V9',
 settings:'M10 2h4l.7 2.7 2.4 1.4 2.6-.7 2 3.5-1.9 2v2.6l1.9 1.9-2 3.4-2.6-.7-2.4 1.4-.7 2.5h-4l-.7-2.5-2.4-1.4-2.6.7-2-3.4 1.9-1.9v-2.6l-1.9-2 2-3.5 2.6.7 2.4-1.4ZM15.3 12a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 1 1 6.6 0',
 sync:'M3 11a9 9 0 0 1 16-5l2 3m0-6v6h-6m6 4a9 9 0 0 1-16 5l-2-3m0 6v-6h6',
 arrow:'M4 12h16m-6-6 6 6-6 6',arrowup:'M12 20V4m-6 6 6-6 6 6',arrowdown:'M12 4v16m-6-6 6 6 6-6',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
 walk:'M15 4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0M5 12l2-4 5-1 3 4 4 1M12 7l-2 7 4 3 1 5m-5-8-2 5-4 2',
 coffee:'M4 8h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6Zm13 1h2a3 3 0 0 1 0 6h-2M7 3v2m4-2v2m4-2v2',
 glass:'M7 3h10l1 6a6 6 0 0 1-12 0ZM6 9h12m-6 6v6m-4 0h8',
 mic:'M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 11v1a7 7 0 0 0 14 0v-1m-7 8v3',
 edit:'m4 16 12-12a2.83 2.83 0 0 1 4 4L8 20l-5 1Zm10-10 4 4',
 file:'M5 3h9l5 5v13H5ZM14 3v6h5M9 13h6m-6 4h6',
 flag:'M5 21V4c4-5 10 4 15 0v10c-5 4-11-5-15 0',
 more:'M5 12h.01M12 12h.01M19 12h.01',grip:'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01',
 trash:'M4 6h16m-11 0V3h6v3M6 6l1 15h10l1-15m-8 5v6m4-6v6',
 play:'M6 4v16l14-8Z',link:'M9 5h10v10M19 5 5 19',
 info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0m-9 5v-6m0-4v.5',
 code:'m7 7-5 5 5 5m10-10 5 5-5 5m-3-13-4 16'
};
function icon(name){return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path '+(name==='more'||name==='grip'?'stroke-width="3.1" ':'')+'d="'+paths[name]+'"/></svg>'}
function landscape(pm){
  const tree=(x,h,s,col)=>'<g transform="translate('+x+' '+h+') scale('+s+')" fill="'+col+'"><path d="M-1 1v-18h2V1z"/><path d="M0-48-6-30l3-2-7 14 5-2-9 14c9-3 18-3 28 0L5-20l5 2-7-14 3 2Z"/></g>';
  const sun=pm?'<path fill="#fff3cf" d="M226 13a21 21 0 1 0 21 27 20 20 0 0 1-21-27Z"/><path stroke="#fff2d6" d="M184 11v5m-2-2.5h4m102 8v7m-3.5-3.5h7M103 24v6m-3-3h6M36 11v5m-2-2.5h4m280 3v4m-2-2h4"/>':'<circle cx="222" cy="50" r="39" fill="#ffdc9a" opacity=".3"/><circle cx="222" cy="50" r="27" fill="#ffb446"/><path d="M118 26q6-2 10 4 3-7 10-7m9-7q4-1 7 3 2-5 7-6" fill="none" stroke="#875d42" stroke-width="1.7" stroke-linecap="round"/>';
  const c=pm?['#282e59','#c18da8','#9889b0','#786c9d','#5d5b91','#393f74','#293055','#d0a8ba']:['#fff4db','#ffdfaa','#f6c28a','#e99560','#c06842','#8c503f','#533f39','#ffe5ad'];
  return '<div class="scenery '+(pm?'pm':'')+'"><svg viewBox="0 0 360 95" aria-hidden="true"><defs><linearGradient x2="0" y2="1" id="sky"><stop stop-color="'+c[0]+'"/><stop offset="1" stop-color="'+c[1]+'"/></linearGradient></defs><path fill="url(#sky)" d="M0 0h360v95H0z"/>'+sun+
  '<path d="M10 32h80m195 3h53M146 43h57m30-6h26M47 18h24" opacity=".58" stroke="white" stroke-width="2" stroke-linecap="round"/><path d="M0 57q30-17 58-8t60 0q20-8 41-3l37 9 9-1 24 5q26-7 54-18t77 1v53H0" fill="'+c[2]+'"/><path fill="'+c[3]+'" d="M0 39q17-2 50 10t72 5q22-2 40 4l26 6c31 0 67-22 83-15s40-2 89-14v60H0Z"/><path d="M0 52c54-1 84 18 171 16 83-4 102-14 129-15l60-4v46H0" fill="'+c[4]+'"/><path fill="'+c[7]+'" d="M229 62c-23 5-29 9-65 11-19 1-28 6 4 7 85 1 38 7-32 15h37c75-13 68-18-6-18-29-2 36-3 42-8Z"/>'+
  tree(51,71,.75,c[5])+tree(69,76,.55,c[5])+tree(84,74,.43,c[5])+tree(309,66,.69,c[5])+tree(292,68,.4,c[5])+
  '<path fill="'+c[5]+'" d="M0 57c38 3 66 14 107 19 15 2 28 7 50 12l-51 7H0Zm360-9c-32 12-69 21-117 30l24 4c-11 5-35 9-60 13h153Z"/>'+
  tree(19,81,1.29,c[6])+tree(37,79,.65,c[6])+tree(320,89,.9,c[6])+tree(339,82,1.34,c[6])+tree(355,87,1.05,c[6])+tree(302,88,.55,c[6])+
  '<path d="M0 68c24 7 72 5 114 27H0Zm360 0c-41 10-57 12-100 27h100Z" fill="'+c[6]+'"/></svg></div>';
}
