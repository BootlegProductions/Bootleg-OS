(() => {
 const form=document.querySelector('#yt-form'),status=document.querySelector('#yt-status'),start=document.querySelector('#yt-start'),cancel=document.querySelector('#yt-cancel'),progress=document.querySelector('#yt-progress'),download=document.querySelector('#yt-download');
 const helperCheck = document.getElementById('yt-check-helper');
 const helperStatus = document.getElementById('yt-helper-status');
 let api='http://127.0.0.1:47832',job,stopped=false;
 let checkingHelper;
 let local=true;
 let hostedApi;
 try {
  const url = new URL(window.BOOTLEG_DOWNLOAD_API);
  if (url.protocol === 'https:') hostedApi = url.origin;
 } catch {
  // An empty setting leaves the original Windows helper unchanged.
 }
 const useWindows = new URLSearchParams(window.location.search).get('local') === '1';
 if (hostedApi && !useWindows) {
  api = hostedApi;
  local = false;
 }
 if (hostedApi) {
  const modeSwitch = document.querySelector('#yt-mode-switch');
  const modeLink = document.querySelector('#yt-mode-link');
  modeSwitch.hidden = false;
  if (local) {
   modeLink.href = window.location.pathname;
   modeLink.textContent = 'Switch back to the online downloader';
  }
 }
 async function request(path,options={}){const r=await fetch(api+path,{...options,signal: options.signal ?? AbortSignal.timeout(25000)});const data=await r.json();if(!r.ok)throw Error(data.error||'The download service is unavailable.');return data}
 function checkHelper() {
  if (!checkingHelper) {
   checkingHelper = (async () => {
    helperStatus.textContent = 'Checking Bootleg Helper on this computer…';
    helperCheck.disabled = true;

    try {
     const health = await request('/health', {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000)
     });
     if (!health.localHelper) {
      throw new Error('The local service did not identify itself as Bootleg Helper.');
     }
     const update = document.getElementById('yt-helper-update');
     if (update) update.hidden = (health.helperVersion || 1) >= 2;
     helperStatus.textContent = 'Bootleg Helper is connected. This checks the connection, not whether YouTube will accept a specific video.';
     return true;
    } catch {
     helperStatus.textContent = 'Could not reach Bootleg Helper. On your Windows PC, start the helper and allow local network access if your browser asks.';
     return false;
    } finally {
     helperCheck.disabled = false;
    }
   })().finally(() => {
    checkingHelper = null;
   });
  }

  return checkingHelper;
 }

 helperCheck.closest('.app-helper-check').hidden = !local;
 const permission = document.querySelector('#yt-authorized');
 const qualityControl = document.querySelector('#yt-quality');
 if (!local) {
  document.querySelector('#yt-local-setup').style.display = 'none';
  document.querySelector('#yt-public-permission').hidden = false;
  permission.required = true;
  qualityControl.querySelector('option[value="1080"]').remove();
  document.querySelector('#yt-download-limits').textContent =
   'Public downloads: MP4 up to 720p or MP3, 10 minutes and 80 MB maximum. Links expire after about 10 minutes.';
 }
 helperCheck.addEventListener('click', checkHelper);
 status.textContent=local?'Install Bootleg Helper once, then click Download.':'Paste a video link to begin.';
 start.disabled=false;
 document.querySelector('#yt-format').addEventListener('change',e=>{document.querySelector('#yt-quality').disabled=e.target.value==='mp3'});
 cancel.addEventListener('click',async()=>{stopped=true;try{await request('/jobs/'+job,{method:'DELETE'})}catch{}status.textContent='Download cancelled.';cancel.hidden=true;progress.hidden=true});
 form.addEventListener('submit',async e=>{
  e.preventDefault();job=undefined;stopped=false;start.disabled=true;download.hidden=true;cancel.hidden=true;progress.hidden=false;progress.removeAttribute('value');status.textContent='Checking video…';document.querySelector('#yt-title').textContent='';
  try{
   const update=document.querySelector('#yt-helper-update');
   if(update)update.hidden=true;
   if(local){
    status.textContent='Connecting to Bootleg Helper…';
    if (!await checkHelper()) {
     throw new Error('Bootleg Helper is not connected. See the connection check above.');
    }
   }
   const checkingStarted=performance.now();
   status.textContent='Checking video on YouTube…';
   const data=await request('/jobs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:document.querySelector('#yt-url').value,format:document.querySelector('#yt-format').value,quality:qualityControl.value,authorized:!local && permission.checked})});job=data.id;cancel.hidden=false;
   while(!stopped){const j=await request('/jobs/'+job);if(stopped)return;document.querySelector('#yt-title').textContent=j.title||'';
    if(j.status==='failed')throw Error(j.error);if(j.status==='cancelled'){status.textContent='Download cancelled.';break}
    if(j.status==='ready'){progress.value=100;status.textContent=local ? 'Ready. Your file is available for 30 minutes from when you started.' : 'Ready. Save your file now before the link expires.';download.href=api+'/jobs/'+job+'/file';download.hidden=false;break}
    status.textContent=j.status==='checking'?(performance.now()-checkingStarted>8000?'Still waiting for YouTube to list the available formats…':'Checking video on YouTube…'):j.status==='converting'?'Converting your file…':`Downloading… ${Math.round(j.progress)}%`;if(j.progress)progress.value=j.progress;
    await new Promise(r=>setTimeout(r,j.status==='checking'?500:900));
   }
  }catch(error){if (!stopped) status.textContent = !local && (error instanceof TypeError || error.name === 'TimeoutError')
    ? 'The public downloader could not connect. Please try again shortly.' : error.message;progress.hidden=true}finally{start.disabled=false;cancel.hidden=true}
 });
})();
