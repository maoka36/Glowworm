/* A closed, bevelled study card. Each ring is swept counterclockwise from
 * the top-right corner. The same indexed primitives are used for GLB export. */
(function () {
  "use strict";
  const PI = Math.PI;
  const art=window.ReviewCardArt;
  const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
  const ease=t=>t*t*(3-2*t);
  const reduced=()=>document.documentElement.classList.contains("no-motion") ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function geometry() {
    const positions=[], normals=[], uv=[], groups=[[],[],[],[]];
    const radius=.134, step=12, count=(step+1)*4;
    function vertex(x,y,z,nx,ny,nz,u,v) {
      positions.push(x,y,z); normals.push(nx,ny,nz); uv.push(u,v);
      return positions.length/3-1;
    }
    function loop(z,inset,tilt,flip=false) {
      const first=positions.length/3;
      for(let c=0;c<4;c++){
        const cx=(c===0||c===3?1:-1)*(1-radius);
        const cy=(c<2?1:-1)*(1.44-radius);
        for(let i=0;i<=step;i++){
          const a=(c+i/step)*PI/2, dx=Math.cos(a),dy=Math.sin(a);
          const x=cx+(radius-inset)*dx,y=cy+(radius-inset)*dy;
          vertex(x,y,z,dx*Math.cos(tilt),dy*Math.cos(tilt),Math.sin(tilt),
            .5+(flip?-x:x)/(2-2*inset), .5-y/(2.88-2*inset));
        }
      }
      return first;
    }
    // Flat faces have independent UVs. The back reads upright after a half turn.
    for(const sign of [1,-1]){
      const center=vertex(0,0,sign*.032,0,0,sign,.5,.5);
      const first=loop(sign*.032,.014,sign*PI/2,sign<0);
      const dst=groups[sign===1?0:1];
      for(let i=0;i<count;i++)dst.push(center,first+i,first+(i+count+sign)%count);
    }
    const profile=[
      [-.032,.014,-90],[-.030,.007,-60],[-.025,.002,-30],[-.018,0,0],
      [-.006,0,0], [.006,0,0],[.018,0,0],[.025,.002,30],[.030,.007,60],[.032,.014,90]
    ];
    let last;
    profile.forEach(([z,inset,deg],j)=>{
      const start=loop(z,inset,deg*PI/180);
      if(j) for(let i=0;i<count;i++){
        const k=(i+1)%count;
        groups[j===5?3:2].push(last+i,last+k,start+i, start+i,last+k,start+k);
      }
      last=start;
    });
    return {positions,normals,uv,groups};
  }

  const vertexSource=`
    attribute vec3 position, normal;
    attribute vec2 uv;
    varying vec2 vUv;
    varying vec3 n, pos;
    uniform vec3 angle, offset;
    uniform vec2 lens;
    uniform float scale;
    vec3 rotate(vec3 v){
      vec3 c=cos(angle), s=sin(angle);
      v.xz=mat2(c.y,-s.y,s.y,c.y)*v.xz;
      v.yz=mat2(c.x,s.x,-s.x,c.x)*v.yz;
      v.xy=mat2(c.z,s.z,-s.z,c.z)*v.xy;
      return v;
    }
    void main(){
      vUv=uv; n=rotate(normal);
      pos=rotate(position)*scale+offset;
      float d=6.3-pos.z;
      gl_Position=vec4(pos.xy*lens,1.2*d-2.2,d);
    }`;
  const fragmentSource=`
    precision mediump float;
    varying vec2 vUv;
    varying vec3 n, pos;
    uniform sampler2D ink;
    uniform float part, foil;
    uniform vec3 gold;
    void main(){
      vec3 N=normalize(n);
      vec3 V=normalize(vec3(0.,0.,6.3)-pos);
      vec3 R=reflect(-V,N);
      vec3 L=normalize(vec3(-.52,.73,1.));
      float diff=max(0.,dot(N,L));
      float rim=pow(1.-max(0.,dot(N,V)),3.);
      float softbox=pow(max(0., dot(R,L)),22.);
      float band=R.x*.78+R.y*.44-.04;
      float spec=exp(-band*band*30.);
      vec3 color;
      if(part>1.5){
        float bounce=.5+.5*sin(R.y*11.+R.x*5.);
        vec3 edgePrism=.5+.5*cos(vec3(.2,2.3,4.4)+R.y*7.+R.x*6.);
        vec3 edgeCol=mix(gold, edgePrism, clamp((foil-1.15)*1.2, 0., 0.55));
        color=edgeCol*(.49+diff*.51+bounce*.38)+vec3(.46*softbox+.22*rim+.24*spec);
        if(part>2.5)color=color*.32+vec3(.02,.025,.055);
      }else{
        vec3 base=texture2D(ink,vUv).rgb;
        float leaf=smoothstep(.36,.92,base.r*.62+base.g*.38);
        vec3 prism=.5+.5*cos(vec3(.1,2.2,4.3)+band*10.+vUv.y*9.+vUv.x*3.);
        float line=exp(-band*band*420.);
        float rainbowBoost=clamp((foil-1.0)*1.35, 0., 1.);
        color=base*(.84+.18*diff);
        color+=leaf*foil*(prism*(.25+.34*rainbowBoost)*spec+.24*softbox+.18*line);
        color+=vec3(.42,.61,.8)*(.08*spec+.09*softbox+.19*rim);
        color+=(.028+.095*rainbowBoost)*foil*prism*(spec+.45*rim);
      }
      gl_FragColor=vec4(color,1.);
    }`;

  function webgl(canvas) {
    const gl=canvas.getContext("webgl",{alpha:true,antialias:true,depth:true, powerPreference:"low-power"});
    if(!gl) return null;
    const program=gl.createProgram();
    for(const [kind,src] of [[gl.VERTEX_SHADER,vertexSource],[gl.FRAGMENT_SHADER,fragmentSource]]){
      const shader=gl.createShader(kind);
      gl.shaderSource(shader,src);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const mesh=geometry();
    for(const [name,values,stride] of [["position",mesh.positions,3],["normal",mesh.normals,3],["uv",mesh.uv,2]]){
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(values),gl.STATIC_DRAW);
      const a=gl.getAttribLocation(program,name);
      gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,stride,gl.FLOAT,false,0,0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(mesh.groups.flat()),gl.STATIC_DRAW);
    gl.enable(gl.DEPTH_TEST);gl.enable(gl.CULL_FACE);
    const u={};
    for(const k of ["angle","offset","lens","scale","gold","foil","part"])u[k]=gl.getUniformLocation(program,k);
    const prints=[gl.createTexture(),gl.createTexture()];
    const aniso=gl.getExtension("EXT_texture_filter_anisotropic");
    let key;
    return {
      prepare(rank,plate,variant,stamp) {
        const stampKey = stamp ? JSON.stringify(stamp) : "";
        const fullKey = rank+"|"+plate+variant+"|"+stampKey;
        if(key===fullKey)return;
        const ed=art.editions[rank] || art.editions.S;
        const metal=ed.metal[1];
        gl.uniform3fv(u.gold,metal.match(/[0-9a-f]{2}/ig).map(v=>parseInt(v,16)/255));
        const foilVal = rank==="HIDDEN" ? 1.65 : rank==="SSR" ? 1.25 : rank==="UR" ? 1.2 : rank==="SR" ? .85 : rank==="S" ? .65 : .48;
        gl.uniform1f(u.foil,foilVal);
        prints.forEach((tex,i)=>{
          if(i===1 && key?.startsWith(rank+"|") && !stampKey)return;
          gl.bindTexture(gl.TEXTURE_2D,tex);
          const img=art.surface(rank,i===1, gl.getParameter(gl.MAX_TEXTURE_SIZE)>=2048 && canvas.clientHeight>440?1024:512,plate,i?0:variant,stamp);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
          if(aniso)gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
          img.width=img.height=1;
        });
        key=fullKey;
      },
      clear(f){
        gl.viewport(0,0,canvas.width,canvas.height);
        gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        gl.uniform2f(u.lens,2*f/canvas.width,2*f/canvas.height);
      },
      card(x,y,z,pitch,yaw,roll,scale){
        gl.uniform3f(u.angle,pitch,yaw,roll);gl.uniform3f(u.offset,x,y,z);
        gl.uniform1f(u.scale,scale);
        let start=0;
        mesh.groups.forEach((indices,i)=>{
          if(i<2)gl.bindTexture(gl.TEXTURE_2D,prints[i]);
          gl.uniform1f(u.part,i);
          gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,start*2);
          start+=indices.length;
        });
      }
    };
  }

  // A single reusable context per window. No animation loop runs while idle.
  let canvas,engine,live;
  function device(){
    if(engine)return;
    canvas=document.createElement("canvas");
    try {engine=webgl(canvas);} catch(e){console.warn("3D 预览已切换至平面模式",e);}
    if(!engine){
      canvas=document.createElement("canvas");
      const ctx=canvas.getContext("2d");
      let rank,prints,f;
      engine={
        flat:true,
        prepare(key,plate,variant,stamp){
          const sk=key+plate+variant+(stamp?JSON.stringify(stamp):"");
          if(rank!==sk)prints=[art.surface(key,false,512,plate,variant,stamp),art.surface(key,true,512,plate,0,stamp)];
          rank=sk;
        },
        clear(focus){f=focus;ctx.clearRect(0,0,canvas.width,canvas.height);},
        card(x,y,z,pitch,yaw,roll,s){
          const k=f/(6.3-z);
          ctx.save();ctx.translate(canvas.width/2+x*k,canvas.height/2-y*k);
          ctx.rotate(-roll);ctx.scale(k*s,k*s);ctx.beginPath();
          if(ctx.roundRect)ctx.roundRect(-1,-1.44,2,2.88,.134);else ctx.rect(-1,-1.44,2,2.88);
          ctx.clip();ctx.drawImage(prints[Math.cos(yaw)<0?1:0],-1,-1.44,2,2.88);ctx.restore();
        }
      };
    }
    canvas.className="model-canvas";
    canvas.tabIndex=0;canvas.setAttribute("role","img");
    canvas.addEventListener("webglcontextlost",e=>{
      e.preventDefault();
      engine=null;
      live?.fallback();
    });
  }
  function mount(host,initial,options={}) {
    if(live)live.destroy();
    device();
    const view=canvas, renderer=engine;
    host.replaceChildren(view);
    host.dataset.mode=renderer.flat?"flat":"3d";
    let rank,frame=0,drag=null,lens=0,disposed=false,sequence=0;
    const rest=()=>renderer.flat?[0,0,0]:[-.13,-.32,-.078];
    let pose=rest();
    function render(t=1) {
      if(disposed)return;
      renderer.clear(lens);
      if(t<1 && !renderer.flat) {
        // Fan, draw over the stack, then settle with a small damped overshoot.
        const fan=Math.sin(PI*clamp(t/.44));
        if(t<.45)for(const side of [-1,1]){
          renderer.card(side*.49*fan,-.12,-1.15+side*.28,-.16,
            PI+side*.074,-side*fan*.29,.70*(1-ease(clamp((t-.25)/.20))));
        }
        const up=1-(1-clamp(t/.64))**3, flip=ease(clamp((t-.16)/.63));
        const arc=Math.sin(PI*t),settle=Math.sin(PI*clamp((t-.67)/.33));
        renderer.card(.09*arc,-.14*(1-up)+.08*arc,.21*arc,-.27+.14*up,
          -PI-.16+(PI-.16)*flip+.12*settle,.1*(1-up)-.078*up-.07*arc,.71+.29*up+.018*settle);
      } else renderer.card(0,0,0,...pose,1);
    }
    function resize(){
      const dpr=Math.min(2,window.devicePixelRatio||1);
      view.width=Math.max(1,Math.round(host.clientWidth*dpr));
      view.height=Math.max(1,Math.round(host.clientHeight*dpr));
      lens=6.3*Math.min(view.height/3.64,view.width/2.9);
      render();
    }
    function cancel(){host.classList.remove("dealing");sequence++;cancelAnimationFrame(frame);frame=0;}
    function animate(ms,step,done) {
      cancel();
      const current=sequence;
      if(reduced()||renderer.flat){step(1);done?.();return;}
      if(ms===1430)host.classList.add("dealing");
      let start;
      function tick(time){
        if(disposed||current!==sequence)return;
        if(start===undefined) start=time;
        const t=clamp((time-start)/ms);
        step(t);
        if(t<1) frame=requestAnimationFrame(tick);
        else {frame=0;host.classList.remove("dealing");done?.();}
      }
      frame=requestAnimationFrame(tick);
    }
    function move(goal){
      const start=pose;
      animate(520,t=>{pose=goal.map((g,i)=>start[i]+(g-start[i])*ease(t));render();});
    }
    function flip(){move([pose[0],pose[1]+PI,pose[2]]);}
    function reset(){
      pose[1]=Math.atan2(Math.sin(pose[1]),Math.cos(pose[1]));
      move(rest());
    }
    function show(key,deal=false,done,plate=options.plate||"sky",stamp=options.stamp||null){
      cancel();drag=null;
      rank=Object.hasOwn(art.editions,key)?key:"S";
      renderer.prepare(rank,plate,options.variant||0,stamp);
      view.setAttribute("aria-label",rank+" · "+((stamp&&stamp.title)||art.describe(rank,plate).title)+
        (renderer.flat?"，平面预览":"，拖动或用方向键旋转，回车翻面，Home 复位"));
      pose=rest();
      if(deal)animate(1430,t=>render(t),done);
      else {render();done?.();}
    }
    view.onpointerdown=e=>{
      if(renderer.flat||e.button!==0 || !e.isPrimary)return;
      cancel();view.setPointerCapture(e.pointerId);
      drag={x:e.clientX,y:e.clientY,pose};
    };
    view.onpointermove=e=>{
      if(!drag||!view.hasPointerCapture(e.pointerId))return;
      const unit=PI/Math.max(120,view.clientWidth*.52);
      pose=[clamp(drag.pose[0]+(e.clientY-drag.y)*unit,-1.52,1.52),drag.pose[1]+(e.clientX-drag.x)*unit,0];
      if(!frame)frame=requestAnimationFrame(()=>{frame=0;render();});
    };
    view.onlostpointercapture=()=>{drag=null;};
    view.onkeydown=e=>{
      if(e.key==="Enter"||e.key===" ")flip();
      else if(e.key==="Home")reset();
      else if(e.key.startsWith("Arrow")&&!renderer.flat){
        cancel();
        pose[1]+=e.key==="ArrowRight"?.22:e.key==="ArrowLeft"?-.22:0;
        pose[0]=clamp(pose[0]+(e.key==="ArrowDown"?.17:e.key==="ArrowUp"?-.17:0),-1.52,1.52);
        render();
      } else return;
      e.preventDefault();e.stopPropagation();
    };
    const observer=new ResizeObserver(resize);
    function destroy(){
      disposed=true;cancel();observer.disconnect();
      view.onpointerdown=view.onpointermove=view.onlostpointercapture=view.onkeydown=null;
      view.remove();
      if(live===api)live=null;
    }
    const api={show,flip,reset,destroy,flat:!!renderer.flat,
      fallback(){destroy();options.onLoss?.();}};
    live=api;
    try {show(initial);resize();observer.observe(host);}catch(e){destroy();throw e;}
    return api;
  }
  window.ReviewCard3D={geometry,mount,reduced};
})();
