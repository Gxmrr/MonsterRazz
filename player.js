'use strict';
// The decoder is self-contained so the same code runs as a Worker or on a legacy main thread.
function createDecoder(send, surface, mode, full) {
  const ctx = surface.getContext('2d', {alpha:false});
  const cache = new Map(), busy = new Set(), compressed = new Map();
  const chunks = new Map();
  // Keep the decoded cache within the original RGBA budget for either camera.
  const limit = full ? (mode === 'tall' ? 7 : 9) : (mode === 'tall' ? 15 : 21);
  const behind = full ? 2 : 4;
  const ahead = full ? limit - behind - 1 : 10;
  let target = 0, direction = 1, drawn = -1, running = true;
  let sharp = false;
  const distance = i => Math.abs(i - target);
  const weight = i => distance(i) * ((i - target)*direction < 0 ? 2.7 : 1);
  const near = iterable => {
    let k = -1, best = Infinity;
    for (const i of iterable) {
      const d = distance(i);
      if (d < best) { k = i; best = d; }
      if (best === 0) break;
    }
    return k;
  };
  function decode(bytes) {
    const blob = new Blob([bytes], {type:'image/webp'});
    if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
    return new Promise((ok, fail) => {
      const img = new Image(), url = URL.createObjectURL(blob);
      img.onload = () => {URL.revokeObjectURL(url);ok(img)};
      img.onerror = () => {URL.revokeObjectURL(url);fail()};
      img.src = url;
    });
  }
  function paint(i, image, detail = false) {
    if (!running || (detail && i !== target)) return;
    if (!detail && drawn >= 0 && distance(drawn) <= distance(i)) return;
    if (surface.width !== image.width || surface.height !== image.height) {
      surface.width = image.width;
      surface.height = image.height;
    }
    ctx.drawImage(image, 0, 0);
    drawn = i;
    sharp = detail;
    send({paint:i, detail});
  }
  function pump() {
    if (!running) return;
    const i = cache.has(target) ? target : near(cache.keys());
    if (i >= 0) paint(i,cache.get(i));
    if (busy.size >= 3 || !compressed.size) return;
    const nearest = compressed.has(target) ? target : near(compressed.keys());
    const jobs = [nearest];
    // Decode near the motion first. The back buffer keeps reversals inexpensive.
    for (let j = 1; j <= ahead; j++) {
      jobs.push(target + j*direction);
      if (j <= behind) jobs.push(target - j*direction);
    }
    const preserve = new Set(jobs);
    for (const k of jobs) {
      if (busy.size >= 3) break;
      if (!compressed.has(k) || busy.has(k) || cache.has(k)) continue;
      busy.add(k);
      decode(compressed.get(k)).then(img => {
        if (!running) { img.close?.(); return; }
        cache.set(k,img);
        paint(k,img);
        if (cache.size > limit) {
          let evict = -1, worst = -1;
          for (const j of cache.keys()) if (!preserve.has(j) && weight(j) > worst) {worst = weight(j);evict = j;}
          if (evict < 0) evict = [...cache.keys()].sort((a,b)=>weight(b)-weight(a))[0];
          cache.get(evict)?.close?.();
          cache.delete(evict);
        }
      }).catch(() => {
        compressed.delete(k);
        send({error:k});
      }).finally(() => {busy.delete(k);pump()});
    }
  }
  // Each chunk contains little-endian frame IDs and WebP lengths. A fetch can end inside a header or image.
  function append(key, incoming, done) {
    const prev = chunks.get(key);
    let bytes = incoming;
    if (prev?.length) {
      bytes = new Uint8Array(prev.length + incoming.length);
      bytes.set(prev);bytes.set(incoming,prev.length);
    }
    const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
    let p = 0, added = false;
    while (p + 8 <= bytes.length) {
      const i = view.getUint32(p,true), size = view.getUint32(p+4,true);
      if (i > 419 || size > 2000000 || size < 12) throw Error('Invalid header');
      if (p+8+size > bytes.length) break;
      compressed.set(i,bytes.subarray(p+8,p+8+size));
      p += 8+size;added = true;
    }
    if (done && p !== bytes.length) throw Error('Incomplete chunk');
    if (p < bytes.length) chunks.set(key,bytes.slice(p)); else chunks.delete(key);
    if (added) pump();
  }
  return (data) => {
    if (data.stop) {
      running = false;
      for (const img of cache.values()) img.close?.();
      cache.clear();compressed.clear();chunks.clear();
      return;
    }
    if (!running) return;
    if ('target' in data) {
      if (target !== data.target) direction = Math.sign(data.target-target);
      target = data.target;
      pump();
    }
    if (data.raw || data.encoded) {
      try {
        const bytes = data.raw || (Uint8Array.fromBase64 ? Uint8Array.fromBase64(data.encoded) : Uint8Array.from(atob(data.encoded),c=>c.charCodeAt(0)));
        if ('detail' in data) {
          if (target === data.detail && !sharp) decode(bytes).then(img => {
            paint(data.detail,img,true);img.close?.();
          }).catch(()=>{});
        } else append(data.part,bytes,data.done);
      } catch {chunks.delete(data.part);send({error:target})}
    }
    if ('reset' in data) chunks.delete(data.reset);
  };
}

