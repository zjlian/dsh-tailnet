/* Client controller: one same-origin state store, polling, actions and view wiring. */

function createTailnetController(ctx) {
  const localeService = ctx.locale;
  const boundT = localeService.bind(TAILNET_NS);
  let lang = localeService.getLocale().active;
  let snapshot = {
    status: 'loading',
    state: null,
    error: null,
    refreshedAt: null,
    settingsOpen: false,
    locale: lang,
  };
  const listeners = new Set();
  let disposed = false;
  let refreshPromise = null;
  let refreshSeq = 0;
  let pollTimer = 0;
  let lastRefreshStarted = 0;
  let settings = null;
  let sidebar = null;
  let hostView = null;
  let confirmPending = false;

  function emit() {
    for (const listener of Array.from(listeners)) {
      try { listener(); } catch (error) { console.error('[dsh-tailnet] subscriber failed', error); }
    }
  }

  function patchSnapshot(patch) {
    snapshot = Object.assign({}, snapshot, patch);
    emit();
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') return function () {};
    listeners.add(listener);
    return function () { listeners.delete(listener); };
  }

  function errorMessage(error) {
    let message = error && error.message ? error.message : String(error);
    message = message.replace(/\s+/g, ' ').trim();
    return message.length > 200 ? message.slice(0, 200) + '…' : message;
  }

  async function requestState() {
    const response = await fetch('/__dsh_tailnet/state', {
      method: 'GET',
      headers: { accept: 'application/json' },
      cache: 'no-store',
      credentials: 'same-origin',
    });
    let data = null;
    try { data = await response.json(); } catch (_) {}
    if (!response.ok) {
      const detail = data && data.error && (data.error.message || data.error.code);
      throw new Error(detail || ('HTTP ' + response.status));
    }
    if (!data || data.product !== 'dsh-tailnet' || !Array.isArray(data.hosts)) {
      throw new Error('unexpected state response');
    }
    return data;
  }

  function pollDelayMs() {
    const configured = snapshot.state && snapshot.state.config ? Number(snapshot.state.config.refreshSeconds) : NaN;
    const seconds = Number.isFinite(configured) ? Math.min(300, Math.max(5, configured)) : 20;
    return seconds * 1000;
  }

  function schedulePoll() {
    if (disposed) return;
    if (pollTimer) { window.clearTimeout(pollTimer); pollTimer = 0; }
    pollTimer = window.setTimeout(function () {
      pollTimer = 0;
      if (disposed) return;
      if (document.visibilityState === 'visible') refresh();
      else schedulePoll();
    }, pollDelayMs());
  }

  function refresh(options) {
    if (disposed) return Promise.resolve();
    const force = !!(options && options.force);
    if (refreshPromise && !force) return refreshPromise;
    // A forced refresh supersedes any in-flight attempt, such as a poll that
    // started before a config save. Only the newest attempt may update the
    // store or schedule the next poll.
    const seq = ++refreshSeq;
    lastRefreshStarted = Date.now();
    const pending = (async function () {
      try {
        const state = await requestState();
        if (disposed || seq !== refreshSeq) return;
        snapshot = Object.assign({}, snapshot, {
          status: 'ready',
          state: state,
          error: null,
          refreshedAt: Date.now(),
        });
        emit();
      } catch (error) {
        if (disposed || seq !== refreshSeq) return;
        snapshot = Object.assign({}, snapshot, {
          status: 'error',
          error: errorMessage(error),
        });
        emit();
      } finally {
        if (refreshPromise === pending) refreshPromise = null;
        if (seq === refreshSeq) schedulePoll();
      }
    })();
    refreshPromise = pending;
    return pending;
  }

  function configMatches(actual, wanted) {
    if (!actual || typeof actual !== 'object' || !wanted || typeof wanted !== 'object') return false;
    for (const key of Object.keys(wanted)) {
      if (key === 'manualHosts') {
        const left = Array.isArray(actual.manualHosts) ? actual.manualHosts : [];
        const right = Array.isArray(wanted.manualHosts) ? wanted.manualHosts : [];
        if (left.length !== right.length) return false;
        for (let i = 0; i < right.length; i++) {
          const a = left[i] || {};
          const b = right[i] || {};
          if (String(a.name || '') !== String(b.name || '')) return false;
          let aUrl = '', bUrl = '';
          try { aUrl = new URL(String(a.url || '')).href; } catch (_) { aUrl = String(a.url || ''); }
          try { bUrl = new URL(String(b.url || '')).href; } catch (_) { bUrl = String(b.url || ''); }
          if (aUrl !== bUrl) return false;
        }
      } else if (String(actual[key]) !== String(wanted[key])) {
        return false;
      }
    }
    return true;
  }

  function sleep(ms) { return new Promise(function (resolve) { window.setTimeout(resolve, ms); }); }

  async function saveConfig(patch) {
    if (disposed) return { ok: false, error: 'plugin is not active' };
    const wanted = {};
    if (patch && typeof patch === 'object') {
      for (const key of ['autoDiscover', 'confirmBeforeOpen', 'showOffline', 'servePort', 'refreshSeconds', 'manualHosts', 'tailscalePath']) {
        if (Object.prototype.hasOwnProperty.call(patch, key)) wanted[key] = patch[key];
      }
    }
    const before = snapshot.state ? snapshot.state.config : null;
    let response = null;
    let data = null;
    try {
      response = await fetch('/__dsh_tailnet/config', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(wanted),
        credentials: 'same-origin',
      });
      try { data = await response.json(); } catch (_) {}
    } catch (_) {
      response = null;
    }
    if (response && response.ok && data && data.ok) {
      await sleep(120);
      await refresh({ force: true });
      return { ok: true };
    }
    if (response && !response.ok) {
      const detail = data && data.error && (data.error.message || data.error.code);
      return { ok: false, error: detail || ('HTTP ' + response.status) };
    }
    // Saving a non-volatile config field restarts the plugin row, so the POST may
    // lose its response while the new instance comes up. Poll the state briefly and
    // treat a matching config as success; otherwise report the failure honestly.
    for (let attempt = 0; attempt < 10; attempt++) {
      await sleep(350);
      if (disposed) return { ok: false, error: 'plugin is not active' };
      // Go through refresh() so this read supersedes older in-flight polls and
      // updates the store through the same generation check as every refresh.
      await refresh({ force: true });
      if (disposed) return { ok: false, error: 'plugin is not active' };
      const state = snapshot.state;
      if (state && configMatches(state.config, wanted) && (!before || JSON.stringify(before) !== JSON.stringify(state.config))) {
        return { ok: true };
      }
    }
    return { ok: false, error: '保存后无法确认配置已生效，请稍后刷新重试' };
  }

  function openSettings() {
    if (disposed || !settings) return;
    if (hostView && hostView.isOpen()) return;
    if (snapshot.settingsOpen) return;
    patchSnapshot({ settingsOpen: true });
    try { settings.open(); } catch (error) {
      console.error('[dsh-tailnet] opening settings failed', error);
      patchSnapshot({ settingsOpen: false });
      showTailnetToast(boundT('toast.openFailed', { detail: errorMessage(error) }), 'error');
    }
  }

  function closeSettings() {
    if (!snapshot.settingsOpen) return;
    patchSnapshot({ settingsOpen: false });
    if (settings) { try { settings.close(); } catch (_) {} }
  }

  function tailnetHostName(host) {
    return (host && (host.name || host.hostName || host.dnsName)) || boundT('host.this');
  }

  async function activateHost(host) {
    if (!host || typeof host !== 'object') return;
    if (host.self) {
      showTailnetToast(boundT('toast.self'));
      return;
    }
    const name = tailnetHostName(host);
    if (!host.online) {
      showTailnetToast(boundT('toast.offline', { name: name }));
      return;
    }
    if (!host.remoteUrl || !/^https?:\/\//i.test(String(host.remoteUrl))) {
      showTailnetToast(boundT('toast.invalidUrl'), 'error');
      return;
    }
    if (hostView && hostView.isOpen()) return;
    if (confirmPending) return;
    const confirmBeforeOpen = !snapshot.state || !snapshot.state.config || snapshot.state.config.confirmBeforeOpen !== false;
    if (confirmBeforeOpen) {
      confirmPending = true;
      let accepted = false;
      try { accepted = await showTailnetConfirm(host, boundT); } finally { confirmPending = false; }
      if (!accepted || disposed) return;
      if (hostView && hostView.isOpen()) return;
    }
    if (snapshot.settingsOpen) closeSettings();
    const desktop = window.dshDesktop;
    const bridge = desktop && desktop.browser;
    if (!bridge || typeof bridge.acquire !== 'function') {
      if (desktop) {
        showTailnetToast(boundT('toast.noBridge'), 'error');
        return;
      }
      // Web (non-Desktop) fallback: the embedded WebView bridge is Desktop-only,
      // so open the remote URL in a new named tab instead of pretending to embed
      // it. `window.name` survives the anonymous login page (which does not boot
      // plugins and drops query/hash on redirect), letting the remote copy of
      // this plugin hide its own host UI after sign-in.
      const opened = window.open(String(host.remoteUrl), TAILNET_HOST_VIEW_NAME);
      if (opened) {
        try { opened.opener = null; } catch (_) {}
      } else {
        showTailnetToast(boundT('toast.popupBlocked'), 'error');
      }
      return;
    }
    if (!hostView) {
      showTailnetToast(boundT('toast.noBridge'), 'error');
      return;
    }
    try {
      await hostView.open(host);
    } catch (error) {
      showTailnetToast(boundT('toast.openFailed', { detail: errorMessage(error) }), 'error');
    }
  }

  function onVisibility() {
    if (disposed || document.visibilityState !== 'visible') return;
    if (Date.now() - lastRefreshStarted > 4000) refresh();
  }
  function onFocus() {
    if (disposed) return;
    if (Date.now() - lastRefreshStarted > 8000) refresh();
  }

  function start() {
    if (disposed) return;
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    refresh();
  }

  function attach(views) {
    if (views.sidebar) sidebar = views.sidebar;
    if (views.settings) settings = views.settings;
    if (views.hostView) hostView = views.hostView;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (pollTimer) { window.clearTimeout(pollTimer); pollTimer = 0; }
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('focus', onFocus);
    if (hostView) { try { hostView.dispose(); } catch (_) {} }
    if (settings) { try { settings.dispose(); } catch (_) {} }
    if (sidebar) { try { sidebar.destroy(); } catch (_) {} }
    hideTailnetToast();
    listeners.clear();
  }

  const controller = {
    getState: function () { return snapshot; },
    subscribe: subscribe,
    refresh: refresh,
    saveConfig: saveConfig,
    openSettings: openSettings,
    closeSettings: closeSettings,
    activateHost: activateHost,
    attach: attach,
    start: start,
    dispose: dispose,
    t: function (key, vars) { return boundT(key, vars); },
    locale: lang,
    platform: (typeof navigator !== 'undefined' && navigator.platform) || '',
    setLocale: function (next) {
      if (next === lang && snapshot.locale === next) return;
      lang = next;
      controller.locale = next;
      // useSyncExternalStore compares snapshots with Object.is; a new locale
      // must publish a new snapshot or the sidebar keeps the old language
      // until the next polling refresh.
      patchSnapshot({ locale: next });
    },
    emit: emit,
  };
  return controller;
}
