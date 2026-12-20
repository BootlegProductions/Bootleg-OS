(() => {
  const element = id => document.getElementById(id);
  const form = element('yt-form');
  const status = element('yt-status');
  const start = element('yt-start');
  const cancel = element('yt-cancel');
  const progress = element('yt-progress');
  const fileLink = element('yt-download');
  const title = element('yt-title');
  const format = element('yt-format');
  const quality = element('yt-quality');
  const helperCheck = element('yt-check-helper');
  const helperStatus = element('yt-helper-status');
  const helperUpdate = element('yt-helper-update');
  const notice = element('yt-notice');
  const openNotice = element('yt-open-notice');

  let hostedApi;
  try {
    const url = new URL(window.BOOTLEG_DOWNLOAD_API);
    if (url.protocol === 'https:') hostedApi = url.origin;
  } catch {
    // An unset online address leaves the Windows helper available.
  }

  const useWindows = new URLSearchParams(window.location.search).get('local') === '1';
  const local = !hostedApi || useWindows;
  const api = local ? 'http://127.0.0.1:47832' : hostedApi;
  let checkingHelper;
  let currentJob;

  async function request(path, options = {}) {
    const response = await fetch(api + path, {
      ...options,
      signal: options.signal ?? AbortSignal.timeout(25000)
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      const unavailable = local
        ? 'The Windows helper did not respond. Check its connection.'
        : 'The online downloader is temporarily unavailable. Try again shortly.';
      throw Error(data?.error || unavailable);
    }
    return data;
  }

  async function checkHelper() {
    if (!checkingHelper) {
      helperStatus.textContent = 'Checking the Windows helper…';
      helperCheck.disabled = true;
      checkingHelper = request('/health', {
        cache: 'no-store',
        signal: AbortSignal.timeout(8000)
      }).then(health => {
        if (!health.localHelper) throw Error('Wrong service');
        helperUpdate.hidden = (health.helperVersion || 1) >= 2;
        helperStatus.textContent = 'Windows helper connected.';
        return true;
      }).catch(() => {
        helperStatus.textContent = 'Start the Windows helper and allow local access if prompted.';
        return false;
      }).finally(() => {
        helperCheck.disabled = false;
        checkingHelper = null;
      });
    }
    return checkingHelper;
  }

  if (local) {
    element('yt-local-setup').hidden = false;
    element('yt-download-limits').textContent = 'Up to 30 minutes and 250 MB in Windows mode.';
    helperCheck.addEventListener('click', checkHelper);
  } else {
    element('yt-public-info').hidden = false;
    quality.querySelector('option[value="1080"]').remove();
    start.setAttribute('aria-describedby', 'yt-download-permission');
    // The notice does not store consent, submit a job, or prevent a later download.
    openNotice.addEventListener('click', () => notice.showModal());
    notice.addEventListener('close', () => openNotice.focus());
  }

  start.disabled = false;
  format.addEventListener('change', () => {
    quality.disabled = format.value === 'mp3';
  });

  cancel.addEventListener('click', () => {
    if (!currentJob?.id) return;
    const job = currentJob;
    currentJob = null;
    job.controller.abort();
    status.textContent = 'Download cancelled.';
    cancel.hidden = true;
    progress.hidden = true;
    start.disabled = false;
    request('/jobs/' + job.id, {method: 'DELETE'}).catch(() => {});
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (currentJob) return;

    const job = {controller: new AbortController()};
    const signal = AbortSignal.any([job.controller.signal, AbortSignal.timeout(240000)]);
    currentJob = job;
    start.disabled = true;
    fileLink.hidden = true;
    cancel.hidden = true;
    progress.hidden = false;
    progress.removeAttribute('value');
    status.textContent = 'Checking video…';
    title.textContent = '';

    try {
      if (local && !await checkHelper()) {
        throw Error('The Windows helper is not connected.');
      }

      const checkingStarted = performance.now();
      status.textContent = 'Checking video on YouTube…';
      const data = await request('/jobs', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
        body: JSON.stringify({
          url: element('yt-url').value,
          format: format.value,
          quality: quality.value,
          // In online mode the form explains the confirmation beside Download.
          authorized: !local
        })
      });
      job.id = data.id;
      cancel.hidden = false;

      while (currentJob === job) {
        const next = await request('/jobs/' + job.id, {
          signal: AbortSignal.any([signal, AbortSignal.timeout(25000)])
        });
        if (currentJob !== job) return;
        title.textContent = next.title || '';
        if (next.status === 'failed') throw Error(next.error);
        if (next.status === 'cancelled') {
          status.textContent = 'Download cancelled.';
          progress.hidden = true;
          return;
        }
        if (next.status === 'ready') {
          progress.value = 100;
          status.textContent = 'Ready to save.';
          fileLink.href = api + '/jobs/' + job.id + '/file';
          fileLink.hidden = false;
          return;
        }
        if (next.status === 'checking') {
          status.textContent = performance.now() - checkingStarted > 8000
            ? 'Still checking formats…' : 'Checking video on YouTube…';
        } else if (next.status === 'converting') {
          status.textContent = 'Converting…';
        } else {
          status.textContent = 'Downloading… ' + Math.round(next.progress || 0) + '%';
        }
        if (next.progress) progress.value = next.progress;

        await new Promise(resolve => setTimeout(resolve, next.status === 'checking' ? 500 : 900));
      }
    } catch (error) {
      if (currentJob !== job) return;
      status.textContent = error instanceof TypeError || error.name === 'TimeoutError'
        ? local ? 'Could not connect to the Windows helper.' : 'Could not connect to the online downloader. Try again shortly.'
        : error.message;
      progress.hidden = true;
    } finally {
      if (currentJob === job) {
        currentJob = null;
        start.disabled = false;
        cancel.hidden = true;
      }
    }
  });
})();