(() => {
  const $ = s => document.querySelector(s);
  const stage = $('#stage'), title = $('#title'), seek = $('#seek'), play = $('#play');
  const hint = $('#hint'), info = $('#info'), card = $('dialog'), expand = $('#expand');
  const number = $('#number'), track = $('.track'), segments = [...document.querySelectorAll('.lines i')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)'), vertical = matchMedia('(max-aspect-ratio: 1/1)');
  const offline = document.documentElement.hasAttribute('data-bundle');
  const save = navigator.connection?.saveData;
  const keys = [0,64,119,163,191,244,280,321,419];
  const chapters = [0,120,222,357,419], names = ['Rotation','Opening','Pour','Final shot'];
  const stops = [0,.25,.354,.455,.53,.643,.82,.91,1];
  const frames = [0,119,163,198,231,277,343,380,419];
  // Independent pacing for wheel/touch and the 30 fps timed take. Both directions use the same inverse map.
  const clamp = (x,a=0,b=1) => Math.max(a,Math.min(x,b));
  function map(x,X,Y) {
    const i = Math.max(1,X.findIndex(t=>t>=x));
    return Y[i-1]+(Y[i]-Y[i-1])*clamp((x-X[i-1])/(X[i]-X[i-1]));
  }
  const length = () => Math.max(1,$('#run').offsetHeight-innerHeight);
  const read = () => map(clamp(scrollY/length()),stops,frames);
  const write = value => scrollTo({top:map(clamp(value,0,419),frames,stops)*length(),behavior:'instant'});
  let full = false;
  function needsFull(format) {
    if (save || navigator.connection?.effectiveType?.includes('2g')) return false;
    // Layout width ignores the later editorial zoom. Include display density once.
    const physical = $('#frame').offsetWidth * (window.devicePixelRatio || 1);
    const standard = format === 'wide' ? 1280 : 648;
    return physical > standard * (mode===format && full ? 1 : 1.025);
  }
  let mode, canvas, signal, receiver, ongoing, routes, failed, worker, current, fallback;
  let playing = false, active = 0, want = 0, shown = -1, expected = -1, raf = 0, tickTime;
  let preferStill = reduced.matches, dragging = false, moved = false, detailTimer, slowTimer, gliding, hideTimer;
  function reveal() {
    stage.classList.remove('quiet');
    clearTimeout(hideTimer);
    if (playing) hideTimer=setTimeout(()=>{if(playing)stage.classList.add('quiet')},1200);
  }
  let previousLength = length(), previousWidth = innerWidth;
  const latest = () => expected < 0 ? 0 : expected;
  const closest = i => keys.reduce((a,b)=>Math.abs(i-b)<Math.abs(i-a)?b:a);
  const src = (file,variant = mode) => 'media/'+variant+'/'+file;
  const bundle = file => document.getElementById(mode+(full && file.endsWith('.bin') ? '-hd-' : '-')+file)?.textContent.trim();
  function still(i) {
    const own = signal;
    if (!i) {$('#rest')?.remove();canvas.style.opacity = '0';shown=0;stage.dataset.frame=0;return}
    if ($('#rest')?.dataset.at===String(i)) return;
    const file = (i+1)+'.webp';
    const image = new Image();
    image.onload = () => {
      if (own.aborted || closest(latest()) !== i || !fallback) return;
      $('#rest')?.remove();image.id='rest';image.dataset.at = i;
      $('#frame').append(image);canvas.style.opacity = '0';stage.dataset.frame = i;shown = i;
      if (playing) pause();
    };
    image.alt = names[chapter(i)];
    image.src = offline?'data:image/webp;base64,'+bundle(file):src(file);
  }
  function onPaint(msg) {
    if ('error' in msg) {
      fallback = true;still(closest(latest()));return;
    }
    if (msg.paint === undefined || preferStill) return;
    fallback = false;shown = msg.paint;
    stage.dataset.frame = shown;
    stage.dataset.detail = msg.detail ? 1 : 0;
    $('#rest')?.remove();
    canvas.style.opacity = shown === 0 ? '0' : '1';
    clearTimeout(slowTimer);
    if (!raf && playing) wake();
  }
  function resetEngine(main=false) {
    if (worker) worker.terminate();else receiver?.({stop:true});
    current?.abort();current = new AbortController();signal = current.signal;
    routes = new Map();ongoing = new Set();failed = new Map();
    canvas = document.createElement('canvas');canvas.id = 'screen';canvas.setAttribute('aria-hidden','true');
    $('#screen').replaceWith(canvas);
    const own = signal;
    worker = null;
    if (!preferStill && !main && window.Worker && window.createImageBitmap && canvas.transferControlToOffscreen) {
      try {
        const fn = 'const init='+createDecoder.toString()+';let receive;onmessage=({data:d})=>{if(d.surface)receive=init(m=>postMessage(m),d.surface,d.mode,d.full);else receive(d)}';
        const url = URL.createObjectURL(new Blob([fn],{type:'text/javascript'}));
        worker = new Worker(url);URL.revokeObjectURL(url);
        const surface = canvas.transferControlToOffscreen();
        worker.postMessage({surface,mode,full},[surface]);
        worker.onmessage = e => {if (!own.aborted) onPaint(e.data)};
        worker.onerror = () => {if (!own.aborted) {resetEngine(true);show(latest(),true)}};
        receiver = (msg,list=[])=>worker.postMessage(msg,list);
      } catch { resetEngine(true);return }
    } else receiver = createDecoder(onPaint,canvas,mode,full);
    stage.dataset.engine = worker?'worker':'2d';
    stage.dataset.format = mode;
    stage.dataset.quality = full ? 'hd' : 'standard';
    if (!preferStill) fallback=false;
    shown = -1;
  }
  async function readPacket(part) {
    const own = signal, file = part+'.bin';
    routes.set(part,'loading');ongoing.add(part);
    try {
      if (offline) {
        const encoded = bundle(file);
        if (!encoded) throw Error(file);
        receiver({encoded,part,done:true});
      } else {
        const controller = new AbortController();
        const cancel = () => controller.abort();
        own.addEventListener('abort',cancel,{once:true});
        const timeout = setTimeout(cancel,18000);
        try {
          const r = await fetch(src(file,full ? mode+'-hd' : mode),{signal:controller.signal});
          if (!r.ok) throw Error(file);
          if (r.body?.getReader) {
            const reader = r.body.getReader();
            while (!own.aborted) {
              const {value,done} = await reader.read();
              if (own.aborted) return;
              const raw = value || new Uint8Array();
              receiver({part,raw,done},[raw.buffer]);
              if (done) break;
            }
          } else {
            const raw = new Uint8Array(await r.arrayBuffer());
            if (!own.aborted) receiver({part,raw,done:true},[raw.buffer]);
          }
        } finally { clearTimeout(timeout);own.removeEventListener('abort',cancel) }
      }
      if (!own.aborted) routes.set(part,'ok');
    } catch {
      if (own.aborted) return;
      receiver({reset:part});
      const n = (failed.get(part)||0)+1;
      failed.set(part,n);routes.set(part,'failed');
      if (n<3) setTimeout(()=>{if (!own.aborted) {routes.delete(part);queue()}},500*n);
      else {pause();fallback=true;still(closest(latest()))}
    } finally {
      if (!own.aborted) {ongoing.delete(part);queue()}
    }
  }
  let dir = 1;
  function queue() {
    if (preferStill || document.hidden) return;
    const part = Math.floor(latest()/20);
    const list = ['start',part];
    if (moved || playing) {
      if (!save || playing) list.push(part+dir,part+2*dir,part-dir);
    }
    for (const k of list) {
      if (ongoing.size >= 2) break;
      if ((k==='start' || (k>=0 && k<=20)) && !routes.has(k)) void readPacket(k);
    }
  }
  async function detail(i) {
    if (i===0 || !keys.includes(i) || save) return;
    const own = signal, file = (i+1)+'.webp';
    try {
      if (offline) receiver({detail:i,encoded:bundle(file)});
      else {
        const r = await fetch(src(file),{signal:own});
        if (r.ok) {
          const raw = new Uint8Array(await r.arrayBuffer());
          if (!own.aborted && latest() === i) receiver({detail:i,raw},[raw.buffer]);
        }
      }
    } catch {}
  }
  function chapter(i) {return i>=357?3:i>=222?2:i>=120?1:0}
  function ui(i) {
    const c = chapter(i);
    const fade = clamp((i-4)/(vertical.matches?24:36));
    title.style.opacity = 1-fade*fade*(3-2*fade);
    title.style.translate = vertical.matches?'0 '+(-fade*24)+'px':(-fade*4)+'vw 0';
    const pct = (i-chapters[c])/(chapters[c+1]-chapters[c]);
    stage.classList.toggle('closeup',i>299 && i<348);
    number.textContent = '0'+(c+1);
    segments.forEach((el,n)=>el.style.setProperty('--p', n<c?1:n>c?0:pct));
    track.style.setProperty('--pos',(100*i/419)+'%');
    if (!dragging) seek.value = i;
    seek.setAttribute('aria-valuetext',names[c]+', frame '+(i+1)+' of 420');
    const end = i >= 419;
    hint.querySelector('span').textContent = end?'Explore the can':i<12?'Scroll down':'Next scene';
    hint.setAttribute('aria-label',end?'Explore the can':'Next scene');
    if (!playing) {
      play.querySelector('.label').textContent = end?'Replay':'Play film';
      play.setAttribute('aria-label',end?'Replay film':'Play film');
    }
  }
  function show(frame,force=false) {
    const i = Math.round(clamp(frame,0,419));
    if (i===expected && !force) return;
    dir = i>expected?1:i<expected?-1:dir;
    expected = i;ui(i);clearTimeout(detailTimer);clearTimeout(slowTimer);
    if (preferStill) {fallback=true;still(closest(i));return}
    receiver({target:i});queue();
    if (fallback) still(closest(i));
    if (!playing) {
      detailTimer = setTimeout(()=>detail(i),290);
      slowTimer = setTimeout(()=>{if (Math.abs(shown-i)>10) {fallback=true;still(closest(i))}},650);
    }
  }

  function handleSize() {
    density = window.devicePixelRatio;
    const next = vertical.matches?'tall':'wide';
    const hd = needsFull(next);
    const changed = mode !== next || hd !== full;
    const rotated = mode && (changed || previousWidth !== innerWidth);
    if (!encore.active && (rotated || Math.abs(length()-previousLength)>150)) write(active);
    if (changed) {
      mode = next;full = hd;$('#rest')?.remove();resetEngine();
      want = active = rotated ? active : read();
      show(active,true);
    }
    previousLength = length();previousWidth = innerWidth;
  }
  function wake() {if (!raf) raf = requestAnimationFrame(tick)}
  function tick(now) {
    raf = 0;
    const dt = clamp(now - (tickTime || now-16),1,60);tickTime=now;
    if (gliding) {
      const t = clamp((now-gliding.start)/gliding.duration);
      active = want = gliding.from+(gliding.to-gliding.from)*t*t*(3-2*t);
      write(active);show(active);
      if (t===1) gliding=null;else wake();
    } else if (playing) {
      // Hold the playhead at a network stall instead of racing past an unloaded shot.
      if (shown>=0 && Math.abs(shown-active)<3.5) {
        active = Math.min(419,active+dt*.03);want=active;
        write(active);show(active);
      }
      if (active>=419 && shown===419) {pause();show(419,true);return}
      if (shown>=0 && Math.abs(shown-active)<3.5) wake();
    } else {
      const dragTime = matchMedia('(pointer:coarse)').matches ? 15 : 42;
      active += (want-active)*(preferStill?1:1-Math.exp(-dt/dragTime));
      if (Math.abs(want-active)<.045) active = want;
      show(active);
      if (want!==active) wake();
    }
  }
  function pause() {
    gliding = null;
    if (!playing) return;
    playing = false;reveal();play.classList.remove('playing');
    want = active;
    ui(latest());
    clearTimeout(detailTimer);
    detailTimer=setTimeout(()=>detail(latest()),290);
  }
  function toggle() {
    gliding = null;
    if (playing) {pause();return}
    if (preferStill) {preferStill = false;resetEngine();show(active,true)}
    if (latest()===419) {active=want=0;write(0);show(0,true)}
    moved = true;playing = true;tickTime=0;reveal();
    play.classList.add('playing');play.setAttribute('aria-label','Pause');play.querySelector('.label').textContent='Pause';
    queue();wake();
  }
  function move(i) {
    pause();moved = true;want = active = clamp(i,0,419);
    write(active);show(active);wake();
  }
  function go(i) {
    pause();moved = true;
    if (preferStill) move(i);
    else {
      gliding = {from:active,to:i,start:performance.now(),duration:clamp(Math.abs(i-active)*17,560,2900)};
      wake();
    }
  }
  window.addEventListener('scroll',()=>{
    if (playing || gliding || dragging || card.open) return;
    want = read();
    if (Math.abs(want-active)>.09) {moved=true;wake()}
  },{passive:true});
  for (const event of ['touchstart','wheel','pointerdown']) {
    window.addEventListener(event,e=>{if (!play.contains(e.target) || event==='wheel') pause()},{passive:true});
  }
  document.addEventListener('pointermove',reveal,{passive:true});
  document.addEventListener('focusin',reveal);
  seek.addEventListener('pointerdown',()=>{dragging=true});
  for (const event of ['pointerup','pointercancel','blur']) window.addEventListener(event,()=>{dragging=false});
  seek.addEventListener('input',()=>move(+seek.value));
  play.onclick = toggle;
  hint.onclick = ()=>latest()===419 ? encore.jump(0) : go([163,280,419,419][chapter(latest())]);
  $('.brand').onclick = ()=>encore.active ? move(0) : go(0);
  $('#explore').onclick = ()=>{card.close();pause();move(419);encore.jump(0)};
  $('#restart').onclick = ()=>{move(0);toggle();requestAnimationFrame(()=>play.focus({preventScroll:true}))};
  document.addEventListener('keydown',e=>{
    if (encore.active || card.open || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.code==='Space' && !e.target.closest('button')) {e.preventDefault();toggle();return}
    if (e.target===seek && !['End','Home'].includes(e.code)) return;
    if (['Home','End','ArrowRight','ArrowLeft'].includes(e.code)) {
      e.preventDefault();move(e.code==='Home'?0:e.code==='End'?419:latest()+(e.code==='ArrowRight'?1:-1));
    } else if (['ArrowDown','ArrowUp','PageDown','PageUp','Escape'].includes(e.code)) pause();
  });
  info.onclick=()=>{pause();card.showModal()};
  $('#close').onclick=()=>card.close();
  card.onclick=e=>{
    const rect=card.getBoundingClientRect();
    if (e.target===card && (e.clientX<rect.left || e.clientX>rect.right || e.clientY<rect.top || e.clientY>rect.bottom)) card.close();
  };
  expand.hidden=!document.fullscreenEnabled;
  expand.onclick=async()=>{
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {expand.hidden=true}
  };
  document.addEventListener('fullscreenchange',()=>{
    const on=!!document.fullscreenElement;
    expand.title=on?'Exit full screen':'Full screen';
    expand.setAttribute('aria-label',expand.title);
    expand.querySelector('path').setAttribute('d',on?'M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6':'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6');
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden) pause();else {queue();wake()}});
  window.addEventListener('online',()=>{failed.clear();for(const [k,v] of routes)if(v==='failed')routes.delete(k);queue();show(latest(),true)});
  window.addEventListener('resize',handleSize);
  // Moving a window to another monitor can change only its DPR.
  function watchDensity() {
    const query = matchMedia('(resolution: '+window.devicePixelRatio+'dppx)');
    query.addEventListener('change',()=>{handleSize();watchDensity()},{once:true});
  }
  watchDensity();
  let density = window.devicePixelRatio;
  function checkDensity() {
    if (density !== window.devicePixelRatio) handleSize();
  }
  if (window.ResizeObserver) {
    try {
      new ResizeObserver(checkDensity).observe($('#frame'),{box:'device-pixel-content-box'});
    } catch {}
  }
  window.addEventListener('focus',checkDensity);
  window.addEventListener('scroll',checkDensity,{passive:true});
  window.addEventListener('pointerdown',checkDensity,{passive:true});
  seek.addEventListener('input',checkDensity,true);
  reduced.addEventListener('change',()=>{pause();preferStill = reduced.matches;resetEngine();show(active,true)});
  segments.forEach((el,n)=>el.style.flexGrow=chapters[n+1]-chapters[n]);
  handleSize();
})();
