// ARCHIVO GENERADO por scripts/sync-core.js — no editar a mano.
// Origen: prototype/banco-proyectos.html (bloque CORE), sha256 e7700151018419226a76c26d7138fbf3dedaf41d9886627b197f00bca7c1f716
'use strict';
/*CORE-START*/
var CORE=(function(){
  var MESES=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  function nk(s){return String(s==null?'':s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'')}
  function num(v){
    if(typeof v==='number') return isFinite(v)?v:0;
    var s=String(v==null?'':v).replace(/[\s$]/g,''); if(!s) return 0;
    if(s.indexOf(',')>-1) s=s.replace(/\./g,'').replace(',','.');
    else if(/^-?\d{1,3}(\.\d{3}){2,}$/.test(s)) s=s.replace(/\./g,'');
    var n=Number(s); return isFinite(n)?n:0;
  }
  function str(v){return String(v==null?'':v).replace(/\s+/g,' ').trim()}
  function idx(head){var ix={};head.forEach(function(h,i){var k=nk(h);if(!(k in ix))ix[k]=i;});return ix}
  function getter(ix){return function(r,k){var i=ix[k];return i==null?'':r[i]}}
  function findCol(ix,cands){for(var i=0;i<cands.length;i++){for(var k in ix){if(k.indexOf(cands[i])===0)return k;}}return null}

  // ---- Anexo 1: matriz de seguimiento del PDM ----
  function parseAnexo(sheets){
    var names=Object.keys(sheets), pick=function(t){return names.filter(function(n){return nk(n).indexOf(t)>-1})[0]};
    var sM=pick('matriz'), sF=pick('fuente'), sI=pick('instruc'), sO=pick('resumenporods');
    var sP=names.filter(function(n){return nk(n)==='proyectos'})[0]||names.filter(function(n){var k=nk(n);return k.indexOf('proyecto')>-1&&k.indexOf('ods')<0})[0];
    if(!sM) throw new Error('No se encontró la hoja "Matriz indicadores". Sube el Anexo 1 – Matriz de seguimiento del PDM.');
    var out={metas:[],lineas:{},proyectos:[],fuentes:[],corte:'',titulo:'',odsNombres:{}};
    if(sI){ (sheets[sI]||[]).slice(0,4).forEach(function(r){var t=str(r&&r[0]); var m=t.match(/corte:?\s*([^.]+)/i); if(m) out.corte=m[1].trim(); if(/PDM|plan de desarrollo/i.test(t)&&!out.titulo) out.titulo=t;}); }
    var rows=sheets[sM], ix=idx(rows[0]), g=getter(ix);
    if(!('metadeproducto' in ix)) throw new Error('La hoja de la matriz no tiene la columna "Meta de producto".');
    var yn=function(v){var s=nk(v);return s==='si'?'si':s==='no'?'no':(s===''?null:'na')};
    var cY24=findCol(ix,['cumplida2024']), cY25=findCol(ix,['cumplida2025']), cY26=findCol(ix,['cumplida2026']);
    var cInv26=findCol(ix,['inversionprogramada2026']), cAcum=findCol(ix,['metaacumulada2026']), cComp=findCol(ix,['compromisos2026']), cObl=findCol(ix,['obligaciones2026']), cPag=findCol(ix,['pagos2026']), cPd=findCol(ix,['presupuestodefinitivo2026']), cProy=findCol(ix,['proyectosbppim','proyecto']);
    rows.slice(1).forEach(function(r,i){
      var meta=str(g(r,'metadeproducto')), cl=str(g(r,'codlinea'));
      if(!meta||!/^\d+$/.test(cl)) return;
      var cp=str(g(r,'codproducto'));
      var key=('m'+i+'_'+cp).replace(/[^A-Za-z0-9_]/g,'_');
      out.lineas[cl]=str(g(r,'lineaestrategica'));
      out.metas.push({k:key,l:cl,s:str(g(r,'sector')),pc:str(g(r,'codprograma')),p:str(g(r,'programa')),c:cp,m:meta,i:str(g(r,'indicador')),r:str(g(r,'responsable')),
        b:str(cProy?g(r,cProy):'').split(/[^0-9]+/).filter(function(x){return x.length>=8}),
        lb:num(g(r,'lineabase')),mc:num(g(r,'metacuatrienio')),
        p24:num(g(r,'prog2024')),i24:num(g(r,'inversion2024')),p25:num(g(r,'prog2025')),i25:num(g(r,'inversion2025')),
        p26:num(g(r,'prog2026')),i26:num(cInv26?g(r,cInv26):0),a26:num(cAcum?g(r,cAcum):0),
        c26:num(cComp?g(r,cComp):0),o26:num(cObl?g(r,cObl):0),g26:num(cPag?g(r,cPag):0),p27:num(g(r,'prog2027')),
        t:str(g(r,'territorio')),obs:str(g(r,'observaciones')),pd26:num(cPd?g(r,cPd):0),
        ods:('ods' in ix)?str(g(r,'ods')):'',odsm:('metaods' in ix)?str(g(r,'metaods')):'',
        y24o:cY24?yn(g(r,cY24)):null,y25o:cY25?yn(g(r,cY25)):null,y26o:cY26?yn(g(r,cY26)):null});
    });
    if(sP){ var pr=sheets[sP], pix=idx(pr[0]), pg=getter(pix);
      var cB=findCol(pix,['codbppim','bpin','codigo']), cN=findCol(pix,['proyecto','nombre']);
      pr.slice(1).forEach(function(r){ var b=str(pg(r,cB)); if(!/^\d{8,}$/.test(b)) return;
        out.proyectos.push({bpin:b,n:str(pg(r,cN)),est:str(pg(r,findCol(pix,['estado']))),an:str(pg(r,findCol(pix,['ano','anio']))),l:str(pg(r,findCol(pix,['linea']))),
          sec:str(pg(r,findCol(pix,['sector']))),resp:str(pg(r,findCol(pix,['responsable']))),pd:num(pg(r,findCol(pix,['presupuestodefinitivo','presupuesto']))),
          comp:num(pg(r,findCol(pix,['compromisos']))),pag:num(pg(r,findCol(pix,['pagos']))),terr:str(pg(r,findCol(pix,['territorio']))),ods:str(pg(r,findCol(pix,['odsalqueaporta'])))}); }); }
    if(sO){ var orows=sheets[sO]; for(var oi=0;oi<Math.min(orows.length,8);oi++){ var oh=(orows[oi]||[]).map(nk); if(oh[0]==='ods'&&oh.indexOf('objetivo')>-1){ orows.slice(oi+1).forEach(function(r){ var n=str(r[0]); if(/^\d+$/.test(n)) out.odsNombres[n]=str(r[oh.indexOf('objetivo')]); }); break; } } }
    if(sF){ var fr=sheets[sF], fix=idx(fr[0]), fg=getter(fix);
      fr.slice(1).forEach(function(r){ var c=str(fg(r,findCol(fix,['codfuente']))); if(!c) return;
        out.fuentes.push({g:str(fg(r,findCol(fix,['grupo']))),c:c,n:str(fg(r,findCol(fix,['fuentedefinanciacion','fuente']))),pi:num(fg(r,findCol(fix,['presupuestoinicial']))),
          pd:num(fg(r,findCol(fix,['presupuestodefinitivo']))),comp:num(fg(r,findCol(fix,['compromisos']))),obl:num(fg(r,findCol(fix,['obligaciones']))),pag:num(fg(r,findCol(fix,['pagos']))),obs:str(fg(r,findCol(fix,['observacion'])))}); }); }
    if(!out.metas.length) throw new Error('La matriz no tiene metas con código de línea.');
    return out;
  }

  // Cálculo de una meta con sus ediciones
  function metaCalc(m,e){
    e=e||{};
    var a26=e.a26!=null?num(e.a26):m.a26, c26=e.c26!=null?num(e.c26):m.c26, o26=e.o26!=null?num(e.o26):m.o26, g26=e.g26!=null?num(e.g26):m.g26;
    var y=function(p,ok){return p>0?(ok?'si':'no'):'na'};
    var y24=m.y24o||y(m.p24,m.i24>0), y25=m.y25o||y(m.p25,m.i25>0), y26=(e.a26==null&&m.y26o)?m.y26o:y(m.p26,a26>0);
    var progT=m.p24+m.p25+m.p26+m.p27, prog3=m.p24+m.p25+m.p26;
    var cum=(y24==='si'?m.p24:0)+(y25==='si'?m.p25:0)+(y26==='si'?m.p26:0);
    return {a26:a26,c26:c26,o26:o26,g26:g26,t:e.t!=null?e.t:m.t,obs:e.obs!=null?e.obs:m.obs,y24:y24,y25:y25,y26:y26,
      av3:prog3>0?cum/prog3:null,avC:progT>0?cum/progT:null,fis26:m.p26>0?a26/m.p26:null,fin26:m.i26>0?c26/m.i26:null,
      rez:(y24==='no'||y25==='no'||y26==='no')};
  }
  function resumenLineas(metas,edits,lineas){
    var L={};
    metas.forEach(function(m){
      var c=metaCalc(m,edits[m.k]), o=L[m.l]||(L[m.l]={l:m.l,n:lineas[m.l]||('Línea '+m.l),metas:0,c24:0,p24:0,c25:0,p25:0,c26:0,p26:0,rez:0,i24:0,i25:0,i26:0,comp:0,av3s:0,av3n:0,avCs:0,avCn:0});
      o.metas++; if(c.y24!=='na'){o.p24++; if(c.y24==='si')o.c24++;} if(c.y25!=='na'){o.p25++; if(c.y25==='si')o.c25++;} if(c.y26!=='na'){o.p26++; if(c.y26==='si')o.c26++;}
      if(c.rez)o.rez++; o.i24+=m.i24; o.i25+=m.i25; o.i26+=m.i26; o.comp+=c.c26;
      if(c.av3!=null){o.av3s+=c.av3;o.av3n++;} if(c.avC!=null){o.avCs+=c.avC;o.avCn++;}
    });
    return Object.keys(L).sort(function(a,b){return +a-+b}).map(function(k){var o=L[k];o.av3=o.av3n?o.av3s/o.av3n:null;o.avC=o.avCn?o.avCs/o.avCn:null;o.fin=o.i26>0?o.comp/o.i26:null;return o});
  }

  // ---- PIIP: Proyecto seguimiento actividades acumulado ----
  var PREQ=['proyectoid','productoid','actividadid','bpin','nombreproyecto','vigencia','periodo','costovigente','obligadovigente'];
  function pid2(y,m){m=+m;return y+'-'+(m<10?'0':'')+m}
  function pName(id){var p=String(id).split('-');return MESES[+p[1]-1]+' '+p[0]}
  function prevId(id){var p=id.split('-'),m=+p[1]-1;return m<1?null:pid2(p[0],m)}
  function readPiip(rows){
    if(!rows||rows.length<2) throw new Error('El archivo no tiene filas de datos.');
    var ix=idx(rows[0]), g=getter(ix), miss=PREQ.filter(function(k){return !(k in ix)});
    if(miss.length) throw new Error('No parece el reporte "Proyecto seguimiento actividades acumulado" de PIIP. Faltan columnas: '+miss.join(', ')+'.');
    var data=rows.slice(1).filter(function(r){return r&&r.some(function(x){return str(x)!==''})}), counts={};
    data.forEach(function(r){var k=pid2(str(g(r,'vigencia')),str(g(r,'periodo')));counts[k]=(counts[k]||0)+1});
    var ks=Object.keys(counts).filter(function(k){return /^\d{4}-(0[1-9]|1[0-2])$/.test(k)}).sort(function(a,b){return counts[b]-counts[a]});
    if(!ks.length) throw new Error('No se encontró vigencia y periodo válidos.');
    var period=ks[0], cat={proyectos:{},productos:{},actividades:{}}, act={}, ind={}, corte='', n=0, ent={};
    data.forEach(function(r){var e=str(g(r,'codigoentidad'));if(e)ent[e]=(ent[e]||0)+1});
    var entidad=Object.keys(ent).sort(function(a,b){return ent[b]-ent[a]})[0]||'';
    data.forEach(function(r){
      if(pid2(str(g(r,'vigencia')),str(g(r,'periodo')))!==period) return;
      var p=str(g(r,'proyectoid')), a=str(g(r,'actividadid')); if(!p||!a) return;
      var ik=str(g(r,'productoid'))+'|'+str(g(r,'codigoindicador'));
      cat.proyectos[p]={b:str(g(r,'bpin')),n:str(g(r,'nombreproyecto')),s:str(g(r,'sector'))};
      if(!cat.productos[ik]) cat.productos[ik]={p:p,n:str(g(r,'producto'))||str(g(r,'indicador'))||('Producto '+str(g(r,'codigoproducto'))),i:str(g(r,'indicador'))||str(g(r,'umi'))||'Indicador principal',a:/^s/i.test(str(g(r,'acumula')))?1:0};
      cat.actividades[a]={k:ik,n:str(g(r,'nombreentregableactividad'))||('Actividad '+a)};
      act[a]=[num(g(r,'costovigente')),num(g(r,'obligadovigente')),num(g(r,'obligadoreserva'))];
      ind[ik]=[num(g(r,'metavigencia')),num(g(r,'avanceejecutado'))];
      if(!corte) corte=str(g(r,'fechacorte')); n++;
    });
    return {period:period,corte:corte,rows:n,cat:cat,act:act,ind:ind,extra:ks.length-1,entidad:entidad};
  }
  // ejecución PIIP por BPIN
  function piipByBpin(cat,per,prev){
    var out={};
    Object.keys(per.act||{}).forEach(function(aid){
      var ca=cat.actividades[aid], cp=ca&&cat.productos[ca.k], pr=cp&&cat.proyectos[cp.p]; if(!pr) return;
      var o=out[pr.b]||(out[pr.b]={b:pr.b,n:pr.n,s:pr.s,vig:0,obl:0,res:0,mes:prev?0:null,acts:[],inds:{}});
      var v=per.act[aid], pv=prev?(prev.act&&prev.act[aid]?prev.act[aid][1]:0):null;
      o.vig+=v[0]; o.obl+=v[1]; o.res+=v[2]; if(pv!=null) o.mes+=v[1]-pv;
      o.acts.push({n:ca.n,vig:v[0],obl:v[1],mes:pv==null?null:v[1]-pv});
      if(per.ind&&per.ind[ca.k]&&!o.inds[ca.k]) o.inds[ca.k]={n:cp.n,i:cp.i,meta:per.ind[ca.k][0],av:per.ind[ca.k][1]};
    });
    Object.keys(out).forEach(function(b){var o=out[b];o.pct=o.vig>0?o.obl/o.vig:null;var L=Object.keys(o.inds).map(function(k){return o.inds[k]}).filter(function(x){return x.meta>0});o.fis=L.length?L.reduce(function(s,x){return s+Math.min(x.av/x.meta,1)},0)/L.length:null;});
    return out;
  }
  function resumenODS(metas,edits,nombres){
    var O={};
    metas.forEach(function(m){ if(!m.ods) return; var c=metaCalc(m,edits[m.k]), o=O[m.ods]||(O[m.ods]={ods:m.ods,n:nombres[m.ods]||('ODS '+m.ods),metas:0,aldia:0,rez:0,av3s:0,av3n:0,inv:0,comp:0,bpins:{}});
      o.metas++; if(c.rez)o.rez++; else o.aldia++; if(c.av3!=null){o.av3s+=c.av3;o.av3n++;} o.inv+=m.i24+m.i25+m.i26; o.comp+=c.c26; m.b.forEach(function(b){o.bpins[b]=1}); });
    return Object.keys(O).sort(function(a,b){return +a-+b}).map(function(k){var o=O[k];o.av3=o.av3n?o.av3s/o.av3n:null;o.pctAlDia=o.metas?o.aldia/o.metas:null;o.nProy=Object.keys(o.bpins).length;o.estado=o.rez===0?'Cumple':(o.pctAlDia>=0.7?'Cumpliendo con rezagos':'En riesgo');return o});
  }

  // ---- Ejecución presupuestal exportada de SAP u otro sistema financiero ----
  var SYN={bpin:['bpin','codigobpin','codbppim','codigobppim','codigoproyecto','codproyecto','proyectobpin'],
    pep:['elementopep','pep','denominacionpep','descripcionpep','nombreproyecto','descripcionproyecto','denominacionproyecto','proyecto','descripcion','denominacion','nombre'],
    fuente:['denominacionfondo','nombrefondo','fuentedefinanciacion','fuentefinanciacion','nombrefuente','fuente','fondo','recurso'],
    rubro:['posicionpresupuestaria','pospresupuestaria','pospre','rubro','codigorubro','posicion'],
    pd:['presupuestodefinitivo','apropiaciondefinitiva','presupuestoactual','presupuestovigente','apropiacionvigente','presupuestoactualizado','definitivo','apropiacion','presupuesto'],
    comp:['compromisos','compromiso','registrospresupuestales','registropresupuestal','comprometido','registros','rp'],
    obl:['obligaciones','obligacion','obligado','causado','causaciones'],
    pag:['pagos','pago','pagado','giros','girado']};
  function mapCols(head){
    var used={}, map={};
    ['bpin','comp','obl','pag','pd','fuente','rubro','pep'].forEach(function(f){
      var best=-1,score=0;
      head.forEach(function(h,i){ if(used[i]||!h) return; SYN[f].forEach(function(s,si){ var sc=h===s?100-si:(h.indexOf(s)===0?60-si:(h.indexOf(s)>-1?30-si:0)); if(/saldo|disponible|porcentaje|^pct|^por/.test(h)&&f!=='pep') sc-=50; if(sc>score){score=sc;best=i;} }); });
      if(best>-1&&score>0){map[f]=best;used[best]=1;}
    });
    return map;
  }
  function parseEjecucion(rows){
    if(!rows||!rows.length) throw new Error('El archivo está vacío.');
    var hr=-1,map=null;
    for(var i=0;i<Math.min(rows.length,25);i++){ var h=(rows[i]||[]).map(nk), m=mapCols(h), money=['pd','comp','obl','pag'].filter(function(k){return k in m}).length; if(money>=2){hr=i;map=m;break;} }
    if(hr<0) throw new Error('No se encontraron columnas de presupuesto (definitivo, compromisos, obligaciones o pagos). Revisa que el reporte tenga una fila de encabezados.');
    var head=rows[hr], porP={}, porF={}, n=0, sinB=0, T={pd:0,comp:0,obl:0,pag:0};
    var hk=head.map(nk), nameCol=-1; hk.forEach(function(h,i){ if(nameCol<0&&i!==map.pep&&i!==map.fuente&&/denominacion|descripcion|nombre/.test(h)&&!/fondo|fuente/.test(h)) nameCol=i; });
    if(nameCol<0) nameCol=map.pep!=null?map.pep:-1;
    rows.slice(hr+1).forEach(function(r){
      if(!r||!r.some(function(x){return str(x)!==''})) return;
      var txt=r.map(str).join(' ');
      if(/^total|^subtotal/i.test(str(r[0]))||/\btotal general\b/i.test(txt)) return;
      var v={pd:num(r[map.pd]),comp:num(r[map.comp]),obl:num(r[map.obl]),pag:num(r[map.pag])};
      if(!v.pd&&!v.comp&&!v.obl&&!v.pag) return;
      n++; ['pd','comp','obl','pag'].forEach(function(k){T[k]+=v[k]});
      var b=map.bpin!=null?str(r[map.bpin]).replace(/\D/g,''):'';
      if(!/^\d{11,15}$/.test(b)){ var mm=(map.pep!=null?str(r[map.pep]):txt).match(/\b(20\d{9,13})\b/); b=mm?mm[1]:''; }
      if(b){ var o=porP[b]||(porP[b]={n:nameCol>-1?str(r[nameCol]):'',pd:0,comp:0,obl:0,pag:0,filas:0}); ['pd','comp','obl','pag'].forEach(function(k){o[k]+=v[k]}); o.filas++; } else sinB++;
      var f=map.fuente!=null?str(r[map.fuente]):''; if(f){ var of=porF[f]||(porF[f]={pd:0,comp:0,obl:0,pag:0}); ['pd','comp','obl','pag'].forEach(function(k){of[k]+=v[k]}); }
    });
    var cols={}; Object.keys(map).forEach(function(k){cols[k]=str(head[map[k]])});
    return {cols:cols,porProyecto:porP,porFuente:porF,filas:n,sinBpin:sinB,totales:T};
  }

  // ---- Proyectos desde XML: tree = {tag, attrs:{}, text, children:[]} ----
  var XSYN={bpin:['bpin','codigobpin','codbpin','codigobppim','codbppim','numerobpin'],id:['identificador','idproyecto','idmga','codigoproyecto','codigo','id'],
    nombre:['nombreproyecto','nombre','proyecto','titulo','descripcionproyecto'],sector:['sector','nombresector'],estado:['estadoproyecto','estado'],
    costo:['costototal','valortotal','valorproyecto','costo','valor','presupuesto'],entidad:['entidad','nombreentidad','entidadresponsable','municipio'],
    objetivo:['objetivogeneral','objetivo','proposito'],problema:['problemacentral','problema'],programa:['programa','nombreprograma'],
    anio:['anioregistro','ano','anio','vigencia'],responsable:['responsable','dependencia','secretaria']};
  function flatFields(el){
    var f={}; Object.keys(el.attrs||{}).forEach(function(a){f[nk(a)]=str(el.attrs[a])});
    (el.children||[]).forEach(function(c){ if(!(c.children||[]).length){ var k=nk(c.tag); if(k&&!(k in f)) f[k]=str(c.text); } });
    return f;
  }
  function pickField(f,cands){ for(var i=0;i<cands.length;i++){ if(f[cands[i]]!=null&&f[cands[i]]!=='') return f[cands[i]]; } var ks=Object.keys(f); for(var j=0;j<cands.length;j++){ for(var k=0;k<ks.length;k++){ if(ks[k].indexOf(cands[j])>-1&&f[ks[k]]!=='') return f[ks[k]]; } } return ''; }
  function parseProyectosXml(tree){
    var groups={};
    (function walk(el,path){ var kids=el.children||[], byTag={};
      kids.forEach(function(c){(byTag[c.tag]=byTag[c.tag]||[]).push(c)});
      Object.keys(byTag).forEach(function(t){ var key=path+'/'+t; (groups[key]=groups[key]||{tag:t,els:[]}).els=groups[key].els.concat(byTag[t]); });
      kids.forEach(function(c){walk(c,path+'/'+c.tag)}); })(tree,'');
    var best=null,bestScore=0;
    Object.keys(groups).forEach(function(k){ var g=groups[k], sample=g.els.slice(0,20).map(flatFields), nf=sample.reduce(function(s,f){return s+Object.keys(f).length},0)/Math.max(1,sample.length);
      if(nf<2) return; var hit=0; sample.forEach(function(f){ if(pickField(f,XSYN.bpin)||pickField(f,XSYN.id)) hit+=2; if(pickField(f,XSYN.nombre)) hit+=2; if(pickField(f,XSYN.costo)) hit+=1; });
      var tagBonus=/proyect/i.test(g.tag)?3:0, sc=(hit/sample.length+tagBonus)*Math.log(2+g.els.length);
      if(sc>bestScore){bestScore=sc;best=g;} });
    if(!best) return {tag:'',registros:[],campos:[]};
    var campos={};
    var regs=best.els.map(function(el){ var f=flatFields(el); Object.keys(f).forEach(function(k){campos[k]=1});
      var b=String(pickField(f,XSYN.bpin)).replace(/\D/g,''); if(!/^\d{8,15}$/.test(b)){ var any=Object.keys(f).map(function(k){return f[k]}).join(' ').match(/\b(20\d{9,13})\b/); b=any?any[1]:''; }
      return {bpin:b,id:pickField(f,XSYN.id),nombre:pickField(f,XSYN.nombre),sector:pickField(f,XSYN.sector),estado:pickField(f,XSYN.estado),costo:num(pickField(f,XSYN.costo)),entidad:pickField(f,XSYN.entidad),
        objetivo:pickField(f,XSYN.objetivo),problema:pickField(f,XSYN.problema),programa:pickField(f,XSYN.programa),anio:pickField(f,XSYN.anio),responsable:pickField(f,XSYN.responsable)}; }).filter(function(r){return r.nombre||r.bpin});
    return {tag:best.tag,registros:regs,campos:Object.keys(campos)};
  }
  function treeToText(tree,limit){
    var out=[]; (function w(el,d){ var t=str(el.text); var at=Object.keys(el.attrs||{}).map(function(a){return a+'='+el.attrs[a]}).join(' ');
      if(t||at) out.push(new Array(d+1).join('  ')+el.tag+(at?' ['+at+']':'')+(t?': '+t:'')); (el.children||[]).forEach(function(c){w(c,d+1)}); })(tree,0);
    return out.join('\n').slice(0,limit||200000);
  }

  // ---- Texto de un Excel para que la IA lo lea (MGA exportada a Excel) ----
  function sheetsToText(sheets,limit){
    var out=''; Object.keys(sheets).forEach(function(n){ out+='\n=== Hoja: '+n+' ===\n'; (sheets[n]||[]).forEach(function(r){ var line=(r||[]).map(str).filter(Boolean).join(' | '); if(line) out+=line+'\n'; }); });
    return out.slice(0,limit||200000);
  }
  return {parseAnexo:parseAnexo,metaCalc:metaCalc,resumenLineas:resumenLineas,resumenODS:resumenODS,readPiip:readPiip,piipByBpin:piipByBpin,parseEjecucion:parseEjecucion,sheetsToText:sheetsToText,parseProyectosXml:parseProyectosXml,treeToText:treeToText,pName:pName,prevId:prevId,num:num,MESES:MESES};
})();
/*CORE-END*/
module.exports = CORE;
module.exports.CORE_SHA256 = "e7700151018419226a76c26d7138fbf3dedaf41d9886627b197f00bca7c1f716";
