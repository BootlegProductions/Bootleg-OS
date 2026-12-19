// A bounded, temporary-file download service. No shell commands or arbitrary URLs.
import http from 'node:http';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtemp, readdir, stat, rm} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
export function youtubeURL(input){
 let u;try{u=new URL(input)}catch{throw Error('Enter a valid YouTube link.')}
 if(u.protocol!=='https:' || u.username || u.password || u.port)throw Error('Use an HTTPS YouTube link.');
 let id;
 if(u.hostname==='youtu.be')id=u.pathname.slice(1);
 else if(['youtube.com','www.youtube.com','m.youtube.com'].includes(u.hostname)){
  if(u.pathname==='/watch')id=u.searchParams.get('v');
  else if(/^\/(shorts|embed)\//.test(u.pathname))id=u.pathname.split('/')[2];
 }
 if(!/^[a-zA-Z0-9_-]{11}$/.test(id||''))throw Error('Use a link to one YouTube video, not a channel or playlist.');
 return 'https://www.youtube.com/watch?v='+id;
}
function attachment(title, videoId, format) {
 const safe=Array.from(String(title||'').toWellFormed().replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,'').trim()).slice(0,140).join('').replace(/[. ]+$/,'');
 const stem=safe && !/^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(safe) ? safe : 'bootleg-'+videoId;
 const name=stem+'.'+format;
 const fallback=name.replace(/[^\x20-\x7e]/g,'_');
 const encoded=encodeURIComponent(name).replace(/['()*]/g,char=>'%'+char.charCodeAt(0).toString(16).toUpperCase());
 return "attachment; filename=\""+fallback+"\"; filename*=UTF-8''"+encoded;
}

export function formatArgs(format,quality){
 if(!['mp4','mp3'].includes(format)||!['720','1080'].includes(quality))throw Error('Choose MP4 or MP3 and a supported quality.');
 return format==='mp3'?['-f','bestaudio/best','-x','--audio-format','mp3','--audio-quality','192K']:
 ['-f',`bv*[height<=${quality}][ext=mp4]+ba[ext=m4a]/b[height<=${quality}][ext=mp4]`,'--merge-output-format','mp4'];
}
function run(args,{onLine,signal,timeout=180000,ignoreConfig=false}={}){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.env.YTDLP||'yt-dlp',[...(ignoreConfig ? ['--ignore-config'] : []), '--no-playlist', '--no-warnings', '--js-runtimes', 'node', ...args],{signal});
  let stdout='',stderr='',pending='';
  child.stdout.on('data',chunk=>{stdout+=chunk;pending+=chunk;const lines=pending.split('\n');pending=lines.pop();lines.forEach(l=>onLine?.(l));if(stdout.length>2000000)child.kill()});
  child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-4000)});
  const timer=setTimeout(()=>child.kill('SIGKILL'),timeout);
  child.on('error',e=>{clearTimeout(timer);reject(e)});
  child.on('close',code=>{clearTimeout(timer);code===0?resolve(stdout):reject(Error(/Sign in to confirm.*(?:bot|human)/i.test(stderr)?'YouTube asked this PC to confirm it is human. Run Bootleg Helper setup and choose R to refresh the download tools, then retry. If it still fails, open this video on YouTube and check whether it plays normally.':/Sign in/i.test(stderr)?'YouTube requires sign-in for this video. Open its YouTube page to check its access requirements.':stderr.slice(-600)||'Download stopped or timed out.'))});
 });
}
export function createService({localHost, localRoute, publicMode = false} = {}) {
 const maxMinutes = publicMode ? 10 : 30;
 const maxMiB = publicMode ? 80 : 250;
 const maxBytes = maxMiB * 1024 * 1024;
 const retentionMs = (publicMode ? 10 : 30) * 60_000;
 const maxActive = publicMode ? 1 : 2;
 const publicStarts = [];
 let transfers = 0;
 const jobs=new Map(),rates=new Map();let active=0;
 const allowed=(process.env.ALLOWED_ORIGINS||'').split(',').filter(Boolean);
 const sweep=setInterval(()=>{const now=Date.now();for(const [id,j]of jobs)if(now-j.created>retentionMs && (!publicMode || j.finished)){j.abort.abort();jobs.delete(id);rm(j.dir,{recursive:true,force:true}).catch(()=>{})}for(const [ip,r]of rates)if(now-r.start>60000)rates.delete(ip)},60000);sweep.unref();
 const server=http.createServer(async(req,res)=>{
  const origin=req.headers.origin;
  if(localHost && (req.headers.host !== localHost ||
      (['POST','DELETE'].includes(req.method) && !allowed.includes(origin)))) {
    res.writeHead(403);res.end();return;
  }
  if(origin&&!allowed.includes(origin)){res.writeHead(403);res.end();return}
  if(origin){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin')}
  res.setHeader('Access-Control-Allow-Methods','GET,POST,DELETE,OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type');if(localHost&&origin&&req.headers['access-control-request-private-network']==='true')res.setHeader('Access-Control-Allow-Private-Network','true');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  const json=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data))};
  if(req.method==='OPTIONS'){res.writeHead(204);res.end();return}
  const path=new URL(req.url,'http://service').pathname;
  if(path==='/health'&&req.method==='GET'){json(200,{ready:true,formats:['mp4','mp3'],maxMinutes,...(publicMode ? {maxMiB, retentionMinutes: 10} : {}),...(localHost?{localHelper:true,helperVersion:2}:{})});return}
  try{
   if(localRoute && await localRoute({path,req,res,json}))return;
   const match=path.match(/^\/jobs\/([a-f0-9]{48})(\/file)?$/);
   if(match){
    const j=jobs.get(match[1]);if(!j){json(404,{error:'This download expired. Create a new one.'});return}
    if (req.method === 'DELETE' && !match[2]) {
     j.status = 'cancelled';
     j.abort.abort();
     if (publicMode && j.finished) {
      await rm(j.dir, {recursive: true, force: true}).catch(() => {});
      jobs.delete(match[1]);
     }
     json(200, {status: j.status});
     return;
    }
    if(req.method!=='GET'){json(405,{error:'Method not supported.'});return}
    if(match[2]){
     if(j.status!=='ready'){json(409,{error:'The file is not ready.'});return}
     if (publicMode && transfers >= 2) {
      res.setHeader('Retry-After', '15');
      json(503, {error: 'File transfers are busy. Try again shortly.'});
      return;
     }
     const stream = createReadStream(j.file);
     if (publicMode) {
      transfers++;
      res.once('close', () => { transfers--; });
     }
     res.writeHead(200, {
      'Content-Type': j.format === 'mp3' ? 'audio/mpeg' : 'video/mp4',
      'Content-Length': j.size,
      'Content-Disposition': attachment(j.title, j.videoId, j.format)
     });
     stream.once('error', () => res.destroy());
     res.once('close', () => stream.destroy());
     stream.pipe(res);
     return;
    }
    json(200,{status:j.status,progress:j.progress,title:j.title,error:j.error});return;
   }
   if(path!=='/jobs'||req.method!=='POST'){json(404,{error:'Route not found.'});return}
   if (!publicMode) {
    const ip = req.socket.remoteAddress;
    let rate = rates.get(ip);
    if (!rate || Date.now() - rate.start > 60_000) {
     rate = {start: Date.now(), count: 0};
     rates.set(ip, rate);
    }
    if (++rate.count > 5) {
     json(429, {error: 'Please wait a minute before starting another download.'});
     return;
    }
   }
   let body = '';
   for await (const chunk of req) {
    body += chunk;
    if (body.length > 4096) {
     json(413, {error: 'Request too large.'});
     return;
    }
   }
   let data;
   try {
    data = JSON.parse(body);
   } catch {
    throw Error('Invalid request.');
   }
   const url = youtubeURL(data.url);
   if (publicMode && (data.quality !== '720' || data.authorized !== true)) {
    json(400, {error: 'Choose 720p or MP3 and confirm you are allowed to download the video.'});
    return;
   }
   const args = formatArgs(data.format, data.quality);
   if (active >= maxActive || (publicMode && jobs.size >= 3)) {
    res.setHeader('Retry-After', '60');
    json(503, {error: 'Download slots are busy. Try again shortly.'});
    return;
   }
   if (publicMode) {
    const cutoff = Date.now() - 60 * 60_000;
    while (publicStarts.length && publicStarts[0] <= cutoff) publicStarts.shift();
    if (publicStarts.length >= 8) {
     res.setHeader('Retry-After', String(Math.max(1, Math.ceil((publicStarts[0] - cutoff) / 1000))));
     json(429, {error: 'The public downloader has reached its hourly limit.'});
     return;
    }
    publicStarts.push(Date.now());
   }
   // Reserve the slot before awaiting disk I/O, including on slow disks.
   active++;
   let dir;
   try {
    dir = await mkdtemp(join(tmpdir(), 'bootleg-'));
   } catch {
    active--;
    json(503, {error: 'Temporary download storage is unavailable.'});
    return;
   }
   const id = randomBytes(24).toString('hex');
   const j = {
    created: Date.now(), status: 'checking', progress: 0, dir, format: data.format,
    videoId: url.split('=')[1], abort: new AbortController(), finished: false
   };
   jobs.set(id, j);
   json(202,{id});
   (async()=>{
    try{
     await run([...args,'--match-filters',`duration > 0 & duration <= ${maxMinutes * 60} & !is_live`,
       '--no-simulate','--print','before_dl:BOOTLEG_TITLE:%(title)j',
       '--max-filesize',`${maxMiB}M`,'--progress','--newline','--progress-template','download:PROGRESS:%(progress._percent_str)s',
       '-o',join(dir,'media.%(ext)s'),url],{signal:j.abort.signal,timeout: publicMode ? 120_000 : 240_000, ignoreConfig: publicMode, onLine: line => {
       if (j.status === 'cancelled') return;
       if(line.startsWith('BOOTLEG_TITLE:')){
        try{j.title=JSON.parse(line.slice('BOOTLEG_TITLE:'.length))}catch{}
        j.status='downloading';
       }
       if(line.startsWith('PROGRESS:')){
        j.progress=Math.min(99,parseFloat(line.slice(9))||0);
        j.status='downloading';
       }
       if(line.includes('[Merger]')||line.includes('[ExtractAudio]'))j.status='converting';
     }});
     if (j.status === 'cancelled') throw Error('Download cancelled.');
     if (j.status === 'checking') throw Error(`Choose a completed video up to ${maxMinutes} minutes long.`);
     const files=(await readdir(dir)).filter(f=>f.endsWith('.'+j.format));if(files.length!==1)throw Error('No complete file was produced.');
     j.file=join(dir,files[0]);j.size=(await stat(j.file)).size;if(j.size>maxBytes)throw Error(`The completed file exceeds the ${maxMiB} MB limit.`);
     j.status='ready';j.progress=100;
    } catch (e) {
     if (j.status !== 'cancelled') {
      j.status = 'failed';
      j.error = publicMode ? 'This video could not be downloaded within the public limits.' : e.message;
     }
     await rm(dir, {recursive: true, force: true}).catch(() => {});
    } finally {
     j.finished = true;
     if (publicMode && j.status === 'cancelled') jobs.delete(id);
     active--;
    }
   })();
  }catch(e){json(400,{error:e.message})}
 });
 server.on('close',()=>{clearInterval(sweep);for(const j of jobs.values()){j.abort.abort();rm(j.dir,{recursive:true,force:true}).catch(()=>{})}});return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
 const publicMode = process.env.BOOTLEG_PUBLIC_MODE === '1';
 if (publicMode && !process.env.ALLOWED_ORIGINS) {
  throw Error('Configure the production Bootleg OS origin before starting public mode.');
 }
 const host = publicMode ? '127.0.0.1' : '0.0.0.0';
 createService({publicMode}).listen(Number(process.env.PORT) || 10000, host);
}
