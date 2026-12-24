/* Original foil prints for the study deck. The renderer passes visual parameters,
 * never a question, an answer or an explanation, to this module. */
(function () {
  "use strict";
  const editions = {
    HIDDEN: {
      title: "幻彩星穹", subtitle: "PRISM HIDDEN",
      sky: ["#0b0620","#24114c","#6d2d8e","#f38bb8"],
      metal: ["#c06cf6","#ffe18c","#fff9eb"],
      prism: "rainbow",
      moon: 0.48
    },
    UR:  {title:"星海回响", subtitle:"TIDAL ECLIPSE", sky:["#090e29","#173c78","#508da9","#ffbf78"], metal:["#9e6336","#ffdf91","#fff5c9"], prism:"gold", moon:0.62},
    SSR: {
      title: "绯月初升", subtitle: "ROSE AURORA",
      sky: ["#220d36","#58215c","#c55b84","#ffcb8c"],
      metal: ["#c77a52","#ffdf99","#fff6dc"],
      prism: "gold",
      moon: 1.14
    },
    SR:  {title:"极光之境", subtitle:"AURORA", sky:["#101637","#283483","#4cacc5","#99f4ea"], metal:["#6a80bd","#a5dcff","#f3fdff"], moon:0.34},
    S:   {title:"翠谷晨星", subtitle:"FIRST LIGHT", sky:["#071e2b","#155453","#48a58c","#ffe6a2"], metal:["#7b9251","#d8eeaf","#fffddb"], moon:0.86},
    R:   {title:"银雾山巅", subtitle:"SILVER MIST", sky:["#121b32","#34476a","#7e9dbb","#ffdbbb"], metal:["#698099","#d3dfeb","#ffffff"], moon:2.35}
  };
  const plates = {
    book: {title:"星页初展",subtitle:"OPEN BOOK",topic:"阅读理解"},
    quill: {title:"墨羽流光",subtitle:"GOLDEN QUILL",topic:"词形变化"},
    letters: {title:"万语星盘",subtitle:"ATLAS OF LETTERS",topic:"词汇与语法"},
    library: {title:"月下书阁",subtitle:"MOONLIT LIBRARY",topic:"文学与名著"},
    letter: {title:"译海来信",subtitle:"AIR MAIL",topic:"翻译与写作"}
  };
  function describe(rank,plate) {return plates[plate] || editions[rank] || editions.S;}
  function selectPlate(topic, type, courseName) {
    const rules=[
      [/翻译|改写|写作|作文|信件|句型|造句|表达|translation|writing/i,"letter"],
      [/词尾|变位|变格|形容词|词形|拼写|笔顺|书法|时态|conjugation/i,"quill"],
      [/文学|名著|小说|诗歌|古诗|作家|文献|戏剧|作品|文艺|literature/i,"library"],
      [/阅读|精读|课文|篇章|段落|文章|阅读理解|reading/i,"book"],
      [/语法|字母|词汇|介词|词性|词组|发音|音标|单词|语音|语义|语序|格与|词法|句法|grammar|vocabulary/i,"letters"]
    ];
    for(const [test,name] of rules) if(test.test(topic||"")) return name;
    if(type==="pattern")return "letter";
    if(type==="preposition")return "letters";
    const course=String(courseName||"");
    for(const [test,name] of rules) if(test.test(course))return name;
    return /语文|英语|德语|日语|法语|外语|汉语|语言|俄语|韩语|西班牙语|中文|english|deutsch/i.test(course+" "+topic)?"book":"sky";
  }
  // A reproducible mix keeps cards recognizable after shuffling or reopening.
  function mix(id, plate, mode) {
    let n=81;
    for(const ch of String(id)) n=(Math.imul(n,31)+ch.codePointAt(0))>>>0;
    n=Math.imul(n^(n>>>13),0x45d9f3b)>>>0;
    const motifs=Object.keys(plates);
    if(mode==="words") plate=motifs[n%5];
    if(mode==="sky") plate="sky";
    if(mode==="mix") plate=[...motifs,"sky"][n%6];
    return {plate, variant:1+((n>>>1)%20)};
  }
  const TAU = Math.PI * 2;
  function surface(key, back=false, size=1024, plate="sky", variant=0, stamp=null) {
    const baseDesc = describe(key, plate);
    const title = (stamp && stamp.title) || baseDesc.title;
    const subtitle = (stamp && stamp.subtitle) || baseDesc.subtitle;
    const badgeLabel = (stamp && stamp.badge) || (key === "HIDDEN" ? "隐藏款" : key);
    const ed = editions[key] || editions.S;
    const {metal:m, moon, prism} = ed;
    // 隐藏款与 SSR 保持专属华贵色盘，不被随机 variant 冲淡高级感
    const keepSignatureSky = key === "HIDDEN" || key === "SSR";
    const baseKeys = ["UR","SSR","SR","S","R"];
    const palette = (variant && !keepSignatureSky) ? baseKeys[(variant-1)%5] : key;
    const sky = (editions[palette] || editions.S).sky;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size*2; // power-of-two textures permit mipmaps even in WebGL 1
    const p = c.getContext("2d");
    p.scale(c.width/1000, c.height/1440);
    p.lineJoin="round";
    let seed = 1902 + variant * 673;
    const rand = () => (seed = (1664525*seed+1013904223)>>>0)/4294967296;
    const grad = (g,colors) => {
      colors.forEach((color,i) => g.addColorStop(i/(colors.length-1),color));
      return g;
    };
    const wash = (y,h,...colors) => grad(p.createLinearGradient(0,y,0,y+h),colors);
    // 隐藏款采用全息棱镜七彩箔边；SSR 采用炫彩流金箔边；其余保持优雅金属箔边
    const gold = prism === "rainbow"
      ? grad(p.createLinearGradient(20,90,980,1320),["#ff72c6","#ffe27a","#78f7dc","#79b8ff","#d58cff","#ff93c4","#fff2b8"])
      : prism === "gold"
      ? grad(p.createLinearGradient(30,120,980,1250),["#d98b3e","#fff1b8","#ffaad5","#9cecff","#ffe28a","#c77a42","#fff4cc"])
      : grad(p.createLinearGradient(30,120,980,1250),[m[0],m[2],m[1],m[0],m[2],m[1],m[0],m[2]]);
    function fill(color) {p.fillStyle=color; p.fill();}
    function stroke(color,w=2) {p.strokeStyle=color; p.lineWidth=w; p.stroke();}
    function line(x,y,X,Y,col,w=2) {p.beginPath();p.moveTo(x,y);p.lineTo(X,Y);stroke(col,w);}
    function circle(x,y,r,col,w=0) {
      p.beginPath();p.arc(x,y,r,0,TAU);
      if(w) stroke(col,w); else fill(col);
    }
    function glow(x,y,r,col) {circle(x,y,r,grad(p.createRadialGradient(x,y,0,x,y,r),[col,col.slice(0,7)+"00"]));}
    function star(x,y,r,col,ratio=.25) {
      p.beginPath();
      for(let i=0;i<8;i++){
        const t=i*TAU/8, d=i%2 ? r*ratio:r;
        p.lineTo(x+d*Math.sin(t),y-d*Math.cos(t));
      }
      p.closePath();fill(col);
    }
    function text(str,y,sz,col,spacing,font="Georgia, 'Songti SC', 'Noto Serif CJK SC', serif") {
      p.fillStyle=col;p.font="bold "+sz+"px "+font;
      p.textAlign="center";p.textBaseline="middle";
      const chars=[...str], widths=chars.map(s=>p.measureText(s).width);
      let x=500-(widths.reduce((a,b)=>a+b,0)+(chars.length-1)*spacing)/2;
      chars.forEach((s,i)=>{p.fillText(s,x+widths[i]/2,y);x+=widths[i]+spacing;});
    }
    function ring(x,y,r,n,len) {
      for(let i=0;i<n;i++){
        const t=TAU*i/n, k=i%6?1:2.2;
        const point=d=>[x+d*Math.sin(t),y-d*Math.cos(t)];
        line(...point(r),...point(r+len*k),m[1]+(k===1?"ad":"ff"),k===1?1.4:3);
      }
    }
    function border(d,r,col,w){
      p.beginPath();
      if(p.roundRect) p.roundRect(d,d,1000-2*d,1440-2*d,r);
      else p.rect(d,d,1000-2*d,1440-2*d);
      stroke(col,w);
    }
    // Sky and star chart
    const literary=Object.hasOwn(plates,plate);
    p.fillStyle=back||literary ? wash(0,1440,sky[0],sky[1],sky[0]) : wash(0,915,...sky);
    p.fillRect(0,0,1000,1440);
    // 隐藏款 / SSR 叠加彩色极光霓虹光晕，呈现高阶典藏卡片的昂贵流彩质感
    if(prism === "rainbow") {
      p.save();
      p.globalAlpha = back ? 0.24 : 0.34;
      const aurora = grad(p.createLinearGradient(40,180,960,1180),["#ff5ec4","#ffde73","#64f5dc","#6caeff","#c87dff"]);
      p.fillStyle = aurora;
      p.beginPath();
      p.ellipse(500,560,490,340,-0.32,0,TAU);
      p.fill();
      p.restore();
    } else if(prism === "gold") {
      p.save();
      p.globalAlpha = back ? 0.14 : 0.22;
      const sheen = grad(p.createLinearGradient(80,220,920,1080),["#ffd57a","#ff9ac9","#8ae8ff","#ffe599"]);
      p.fillStyle = sheen;
      p.beginPath();
      p.ellipse(500,580,440,300,0.28,0,TAU);
      p.fill();
      p.restore();
    }
    for(let i=0;i<950;i++){
      const x=rand()*1000, y=rand()*(back||literary?1440:907), r=rand()**5;
      const sparkCol = prism === "rainbow"
        ? ["#ffe699","#ff9ee0","#8cf7ea","#9ecbff","#ffffff"][i%5]
        : m[2];
      circle(x,y,.6+1.85*r,sparkCol+(i%3?"84":"dd"));
      if(i%36===0) star(x,y,4+r*10,sparkCol);
    }
    // Gold-leaf cartouche with four fan-shaped corners
    function frame() {
      border(15,60,gold,8);border(27,49,gold,2);
      border(48,32,gold,3);
      for(const i of [-1,1]) for(const j of [-1,1]) {
        p.save();p.translate(i<0?1000:0,j<0?1440:0);p.scale(i,j);
        p.beginPath();p.moveTo(48,245);p.lineTo(48,80);p.quadraticCurveTo(48,48,80,48);p.lineTo(245,48);
        p.quadraticCurveTo(93,93,48,245);fill(sky[0]);stroke(m[1],3);
        for(let t=0;t<=12;t++) {
          const a=t/12*Math.PI/2;
          line(64,64,64+Math.cos(a)*(120-62*Math.sin(a*2)),64+Math.sin(a)*(120-62*Math.sin(a*2)),m[1],1.6);
        }
        star(91,91,23,m[2]);circle(48,245,7,m[1]);circle(245,48,7,m[1]);
        p.restore();
      }
      for(const x of [48,952]) {
        line(x,290,x,1150,m[2],2);
        for(const y of [590,720,850]) {
          circle(x,y,12,sky[0]);circle(x,y,12,m[1],2);star(x,y,8,m[2]);
        }
      }
    }
    // Five letterpress illustrations. Keep the title/rank band and outer rim
    // identical across collections, but draw each plate from its own paths.
    function literaryPlate() {
      const ink=sky[0], paper=m[2];
      function shape(d,color,outline,width=2) {
        const path=new Path2D(d);
        if(color){p.fillStyle=color;p.fill(path);}
        if(outline){p.strokeStyle=outline;p.lineWidth=width;p.stroke(path);}
      }
      function type(ch,x,y,size,angle=0,col=paper){
        p.save();p.translate(x,y);p.rotate(angle);
        p.fillStyle=col;p.textAlign="center";p.textBaseline="middle";
        p.font="italic "+size+"px Georgia, 'Songti SC', 'Times New Roman', serif";
        p.fillText(ch,0,0);p.restore();
      }
      function moonDisc(x,y,r) {
        glow(x,y,r*1.8,m[1]+"88");
        circle(x,y,r,wash(y-r,r*2,paper,m[1],m[0]));
        p.save();p.clip();circle(x+.48*r,y-.45*r,r*.92,ink);
        star(x+.36*r,y-.36*r,r*.21,paper);p.restore();circle(x,y,r,paper,2);
      }
      function openingBook(){
        // Two mirrored sections of paper, individually curved towards the spine.
        p.save();p.translate(500,828);
        for(const s of [-1,1]){
          p.save();p.scale(s,1);
          shape("M0 26 Q164 -60 312 -48 L402 142 Q218 98 25 205 L0 205 Z",sky[1],gold,10);
          shape("M0 8 Q146 -63 305 -54 L378 124 Q203 82 18 181 L0 181 Z",m[0],paper,4);
          for(let i=0;i<10;i++)shape("M0 "+(171-i*3)+" Q191 "+(75-i*5)+" 373 "+(119-i*3),null,m[1],2);
          for(let i=0;i<4;i++){
            p.save();p.rotate(-i*.065);
            const page=grad(p.createLinearGradient(0,0,310,0),[m[0],m[1],paper,m[1]]);
            shape("M0 22 Q124 -86 288 -58 L365 87 Q142 38 0 161 Z",i===3?page:paper,ink,2);
            if(i===3){
              for(let j=0;j<9;j++){
                const y=j*12;
                shape("M31 "+(24+y)+" Q151 "+(-52+y)+" "+(266+j*5)+" "+(-36+y),null,m[0]+"aa",2.7);
              }
            }
            p.restore();
          }
          p.restore();
        }
        shape("M-12 147 L12 147 L19 257 L0 238 L-19 257 Z",sky[1],m[1],4);
        p.restore();
      }
      glow(500,626,470,sky[2]+"a8");
      for(const r of [314,351,387])circle(500,629,r,m[1]+"a6",r===351?4:1.7);
      ring(500,629,356,144,10);
      for(let i=0;i<12;i++){
        const a=TAU*i/12;
        star(500+387*Math.sin(a),629+387*Math.cos(a),i%3?9:22,m[2]);
      }
      if(plate==="book"){
        for(let i=0;i<45;i++){
          const x=120+i*17;
          shape("M500 904 Q"+(x*1.22-110)+" 638 "+x+" "+(352+rand()*350),null,m[1]+"43",1.7);
        }
        moonDisc(500,491,114);
        // Gold-powder stream rising from the gutter.
        for(let j=0;j<350;j++){
          const h=rand(),x=500+Math.sin(h*8)*h*244+(rand()-.5)*h*193;
          circle(x,852-584*h,rand()*3.6,paper+"ba");
        }
        for(const [x,y,r] of [[500,755,38],[424,666,21],[568,617,12],[304,543,16],[712,532,24],[649,345,17]]) {
          glow(x,y,55,m[1]+"88");star(x,y,r,paper,.17);
        }
        [["A",252,681,86,-.33],["字",336,400,43,-.17],["Ω",740,646,70,.34],["a",601,719,66,.24],["ß",700,453,68,.4],["é",373,735,56,-.2]].forEach(args=>type(...args));
        openingBook();
        glow(500,830,176,m[2]+"99");
      } else if(plate==="quill"){
        moonDisc(301,478,78);
        // Copperplate strokes behind the nib.
        for(let j=0;j<5;j++){
          p.save();p.translate(0,515+j*60);p.rotate(-.14);
          for(let i=0;i<11;i++){
            p.translate(57,10);
            shape("M93 134 Q126 93 140 117 Q140 135 118 135 C104 112 158 79 145 114 Q140 129 150 134",null,m[1]+"88",2);
          }
          p.restore();
        }
        p.save();p.translate(399,882);p.rotate(.49);
        shape("M0 0 C-49 -313 -236 -552 73 -802 C125 -513 255 -395 15 -165 Z",wash(-790,704,m[2],m[1],m[0]),paper,5);
        shape("M0 0 Q-55 -446 73 -802 C125 -513 255 -395 15 -165 Z",sky[1],m[1],4);
        p.save();p.clip(new Path2D("M0 0 Q-55 -446 73 -802 C125 -513 255 -395 15 -165 Z"));
        for(let i=0;i<43;i++){
          const y=-92-i*15;
          shape("M-40 "+y+" Q130 "+(y-82)+" 175 "+(y-210),null,m[1],i%6===0?7:2);
        }
        p.restore();
        for(let i=0;i<17;i++){
          let y=-221-22*i;
          shape("M"+(-14+i*1.4)+" "+y+" q-65 -63 -63 -118",null,m[0]+"92",2);
        }
        shape("M-2 0 Q-49 -433 73 -802",null,m[2],8);p.restore();
        const bottle=grad(p.createLinearGradient(238,0,516,0),[ink,sky[1],ink,sky[1],ink]);
        shape("M305 839 H462 V882 L522 928 V1042 L496 1061 H268 L243 1042 V928 L305 882 Z",bottle,gold,7);
        shape("M292 823 H475 V862 H292Z",gold,ink,4);
        shape("M267 941 H496 V1028 H267 Z",sky[1],m[1],3);
        star(382,985,32,paper);
        shape("M530 1033 C730 909 735 1064 591 1055 C467 1047 739 912 839 986",null,m[1],5);
        star(826,972,24,paper);
      } else if(plate==="letters"){
        // A type specimen set around a revolving armillary sphere.
        for(const a of [-.71,.71,0]){
          p.beginPath();p.ellipse(500,629,308,138,a,0,TAU);stroke(m[1]+"a8",2.6);
        }
        circle(500,629,177,ink);circle(500,629,177,gold,7);circle(500,629,161,m[1],1.5);
        type("Aa",500,643,184,0,m[2]);star(500,515,22,paper);star(500,748,22,paper);
        const glyphs=["文","ß","Ω","あ","É","字","Ж","ñ","语","æ","ü","λ"];
        glyphs.forEach((ch,i)=>{
          const t=i*TAU/12, x=500+273*Math.sin(t),y=629-273*Math.cos(t);
          circle(x,y,42,sky[0]);circle(x,y,42,gold,3);
          type(ch,x,y+3,49);
        });
        for(let j=0;j<3;j++){
          const x=360+j*140;
          star(x,1068,j===1?24:11,paper);
        }
      } else if(plate==="library"){
        // Observatory window framed by two curved cases, with a reading desk.
        shape("M303 949 V510 Q303 347 500 238 Q697 347 697 510 V949Z",wash(240,740,ink,sky[1],sky[2],sky[3]),gold,10);
        for(let i=0;i<170;i++)circle(335+rand()*330,391+rand()*395,rand()*1.9,m[2]);
        moonDisc(500,493,95);
        for(const s of [1,-1]){
          p.save();p.translate(500,0);p.scale(s,1);
          for(let j=0;j<3;j++)shape("M"+(207+j*22)+" 969 V510 Q"+(206+j*21)+" 324 0 "+(225-j*16),null,m[1],j===1?6:2);
          line(108,388,108,902,m[1],7);
          shape("M0 333 Q121 401 109 469",null,m[1],6);
          line(0,657,202,657,m[1],9);
          shape("M0 863 L65 857 L65 786 L98 731 L128 786 L128 810 L224 782 V945 H0Z",sky[1]);
          shape("M0 898 L34 866 L40 871 L64 847 L115 902 L168 852 L210 901 V963 H0Z",ink);
          p.restore();
        }
        for(const s of [1,-1]){
          p.save();p.translate(500,0);p.scale(s,1);
          shape("M239 1031 V454 L420 353 V1073Z",ink,gold,5);
          for(let j=0;j<5;j++){
            const y=552+j*111;
            p.save();p.translate(241,y);p.transform(1,(j-3)*.09,0,1,0,0);
            for(let i=0;i<7;i++){
              const h=52+rand()*45;
              p.save();p.translate(7+i*24,-h);p.fillStyle=[sky[1],sky[2],m[0],ink][Math.floor(rand()*4)];p.fillRect(0,0,20,h);
              for(const t of [6,11,h-9])line(0,t,20,t,m[1],2);
              p.restore();
            }
            line(0,0,180,0,m[1],7);p.restore();
          }
          p.restore();
        }
        p.save();p.translate(190,436);p.scale(.62,.62);openingBook();p.restore();
      } else if(plate==="letter"){
        moonDisc(349,433,87);
        p.save();p.setLineDash([9,10]);
        shape("M170 742 C-50 515 600 249 538 511 C504 654 318 590 505 512 L677 409",null,paper,3);p.restore();
        p.save();p.translate(632,343);p.rotate(-.23);
        shape("M-55 42 L225 -24 L73 159 L45 81 L4 111 L21 71 Z",m[1],paper,4);
        shape("M4 111 L24 69 L225 -24 L51 73Z",sky[1],paper,2);
        shape("M-55 42 L225 -24 L21 71Z",paper);p.restore();
        // Wax-sealed envelope with engraved edges
        p.save();p.translate(500,842);p.rotate(-.13);
        shape("M-302 -164 H302 V178 H-302Z",wash(-152,338,m[1],paper,m[1]),gold,10);
        shape("M-302 178 L0 -57 L302 178Z",m[1],m[0],3);
        shape("M-302 -164 L0 59 L302 -164Z",paper,m[0],4);
        shape("M-250 -152 L0 34 L250 -152",null,m[0],2);
        shape("M-273 161 L-74 7 M273 161 L74 7",null,m[0],2);
        circle(0,44,68,sky[1]);circle(0,44,56,m[1],4);star(0,44,39,m[2]);p.restore();
        star(776,1020,21,paper);
      }
    }
    if(back){
      // Engine-turned rosette, orbit scale and eight-point compass
      glow(500,720,495,sky[0]);
      for(const y of [48,1392]) for(let k=0;k<17;k++) circle(500,y,245+k*16,m[1]+"44",1.4);
      for(let k=0;k<60;k++){
        p.beginPath();p.ellipse(500,720,397,253,k*Math.PI/60,0,TAU);
        stroke(m[1]+"47",1.5);
      }
      for(const r of [196,207,244,252,399,412,433]) circle(500,720,r,gold,r===399?7:2);
      ring(500,720,415,144,7);
      for(const y of [190,1250]){
        circle(500,y,33,m[1],2);star(500,y,55,m[1]);
        line(312,y,450,y,m[1]);line(550,y,688,y,m[1]);
      }
      for(let i=0;i<8;i++){
        p.save();p.translate(500,720);p.rotate(i*TAU/8);
        const r=i%2 ? 257:386;
        for(const s of [-1,1]){
          p.beginPath();p.moveTo(0,-r);p.lineTo(62*s,-62);p.lineTo(0,0);
          p.closePath();fill(s>0?sky[0]:m[1]);stroke(m[2],2);
        }
        p.restore();
      }
      circle(500,720,114,sky[0]);circle(500,720,114,gold,6);
      circle(500,720,99,m[1],2);
      star(500,680,27,m[2]);
      for(const s of [-1,1]){
        p.save();p.translate(500,740);p.scale(s,1);
        p.beginPath();p.moveTo(0,-15);p.quadraticCurveTo(20,-38,63,-36);p.lineTo(63,17);
        p.quadraticCurveTo(19,18,0,38);p.closePath();fill(m[1]);stroke(m[2],3);
        p.beginPath();p.moveTo(0,44);p.quadraticCurveTo(22,26,74,26);p.lineTo(74,-24);stroke(m[1],4);p.restore();
      }
    } else {
      if(literary) literaryPlate();
      else {
        // Sun paths. Fine ticks and ellipses are drawn behind the illuminated moon.
        const cy=552;
        glow(500,cy,350,sky[3]+"a8");
        for(const r of [209,227,327,355,362,425]) circle(500,cy,r,m[1]+(r===425?"73":"e0"),r===355?4:1.7);
        ring(500,cy,331,144,9);
        for(let i=0;i<96;i++){
          const a=i*TAU/96, d=i%4 ? 242+rand()*40:310;
          const pos=r=>[500+r*Math.sin(a),cy-r*Math.cos(a)];
          line(...pos(177),...pos(d),m[1]+(i%4?"77":"de"),i%4?1.5:3);
        }
        for(const a of [-.47,.47]){
          p.beginPath();p.ellipse(500,cy,494,126,a,0,TAU);stroke(m[2]+"bf",2.4);
        }
        for(const a of [.64,1.52,2.36,3.9,4.78,5.64]){
          const x=500+355*Math.sin(a),y=cy-355*Math.cos(a);
          circle(x,y,15,sky[0]);circle(x,y,15,m[1],2);star(x,y,10,m[2]);
        }
        glow(500,cy,232,m[1]+"d4");
        circle(500,cy,171,wash(cy-170,340,m[2],m[1],m[0]));
        p.save();p.clip();
        for(let i=0;i<96;i++) line(320,cy-170+i*3.6,680,cy-170+i*3.6,m[2]+"69",1.6);
        circle(500+118*moon,cy-90*moon,158,wash(cy-165,306,sky[0],sky[1]));
        star(557,cy-58,51,m[2],.17);
        for(let i=0;i<75;i++) circle(350+rand()*300,cy-145+rand()*290,rand()*2,m[2]+"cf");
        p.restore();circle(500,cy,172,m[2],4);
        star(500,195,36,m[2]);star(146,cy,32,m[2]);star(854,cy,32,m[2]);
        // Lake and faceted ridgelines. Reuse one seeded path for rock and reflection.
        p.fillStyle=wash(912,320,sky[3],sky[1],sky[0]);p.fillRect(0,912,1000,528);
        for(let layer=0;layer<5;layer++){
          const ridge=[];
          for(let i=0;i<=160;i++){
            const x=i*6.25,t=i/160;
            const y=794+layer*44-200*Math.abs(t-.5)*2+Math.sin(t*21+layer*4)*41+
              Math.cos(t*60+layer)*10+rand()*12+Math.sin(t*9+layer)*34;
            ridge.push([x,Math.min(y,917+layer*6)]);
          }
          const level=917+layer*6;
          const path=()=>{
            p.beginPath();p.moveTo(0,level);ridge.forEach(([x,y])=>p.lineTo(x,y));p.lineTo(1000,level);
          };
          p.save();p.translate(0,level*1.68);p.scale(1,-.68);path();fill(sky[1]+"58");p.restore();
          path();fill(layer===4?sky[0]:wash(650+layer*46,260-layer*36,layer<2?sky[2]:sky[1],layer<2?sky[1]+"aa":sky[0]));
          stroke(m[1]+"b2",1.7);
          p.save();p.clip();
          for(let i=0;i<160;i+=2){
            const [x,y]=ridge[i];
            if(ridge[i+1][1]<y)continue;
            const l=20+rand()*90;
            p.beginPath();p.moveTo(x,y);p.lineTo(x+10,y+7);p.lineTo(x-l*.8,y+l);fill(m[2]+"1c");
          }
          p.restore();
        }
        for(let i=0;i<650;i++){
          const d=rand(),x=rand()*1000,y=915+235*d;
          line(x,y,x+rand()*64,y,sky[2]+"5a",1+rand()*2);
          if(i%3===0) {
            const X=500+(rand()-.5)*(70+255*d),w=rand()*(66-48*d);
            line(X-w/2,y,X+w/2,y,m[2]+(d<.45?"b7":"66"),1+rand()*2);
          }
        }
        p.fillStyle=wash(990,250,sky[0]+"00",sky[0]);p.fillRect(0,990,1000,450);
      }
      // Letterpress（支持盲盒自定义贴字，按字数自适应字号与字距）
      p.beginPath();p.moveTo(245,46);p.lineTo(755,46);p.quadraticCurveTo(652,66,600,142);
      p.quadraticCurveTo(500,174,400,142);p.quadraticCurveTo(348,66,245,46);fill(sky[0]);stroke(gold,prism==="rainbow"?5.5:4);
      const badgeSize = badgeLabel.length >= 3 ? 52 : 68;
      const badgeGap = badgeLabel.length >= 3 ? 8 : 10;
      text(badgeLabel,98,badgeSize,prism==="rainbow"?gold:m[2],badgeGap);
      for(const s of [-1,1]){
        line(500+s*44,1157,500+s*279,1157,gold,prism==="rainbow"?3:2);star(500+s*279,1157,10,m[1]);
      }
      star(500,1157,27,prism==="rainbow"?gold:m[2]);
      const titleLen = [...String(title || "")].length;
      const titleSize = titleLen > 7 ? 52 : titleLen > 5 ? 62 : 76;
      const titleGap = titleLen > 7 ? 6 : titleLen > 5 ? 11 : 19;
      text(String(title || ""),1242,titleSize,prism==="rainbow"?gold:m[2],titleGap);
      const subText = String(subtitle || "");
      const subSize = subText.length > 18 ? 20 : 24;
      const subGap = subText.length > 18 ? 4 : 8;
      text(subText,1334,subSize,m[1],subGap);
      if (stamp && stamp.footer) {
        text(String(stamp.footer),1382,18,m[2]+"cc",4);
      }
    }
    if (back && stamp && stamp.title) {
      text("萤窗 · GLOWWORM", 1318, 22, m[1], 7);
    }
    frame();
    if(variant && !back){
      const ornament=Math.floor((variant-1)/5);
      for(const x of [79,921])for(const y of [354,1086]){
        p.save();p.translate(x,y);
        if(ornament===1){moonDiscSmall();}
        else if(ornament===2){for(let i=-1;i<=1;i++)star(0,i*23,i?6:13,m[1]);}
        else if(ornament===3){p.rotate(Math.PI/4);p.strokeStyle=m[1];p.lineWidth=2;p.strokeRect(-11,-11,22,22);star(0,0,10,m[2]);}
        else {circle(0,0,13,m[1],2);star(0,0,21,m[2]);}
        p.restore();
      }
    }
    function moonDiscSmall(){circle(0,0,15,m[1]);circle(5,-5,12,sky[0]);star(6,-7,6,m[2]);}
    return c;
  }
  window.ReviewCardArt={editions,plates,surface,describe,selectPlate,mix};
})();
