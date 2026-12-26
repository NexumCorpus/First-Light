"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {createHash} = require("node:crypto");
const data = readFileSync(join(__dirname,"..","cuts.json"));
const films = JSON.parse(data);
const digest = createHash("sha256").update(data).digest("hex");
globalThis.FirstLightRegister = {films,digest};
require("./print-identity.js");
require("./notes.js");
const R=Review;
const fileId="fl-tree-sha256-v1:4194304:451:"+("a".repeat(64));
const reopen=doc=>R.decode(Buffer.from(R.encode(doc)));

test("adjust a local map without losing the film or moving the marks",()=>{
  const source=R.personal(fileId,"24000/1001",47,[0,4,8,15,22]);
  const doc=R.book(source);
  const mark=R.fresh(15);
  mark.related=8;
  doc.marks.push(mark);
  let x=R.adjust(source,15);
  assert.deepEqual(x.starts,[0,4,8,22]);
  x=R.adjust(x,14);
  x=R.adjust(x,1);
  x=R.adjust(x,46);
  const copy=reopen({...doc,film:x});
  assert.deepEqual(copy.marks,[mark]);
  assert.deepEqual(copy.film,{...source,starts:[0,1,4,8,14,22,46]});
  assert.deepEqual(doc.film.starts,[0,4,8,15,22]);
  assert.equal(R.address(copy.film,15).start,14);
  assert.equal(R.address(source,15).start,15);
  for(const f of [46,1,14,15])x=R.adjust(x,f);
  assert.deepEqual(source,x);
});
test("fixed editions, the first frame and the end stay fixed",()=>{
  const video=R.personal(fileId,24,47,[0]);
  for (const f of [-1,0,2.1,47,"10",NaN])assert.throws(()=>R.adjust(video,f));
  assert.throws(()=>R.adjust(R.edition("Likeness"),1));
  const large=R.personal(fileId,24,5010,Array.from({length:5000},(_,i)=>i));
  assert.throws(()=>R.adjust(large,5002));
  assert.equal(R.adjust(large,4999).starts.length,4999);
});

test("every map frame, every edge and every movement",()=>{
  let count=0;
  for(const [name,film] of Object.entries(films)){
    const map=R.edition(name);
    assert.deepEqual(reopen(R.book(map)).film,map);
    for(let f=0;f<film.end;f++) {
      count++;
      const got=R.address(map,f);
      const shot=film.starts.filter(n=>n<=f).length;
      const labels=film.movements.filter(([n])=>n<=shot);
      const [first,label]=labels.at(-1);
      const next=film.starts[shot]??null;
      const start=film.starts[shot-1];
      assert.deepEqual(got,{frame:f,shot,start,end:next??film.end,into:f-start,next,
        movement:labels.length,name:label,intoMovement:f-film.starts[first-1]});
    }
    assert.throws(()=>R.address(map,-1));
    assert.throws(()=>R.address(map,film.end));
  }
  assert.equal(count,15232);
});

test("a recut changes only the first join and has its own notes",()=>{
  for(const j of [60,72,84]) {
    const film=R.crossing(j);
    const book=R.book(film);
    book.marks.push(R.fresh(72));
    assert.deepEqual(reopen(book),book);
    assert.equal(R.address(film,j-1).shot,1);
    assert.equal(R.address(film,j).shot,2);
    assert.equal(R.address(film,132).shot,3);
    assert.equal(R.address(film,192).shot,4);
    assert.match(R.timing(film,book.marks[0]),new RegExp("cut at frame "+j));
  }
  assert.throws(()=>R.crossing(73));
});

