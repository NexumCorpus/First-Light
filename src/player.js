// UI state belongs to the open tab. A mark owns its frame, not the transport.
(() => {
  "use strict";
  const $=id=>document.getElementById(id);
  const video=$("movie"), library=$("library"), R=Review;
  const text=(id,v)=>{$(id).textContent=v;};
  const click=(id,fn)=>$(id).addEventListener("click",fn);
  const show=(id,ok)=>{$(id).hidden=!ok;};
  const label=(s,v)=>s+" "+String(v).padStart(2,"0");
  const maps={
    "After You":[36,"The last visitor"],
    "Standing Wave":[18,"Glass in the speaker"],
    "The Third Voice":[1,"One ending, two scores"],
    "Likeness":[11,"Who owns the word?"],
    "Night Shift":[25,"When does a web become the Web?"],
    "One Frame Earlier":[51,"Two rooms with one name"],
    "Order":[44,"Who gave the order?"],
    "Respire":[9,"The breath has an address"]
  };
  const tints=["#eaa477","#b16650","#bbb3b2","#648494","#67728f","#ad9fae"];
  const copies=[], home=new Map(), versions=new Map();
  let session, film, f, a, rate, lastShot=-1, timer, playing=false, id=0, from=0, since=0, until=0;
  let mode, target, request, busy=false, serial=0, movieURL=null, pendingSeek=null;
  const mark=()=>session.doc.marks.find(m=>m.frame===session.selected);
  const hasVideo=()=>Boolean(film.media && movieURL);

  function message(s) {
    clearTimeout(timer);
    text("status",s);
    if(s) timer=setTimeout(()=>text("status",""),5100);
  }
  function button(name, fn, title) {
    const b=document.createElement("button");
    b.textContent=name;
    if(title) b.title=title;
    b.addEventListener("click",fn);
    return b;
  }
  function option(el,name,value) {
    const op=document.createElement("option");
    op.textContent=name;
    op.value=value;
    el.append(op);
    return op;
  }
  function group(name) {
    const g=document.createElement("optgroup");
    g.label=name;
    library.append(g);
    return g;
  }
  function key(film) { return JSON.stringify(film); }
  function make(doc, parent, name, imported=false) {
    const slot=String(copies.length);
    const item={slot, doc, selected:doc.marks[0]?.frame??null, at:doc.marks[0]?.frame??0,
      dirty:false, imported, option:option(parent,name,slot)};
    copies.push(item);
    if(!imported) home.set(key(doc.film),item);
    return item;
  }
  const animated=group("Silent short");
  for(const [join,name] of [[72,"Last train"],[60,"Last train · earlier"],[84,"Last train · later"]])
    versions.set(join,make(R.book(R.crossing(join)),animated,name));
  const editions=group("Cut maps");
  for(const name of Object.keys(FirstLightRegister.films)) make(R.book(R.edition(name)),editions,name);
  const others=group("This session");
  function added(doc,loaded=false) {
    const orig=home.get(key(doc.film));
    if(orig && !loaded) return orig;
    return make(doc,others,doc.film.name+(loaded?" · notes ":" · file ")+(++serial),loaded);
  }
  for (const [n,v] of R.rates.entries())
    option($("rate"),v+(typeof v==="string"?" ("+R.fps(v).toFixed(3)+")":""),String(n));
  $("rate").value=String(R.rates.indexOf(24));

  function stop() {
    cancelAnimationFrame(id);
    if(!video.paused)video.pause();
    setPlaying(false);
  }
  function setPlaying(will) {
    playing=will;
    $("glyph").setAttribute("d",will?"M5 4h5v16H5z M14 4h5v16h-5z":"M6 3 21 12 6 21Z");
    $("play").setAttribute("aria-label",will?"Pause":"Play");
    show("centrePlay",!will && film?.kind==="drawing" && (f===0||f===film.end-1));
  }
  function tick(now) {
    if(!playing)return;
    if(hasVideo()) {
      if(!video.seeking && pendingSeek===null) sync();
    } else {
      const here=from+Math.max(0,Math.floor((now-since)*rate/1000));
      if(here>=until) {
        draw(until-1);
        stop();
        return;
      }
      draw(here);
    }
    id=requestAnimationFrame(tick);
  }
  async function play(limit=film.end) {
    if(film.media && !hasVideo()) return picker("restore");
    if (f>=film.end-1) jump(0);
    until=limit;
    if (hasVideo()) {
      const open=movieURL;
      try { await video.play(); }
      catch { if(open===movieURL && video.paused) message("Couldn’t play. Try the video controls."); }
      return;
    }
    from=f;
    since=performance.now();
    setPlaying(true);
    cancelAnimationFrame(id);
    id=requestAnimationFrame(tick);
  }
  function toggle() { if(playing)stop(); else play(); }
  function closeMovie() {
    if($("review").open)$("review").close();
    stop();
    pendingSeek=null;
    if(movieURL) {
      const old=movieURL;
      movieURL=null;
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(old);
    }
  }
  function sync() {
    if(!hasVideo())return;
    const now=video.currentTime;
    if(pendingSeek!==null) {
      if(video.seeking || Math.abs(now-pendingSeek)>.5/rate)return;
      pendingSeek=null;
    }
    if(!video.seeking) draw(Math.min(film.end-1,Math.floor(now*rate+1e-6)));
  }
  video.addEventListener("play",()=>{
    if(!hasVideo()||video.paused)return;
    pendingSeek=null;
    setPlaying(true);
    cancelAnimationFrame(id);
    id=requestAnimationFrame(tick);
  });
  video.addEventListener("pause",()=>{
    if(!hasVideo()||!video.paused)return;
    setPlaying(false);
    cancelAnimationFrame(id);
    sync();
  });
  for(const e of ["timeupdate","seeked","ended"]) video.addEventListener(e,sync);
  video.addEventListener("loadedmetadata",()=>{
    if(hasVideo() && video.readyState) seekMovie(f);
  });
  video.addEventListener("error",()=>{
    if(!hasVideo()||!video.error)return;
    closeMovie();
    layout();
    message("Video couldn’t play. Your notes are still here.");
  });

  function seekMovie(n) {
    if(!hasVideo()||!video.readyState)return;
    pendingSeek=Math.max(0,Math.min(video.duration-.0001,(n+.25)/rate));
    video.currentTime=pendingSeek;
  }
  function jump(n) {
    stop();
    if(!Number.isInteger(n)||n<0||n>=film.end) {
      $("frame").value=f;
      message("Enter a whole frame from 0 to "+(film.end-1)+".");
      return;
    }
    draw(n);
    seekMovie(n);
    setPlaying(false);
  }
  function step(n) {jump(Math.min(film.end-1, Math.max(0, f+n)));}
  function shot(d) {
    const i=a.shot-1+d;
    jump(film.starts[i]??(d<0?0:film.end-1));
  }
  function clock(n) {
    const t=Math.round(1000*n/rate);
    return String(Math.floor(t/60000)).padStart(2,"0")+":"+
      ((t%60000)/1000).toFixed(3).padStart(6,"0");
  }
  function draw(n) {
    if(n===f && lastShot>0)return;
    f=n;
    session.at=f;
    a=R.address(film,f);
    if(film.kind==="drawing") LastTrain.draw($("picture"),f,film.starts[1]);
    if(lastShot!==a.shot) {
      if(lastShot>0)$("segments").children[lastShot-1].classList.remove("on");
      lastShot=a.shot;
      $("segments").children[a.shot-1].classList.add("on");
      text("shot",label("Shot",a.shot)+" / "+film.starts.length);
      text("movement",a.name);
      text("mapMove",a.name);
      text("mapDesc","Shot "+a.shot+" · "+(a.end-a.start)+" frames");
    }
    text("clock",clock(f)+" / "+clock(film.end));
    text("position",a.next===null?"Last shot":(a.next-f)+"f to cut");
    $("needle").style.left="calc("+f/Math.max(1,film.end-1)*100+"% - 1px)";
    $("seek").value=f;
    $("seek").setAttribute("aria-valuetext","Frame "+f+", shot "+a.shot);
    if(document.activeElement!==$("frame")) $("frame").value=f;
    $("minus").disabled=$("prev").disabled=f===0;
    $("plus").disabled=$("next").disabled=f===film.end-1;
    if(mark()) $("connect").disabled=mark().frame===f;
  }
  function segments() {
    const set=document.createDocumentFragment(), list=document.createDocumentFragment();
    let j=0;
    for(const [i,start] of film.starts.entries()) {
      if(film.movements[j]?.[0]===i+1) {
        const h=document.createElement("h3");
        h.textContent=film.movements[j++][1];
        list.append(h);
      }
      const span=(film.starts[i+1]??film.end)-start;
      const bar=document.createElement("i");
      bar.style.width=span/film.end*100+"%";
      bar.style.setProperty("--tint",tints[(j-1)%tints.length]);
      set.append(bar);
      list.append(button(label("",i+1).trim()+" · F"+start,()=>jump(start),span+" frames"));
    }
    $("segments").replaceChildren(set);
    $("shotList").replaceChildren(list);
    $("seek").max=$("frame").max=film.end-1;
    $("seconds").max=film.end/rate;
    $("seconds").value="0";
    convert();
    lastShot=-1;
  }
  function layout() {
    const media=hasVideo(), sample=film.kind==="drawing", map=film.kind==="map";
    text("filmTitle",film.name);
    text("kind",sample?"Silent short · 24 fps":(media?"Local video":film.media?"Video closed":"Cut map")+" · "+film.fps+" fps");
    document.title=film.name+" · First Light";
    show("paper",!sample&&!media);
    show("movie",media);
    show("picture",sample);
    show("lesson",map);
    show("videoInfo",media);
    show("reviewCuts",media && film.kind==="video" && film.end>1);
    show("recut",sample);
    show("warning",Boolean(film.media));
    if(film.media) {
      text("warning","Frame addresses follow "+(map?"the map":"the chosen rate")+". Browser seeking is approximate.");
      text("clipInfo","Video linked on this device. Reopen the same file to restore picture and sound.");
    }
    if(sample) {
      for(const b of $("joins").children)b.setAttribute("aria-pressed",String(Number(b.dataset.join)===film.starts[1]));
      text("joinLabel","F"+film.starts[1]+" · "+(film.starts[1]/rate).toFixed(2)+"s");
    } else {
      text("mapHead",film.media?"Video closed · timing only":"Map only · no footage");
      text("link",film.media?"Reopen same file":"Link matching video");
      if(map){
        const [ref,title]=maps[film.name];
        text("study",title);
        text("jumpStudy","Go to shot "+ref);
      }
    }
    text("length",film.end+" frames · "+film.fps+" fps");
  }
  function switchTo(item,url=null) {
    message("");
    const reuse=movieURL && film.media && film.media===item.doc.film.media && !url;
    if(reuse)stop(); else closeMovie();
    session=item;
    film=item.doc.film;
    rate=R.fps(film.fps);
    if(url) {
      movieURL=url;
      video.src=url;
    }
    library.value=item.slot;
    segments();
    layout();
    jump(item.at);
    present();
    if(film.media && !movieURL) message("Timing only. Reopen the same video to preview it.");
  }
  function convert() {
    const s=$("seconds").valueAsNumber;
    const frame=Math.floor(s*rate+1e-8);
    const good=Number.isFinite(s) && s>=0 && frame<film.end;
    text("converted",good?"Frame "+frame+" at "+film.fps+" fps":"Outside this cut");
    $("timeJump").disabled=!good;
    return good?frame:null;
  }
  function replay() {
    jump(40);
    play(108);
  }
  click("playCut",replay);
  for(const b of $("joins").children)b.onclick=()=>{
    const version=versions.get(Number(b.dataset.join));
    if(film.starts[1]!==version.doc.film.starts[1]) switchTo(version);
    replay();
  };
  click("jumpStudy",()=>jump(film.starts[maps[film.name][0]-1]));
  click("prev",()=>shot(-1));
  click("next",()=>shot(1));
  click("minus",()=>step(-1));
  click("plus",()=>step(1));
  for (const el of ["picture","centrePlay","play"]) click(el,toggle);
  $("seek").oninput=e=>jump(e.target.valueAsNumber);
  $("frame").onfocus=stop;
  $("frame").onchange=e=>{
    const value=e.target.valueAsNumber;
    jump(value);
    e.target.value=f;
  };
  $("frame").onkeydown=e=>{if(e.key==="Enter")e.target.blur();};
  $("seconds").oninput=convert;
  click("timeJump",()=>{const n=convert();if(n!==null)jump(n);});
  library.onchange=()=>switchTo(copies[Number(library.value)]);
  function dirtied() {
    session.dirty=true;
    if(!session.option.text.endsWith(" *"))session.option.text+=" *";
    text("saved","Unsaved changes in this version.");
  }
  function roster() {
    const pins=document.createDocumentFragment(), ticks=document.createDocumentFragment();
    const notes=session.doc.marks.slice().sort((a,b)=>a.frame-b.frame);
    text("count",notes.length);
    for(const m of notes){
      const b=button("F"+m.frame,()=>{
        stop();
        session.selected=m.frame;
        jump(m.frame);
        present();
        $("back").focus({preventScroll:true});
      }, "Return to frame "+m.frame);
      b.setAttribute("aria-pressed",String(m===mark()));
      pins.append(b);
      const tick=document.createElement("i");
      tick.style.left=m.frame/Math.max(1,film.end-1)*100+"%";
      ticks.append(tick);
    }
    $("pins").replaceChildren(pins);
    $("marks").replaceChildren(ticks);
  }
  function present() {
    roster();
    const m=mark();
    show("empty",!m);
    show("form",!!m);
    text("saved",session.dirty?"Unsaved changes in this version.":session.imported?"Opened as a separate copy.":"");
    for(const field of R.textFields) $(field).value=m?.[field]??"";
    $("duet").open=Boolean(m?.first||m?.second);
    $("more").open=Boolean(m?.evidence||m?.question);
    text("result",m?R.reveal(m):"");
    if(!m)return;
    text("back","↶ F"+m.frame);
    $("connect").disabled=f===m.frame;
    const pair=m.related!==null;
    for (const el of ["related","disconnect","relation"])show(el,pair);
    show("connect",!pair);
    if(pair){
      text("related","Go to F"+m.related);
      const [x,y]=[m.frame,m.related].map(frame=>R.address(film,frame));
      let comment="";
      if (x.next!==null && y.next!==null) {
        const change=(y.next-m.related)-(x.next-m.frame);
        comment=change===0?" Same wait to the next cut.":
          " Next cut "+Math.abs(change)+"f "+(change<0?"sooner.":"later.");
      }
      text("relation","F"+m.frame+" → F"+m.related+" · "+Math.abs(m.related-m.frame)+"f apart."+comment);
    }
  }
  function pin(frame) {
    const saved=session.doc.marks;
    if(!saved.some(m=>m.frame===frame)) {
      if(saved.length>=R.maxMarks) return message("This version has reached "+R.maxMarks+" marks.");
      saved.push(R.fresh(frame));
      dirtied();
    }
    session.selected=frame;
    present();
  }
  function pinHere() {
    stop();
    pin(f);
    if(mark()?.frame===f) $("note").focus();
  }
  click("mark",pinHere);
  click("back",()=>jump(mark().frame));
  click("remove",()=>{
    if(!confirm("Remove the mark at frame "+mark().frame+" and its text from this tab?"))return;
    const list=session.doc.marks;
    list.splice(list.indexOf(mark()),1);
    session.selected=list[0]?.frame??null;
    dirtied();
    present();
  });
  click("connect",()=>{
    stop();
    if(f===mark().frame)return;
    mark().related=f;
    dirtied();
    present();
  });
  click("disconnect",()=>{
    mark().related=null;
    dirtied();
    present();
  });
  click("related",()=>jump(mark().related));
  for(const field of R.textFields) {
    const el=$(field);
    el.maxLength=R.maxText;
    el.oninput=()=>{
      const m=mark();
      const clean=el.value.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069\uD800-\uDFFF]/gu,"");
      if(clean!==el.value) {
        el.value=clean;
        message("Unsupported control characters removed.");
      }
      if (m[field]===clean)return;
      m[field]=clean;
      if(field==="first"||field==="second") {
        if(m.pick)message("Reading changed. The old pick has been cleared.");
        m.order=m.pick=null;
        text("result","");
      }
      dirtied();
    };
  }
  let folded=null;
  click("shuffle",()=>{
    stop();
    const m=mark();
    if(!m.first.trim()||!m.second.trim()||m.first.trim()===m.second.trim())
      return message("Enter two different readings first.");
    const order=crypto.getRandomValues(new Uint8Array(1))[0]%2?"12":"21";
    folded={m,order};
    text("one",order==="12"?m.first:m.second);
    text("two",order==="12"?m.second:m.first);
    $("choice").showModal();
  });
  $("choice").onclose=()=>{folded=null;};
  for(const b of $("options").children)b.onclick=()=>{
    if(!folded || folded.m!==mark())return;
    const m=mark();
    m.order=folded.order;
    m.pick=b.dataset.pick;
    $("choice").close();
    text("result",R.reveal(m));
    dirtied();
  };
  function exportText(full) {
    stop();
    const m=mark()||R.fresh(f);
    text("copyTitle",full?"Review card":"Timing for an agent");
    text("scope",full?"Includes your text and any revealed order. Check it before sharing.":
      "Addresses only. No file name, personal notes or readings. Check it before sharing.");
    $("out").value=full?R.card(film,m):R.timing(film,m);
    text("copied","");
    $("copy").showModal();
  }
  // A correction lives in a draft until the viewer asks for a separate copy.
  const review=$("review"), pair=[$("outgoing"),$("incoming")];
  let draft=null, cursor=1, history=[], origin=null;
  function reviewState(info="") {
    const point=R.address(draft,cursor), on=point.start===cursor;
    const prev=draft.starts[point.shot-(on?2:1)];
    $("priorCut").disabled=!prev;
    $("laterCut").disabled=point.next===null;
    $("backOne").disabled=cursor<=1;
    $("forthOne").disabled=cursor>=draft.end-1;
    $("undoCut").disabled=!history.length;
    $("keepCuts").disabled=JSON.stringify(draft.starts)===JSON.stringify(film.starts);
    text("changeStart",on?"Remove cut":"Add cut");
    text("reviewCount",(draft.starts.length-1)+" cuts · "+draft.fps+" fps");
    text("fromLabel","F"+(cursor-1));
    text("toLabel","F"+cursor);
    text("reviewMsg",info||(on?"Shot "+(point.shot-1)+" to "+point.shot:"Inside shot "+point.shot));
  }
  function loadSide(i) {
    if(!draft || !review.open || !pair[i].readyState)return;
    const at=(cursor-1+i+.25)/rate;
    pair[i].currentTime=Math.min(at,pair[i].duration-.0001);
  }
  for(const [i,v] of pair.entries()){
    v.onloadedmetadata=()=>loadSide(i);
    v.onseeked=()=>{
      if(!draft || !review.open || v.seeking || Math.abs(v.currentTime*rate-(cursor-1+i+.25))>.5)return;
      v.style.visibility="visible";
    };
    v.onerror=()=>{
      if(!draft || !v.error)return;
      review.close();
      message("Couldn’t show both pictures. The original map is unchanged.");
    };
  }
  function visitFrame(n,info) {
    if(!draft || !Number.isInteger(n) || n<1 || n>=draft.end)return;
    cursor=n;
    reviewState(info);
    for(const [i,v] of pair.entries()){
      v.style.visibility="hidden";
      loadSide(i);
    }
  }
  function visitCut(direction) {
    const a=R.address(draft,cursor);
    visitFrame(direction>0?a.next:draft.starts[a.shot-(a.start===cursor?2:1)]);
  }
  function correct() {
    if(!draft)return;
    try{
      const next=R.adjust(draft,cursor);
      history.push(cursor);
      draft=next;
      reviewState((R.address(draft,cursor).start===cursor?"Added":"Removed")+" the cut at F"+cursor+".");
    }catch(e){text("reviewMsg",e.message);}
  }
  click("reviewCuts",()=>{
    if(!hasVideo() || film.kind!=="video" || film.end<2)return;
    stop();
    draft=film;
    origin=session;
    history=[];
    review.showModal();
    visitFrame(f || film.starts[1] || 1);
    for(const v of pair)v.src=movieURL;
  });
  function releasePair(){
    draft=origin=null;
    history=[];
    for(const v of pair){
      v.removeAttribute("src");
      v.load();
    }
  }
  review.addEventListener("close",()=>{if(!review.open)releasePair();});
  // The last clicked button may disable itself and return focus to the page.
  window.addEventListener("keydown",e=>{
    if(!review.open||e.altKey||e.ctrlKey||e.metaKey||!draft)return;
    const d=e.key==="ArrowLeft"?-1:e.key==="ArrowRight"?1:0;
    if(d){
      e.preventDefault();
      if(e.shiftKey)visitCut(d);else visitFrame(cursor+d);
    }
    if(e.key.toLowerCase()==="c"&&!e.repeat){e.preventDefault();correct();}
  });
  click("priorCut",()=>visitCut(-1));
  click("laterCut",()=>visitCut(1));
  click("backOne",()=>visitFrame(cursor-1));
  click("forthOne",()=>visitFrame(cursor+1));
  click("changeStart",correct);
  click("undoCut",()=>{
    const n=history.pop();
    if(n===undefined)return;
    draft=R.adjust(draft,n);
    visitFrame(n,"Undid the change at F"+n+".");
  });
  click("quitCuts",()=>review.close());
  click("keepCuts",()=>{
    if(!draft || session!==origin || !hasVideo())return;
    try{
      const doc=R.validate({...session.doc,film:draft});
      const item=added(doc,true);
      item.at=cursor;
      item.selected=session.selected;
      item.option.text="My video · revised "+serial;
      review.close();
      switchTo(item);
      dirtied();
      message("New copy. Marks kept their frames. Save notes to keep this map.");
    }catch(e){text("reviewMsg",e.message);}
  });
  click("card",()=>exportText(true));
  click("brief",()=>exportText(false));
  click("copyNow",async()=>{
    $("out").focus();
    $("out").select();
    try {
      await navigator.clipboard.writeText($("out").value);
      text("copied","Copied.");
    } catch {
      text("copied","Text selected. Use your browser’s copy command.");
    }
  });

  click("save",()=>{
    stop();
    try {
      const data=new Blob([R.encode(session.doc)],{type:"application/json"});
      const link=document.createElement("a");
      link.href=URL.createObjectURL(data);
      link.download="first-light-"+film.name.toLowerCase().replaceAll(" ","-")+
        (film.kind==="drawing"?"-"+film.starts[1]:"")+"-notes.json";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),60000);
      session.dirty=false;
      session.option.text=session.option.text.replace(/ \*$/,"");
      text("saved","Download requested. Check the file before closing.");
    } catch(e) {message(e.message);}
  });
  click("loadNotes",()=>{stop();$("importFile").click();});
  $("importFile").onchange=async e=>{
    const file=e.target.files[0];
    e.target.value="";
    if(!file||busy)return;
    if(file.size>R.maxBytes) return message("The notes exceed 4 MiB.");
    const before=session;
    busy=true;
    try {
      const doc=R.decode(await file.arrayBuffer());
      if(session!==before || document.querySelector("dialog[open]")) return message("View changed. Load the notes again.");
      switchTo(added(doc,true));
    } catch {message("Can’t read these notes. The current version is unchanged.");}
    finally {busy=false;}
  };

  function picker(type) {
    stop();
    mode=type;
    target=film;
    $("file").value="";
    $("cuts").value="";
    $("affirm").checked=false;
    text("loading","");
    text("openTitle",mode==="new"?"Open video":mode==="link"?"Link matching video":"Reopen video");
    text("fileHelp",mode==="new"?
      "Choose a constant frame rate video. The file stays here. Notes include a fingerprint so you can link it again.":
      mode==="link"?"A matching duration alone can’t identify an edit. Your video gets a fresh set of notes.":
      "Select the same video. We check the bytes before showing earlier notes over a picture.");
    show("parameters",mode==="new");
    show("confirmPrint",mode==="link");
    $("picker").showModal();
  }
  function duration(url,signal) {
    return new Promise((resolve,reject)=>{
      const probe=document.createElement("video");
      let timer;
      function finish(ok) {
        clearTimeout(timer);
        signal.removeEventListener("abort",failed);
        probe.onloadedmetadata=probe.onerror=null;
        const value=probe.duration;
        const valid=probe.videoWidth>0 && probe.videoHeight>0 && Number.isFinite(value) && value>0;
        probe.removeAttribute("src");
        probe.load();
        if(ok && valid)resolve(value);
        else reject(new Error("Choose a video this browser can play."));
      }
      function failed(){finish(false);}
      timer=setTimeout(failed,20000);
      signal.addEventListener("abort",failed,{once:true});
      probe.preload="metadata";
      probe.onloadedmetadata=()=>finish(true);
      probe.onerror=failed;
      probe.src=url;
    });
  }
  function unlock() {
    for (const el of ["accept","file","rate","affirm","cuts"])$(el).disabled=false;
  }
  function cancel() {
    request?.abort();
    request=null;
    unlock();
    $("file").value="";
  }
  $("picker").addEventListener("cancel",cancel);
  $("picker").addEventListener("close",cancel);
  click("accept", async()=>{
    const file=$("file").files[0];
    if(!file || !file.size || file.size>PrintIdentity.MAX_BYTES)
      return text("loading","Select a video up to 64 GiB.");
    if(mode==="link" && !$("affirm").checked) return text("loading","Check that this is the matching edit first.");
    const job=new AbortController();
    request=job;
    for (const el of ["accept","file","rate","affirm","cuts"])$(el).disabled=true;
    let url=URL.createObjectURL(file);
    try {
      text("loading","Reading video…");
      const d=await duration(url,job.signal);
      if(request!==job)return;
      const newVideo=mode==="new";
      const rateName=newVideo?R.rates[Number($("rate").value)]:target.fps;
      const hz=R.fps(rateName);
      const end=Math.round(d*hz);
      if(!newVideo && end!==target.end)
        throw new Error("Duration mismatch. Expected "+target.end+" frames at "+rateName+" fps.");
      const starts=newVideo?R.parseStarts($("cuts").value):null;
      if(newVideo)R.personal(null,rateName,end,starts);
      const identity=await PrintIdentity.digest(file,{signal:job.signal,
        onProgress:({loaded,total})=>text("loading","Checking file · "+Math.floor(100*loaded/total)+"%")});
      if(request!==job || ! $("picker").open || film!==target) return;
      if(mode==="restore" && identity!==target.media)
        throw new Error("Different video. Earlier notes were kept separate.");
      const which=mode==="restore"?session:added(R.book(newVideo?
        R.personal(identity,rateName,end,starts):R.edition(target.name,identity)));
      $("picker").close();
      switchTo(which,url);
      url=null;
    } catch(e) {
      if(!job.signal.aborted) text("loading",e.message);
    } finally {
      if(url)URL.revokeObjectURL(url);
      if(request===job){request=null;unlock();}
    }
  });
  click("open",()=>picker("new"));
  click("link",()=>picker(film.media?"restore":"link"));
  click("detach",()=>{
    closeMovie();
    layout();
    message("Video closed. Your notes are still here.");
  });
  click("help",()=>{stop();$("tips").showModal();});
  for(const b of document.querySelectorAll("button.close")) b.onclick=()=>b.closest("dialog").close();

  window.addEventListener("keydown",e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||document.querySelector("dialog[open]")||
      e.target.closest("input,textarea,select,video,[contenteditable]"))return;
    const dir=e.key==="ArrowRight"?1:e.key==="ArrowLeft"?-1:0;
    if(dir){e.preventDefault(); if(e.shiftKey)shot(dir);else step(dir);}
    if(e.code==="Space" && !e.target.closest("button,summary")){e.preventDefault();if(!e.repeat)toggle();}
    if(e.key.toLowerCase()==="m" && !e.repeat){e.preventDefault();pinHere();}
  });
  window.addEventListener("beforeunload",e=>{
    if(copies.some(item=>item.dirty)) {e.preventDefault();e.returnValue=true;}
  });
  document.addEventListener("visibilitychange",()=>{if(document.hidden)stop();});
  switchTo(versions.get(72));
})();
