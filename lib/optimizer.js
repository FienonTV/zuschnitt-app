
/*
 Eindimensionales Zuschnittproblem mit mehreren Rohlängen (je Material).
 Ziel: minimale Gesamtkosten (Preis je Rohstück; ohne Preis = Länge => minimaler Materialverbrauch).
 Verfahren: randomisierte Mehrfachstarts einer Greedy-Heuristik; pro Rohstück wird mit exakter
 Teilsummen-Dynamik (beschränktes Rucksackproblem) für jede verfügbare Rohlänge das bestmögliche
 Füllmuster berechnet, danach Auswahl der besten Rohlänge; zum Schluss Verkleinerung der Rohlängen.
*/
export function mulberry(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}

export function optimizeMaterial(mat, budgetMs, opts = {}){
  // opts.prioTol: wie viel Prozent MEHR Rohmaterial erlaubt sind, damit Teile mit Priorität zuerst/gebündelt geschnitten werden (Standard 0 = nur bei gleichem Verbrauch)
  const prioTol = Math.max(0, Number(opts.prioTol) || 0);
  const dec = v => { const s=String(Math.round(v*100)/100); const i=s.indexOf('.'); return i<0?0:s.length-i-1 };
  let anyDec=false;
  [mat.kerf, ...mat.stocks.map(s=>s.len), ...mat.parts.map(p=>p.len)].forEach(v=>{ if(dec(v)>0) anyDec=true; });
  const S = anyDec?10:1;
  const R = v=>Math.round(v*S);
  const kerf = R(mat.kerf||0);

  const stocks = mat.stocks.filter(s=>s.len>0 && (s.qty==null || s.qty>0)).map(s=>({
    len:s.len, cap:R(s.len)+kerf, cost:s.remId?s.len*1e-6:((s.price!=null&&s.price>=0)?s.price:s.len), remId:s.remId||null,
    avail:(s.qty==null)?Infinity:Math.floor(s.qty), qty:s.qty
  }));
  // Teilearten (gleiche Länge+Bezeichnung zusammenfassen)
  const map=new Map();
  mat.parts.forEach(p=>{ if(!(p.len>0)||!(p.qty>0)) return; const pr=Number(p.prio)>0?Math.max(1,Math.floor(Number(p.prio))):Infinity; const k=p.len+'|'+(p.label||'')+'|'+pr;
    if(!map.has(k)) map.set(k,{len:p.len,label:p.label||'',prio:pr,count:0}); map.get(k).count+=Math.floor(p.qty); });
  const types=[...map.values()].filter(t=>t.count>0).map(t=>({...t,w:R(t.len)+kerf}));
  const res={material:mat.name,materialId:mat.materialId||null,patterns:[],totalCost:0,stockUsed:0,stockLenSum:0,partLenSum:0,partCount:0,errors:[],unplaced:[]};
  types.forEach(t=>{res.partLenSum+=t.len*t.count;res.partCount+=t.count});
  if(!types.length) return res;
  if(!stocks.length){res.errors.push('Keine Rohlängen definiert.');return res;}
  const maxLen=Math.max(...stocks.map(s=>s.len));
  const tooLong=types.filter(t=>t.len>maxLen);
  if(tooLong.length){res.errors.push('Teile länger als die längste Rohlänge ('+maxLen+'): '+tooLong.map(t=>t.len).join(', '));
    tooLong.forEach(t=>res.unplaced.push({len:t.len,label:t.label,count:t.count}));}
  const usable=types.filter(t=>t.len<=maxLen);
  if(!usable.length) return res;
  const T=usable.length, W=usable.map(t=>t.w);
  const hasPrio=usable.some(t=>t.prio<Infinity);
  const cmp=(x,y)=>(x===y?0:x<y?-1:1);
  const ranks=[...new Set(usable.map(t=>t.prio))].sort(cmp); // aufsteigend: 1 (wichtigste) … Infinity (ohne Priorität)
  const finite=ranks.filter(r=>r<Infinity);

  // DP: bestes Füllmuster für Kapazität cap aus rem[] (shuffled order)
  function fill(cap, rem, order){
    const reach=new Uint8Array(cap+1), used=new Uint16Array(cap+1), first=new Int16Array(cap+1).fill(-1);
    reach[0]=1;
    for(const k of order){
      const n=rem[k], w=W[k]; if(n<=0||w>cap) continue;
      // used für bereits erreichbare Zellen zurücksetzen
      for(let c=0;c<=cap;c++) used[c]=0;
      for(let c=w;c<=cap;c++){
        if(!reach[c] && reach[c-w] && used[c-w]<n){ reach[c]=1; used[c]=used[c-w]+1; first[c]=k; }
      }
    }
    let best=cap; while(best>0&&!reach[best]) best--;
    const take=new Array(T).fill(0); let c=best;
    while(c>0){ const k=first[c]; take[k]++; c-=W[k]; }
    return {take,w:best};
  }
  // Prioritäts-Füllung: erst die höchste Prioritätsklasse so voll wie möglich, den Rest mit den nächsten Klassen auffüllen
  function fillPrio(cap, rem, order){
    const take=new Array(T).fill(0); const r=rem.slice(); let left=cap;
    for(const pr of ranks){
      const masked=r.map((n,k)=>usable[k].prio===pr?n:0); if(!masked.some(n=>n>0)) continue;
      const f=fill(left,masked,order); f.take.forEach((n,k)=>{take[k]+=n;r[k]-=n;}); left-=f.w;
    }
    return {take};
  }
  const sumLen=take=>take.reduce((a,n,k)=>a+n*usable[k].len,0);

  function run(rng, mode, noise, prioMode){
    const rem=usable.map(t=>t.count);
    const av=stocks.map(s=>s.avail);
    const bars=[];
    let left=rem.reduce((a,b)=>a+b,0);
    while(left>0){
      const remW=rem.reduce((a,n,k)=>a+n*W[k],0);
      // Alles auf ein Rohstück? -> günstigstes passendes
      let fin=-1;
      stocks.forEach((s,i)=>{ if(av[i]>0&&s.cap>=remW&&(fin<0||s.cost<stocks[fin].cost)) fin=i; });
      if(fin>=0){ bars.push({si:fin,take:rem.slice()}); av[fin]--; rem.fill(0); left=0; break; }
      const order=[...Array(T).keys()];
      for(let i=T-1;i>0;i--){const j=Math.floor(rng()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
      // optional: größtes Teil erzwingen
      let forced=-1;
      let topPr=Infinity; if(prioMode){ for(let k=0;k<T;k++) if(rem[k]>0&&usable[k].prio<topPr) topPr=usable[k].prio; }
      const elig=k=>rem[k]>0&&(!prioMode||usable[k].prio===topPr);
      if(mode===1){ let bw=-1; for(let k=0;k<T;k++) if(elig(k)&&W[k]>bw){bw=W[k];forced=k;} }
      else if(mode===2){ const ks=[];for(let k=0;k<T;k++)if(elig(k))ks.push(k); forced=ks[Math.floor(rng()*ks.length)]; }
      else if(prioMode&&topPr<Infinity){ let bw=-1; for(let k=0;k<T;k++) if(elig(k)&&W[k]>bw){bw=W[k];forced=k;} }
      const doFill=prioMode?fillPrio:fill;
      let bestI=-1,bestScore=Infinity,bestTake=null;
      stocks.forEach((s,i)=>{
        if(av[i]<=0) return;
        let take;
        if(forced>=0&&W[forced]<=s.cap){
          rem[forced]--; const f=doFill(s.cap-W[forced],rem,order); rem[forced]++;
          take=f.take; take[forced]++;
        } else take=doFill(s.cap,rem,order).take;
        const l=sumLen(take); if(l<=0) return;
        const score=s.cost/l*(1+(noise?rng()*noise:0));
        if(score<bestScore){bestScore=score;bestI=i;bestTake=take;}
      });
      if(bestI<0) break; // Bestand erschöpft
      bars.push({si:bestI,take:bestTake}); av[bestI]--;
      bestTake.forEach((n,k)=>{rem[k]-=n;left-=n;});
    }
    // Rohlängen verkleinern (Bestand freigeben, günstigstes passendes nehmen)
    bars.sort((a,b)=>stocks[b.si].len-stocks[a.si].len);
    bars.forEach(b=>{
      const usedW=b.take.reduce((a,n,k)=>a+n*W[k],0);
      av[b.si]++;
      let bi=b.si;
      stocks.forEach((s,i)=>{ if(av[i]>0&&s.cap>=usedW&&(s.cost<stocks[bi].cost||(s.cost===stocks[bi].cost&&s.len<stocks[bi].len))) bi=i; });
      b.si=bi; av[bi]--;
    });
    const cost=bars.reduce((a,b)=>a+stocks[b.si].cost,0);
    return {bars,cost,left:rem.reduce((a,b)=>a+b,0),rem};
  }

  // Rohstücke mit Prioritätsteilen: wie viele Rohstücke enthalten Teile der Klasse 2 bzw. ≥1 (diese werden zuerst geschnitten)
  const prioStats=r=>{ const kv=finite.map(()=>0); r.bars.forEach(b=>{ let mn=Infinity; b.take.forEach((n,k)=>{ if(n>0&&usable[k].prio<mn) mn=usable[k].prio; }); finite.forEach((rk,i)=>{ if(mn<=rk) kv[i]++; }); }); return {kv}; };
  const cmpKv=(a,c)=>{ for(let i=0;i<a.length;i++) if(a[i]!==c[i]) return a[i]-c[i]; return 0; };
  let best=null; const cands=[]; const t0=Date.now(); let it=0;
  const rng=mulberry(12345);
  while(true){
    const prioMode=hasPrio&&(it%2===1);
    const j=hasPrio?Math.floor(it/2):it;
    const mode=j===0?0:(j%3);          // 0 reiner Greedy, 1 größtes Teil erzwingen, 2 zufälliges erzwingen
    const r=run(rng, mode, j===0?0:0.15, prioMode);
    if(hasPrio){ Object.assign(r,prioStats(r)); if(cands.length<3000) cands.push(r); }
    if(!best||r.left<best.left||(r.left===best.left&&r.cost<best.cost-1e-9)) best=r;
    it++;
    if(Date.now()-t0>budgetMs||it>=4000) break;
  }
  let prioInfo=null;
  if(hasPrio){
    // Auswahl: gleich viele Teile platziert, Kosten höchstens bestes Ergebnis + Toleranz; dann möglichst wenige Rohstücke mit Prioritätsteilen
    const limit=best.cost*(1+prioTol/100)+1e-9;
    const ok=cands.filter(c=>c.left===best.left&&c.cost<=limit);
    ok.sort((a,c)=>cmpKv(a.kv,c.kv)||a.cost-c.cost);
    const pick=ok[0]||best;
    const cnt=(rk)=>usable.filter(t=>t.prio===rk).reduce((a,t)=>a+t.count,0);
    prioInfo={tol:prioTol,baseCost:best.cost,cost:pick.cost,extraPct:best.cost>0?(pick.cost/best.cost-1)*100:0,topRank:finite[0],topCount:cnt(finite[0]),allCount:finite.reduce((a,rk)=>a+cnt(rk),0),
      kTop:pick.kv[0],kAll:pick.kv[pick.kv.length-1],baseKTop:best.kv[0],baseKAll:best.kv[best.kv.length-1],levels:finite.length};
    best=pick;
  }
  res.prio=prioInfo;
  res.iterations=it;
  // Ergebnis aufbereiten, gleiche Muster bündeln
  const groups=new Map();
  best.bars.forEach(b=>{
    const s=stocks[b.si];
    const parts=[]; b.take.forEach((n,k)=>{ for(let i=0;i<n;i++) parts.push(k); });
    parts.sort((a,c)=>cmp(usable[a].prio,usable[c].prio)||usable[c].len-usable[a].len); // Teile mit Priorität zuerst schneiden
    const key=(s.remId?'r'+s.remId:s.len)+':'+parts.join(',');
    if(!groups.has(key)) groups.set(key,{stockLen:s.len,remId:s.remId||undefined,cost:s.cost,count:0,...(Math.min(...parts.map(k=>usable[k].prio))<Infinity?{prio:Math.min(...parts.map(k=>usable[k].prio))}:{}),parts:parts.map(k=>({len:usable[k].len,label:usable[k].label,...(usable[k].prio<Infinity?{prio:usable[k].prio}:{})}))});
    groups.get(key).count++;
  });
  res.patterns=[...groups.values()].sort((a,b)=>cmp(a.prio??Infinity,b.prio??Infinity)||b.stockLen-a.stockLen||b.count-a.count);
  res.patterns.forEach(p=>{
    p.used=p.parts.reduce((a,x)=>a+x.len,0)+Math.max(0,p.parts.length-0)*0; // reine Teilelängen
    p.kerfLoss=(mat.kerf||0)*p.parts.length; // Schnittverlust (inkl. Endschnitt am Rest)
    p.waste=Math.max(0,p.stockLen-p.used-p.kerfLoss);
    res.stockUsed+=p.count; res.totalCost+=p.count*p.cost;
    if(p.remId) res.remnantUsed=(res.remnantUsed||0)+p.count; else res.stockLenSum+=p.count*p.stockLen;
  });
  // Stückzahl je Rohlänge
  const per=new Map(); res.patterns.forEach(p=>{ if(!p.remId) per.set(p.stockLen,(per.get(p.stockLen)||0)+p.count); });
  res.perStock=[...per.entries()].sort((a,b)=>b[0]-a[0]).map(([len,count])=>({len,count}));
  usable.forEach((t,k)=>{ if(best.rem[k]>0) res.unplaced.push({len:t.len,label:t.label,count:best.rem[k]}); });
  if(best.rem.some(n=>n>0)) res.errors.push('Nicht alle Teile konnten platziert werden – der Rohmaterial-Bestand reicht nicht aus.');
  return res;
}

