// Last train. Four shots, one movable cut. All scenery is drawn here.
// Frames 60..83 are alternate handles. Neither shot retimes when the join moves.
(() => {
  "use strict";
  const W = 960, H = 540, X = 605, Y = 184;
  const tau = Math.PI * 2;
  const night = "#0e1725", ink = "#151b29", brass = "#ffc479";
  const {sin, cos, abs, floor} = Math;
  let c;
  const cache = new Map();

  function seed(n) {
    return () => {
      n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
      return n / 4294967296;
    };
  }
  function layer(key, w, h, fn) {
    if (cache.has(key)) return cache.get(key);
    const surface = document.createElement("canvas");
    surface.width = w;
    surface.height = h;
    const previous = c;
    c = surface.getContext("2d");
    fn();
    c = previous;
    cache.set(key, surface);
    return surface;
  }
  function rect(color, x, y, w, h) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function path(points) {
    c.beginPath();
    c.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  }
  function stroke(color, width, ...points) {
    path(points);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }
  function shape(color, ...points) {
    path(points);
    c.fillStyle = color;
    c.fill();
  }
  function disk(color, x, y, r) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, tau);
    c.fill();
  }
  function gradient(g, stops) {
    for (const [where, color] of stops) g.addColorStop(where, color);
    return g;
  }
  function sky(y, stops) {
    return gradient(c.createLinearGradient(0, 0, 0, y), stops);
  }
  function glow(color, x, y, r, strength) {
    const g = gradient(c.createRadialGradient(x, y, 0, x, y, r),
      [[0, color], [1, color + "00"]]);
    c.save();
    c.globalAlpha *= strength;
    rect(g, x - r, y - r, 2 * r, 2 * r);
    c.restore();
  }

  function grain() {
    const paper = layer("paper", 512, 512, () => {
      const rnd = seed(246), im = c.createImageData(512, 512);
      for (let i = 0; i < im.data.length; i += 4) {
        im.data[i] = im.data[i+1] = im.data[i+2] = rnd() > .52 ? 255 : 0;
        im.data[i+3] = rnd() * 19;
      }
      c.putImageData(im, 0, 0);
    });
    rect(c.createPattern(paper, "repeat"), 0, 0, W, H);
    const rim = gradient(c.createRadialGradient(502, 274, 130, 502, 274, 608),
      [[0, "#06092300"], [.75, "#06092313"], [1, "#06092368"]]);
    rect(rim, 0, 0, W, H);
  }

  function headland(color, y, scale, n, w) {
    const rnd = seed(n);
    const land = [-4, H];
    for (let x = -4; x <= w + 8; x += 4) {
      const h = .67 * cos(x/157 + n) + .26 * sin(x/48 + n) +
        .14 * cos(x/21 + n) + .057 * sin(x/9 + n) + .039 * rnd();
      land.push(x, y + scale * h);
    }
    shape(color, ...land, w + 8, H);
  }
  function port(x, y, s, color) {
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    for (let i = 0; i < 3; i++) {
      rect(color, -1, -68, 3, 69);
      rect(color, 19, -43, 3, 44);
      rect(color, -16, -47, 64, 3);
      rect(color, -17, -50, 12, 8);
      stroke(color, 1, -13, -46, 0, -66, 46, -46);
      stroke(color, 1, 0, -21, 20, -42, 0, -42, 20, -18);
      rect(color, 35, -46, .8, 23);
      c.translate(54, 0);
      c.scale(.85,.85);
    }
    c.restore();
  }
  function skyPlate(dusk) {
    const rng = seed(702);
    rect(sky(H, dusk ? [[0, "#0d1f3c"], [.38, "#4d618a"], [.53, "#ca7882"], [.62, "#f79362"]] :
      [[0, "#376382"], [.22, "#a896a7"], [.42, "#ffb784"], [.57, "#ffdf9d"]]), 0, 0, W+60, H);
    if (dusk) {
      for (let i=0; i<118; i++) disk("#fffbdf8c", rng()*1000, rng()*189, .18+rng()*.8);
    } else {
      glow("#ffc56e", X, Y, 298, .67);
      glow("#fff3a0", X, Y, 126, .6);
      disk("#fff3bc", X, Y, 59);
      disk(sky(248, [[.45,"#fffed2"], [.8,"#ffeca7"], [1,"#ffaf61"]]), X, Y, 57);
    }
    for (let i=0; i<22; i++) {
      const a=rng()*1200-180, y=rng()*256+8, w=rng()*228+20, h=rng()*9;
      if (a < 675 && a+w > 536 && y < 216 && y > 114) continue;
      shape(dusk?"#50446a83":"#ffdbb544", a,y, a+w*.27,y-h*.38, a+w*.55,y-h, a+w,y+1,
        a+w*.45,y+h*.21, a+w*.3,y+h*.17);
      rect(dusk?"#f2868150":"#ffd9958c", a+6, y+2, w*.8, .6+rng());
    }
    headland(dusk?"#9d627a":"#d58176", 274, 48, 31, 1020);
    headland(dusk?"#594865":"#a45e64", 299, 41, 43, 1020);
    headland(dusk?"#333955":"#66506a", 313, 25, 50, 1020);
    const stone = dusk?"#232d4b":"#484463";
    for (let x=0; x<1020; x+=4) {
      const h=rng()*(rng()>.94?45:13)+3;
      rect(stone,x,321-h,5+rng()*14,h+1);
      if (rng()>.65) rect(dusk?"#ffbc75":"#ffc077c2",x,319-h*.45,2,.9);
    }
    port(136, 321, 1.05, stone);
    port(830, 321, .76, stone);
    rect(gradient(c.createLinearGradient(0, 322, 0, H), dusk ?
      [[0,"#50517b"],[.34,"#263b5a"],[1,"#0d1d32"]] :
      [[0,"#df8877"],[.23,"#9e7185"],[.55,"#616284"],[1,"#283b5a"]]),0,322,1020,H);
    for (let i=0; i<680; i++) {
      const x=rng()*1020,y=322+rng()*218;
      rect(rng()>.56?"#fdd89c30":"#00093723",x,y,rng()*(y-250)*.14, .35+rng());
    }
    rect(dusk?"#ff8b68":"#ffd892",0,322,1020,1);
    if (dusk) disk("#fff9db", 766, 113, 2.3);
  }
  function birds(t, x, y, s) {
    for (let i=0;i<5;i++) {
      const xx=x + i*25*s - t*(1.03+i*.03);
      const yy=y - abs(2-i)*12*s + 4*sin(t*.067+i);
      const a=s*(3.4+4.6*sin(t*.24+i*3));
      stroke("#252035",s*1.35,xx-s*9,yy-a,xx-s*4,yy-a,xx,yy,xx+s*5,yy-a,xx+s*9,yy-a);
    }
  }
  function sea(t, dusk=false) {
    const bg=layer(dusk?"late":"early",1020,H,()=>skyPlate(dusk));
    const d=floor(t*(dusk?.026:.077));
    c.drawImage(bg,-d,0);
    const rng=seed(207);
    for (let i=0;i<230;i++) {
      const y=323+rng()*(dusk?215:160);
      const x= (dusk?[143,359,627,891][i%4]:X) + (rng()-.5)*(y-305)*(dusk?.6:1.6)
        + (rng()-.5)*(dusk?20:100) - d;
      const shine = .52 + .45*cos(t*.15 + rng()*130);
      c.globalAlpha=shine*(dusk?.75:.9);
      rect(i%3||dusk?"#ffbf71":"#fffac4",x,y+cos(i+t*.134),shine*(y-257)*.14,1.4);
    }
    c.globalAlpha=1;
  }

  function hillside() {
    const rnd=seed(933);
    headland("#343048",470,32,26,1520);
    for (let level=0;level<3;level++) {
      for(let i=-50;i<1520;i+=28+rnd()*28) {
        const top=437+level*42+sin(i/104)*27 - rnd()*25 + 22*sin(i/224);
        const width=41+rnd()*40;
        const col=["#38304a","#21253c","#171f32"][level];
        rect(col,i,top,width,180);
        shape(level===0?"#58405a":"#302841",i-7,top,i+6,top-9,i+width-11,top-9,i+width+6,top);
        rect("#f09c7080",i-7,top,width+13,1);
        if(rnd()>.55) {
          rect(col,i+16,top-32,1.4,26);
          rect(col,i+8,top-31,16,1);
          rect(col,i+8,top-27,13,1);
        }
        for(let j=4;j<width-9;j+=10) {
          rect(rnd()>.67?"#ffbf70":"#181b33",i+j,top+7,6,7);
          rect("#17172f88",i+j+2.5,top+7,1,7);
        }
      }
    }
  }

  function wires(t) {
    for (let i=-1;i<5;i++) {
      const x=70+i*570-6.87*t;
      const y=104+sin(i)*12;
      const next=104+sin(i+1)*12;
      for(const [low,sag,w] of [[0,43,1.7],[8,46,1.4],[67,64,1],[84,68,2]]) {
        c.beginPath();
        c.moveTo(x,y+low);
        c.quadraticCurveTo(x+285,y+low+sag,x+570,next+low);
        c.strokeStyle="#242036";
        c.lineWidth=w;
        c.stroke();
      }
      rect(ink,x-5,y-20,11,H);
      rect("#805264",x+6,y-20,1.8,H);
      for(const y1 of [y,y+76]) {
        rect(ink,x-40,y1,80,5);
        stroke(ink,2,x-32,y1,x,y1+23,x+32,y1);
        for(const xx of [-34,-19,18,33]) {
          rect(ink,x+xx-2,y1-8,4,8);
          rect(ink,x+xx-3,y1-6,6,2);
        }
      }
    }
  }
  function signal(t) {
    c.save();
    c.translate(X-3.7*(t-72), Y+.42*(t-72));
    c.scale(1+(t-72)*.003, 1+(t-72)*.003);
    rect("#222036",-22,146,44,330);
    rect("#4e4357",-19,146,4,330);
    rect("#11172a",14,146,8,330);
    for (let i=-44; i<65; i+=96) {
      rect("#21243b",i,197,4,238);
    }
    for (let i=207;i<442;i+=27) rect("#171b30",-44,i,107,4);
    c.fillStyle="#111526";
    c.beginPath();
    c.roundRect(-80,-94,182,307,82);
    c.fill();
    c.fillStyle=gradient(c.createLinearGradient(-95,0,95,0),
      [[0,"#dd885b"],[.032,"#514252"],[.14,"#313044"],[.99,"#161c30"],[1,"#855361"]]);
    c.beginPath();
    c.roundRect(-92,-95,184,308,84);
    c.fill();
    for(const [yy,r] of [[126,44],[0,73]]) {
      disk("#715465",0,yy+2,r+6);
      disk("#0a1120",0,yy,r+6);
      disk("#242235",0,yy,r-2);
      disk("#11182b",0,yy,r-8);
      c.beginPath();
      c.arc(0,yy,r+6,Math.PI*1.035,Math.PI*1.965);
      c.strokeStyle="#0b1325";
      c.lineWidth=9;
      c.stroke();
      c.beginPath();
      c.arc(-1,yy-7,r+6,Math.PI*1.08,Math.PI*1.5);
      c.strokeStyle="#b4756c";
      c.lineWidth=1.8;
      c.stroke();
    }
    for(const x of [-74,74]) {
      for(const y of [38,89,148]) {
        disk("#0c1220",x,y,4);
        disk("#876568",x-1,y-1,2.5);
      }
    }
    glow("#ff5717",0,0,129,.52);
    const orange=gradient(c.createRadialGradient(0,1,0,0,0,59),
      [[0,"#ffe8aa"],[.61,"#ffb33f"],[.94,"#ff6623"],[1,"#ff471a"]]);
    disk(orange,0,0,59);
    for(let y=-56;y<58;y+=4) {
      const d=Math.sqrt(58*58-y*y);
      rect("#ffebad66",-d,y,d*2,1.1);
      rect("#ff21082c",-d,y+2,d*2,1);
    }
    glow("#fb7629",0,0,114,.32);
    disk("#1f3140",0,126,32);
    shape("#465066",-28,114, -16,101, 3,98, 15,103, -27,121);
    c.restore();
  }
  function crossing(t,join) {
    sea(t);
    birds(t,418,131,.82);
    c.drawImage(layer("village",1520,H,hillside),-floor(t*3.25),0);
    wires(t);
    if (t>=join) signal(t);
    // Both views share the same moving steelwork and the same time base.
    rect(ink,0,474,W,9);
    rect("#c57363",0,474,W,1.5);
    rect(night,0,513,W,27);
    for (let x=300-18*t;x<W;x+=307) {
      if (x> -20) rect(ink,x,473,13,50);
    }
    c.save();
    c.translate(X+(72-t)*53,0);
    c.transform(1,0,-.09,1,15,0);
    rect("#1c1a2b",-145,0,283,H);
    rect("#402f3a",-143,0,4,H);
    rect(night,80,0,59,H);
    rect("#694657",74,0,5,H);
    rect("#0d1422",-124,0,18,H);
    for(let y=36;y<H;y+=96) {
      disk("#101422",-74,y,10);
      disk("#463347",-74,y-3,8);
    }
    c.restore();
  }

  // A close pass. The reflected town slides at a different speed to the seats.
  function passenger(x,y,h,scale,style) {
    c.save();
    c.translate(x,y);
    c.scale(style===2?-scale:scale,scale);
    c.fillStyle="#261d31";
    c.beginPath();
    c.moveTo(-56,h);
    c.bezierCurveTo(-58,78,-47,57,-12,49);
    c.lineTo(-11,28);
    c.bezierCurveTo(-41,8,-28,-34,-8,-36);
    c.bezierCurveTo(13,-46,30,-23,24,-9);
    c.lineTo(32,5);
    c.lineTo(25,7);
    c.quadraticCurveTo(25,27,11,26);
    c.lineTo(8,46);
    c.bezierCurveTo(44,54,42,83,56,h);
    c.fill();
    if (style===1) {
      disk("#211c2e",-21,-26,17);
      shape("#211c2e",-20,-42,-38,13,-45,37,-46,78,-15,63,-9,16,20,-24,27,-14,18,-42);
      stroke("#ed89503d",1,-21,-39,-30,10,-37,21,-40,40);
    } else if(style===2) {
      shape("#211c2e",-31,-25,-18,-46,20,-43,26,-21,47,-14,21,-13,-27,-6);
      shape("#38253a",-13,37,18,34,31,46,39,65,16,69,-37,53);
    } else {
      shape("#181c31",-28,0,-29,-28,-13,-38,9,-45,27,-36,29,-19,10,-18,8,-3,-7,14,-7,23,-24,19);
      stroke("#552d3f",2,13,-11,29,-9,28,-4);
    }
    c.restore();
  }
  function express(t) {
    const f=t-132;
    rect(sky(530,[[0,"#152332"],[.27,"#264253"],[1,"#151426"]]),0,0,W,H);
    rect("#e49b65",0,27,W,4);
    rect("#405467",0,32,W,6);
    rect("#cf553a",0,387,W,45);
    rect("#fd9962",0,395,W,2);
    rect("#0d1123",0,489,W,51);
    const bg=layer("passing",1520,H,hillside);
    for(let i=0;i<8;i++){
      const x=387*i-45-22*f;
      if(x<-361||x>W) continue;
      c.save();
      c.translate(x,0);
      for (const [d,y,color] of [[10,7,"#746173"],[8,4,"#080f20"],[0,0,"#fdd37d"]]) {
        c.beginPath();
        c.roundRect(-d,82-d+y,333+2*d,255+2*d,19+d*.45);
        c.fillStyle=color;
        c.fill();
      }
      c.clip();
      rect(gradient(c.createLinearGradient(0,72,0,341),
        [[0,"#903e44"],[.19,"#fd925a"],[.6,"#ffd67d"],[1,"#994550"]]),0,68,335,281);
      rect("#ffe5ac",48,92,220,8);
      rect("#572039",0,106,335,7);
      for(let j=0;j<3;j++){
        const u=45+j*107;
        stroke("#562337",3,u,108,u,137,u-10,155,u+10,155,u,137);
      }
      if(i%3===1) passenger(96,220,135,1.19,1+i%2);
      if(i%3!==2) passenger(261,230+(i%3)*13,139,.9,i%3===1?2:0);
      rect("#211d33",0,289,335,54);
      c.globalAlpha=.46;
      c.drawImage(bg,-floor(f*5+x+35),-188);
      c.globalAlpha=1;
      rect("#161c30",158,72,14,270);
      rect("#dc785d",161,72,2,270);
      shape("#ffedd21a", -10,101, 89,71, 294,348, 218,348);
      c.restore();
    }
    rect(night,0,463,W,8);
    for(let x=433-f*94;x<W+150;x+=1367) rect(night,x-33,0,66,H);
  }
  function viaduct(f) {
    sea(f,true);
    birds(f,202,218,.6);
    for(let x=-47;x<W+76;x+=133) {
      rect(ink,x,374,20,166);
      shape(ink,x-18,379,x+38,379,x+20,412,x,412);
      rect("#ed785e46",x+18,406,2,139);
      stroke(ink,4,x,377,x+58,425,x+133,377);
      rect(ink,x+9,266,3,102);
      stroke(ink,1,x+9,266,x+142,266);
      stroke(ink,1,x+9,274,x+142,279);
      stroke(ink,1,x+29,280,x+7,280,x+9,298);
    }
    rect(night,0,365,W,14);
    rect("#755066",0,366,W,2);
    const tail=1052-f*12.7;
    for(let i=0;i<7;i++){
      const x=tail-i*174;
      c.fillStyle="#171e36";
      c.beginPath();
      c.roundRect(x-172,320,170,45,6);
      c.fill();
      rect("#e76b43",x-172,348,170,5);
      rect("#686079",x-162,317,133,4);
      for(let j=0;j<11;j++) {
        const xx=x-162+j*14;
        rect("#ffa865",xx,328,11,13);
        rect("#ffe4a0",xx,328,11,8);
        if((i*13+j*5)%7>3) disk("#4c2d47",xx+4,340,3);
        glow("#ff882d",xx+5,337,27,.14);
      }
    }
    glow("#ff4131",tail-5,350,44,.68);
    disk("#ff4031",tail-5,350,5.5);
    disk("#ffce91",tail-5,350,2.6);
    headland("#111827",537,38,17,W);
    headland("#0b1322",564,64,11,W);
  }

  function draw(canvas, frame, join) {
    if (!Number.isInteger(frame) || frame < 0 || frame >= 252 || ![60,72,84].includes(join)) {
      throw new RangeError("Outside the print.");
    }
    c = canvas.getContext("2d", {alpha:false});
    c.save();
    if (frame < 132) crossing(frame,join);
    else if (frame < 192) express(frame);
    else viaduct(frame-192);
    grain();
    c.restore();
  }
  globalThis.LastTrain = Object.freeze({draw});
})();
