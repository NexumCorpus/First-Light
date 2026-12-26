// The paper cut is authoritative for addresses. A video element is a preview.
(() => {
  "use strict";
  const {films, digest} = FirstLightRegister;
  const rates = [12, 15, "24000/1001", 24, 25, "30000/1001", 30, 48, 50, "60000/1001", 60, 120];
  const textFields = ["note", "evidence", "question", "first", "second"];
  const maxMarks = 120;
  const maxCuts = 5000;
  const maxText = 2000;
  const maxBytes = 4 * 1024 ** 2;

  function fps(rate) {
    if (!rates.includes(rate)) throw new Error("Choose one of the listed frame rates.");
    if (typeof rate === "number") return rate;
    const [n,d] = rate.split("/");
    return Number(n) / Number(d);
  }

  function crossing(join) {
    if (![60,72,84].includes(join)) throw new Error("Unknown version of Last train.");
    return {kind:"drawing", name:"Last train", source:"last-train/1",
      fps:24, end:252, starts:[0,join,132,192],
      movements:[[1,"Harbour"],[2,"Signal"],[3,"Windows"],[4,"Home"]]};
  }
  function edition(name, media=null) {
    if (typeof name!=="string" || !Object.hasOwn(films,name)) throw new Error("Unknown map.");
    const {fps,end,starts,movements} = films[name];
    return {kind:"map", name, source:digest, fps, end, starts, movements, media};
  }
  function personal(media, rate, end, starts) {
    if (!Number.isSafeInteger(end) || end<1 || end>Math.ceil(fps(rate)*43200))
      throw new Error("Choose a video no longer than twelve hours.");
    if (!Array.isArray(starts) || starts.length>maxCuts || starts[0]!==0 ||
        starts.some((n,i)=>!Number.isInteger(n) || n>=end || (i && n<=starts[i-1])))
      throw new Error("Use increasing frame numbers inside the video. Limit 5,000 shots.");
    return {kind:"video", name:"My video", source:"local/1", fps:rate, end, starts,
      movements:[[1,"Local video"]], media};
  }
  function adjust(film, frame) {
    if (film.kind!=="video" || !Number.isInteger(frame) || frame<=0 || frame>=film.end)
      throw new Error("Only interior frames of your own video can change.");
    const starts=film.starts.slice(), here=address(film,frame);
    if(here.start===frame) starts.splice(here.shot-1,1);
    else starts.splice(here.shot,0,frame);
    return personal(film.media,film.fps,film.end,starts);
  }
  function parseStarts(source) {
    if (source.length>60000) throw new Error("Shot list is too long.");
    const items = source.trim() ? source.trim().split(/[,\s]+/) : [];
    if (items.some(s=>!/^(0|[1-9]\d{0,7})$/.test(s))) throw new Error("Use whole frame numbers separated by spaces or commas.");
    if (items[0]!=="0") items.unshift("0");
    return items.map(Number);
  }
  function address(film, frame) {
    if (!Number.isInteger(frame) || frame<0 || frame>=film.end) throw new Error("Frame outside the cut.");
    const a = film.starts;
    let lo=0, hi=a.length;
    while(hi-lo>1) {
      const mid=(lo+hi)>>1;
      if(a[mid]<=frame) lo=mid;
      else hi=mid;
    }
    const shot=lo+1;
    const start=a[lo];
    const next=a[shot]??null;
    let m=0;
    while (film.movements[m+1]?.[0]<=shot) m++;
    const [first,name]=film.movements[m];
    return {frame,shot,start,end:next??film.end,into:frame-start,next,
      movement:m+1,name,intoMovement:frame-a[first-1]};
  }

  function fresh(frame) {
    return {frame,related:null,note:"",evidence:"",question:"",first:"",second:"",order:null,pick:null};
  }
  function book(film) {
    return {schema:"first-light.notes/1",film,marks:[]};
  }
  function check(ok) {
    if(!ok) throw new Error("Invalid or incompatible notes. Nothing changed.");
  }
  function exact(x, keys) {
    check(x && typeof x==="object" && !Array.isArray(x) &&
      Object.keys(x).length===keys.length && keys.every(k=>Object.hasOwn(x,k)));
  }
  function ownMedia(s) {
    check(typeof s==="string" && /^fl-tree-sha256-v1:4194304:[1-9][0-9]{0,10}:[a-f0-9]{64}$/.test(s)
      && Number(s.split(":")[2])<=PrintIdentity.MAX_BYTES);
    return s;
  }
  function validate(payload) {
    exact(payload,["schema","film","marks"]);
    check(payload.schema==="first-light.notes/1");
    const {film:f,marks}=payload;
    check(f && Array.isArray(marks) && marks.length<=maxMarks);
    let film;
    if (f.kind==="drawing") film=crossing(f.starts?.[1]);
    else if (f.kind==="map") film=edition(f.name,f.media===null?null:ownMedia(f.media));
    else if (f.kind==="video") film=personal(ownMedia(f.media),f.fps,f.end,f.starts);
    else check(false);
    const fields=Object.keys(film);
    exact(f,fields);
    for (const k of fields) check(JSON.stringify(f[k])===JSON.stringify(film[k]));
    const out=book(film), seen=new Set();
    for(const entry of marks) {
      const z=fresh(entry?.frame);
      exact(entry,Object.keys(z));
      address(film,entry.frame);
      check(!seen.has(entry.frame));
      seen.add(entry.frame);
      if (entry.related!==null) {
        address(film,entry.related);
        check(entry.frame!==entry.related);
      }
      for(const k of textFields) {
        const s=entry[k];
        check(typeof s==="string" && s.length<=maxText && !/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069\uD800-\uDFFF]/u.test(s));
      }
      const {order,pick}=entry;
      check((order===null && pick===null) ||
        (["12","21"].includes(order) && ["A","B","neither"].includes(pick) &&
        entry.first.trim() && entry.second.trim() && entry.first.trim()!==entry.second.trim()));
      for (const k of Object.keys(z)) z[k]=entry[k];
      out.marks.push(z);
    }
    return out;
  }
  function encode(doc) {
    const json=JSON.stringify(validate(doc),null,2);
    if (new TextEncoder().encode(json).length>maxBytes) throw new Error("The notes exceed 4 MiB.");
    return json;
  }
  function decode(bytes) {
    if (bytes.byteLength>maxBytes) throw new Error("The notes exceed 4 MiB.");
    try {
      const doc=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
      return validate(doc);
    } catch {throw new Error("Invalid or incompatible notes. Nothing changed.");}
  }
  function reveal(mark) {
    if (!mark.order || !mark.pick) return "";
    return "A was the " + (mark.order==="12"?"first":"second") +
      " reading. B was the " + (mark.order==="12"?"second":"first") +
      " reading. Picked " + mark.pick + ".";
  }
  function timing(film,mark) {
    const numbers=[mark.frame];
    if (mark.related!==null) numbers.push(mark.related);
    const marks=numbers.map(f=>address(film,f));
    const msg=["First Light · "+film.name+" · "+film.fps+" fps · "+film.end+" frames",
      "Frames count from 0. Shot ends are exclusive. No video or audio attached."];
    if(film.kind==="drawing") msg.push("Last train · first cut at frame "+film.starts[1]+".");
    if(film.kind==="map") msg.push("Map SHA-256 "+film.source);
    if(film.kind==="video") msg.push("Local shot map. Check the cuts and frame rate. Preview timing is approximate.");
    for(const [i,x] of marks.entries()) {
      msg.push((i?"B":"A")+" · frame "+x.frame+" · shot "+x.shot+" ["+x.start+", "+x.end+
        ") · "+x.name+" +"+x.intoMovement+"f · "+(x.next===null?"last shot":"next cut in "+(x.next-x.frame)+"f"));
    }
    if(marks.length===2 && marks.every(m=>m.next!==null)){
      const [a,b]=marks.map(m=>m.next-m.frame);
      msg.push("Wait to next cut (B minus A) = "+(b-a)+" frames.");
    }
    if(film.kind==="map") {
      msg.push("https://github.com/NexumCorpus/First-Light/blob/main/cuts.json");
      msg.push("Trace query · "+JSON.stringify({film:film.name,frames:numbers}));
    }
    return msg.join("\n");
  }
  function card(film,mark) {
    const lines=[timing(film,mark),""];
    for (const [key,label] of [["note","Reading"],["evidence","Evidence"],["question","Question"],
                               ["first","First"],["second","Second"]]) {
      if (mark[key].trim()) lines.push(label+"\n"+mark[key].trim());
    }
    if (mark.pick) lines.push(reveal(mark));
    return lines.join("\n").trim();
  }
  globalThis.Review = Object.freeze({rates,textFields,maxMarks,maxText,maxBytes,fps,crossing,
    edition,personal,adjust,parseStarts,address,fresh,book,validate,encode,decode,reveal,timing,card});
})();
