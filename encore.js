'use strict';
window.encore = (() => {
  const $ = s => document.querySelector(s);
  const root = $('#encore'), stage = $('#stage'), film = $('#frame'), desk = $('.desk');
  const navigation = $('.story-nav'), credits = $('footer'), next = $('#more');
  const stops = [1.12, 2.62, 4.76, 6.42, 8.2];
  const slugs = ['ultra','ice','energy','berry','credits'];
  const tabs = [...$('#chapters').children];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const art = [...root.querySelectorAll('[data-art]')];
  const bundled = document.documentElement.hasAttribute('data-bundle');
  const startAt = {type:-2.25,orbit:-2.25,skin:-.35,shell:1.1,press:1.9,soda:3.45,hero:4.95};
  let end, unit, position = 0, request = 0, current = -1, lastWidth;
  let through = -Infinity;
  const embedded = new Map();
  function readArt(key) {
    if (!embedded.has(key)) {
      const text = document.getElementById('art-'+key).textContent;
      const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(text) : Uint8Array.from(atob(text), c=>c.charCodeAt(0));
      embedded.set(key, URL.createObjectURL(new Blob([bytes],{type:'image/webp'})));
    }
    return embedded.get(key);
  }
  const clamp = a => Math.min(1,Math.max(0,a));
  function ease(x) {x=clamp(x);return x*x*(3-2*x)}
  function fetchArt(p) {
    if (p<=through) return;
    through=p;
    const small = (innerWidth<=640 || navigator.connection?.saveData) && !bundled;
    for (const img of art) {
      const key = img.dataset.art;
      if (p<startAt[key]) continue;
      const file = key + (small && key!=='hero' ? '-s' : '') + '.webp';
      if (img.dataset.file===file || img.dataset.file===key+'.webp') continue;
      img.dataset.file=file;
      img.decoding='async';
      img.fetchPriority = p<-.5 ? 'low' : 'auto';
      img.onerror = ()=>{
        img.onerror=null;
        if (!bundled && file.endsWith('-s.webp')) {
          img.dataset.file=key+'.webp';
          img.src='macro/'+img.dataset.file;
        }
      };
      img.src = bundled ? readArt(key) : 'macro/'+file;
      if (key==='orbit') $('#void').style.setProperty('--reflect','url("'+img.src+'")');
    }
  }

  // Sample actual, differently lit bubbles from the liquid plate, in its art coordinates.
  const gas = $('#gas'), soda = $('.wave img'), pen = gas.getContext('2d');
  const samples = [[64,388,19],[370,427,18],[612,456,15],[329,385,14],[629,578,15]];
  let seed = 87, rising = false, last = 0, clock = 0, flow = 0, frame = 0;
  const random = () => (seed=seed*16807%2147483647)/2147483647;
  const bubbles = Array.from({length:44},(_,i)=>({
    x:random(), y:random(), size:.004+.031*random()**3, speed:random()*.077+.04, crop:samples[i%samples.length]
  }));
  function shimmer(now) {
    frame=0;
    if (!rising || document.hidden || reduced.matches) return;
    frame=requestAnimationFrame(shimmer);
    if (now-last<30 || !soda.naturalWidth) return;
    clock+=Math.min(now-last,65)/1000;
    last=now;
    const w=gas.width,h=gas.height,px=soda.naturalWidth/840;
    pen.clearRect(0,0,w,h);
    for (const b of bubbles) {
      const x=w*(b.x+.009*Math.sin(clock*1.4+b.y*50));
      const y=h*(1-((b.y+clock*b.speed+flow*b.speed*6)%1));
      const r=b.size*Math.min(w,h);
      const [a,c,s] = b.crop;
      pen.globalAlpha=.8*clamp((1-y/h)*9)*clamp((y/h-.16)*4);
      pen.save();pen.beginPath();pen.arc(x,y,r,0,2*Math.PI);pen.clip();
      pen.drawImage(soda,(a-s)*px,(c-s)*px,2*s*px,2*s*px,x-r,y-r,2*r,2*r);
      pen.restore();
    }
  }
  function sparkle(on) {
    rising = !!pen && on && !reduced.matches && !document.hidden;
    if (rising && !frame) frame=requestAnimationFrame(shimmer);
    if (!rising && frame) {cancelAnimationFrame(frame);frame=0}
  }

  const scene = (el,a) => {
    const opacity=clamp(a);
    if (el._opacity===opacity) return a>0;
    el._opacity=opacity;
    el.style.visibility=a>0?'visible':'hidden';
    el.style.opacity=opacity;
    if (el.getAttribute('aria-hidden')!==String(a<.5)) el.setAttribute('aria-hidden',String(a<.5));
    return a>0;
  };
  function controls(el,a) {
    scene(el,a);
    if (el.inert!== (a<.5)) el.inert=a<.5;
  }
  const center = 'translate(-50%,-50%) ';
  const place = (el,x,y,s,r=0) => el.style.transform=center+'translate3d('+x+'%,'+y+'%,0) rotate('+r+'deg) scale('+s+')';
  const orbits = [...document.querySelectorAll('.orbit-bed')];
  const closing = [...document.querySelectorAll('.orbit-end')];
  const air=$('#air'), subtitles=$('#subtitles');
  const lines=['[oh, shove those millions up your ass.]','[i need billions.]','[i wanna be like elon musk.]'];
  let cue;
  function clearCue() {
    clearTimeout(cue);
    subtitles.textContent='';
    air.setAttribute('aria-pressed','false');
  }
  air.onclick=()=>{
    if (subtitles.textContent) return clearCue();
    air.setAttribute('aria-pressed','true');
    if (reduced.matches) {
      subtitles.textContent=lines.join('\n');
      cue=setTimeout(clearCue,10000);
      return;
    }
    function show(i) {
      subtitles.textContent=lines[i];
      cue=setTimeout(i===2 ? clearCue : ()=>show(i+1),[3050,1850,3150][i]);
    }
    show(0);
  };
  document.addEventListener('keydown',e=>{if(e.key==='Escape' && subtitles.textContent) clearCue()});
  document.addEventListener('visibilitychange',()=>{if(document.hidden) clearCue()});
  function render() {
    request=0;
    position=(scrollY-end)/unit;
    if (position>-2.3) fetchArt(position);
    if (position<7.80 && subtitles.textContent) clearCue();
    const started = position>.002;
    if (!started && root.hidden) return;
    let p = position;
    if (reduced.matches) p = p<.2?0:p<1.8?1.12:p<3.22?2.62:p<4?3.69:p<5.56?4.76:p<7.05?6.42:8.2;
    const t = (a,b)=>ease((p-a)/(b-a));
    root.hidden = p<=0;
    if (stage.inert!== (p>.15)) stage.inert=p>.15;
    stage.style.visibility=p>.93?'hidden':'';
    desk.style.opacity=1-t(0,.19);
    film.style.transform=p>0?'translate(-50%,-50%) scale('+(1+.29*t(0,.94))+')':'';
    if (root.hidden) {sparkle(false);return}
    $('#void').style.opacity=t(.035,.84);
    const which = p<1.9?0:p<3.94?1:p<5.68?2:p<7.46?3:4;
    if (current!==which) {
      current=which;
      tabs.forEach((b,i)=>i===current?b.setAttribute('aria-current','step'):b.removeAttribute('aria-current'));
      next.querySelector('span').textContent=['Zero sugar','Caffeine','Flavor','Credits','Credits'][current];
    }
    const endCard=t(7.38,7.85);
    controls(navigation,t(.24,.68)*(1-t(7.23,7.54)));
    controls(credits,endCard);
    if (scene($('#anthem'),t(.15,.85)*(1-t(1.49,2.15)))) {
      const arrive=1-t(.18,.98), out=t(1.46,2.27);
      place($('.anthem-art'),14*out,35*arrive-13*out,.96+.045*p-.43*arrive+.11*out,5*arrive);
      $('#call span').style.transform='translateX('+(-35*arrive+33*out)+'%) skew(-11deg)';
      $('.ultra-type').style.transform='translateX('+(45*arrive+54*out)+'%)';
      $('.brush').style.clipPath='inset(0 '+(100-100*t(.49,1.03))+'% 0 0)';
      orbits.forEach(el=>place(el,0,0,1.5-.37*t(.08,1.31)+.38*out,21-16*p));
    }
    if (scene($('#frost'),t(1.48,2.03)*(1-t(3.53,3.63)))) {
      const slide=1-t(1.45,2.39),d=p-2.6;
      place($('.freeze-art'),-82*slide+2.8*d,-2.5*d,1.05+.04*d+slide*.1,slide*-4);
      const text=1-t(1.79,2.4);
      $('.sugar').style.transform='translate('+50*text+'%,'+(-50+10*text-3*d)+'%) rotate(-5deg)';
      $('.sugar').style.opacity=1-text;
    }
    // Cross the print at the angle of the claw. Both neighboring plates stay live at the edge.
    if (scene($('#foil'),p>2.99 && p<4.43 ? 1 : 0)) {
      const edge=145*(1-t(2.99,3.52)), endEdge=145*(1-t(3.81,4.43));
      $('#foil').style.clipPath='polygon(0 '+edge+'%,100% '+(edge-45)+'%,100% '+(endEdge-45)+'%,0 '+endEdge+'%)';
      place($('#foil img'),50+5*(p-3.67),50-5*(p-3.67),1.1+.1*t(3,4.4));
    }
    if (scene($('#snap'),p>=3.61?1-t(5.34,5.91):0)) {
      const slide=1-t(3.79,4.61),d=p-4.7;
      $('.pull-art').style.transform='translate3d('+(23*slide-1.65*d)+'%,'+(34*slide+4*d)+'%,0) scale('+(1.03+.038*d)+')';
      const left=1-t(4.02,4.62);
      $('.dose').style.transform='translate('+(-39*left)+'%,'+(-50-4*d)+'%) rotate(-5deg)';
      $('.dose').style.opacity=1-left;
    }
    const red = t(5.09,5.52)*(1-t(6.95,7.57));
    if (scene($('#flavor'),red)) {
      const dip=1-t(5.08,6.24), exit=t(6.78,7.65), d=p-6.26;
      place($('.wave'),-2.3*d,52*dip-15*exit-2*d,1.04+.06*d+.21*exit);
      const rise=1-t(5.63,6.32);
      $('.taste').style.opacity=(1-rise)*(1-t(6.8,7.32));
      place($('.taste'),0,3+52*rise-31*exit,1-.19*rise+.1*exit);
      flow=d;
      gas.style.opacity=t(5.87,6.25);
    }
    sparkle(p>5.84 && p<7.53);
    if (scene($('#edition'),t(6.97,7.6))) {
      const slide=1-t(6.94,8.02), d=p-7.86;
      place($('.hero-can'),-22*slide,-2+94*slide,1+.15*slide,12-34*slide);
      $('#edition h2').style.transform=center+'rotate(-6deg) skew(-10deg) scale('+(1+slide*.58)+')';
      closing.forEach(el=>place(el,0,0,1+.28*slide,2-19*slide+4*d));
    }
  }
  const queue = ()=>{if(!request) request=requestAnimationFrame(render)};
  function seek(p,instant=false) {
    fetchArt(p);
    window.scrollTo({top:end+p*unit,behavior:instant||reduced.matches?'instant':'smooth'});
    if(instant||reduced.matches) render();
  }
  const jump = i=>seek(stops[i]);
  function measure() {
    const previousUnit = unit;
    end=$('#run').offsetHeight-innerHeight;
    unit=$('#road').offsetHeight/stops[4];
    const scale=Math.min(1.45,devicePixelRatio,1680/Math.max(innerWidth,innerHeight));
    gas.width=Math.round(innerWidth*scale);gas.height=Math.round(innerHeight*scale);
    if (lastWidth!==innerWidth) through=-Infinity;
    // Do not fight touch scrolling while the mobile browser hides its toolbar.
    if (lastWidth && position>0 && (lastWidth!==innerWidth || previousUnit!==unit || !matchMedia('(pointer:coarse)').matches)) seek(position,true);
    lastWidth=innerWidth;
    render();
  }
  function hash() {
    const i=slugs.indexOf(location.hash.slice(1));
    if (i>=0) seek(stops[i],true);
  }
  tabs.forEach((b,i)=>b.onclick=()=>jump(i));
  $('#return').onclick=()=>{seek(0,true);$('#hint').focus({preventScroll:true})};
  next.onclick=()=>jump(Math.min(current+1,4));
  addEventListener('scroll',queue,{passive:true});
  addEventListener('resize',measure);
  addEventListener('hashchange',hash);
  addEventListener('online',()=>{
    for (const img of art) if (img.complete && !img.naturalWidth) img.removeAttribute('data-file');
    through=-Infinity;
    queue();
  });
  document.addEventListener('visibilitychange',queue);
  reduced.addEventListener('change',queue);
  measure();
  hash();
  return {jump,get active(){return position>.002}};
})();

