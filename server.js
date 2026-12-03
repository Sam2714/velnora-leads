const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3030;
const DATA = path.join(__dirname, 'data.json');
const PUBLIC = path.join(__dirname, 'public');
const initial = { settings: { cadenceDays: 3, targetCity: 'New Delhi, India', lastRefresh: null }, leads: [], runs: [] };
function read() { try { return JSON.parse(fs.readFileSync(DATA, 'utf8')); } catch { return structuredClone(initial); } }
function write(data) { fs.writeFileSync(DATA, JSON.stringify(data, null, 2)); }
function json(res, status, body) { res.writeHead(status, {'content-type':'application/json'}); res.end(JSON.stringify(body)); }
function body(req) { return new Promise((resolve, reject) => { let raw=''; req.on('data', c => raw+=c); req.on('end',()=>{ try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('Invalid JSON')); } }); }); }
function clean(v) { return String(v || '').trim(); }
function key(lead) { return clean(lead.website).toLowerCase().replace(/^https?:\/\/(www\.)?/, '') || clean(lead.phone).replace(/\D/g,'') || `${clean(lead.name).toLowerCase()}|${clean(lead.city).toLowerCase()}`; }
function score(lead) {
  let n=20, reasons=[];
  if (lead.website) { n+=25; reasons.push('website'); }
  if (lead.phone) { n+=15; reasons.push('phone'); }
  if (lead.email) { n+=20; reasons.push('email'); }
  if (lead.category) { n+=10; reasons.push('category'); }
  if (lead.address) { n+=10; reasons.push('address'); }
  return { score: Math.min(n,100), reason: reasons.length ? reasons.join(', ') : 'basic listing' };
}
function saveLead(data, raw, source='CSV import') {
  const lead = { id: raw.id || `l_${Date.now()}_${Math.random().toString(36).slice(2,7)}`, name: clean(raw.name), category: clean(raw.category), city: clean(raw.city), address: clean(raw.address), website: clean(raw.website), email: clean(raw.email), phone: clean(raw.phone), source, stage: raw.stage || 'New', notes: clean(raw.notes), updatedAt: new Date().toISOString() };
  if (!lead.name) return 'skipped';
  Object.assign(lead, score(lead));
  const found = data.leads.findIndex(x => key(x) === key(lead));
  if (found >= 0) { data.leads[found] = {...data.leads[found], ...lead, id:data.leads[found].id, stage:data.leads[found].stage || lead.stage}; return 'updated'; }
  data.leads.unshift(lead); return 'created';
}
function parseCsv(text) {
  const lines = text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(Boolean); if (!lines.length) return [];
  const split = s => { const out=[]; let val='', q=false; for (let i=0;i<s.length;i++) { if (s[i]==='"') { if(q&&s[i+1]==='"'){val+='"';i++;} else q=!q; } else if(s[i]===','&&!q){out.push(val.trim());val='';} else val+=s[i]; } out.push(val.trim()); return out; };
  const heads=split(lines.shift()).map(x=>x.toLowerCase().replace(/\s+/g,''));
  return lines.map(line => Object.fromEntries(split(line).map((v,i)=>[heads[i],v])));
}
async function refreshOSM(city) {
  const geocode = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(city)}`, {headers:{'User-Agent':'VelnoraLeadResearch/1.0'}}).then(r=>r.json());
  if (!geocode[0]) throw new Error(`Could not locate ${city}. Try a city and country, e.g. Pune, India.`);
  const g=geocode[0], south=g.boundingbox[0], north=g.boundingbox[1], west=g.boundingbox[2], east=g.boundingbox[3];
  const query=`[out:json][timeout:45];(nwr["amenity"~"restaurant|cafe|clinic|dentist|hospital|gym|beauty_salon"](${south},${west},${north},${east});nwr["shop"](${south},${west},${north},${east}););out center tags 250;`;
  const result = await fetch('https://overpass-api.de/api/interpreter', {method:'POST', headers:{'content-type':'application/x-www-form-urlencoded','User-Agent':'VelnoraLeadResearch/1.0'}, body:'data='+encodeURIComponent(query)}).then(r=>r.json());
  return result.elements.map(e => { const t=e.tags||{}; return {name:t.name, category:t.amenity||t.shop||'local business', address:[t['addr:housenumber'],t['addr:street'],t['addr:postcode']].filter(Boolean).join(' '), city:t['addr:city']||city, website:t.website||t['contact:website'], email:t.email||t['contact:email'], phone:t.phone||t['contact:phone']}; }).filter(x=>x.name);
}
async function runRefresh() {
  const data=read(), started=new Date().toISOString(); let result={created:0,updated:0,skipped:0};
  try { const leads=await refreshOSM(data.settings.targetCity); for (const lead of leads) result[saveLead(data,lead,'OpenStreetMap')]++; data.settings.lastRefresh=started; data.runs.unshift({at:started, source:'OpenStreetMap', status:'success', count:leads.length, message:`${result.created} new, ${result.updated} refreshed`}); }
  catch(e) { data.runs.unshift({at:started,source:'OpenStreetMap',status:'error',count:0,message:e.message}); }
  data.runs=data.runs.slice(0,30); write(data); return { ...result, run:data.runs[0] };
}
function serveFile(res, file, type) { fs.readFile(file,(err,data)=>{ if(err){res.writeHead(404);return res.end('Not found');} res.writeHead(200,{'content-type':type});res.end(data); }); }
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,`http://${req.headers.host}`);
  if(req.method==='GET'&&url.pathname==='/') return serveFile(res,path.join(PUBLIC,'index.html'),'text/html');
  if(req.method==='GET'&&url.pathname==='/app.js') return serveFile(res,path.join(PUBLIC,'app.js'),'application/javascript');
  if(req.method==='GET'&&url.pathname==='/style.css') return serveFile(res,path.join(PUBLIC,'style.css'),'text/css');
  if(req.method==='GET'&&url.pathname==='/api/state') return json(res,200,read());
  if(req.method==='POST'&&url.pathname==='/api/settings') { const p=await body(req),d=read(); d.settings={...d.settings,targetCity:clean(p.targetCity)||d.settings.targetCity,cadenceDays:[1,2,3].includes(+p.cadenceDays)?+p.cadenceDays:d.settings.cadenceDays};write(d);return json(res,200,d.settings); }
  if(req.method==='POST'&&url.pathname==='/api/refresh') return json(res,200,await runRefresh());
  if(req.method==='POST'&&url.pathname==='/api/import') { const p=await body(req),d=read(); let r={created:0,updated:0,skipped:0}; for(const row of parseCsv(p.csv||'')) r[saveLead(d,row,'CSV import')]++; d.runs.unshift({at:new Date().toISOString(),source:'CSV import',status:'success',count:r.created+r.updated,message:`${r.created} new, ${r.updated} refreshed`});write(d);return json(res,200,r); }
  if(req.method==='PATCH'&&url.pathname.startsWith('/api/leads/')) { const id=url.pathname.split('/').pop(),p=await body(req),d=read(),l=d.leads.find(x=>x.id===id);if(!l)return json(res,404,{error:'Lead not found'});Object.assign(l,p,{updatedAt:new Date().toISOString()});Object.assign(l,score(l));write(d);return json(res,200,l); }
  return json(res,404,{error:'Not found'});
});
setInterval(()=>{ const d=read(); if(!d.settings.lastRefresh || Date.now()-new Date(d.settings.lastRefresh).getTime()>=d.settings.cadenceDays*864e5) runRefresh(); }, 60*60*1000);
server.listen(PORT,()=>console.log(`Velnora Leads running at http://localhost:${PORT}`));