test("the note stays at frame 191 when the reader looks at 1349",()=>{
  const doc=R.book(R.edition("Likeness"));
  const m={...R.fresh(191),related:1349,note:"Whose voice?",question:"Again?",evidence:"An exchange"};
  doc.marks.push(m,R.fresh(222));
  const restored=reopen(doc);
  const brief=R.timing(restored.film,restored.marks[0]);
  assert.match(brief,/frame 191 · shot 11 \[191, 222\)/);
  assert.match(brief,/frame 1349 · shot 46 \[1349, 1365\)/);
  assert.match(brief,/B minus A\) = -15 frames/);
  assert.doesNotMatch(brief,/Whose|Again|exchange/);
  assert.match(R.card(restored.film,restored.marks[0]),/Whose voice\?/);
  assert.deepEqual(restored,doc);
});

test("both readings and the resolved order travel together",()=>{
  for(const order of ["12","21"]) for(const pick of ["A","B","neither"]){
    const film=R.personal(fileId,"24000/1001",1800,[0,1100]);
    const doc=R.book(film);
    const m={...R.fresh(700),first:"A wave",second:"A wink",order,pick};
    doc.marks.push(m);
    const card=R.card(film,reopen(doc).marks[0]);
    for(const term of ["A wave","A wink","Picked "+pick,"A was the "+(order==="12"?"first":"second")])
      assert.ok(card.includes(term));
    assert.doesNotMatch(card,/fl-tree-sha256/);
    assert.doesNotMatch(R.timing(film,m),/wave|wink|Picked|fl-tree-sha256/);
  }
});

test("saved notes cannot quietly change the register or an address",()=>{
  const b=R.book(R.edition("Order"));
  b.marks.push(R.fresh(42));
  const bad=[
    x=>x.schema="wrong", x=>x.film.source="old", x=>x.film.name="Likeness",
    x=>x.film.starts[2]++, x=>x.film.movements.reverse(), x=>x.film.end++,
    x=>x.film.media="a-path", x=>x.marks.push(x.marks[0]),
    x=>x.marks[0].frame=.5,x=>x.marks[0].frame=x.film.end,x=>x.marks[0].related=42,
    x=>x.marks[0].note=false,x=>x.marks[0].note="a".repeat(2001),
    x=>x.marks[0].note="bad\u202ename",x=>x.marks[0].pick="neither",
    x=>x.marks[0].order="12",x=>x.marks[0].file="ignore",
    x=>x.marks=Array.from({length:121},(_,i)=>R.fresh(i))
  ];
  for(const change of bad){
    const sample=structuredClone(b);
    change(sample);
    assert.throws(()=>R.decode(Buffer.from(JSON.stringify(sample))));
  }
  for(const input of [Buffer.alloc(R.maxBytes+1),Buffer.from([0xff]),Buffer.from("{")])
    assert.throws(()=>R.decode(input));
  assert.deepEqual(reopen(b),b);
});

test("personal footage has a declared rate, sensible duration and ordered cuts",()=>{
  assert.equal(R.fps("30000/1001"),30000/1001);
  assert.deepEqual(R.parseStarts(""),[0]);
  assert.deepEqual(R.parseStarts("4, 9\n15"),[0,4,9,15]);
  for(const s of ["-1","+1","tail","0x10","01","2.2","1e3"])assert.throws(()=>R.parseStarts(s));
  for(const s of [[],[1],[0,7,6],[0,7,7],[0,24],[0,true]])assert.throws(()=>R.personal(fileId,24,24,s));
  const doc=R.book(R.personal(fileId,24,24,[0]));
  doc.marks.push(R.fresh(23));
  assert.deepEqual(reopen(doc),doc);
  doc.film.fps="24";
  assert.throws(()=>reopen(doc));
  doc.film.fps=24;
  doc.film.media=fileId.replace("451","99999999999");
  assert.throws(()=>reopen(doc));
});

test("the longest permitted set of multilingual notes can be saved",()=>{
  const book=R.book(R.crossing(60));
  for(let i=0;i<R.maxMarks;i++){
    const m=R.fresh(i);
    for(const k of R.textFields)m[k]="鳥".repeat(R.maxText-2)+"🌙";
    book.marks.push(m);
  }
  assert.deepEqual(reopen(book),book);
});
