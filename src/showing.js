(() => {
  "use strict";
  const $=id=>document.getElementById(id);
  let frame=0, join=72, start=0, end=252, when=0, active=false, request;
  function show(n) {
    frame=Math.min(251,Math.max(0,n));
    LastTrain.draw($("drawing"),frame,join);
    $("scrub").value=frame;
    $("clock").textContent="F"+frame+" · cut at "+join;
    $("go").firstElementChild.hidden=active || (frame!==0 && frame!==251);
    $("play").textContent=active?"Pause":frame===251?"Replay":"Play";
    $("go").setAttribute("aria-label",active?"Pause Last train":"Play Last train");
  }
  function pause(n=frame) {
    active=false;
    cancelAnimationFrame(request);
    show(n);
  }
  function draw(now) {
    const n=start+Math.max(0,Math.floor((now-when)*24/1000));
    if(n>=end) return pause(end-1);
    if(n!==frame) show(n);
    request=requestAnimationFrame(draw);
  }
  function run(from,to=252) {
    cancelAnimationFrame(request);
    active=true;
    start=from;
    end=to;
    when=performance.now();
    show(start);
    request=requestAnimationFrame(draw);
  }
  function toggle() {
    if(active) pause();
    else run(frame===251?0:frame);
  }
  $("play").onclick=$("go").onclick=toggle;
  $("start").onclick=()=>run(0);
  $("next").onclick=()=>pause(frame+1);
  $("prev").onclick=()=>pause(frame-1);
  $("scrub").oninput=e=>pause(e.target.valueAsNumber);
  const choices=document.querySelectorAll("[data-join]");
  for(const b of choices)b.onclick=()=>{
    join=Number(b.dataset.join);
    for(const el of choices)el.setAttribute("aria-pressed",String(el===b));
    run(40,108);
  };
  document.addEventListener("keydown",e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||e.target.closest("input"))return;
    if(e.key==="ArrowLeft" || e.key==="ArrowRight"){
      e.preventDefault();
      pause(frame+(e.key==="ArrowLeft"?-1:1));
    }
    if(e.code==="Space" && !e.target.closest("button,a")){
      e.preventDefault();
      if(!e.repeat)toggle();
    }
  });
  document.addEventListener("visibilitychange",()=>{if(document.hidden)pause();});
  show(0);
})();
