/* Full-content remote DSH WebView, its confirmation dialog and lightweight toast. */

const TAILNET_HOSTVIEW_CSS = `
.dsh-tailnet-hostview {
  position: fixed; inset: 0; z-index: 2147483000;
  display: flex; flex-direction: column;
  width: 100vw; height: 100vh; min-width: 0; min-height: 0;
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-primary, #0f1115);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);
  isolation: isolate;
}
.dsh-tailnet-hostbar {
  flex: none; display: flex; align-items: center; gap: 10px;
  height: 44px; box-sizing: border-box;
  padding: 0 14px 0 10px;
  background: var(--dsw-alias-bg-base, #fff);
  border-bottom: 0.5px solid var(--dsw-alias-border-l1, rgba(0,0,0,.06));
  color: var(--dsw-alias-label-primary, #0f1115);
  /* The host bar is this window's title bar in remote view: drag the window
     from its empty space; interactive children opt out below. */
  -webkit-app-region: drag;
  user-select: none;
}
.dsh-tailnet-back {
  flex: none; display: inline-flex; align-items: center; gap: 5px;
  height: 30px; padding: 0 10px 0 7px;
  border: none; border-radius: var(--dsw-radius-sm, 8px);
  background: transparent; color: var(--dsw-alias-label-primary, #0f1115);
  font-family: inherit; font-size: 13px; font-weight: 500; line-height: 20px;
  cursor: pointer; -webkit-app-region: no-drag;
}
@media (hover: hover) {
  .dsh-tailnet-back:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
.dsh-tailnet-back:focus-visible,
.dsh-tailnet-confirm button:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary, #2d6fa8);
  outline-offset: 1px;
}
.dsh-tailnet-backIcon { display: inline-flex; align-items: center; justify-content: center; }
.dsh-tailnet-hostname {
  flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 14px; font-weight: 500; line-height: 20px;
}
.dsh-tailnet-hoststatus {
  flex: none; display: inline-flex; align-items: center; gap: 5px;
  margin-left: 2px; color: var(--dsw-alias-label-tertiary, #81858c);
  font-size: 11px; line-height: 16px; white-space: nowrap;
}
.dsh-tailnet-hoststatusDot {
  width: 6px; height: 6px; border-radius: 50%; flex: none;
  background: var(--dsw-alias-state-warn-primary, #d97706);
}
.dsh-tailnet-hostview[data-phase="ready"] .dsh-tailnet-hoststatusDot { background: var(--dsw-alias-state-success-primary, #22c55e); }
.dsh-tailnet-hostview[data-phase="error"] .dsh-tailnet-hoststatusDot { background: var(--dsw-alias-state-error-primary, #ec1313); }
.dsh-tailnet-hostview[data-phase="opening"] .dsh-tailnet-hoststatusDot,
.dsh-tailnet-hostview[data-phase="connecting"] .dsh-tailnet-hoststatusDot,
.dsh-tailnet-hostview[data-phase="loading"] .dsh-tailnet-hoststatusDot { animation: dsh-tailnet-pulse 1.2s ease-in-out infinite; }
.dsh-tailnet-hostbody {
  position: relative; flex: 1 1 auto; min-height: 0; min-width: 0;
  display: flex; overflow: hidden; background: var(--dsw-alias-bg-base, #fff);
}
.dsh-tailnet-webview {
  position: relative; z-index: 1; flex: 1 1 auto;
  width: 100%; height: 100%; min-width: 0; min-height: 0;
  border: 0; background: var(--dsw-alias-bg-base, #fff);
}
.dsh-tailnet-hoststate {
  position: absolute; inset: 0; z-index: 2;
  display: flex; align-items: center; justify-content: center;
  padding: 24px; box-sizing: border-box;
  background: var(--dsw-alias-bg-base, #fff);
}
.dsh-tailnet-hostview[data-phase="ready"] .dsh-tailnet-hoststate { display: none; }
.dsh-tailnet-stateCard {
  display: flex; flex-direction: column; align-items: center;
  max-width: 460px; text-align: center;
}
.dsh-tailnet-spinner {
  width: 24px; height: 24px; margin-bottom: 16px;
  border: 2px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1));
  border-top-color: var(--dsw-alias-label-secondary, #61666b);
  border-radius: 50%; animation: dsh-tailnet-spin 0.8s linear infinite;
}
.dsh-tailnet-stateIcon {
  display: none; width: 30px; height: 30px; margin-bottom: 14px;
  align-items: center; justify-content: center;
  color: var(--dsw-alias-state-error-primary, #ec1313);
}
.dsh-tailnet-hostview[data-phase="error"] .dsh-tailnet-spinner { display: none; }
.dsh-tailnet-hostview[data-phase="error"] .dsh-tailnet-stateIcon { display: inline-flex; }
.dsh-tailnet-stateTitle {
  margin: 0 0 8px; color: var(--dsw-alias-label-primary, #0f1115);
  font-size: 15px; font-weight: 500; line-height: 22px;
}
.dsh-tailnet-hostview[data-phase="error"] .dsh-tailnet-stateTitle { color: var(--dsw-alias-state-error-primary, #ec1313); }
.dsh-tailnet-stateText { margin: 0 0 8px; color: var(--dsw-alias-label-secondary, #61666b); font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.dsh-tailnet-stateHint { margin: 0; color: var(--dsw-alias-label-tertiary, #81858c); font-size: 12px; line-height: 18px; }
.dsh-tailnet-stateCode { margin: 10px 0 0; color: var(--dsw-alias-label-tertiary, #81858c); font-size: 11px; line-height: 16px; font-variant-numeric: tabular-nums; }
.dsh-tailnet-retry {
  display: none; align-items: center; justify-content: center;
  margin-top: 14px; height: 32px; padding: 0 14px;
  border: none; border-radius: var(--dsw-radius-md, 12px);
  background: var(--dsw-alias-label-primary, #0f1115); color: var(--dsw-alias-bg-base, #fff);
  font-family: inherit; font-size: 13px; line-height: 20px; cursor: pointer;
  -webkit-app-region: no-drag;
}
.dsh-tailnet-hostview[data-phase="error"] .dsh-tailnet-retry { display: inline-flex; }
@media (hover: hover) { .dsh-tailnet-retry:hover { opacity: .88; } }
.dsh-tailnet-retry:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #2d6fa8); outline-offset: 1px; }
@keyframes dsh-tailnet-spin { to { transform: rotate(360deg); } }
@keyframes dsh-tailnet-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }

.dsh-tailnet-confirmLayer {
  position: fixed; inset: 0; z-index: 2147483100;
  display: flex; align-items: center; justify-content: center;
  padding: 24px; box-sizing: border-box;
  background: rgba(15, 17, 21, 0.34);
  color: var(--dsw-alias-label-primary, #0f1115);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);
}
.dsh-tailnet-confirm {
  width: 440px; max-width: 100%; box-sizing: border-box;
  padding: 22px 22px 18px;
  background: var(--dsw-alias-bg-overlay, #e9ecf2);
  color: var(--dsw-alias-label-primary, #0f1115);
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(0,0,0,.06));
  border-radius: var(--dsw-radius-lg, 16px);
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.18);
}
.dsh-tailnet-confirm h2 { margin: 0 0 10px; font-size: 16px; font-weight: 600; line-height: 24px; }
.dsh-tailnet-confirm p { margin: 0 0 8px; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary, #61666b); overflow-wrap: anywhere; }
.dsh-tailnet-confirm p.dsh-tailnet-confirmTarget { color: var(--dsw-alias-label-tertiary, #81858c); font-size: 12px; line-height: 18px; }
.dsh-tailnet-confirm p.dsh-tailnet-confirmWarning { color: var(--dsw-alias-state-warn-primary, #b45309); font-size: 12px; line-height: 18px; }
.dsh-tailnet-confirmActions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
.dsh-tailnet-confirmActions button {
  height: 32px; padding: 0 14px; border-radius: var(--dsw-radius-md, 12px);
  font-family: inherit; font-size: 13px; line-height: 20px; cursor: pointer;
}
.dsh-tailnet-confirmCancel { border: 0.5px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1)); background: transparent; color: var(--dsw-alias-label-primary, #0f1115); }
@media (hover: hover) { .dsh-tailnet-confirmCancel:hover { background: var(--dsw-alias-interactive-bg-hover); } }
.dsh-tailnet-confirmOpen { border: none; background: var(--dsw-alias-label-primary, #0f1115); color: var(--dsw-alias-bg-base, #fff); }
@media (hover: hover) { .dsh-tailnet-confirmOpen:hover { opacity: .88; } }

.dsh-tailnet-toast {
  position: fixed; left: 50%; bottom: 28px; z-index: 2147483300;
  transform: translateX(-50%);
  max-width: min(520px, calc(100vw - 32px)); box-sizing: border-box;
  padding: 9px 14px; border-radius: var(--dsw-radius-md, 12px);
  background: var(--dsw-alias-label-primary, #0f1115);
  color: var(--dsw-alias-bg-base, #fff);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);
  font-size: 13px; line-height: 20px; text-align: center;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.2);
  pointer-events: none;
}
.dsh-tailnet-toast[data-tone="error"] { background: var(--dsw-alias-state-error-primary, #ec1313); color: #fff; }
`;

let tailnetToastEl = null;
let tailnetToastTimer = 0;

function hideTailnetToast() {
  if (tailnetToastTimer) { window.clearTimeout(tailnetToastTimer); tailnetToastTimer = 0; }
  if (tailnetToastEl && tailnetToastEl.parentElement) tailnetToastEl.parentElement.removeChild(tailnetToastEl);
  tailnetToastEl = null;
}

function showTailnetToast(text, tone) {
  if (typeof document === 'undefined') return;
  const isError = tone === 'error';
  if (!tailnetToastEl) {
    tailnetToastEl = document.createElement('div');
    tailnetToastEl.className = 'dsh-tailnet-toast';
    tailnetToastEl.setAttribute('data-dsh-tailnet', 'toast');
    document.body.appendChild(tailnetToastEl);
  }
  tailnetToastEl.setAttribute('data-tone', tone || 'info');
  // Errors should interrupt assistive tech and stay long enough to read.
  tailnetToastEl.setAttribute('role', isError ? 'alert' : 'status');
  tailnetToastEl.setAttribute('aria-live', isError ? 'assertive' : 'polite');
  tailnetToastEl.textContent = String(text || '');
  if (tailnetToastTimer) window.clearTimeout(tailnetToastTimer);
  tailnetToastTimer = window.setTimeout(function () { hideTailnetToast(); }, isError ? 6000 : 3600);
}

function tailnetHostDisplayName(host, t) {
  return (host && (host.name || host.hostName || host.dnsName)) || t('host.this');
}

/** Never show credentials (the auto-login token) in the confirmation text. */
function tailnetRedactUrl(raw) {
  const text = typeof raw === 'string' ? raw : '';
  if (!text) return '';
  try {
    const parsed = new URL(text);
    let changed = false;
    for (const key of new Set(parsed.searchParams.keys())) {
      if (/token|secret|api[_-]?key|^key$|^auth$/i.test(key)) {
        parsed.searchParams.set(key, '***');
        changed = true;
      }
    }
    return changed ? parsed.toString() : text;
  } catch (_) {
    return text.replace(/([?&][^=&#]*(?:token|secret|api[_-]?key)[^=&#]*=)[^&#]*/gi, '$1***');
  }
}

function showTailnetConfirm(host, t) {
  return new Promise(function (resolve) {
    const previousFocus = document.activeElement;
    const layer = document.createElement('div');
    layer.className = 'dsh-tailnet-confirmLayer';
    layer.setAttribute('data-dsh-tailnet', 'confirm');
    layer.innerHTML = [
      '<div class="dsh-tailnet-confirm" role="dialog" aria-modal="true" aria-labelledby="dsh-tailnet-confirm-title" aria-describedby="dsh-tailnet-confirm-desc dsh-tailnet-confirm-target dsh-tailnet-confirm-warning">',
      '  <h2 id="dsh-tailnet-confirm-title" data-part="title"></h2>',
      '  <p id="dsh-tailnet-confirm-desc" data-part="body"></p>',
      '  <p class="dsh-tailnet-confirmTarget" id="dsh-tailnet-confirm-target" data-part="target"></p>',
      '  <p class="dsh-tailnet-confirmWarning" id="dsh-tailnet-confirm-warning" data-part="warning"></p>',
      '  <div class="dsh-tailnet-confirmActions">',
      '    <button type="button" class="dsh-tailnet-confirmCancel" data-dsh-tailnet="confirm-cancel"></button>',
      '    <button type="button" class="dsh-tailnet-confirmOpen" data-dsh-tailnet="confirm-open"></button>',
      '  </div>',
      '</div>',
    ].join('\n');
    const $ = function (part) { return layer.querySelector('[data-part="' + part + '"]'); };
    const name = tailnetHostDisplayName(host, t);
    $('title').textContent = t('confirm.title');
    $('body').textContent = t('confirm.body', { name: name });
    $('target').textContent = host && host.remoteUrl ? t('confirm.target', { url: tailnetRedactUrl(host.remoteUrl) }) : '';
    $('warning').textContent = t('confirm.warning');
    const cancelBtn = layer.querySelector('[data-dsh-tailnet="confirm-cancel"]');
    const openBtn = layer.querySelector('[data-dsh-tailnet="confirm-open"]');
    cancelBtn.textContent = t('confirm.cancel');
    openBtn.textContent = t('confirm.open');

    let settled = false;
    function finish(ok) {
      if (settled) return;
      settled = true;
      window.removeEventListener('keydown', onKey, true);
      if (layer.parentElement) layer.parentElement.removeChild(layer);
      if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') {
        try { previousFocus.focus({ preventScroll: true }); } catch (_) {}
      }
      resolve(!!ok);
    }
    function onKey(event) {
      if (event.key === 'Escape') { event.preventDefault(); finish(false); return; }
      if (event.key !== 'Tab') return;
      // Keep keyboard focus inside the two-button dialog. Initial focus is the
      // safe action (Cancel), so a stray Enter never grants remote owner access.
      const active = document.activeElement;
      if (active !== cancelBtn && active !== openBtn) {
        event.preventDefault();
        (event.shiftKey ? openBtn : cancelBtn).focus();
        return;
      }
      event.preventDefault();
      const next = active === cancelBtn ? openBtn : cancelBtn;
      next.focus();
    }
    layer.addEventListener('click', function (event) {
      if (event.target === layer) finish(false);
    });
    cancelBtn.addEventListener('click', function () { finish(false); });
    openBtn.addEventListener('click', function () { finish(true); });
    window.addEventListener('keydown', onKey, true);
    document.body.appendChild(layer);
    // Default to Cancel: opening a remote grants that machine's DSH owner
    // permissions, so Enter on first paint must not be an implicit approval.
    try { cancelBtn.focus({ preventScroll: true }); } catch (_) {}
  });
}

function tailnetHostViewErrorText(code, t) {
  if (code === -102) return t('hostview.err.connectionRefused');
  if (code === -105) return t('hostview.err.nameNotResolved');
  if (code === -118 || code === -7) return t('hostview.err.timeout');
  if (code <= -200 && code >= -299) return t('hostview.err.cert');
  if (code === -106) return t('hostview.err.network');
  return t('hostview.err.generic', { code: code });
}

// DSH answers an invalid/mismatched launch token with this plain-text 401 page.
// That is the stale-token case after the other machine updates or reloads the
// plugin: its old 3081 endpoint still hands out a token the current Host no
// longer accepts. Only match the exact text/plain document so a conversation
// that quotes this message can never trigger the restart card.
const STALE_AUTH_PAGE_PROBE = "(() => { try { if (document.contentType !== 'text/plain') return false; const body = document.body; const text = body ? String(body.innerText || body.textContent || '').replace(/\\s+/g, ' ').trim() : ''; return text === 'dsh web authentication required; reopen the URL printed by dsh web.'; } catch (_) { return false; } })()";

function createTailnetHostView(options) {
  const controller = options.controller;
  let current = null;
  let disposed = false;

  function t(key, vars) { return controller.t(key, vars); }

  function emit(name, detail) {
    try { window.dispatchEvent(new CustomEvent(name, { detail: detail || {} })); } catch (_) {}
  }

  function buildLayer(host) {
    const name = tailnetHostDisplayName(host, t);
    const layer = document.createElement('div');
    layer.className = 'dsh-tailnet-hostview';
    layer.setAttribute('data-dsh-tailnet', 'hostview');
    layer.setAttribute('data-phase', 'opening');
    layer.setAttribute('data-host-id', String(host.id || ''));
    layer.setAttribute('data-host-name', name);
    layer.setAttribute('role', 'region');
    layer.setAttribute('aria-label', t('hostview.region', { name: name }));
    layer.setAttribute('aria-busy', 'true');
    layer.innerHTML = [
      '<div class="dsh-tailnet-hostbar" data-dsh-tailnet="hostbar">',
      '  <button type="button" class="dsh-tailnet-back" data-dsh-tailnet="back"><span class="dsh-tailnet-backIcon" aria-hidden="true"></span><span data-part="backLabel"></span></button>',
      '  <span class="dsh-tailnet-hostname" data-part="hostName"></span>',
      '  <span class="dsh-tailnet-hoststatus" data-part="status"><span class="dsh-tailnet-hoststatusDot" aria-hidden="true"></span><span data-part="statusText"></span></span>',
      '</div>',
      '<div class="dsh-tailnet-hostbody" data-dsh-tailnet="hostbody">',
      '  <div class="dsh-tailnet-hoststate" data-part="state" role="status">',
      '    <div class="dsh-tailnet-stateCard">',
      '      <div class="dsh-tailnet-stateIcon" data-part="stateIcon" aria-hidden="true"></div>',
      '      <div class="dsh-tailnet-spinner" data-part="spinner" aria-hidden="true"></div>',
      '      <h2 class="dsh-tailnet-stateTitle" data-part="stateTitle"></h2>',
      '      <p class="dsh-tailnet-stateText" data-part="stateText"></p>',
      '      <p class="dsh-tailnet-stateHint" data-part="stateHint"></p>',
      '      <p class="dsh-tailnet-stateCode" data-part="stateCode"></p>',
      '      <button type="button" class="dsh-tailnet-retry" data-part="retry" data-dsh-tailnet="retry"></button>',
      '    </div>',
      '  </div>',
      '</div>',
    ].join('\n');
    const q = function (part) { return layer.querySelector('[data-part="' + part + '"]'); };
    const backBtn = layer.querySelector('[data-dsh-tailnet="back"]');
    q('backLabel').textContent = t('hostview.back');
    q('hostName').textContent = name;
    q('hostName').title = host.dnsName || host.hostName || name;
    q('backLabel').parentElement.setAttribute('aria-label', t('hostview.back'));
    q('backLabel').parentElement.setAttribute('title', t('hostview.back'));
    layer.querySelector('.dsh-tailnet-backIcon').innerHTML = tailnetIcon('arrowLeft', 16);
    q('stateIcon').innerHTML = tailnetIcon('alert', 28);
    q('retry').textContent = t('hostview.retry');
    return layer;
  }

  function setPhase(ctx, phase, info) {
    const layer = ctx.layer;
    if (!layer.isConnected) return;
    layer.setAttribute('data-phase', phase);
    layer.setAttribute('aria-busy', phase === 'ready' || phase === 'error' ? 'false' : 'true');
    const q = function (part) { return layer.querySelector('[data-part="' + part + '"]'); };
    const name = tailnetHostDisplayName(ctx.host, t);
    let statusText = '';
    if (phase === 'opening' || phase === 'connecting') {
      q('stateTitle').textContent = t('hostview.connecting', { name: name });
      q('stateText').textContent = t('hostview.loginHint');
      q('stateHint').textContent = '';
      q('stateCode').textContent = '';
      statusText = t('hostview.status.connecting');
    } else if (phase === 'loading') {
      q('stateTitle').textContent = t('hostview.loading');
      q('stateText').textContent = t('hostview.loginHint');
      q('stateHint').textContent = '';
      q('stateCode').textContent = '';
      statusText = t('hostview.status.loading');
    } else if (phase === 'ready') {
      statusText = t('hostview.status.ready');
    } else if (phase === 'error') {
      const code = info && typeof info.code === 'number' ? info.code : 0;
      const detail = info && info.reason ? String(info.reason) : '';
      const staleAuth = info && info.kind === 'stale-auth';
      if (staleAuth) {
        q('stateTitle').textContent = t('hostview.staleAuthTitle');
        q('stateText').textContent = t('hostview.staleAuthText');
        q('stateHint').textContent = t('hostview.staleAuthHint');
        q('stateCode').textContent = '';
      } else {
        q('stateTitle').textContent = t('hostview.failedTitle');
        q('stateText').textContent = tailnetHostViewErrorText(code, t) + (detail ? ' ' + detail : '');
        q('stateHint').textContent = t('hostview.failedHint');
        q('stateCode').textContent = code ? t('hostview.errorCode', { code: code }) : '';
      }
      ctx.errorKind = staleAuth ? 'stale-auth' : '';
      statusText = t('hostview.status.failed');
    }
    if (phase !== 'error') ctx.errorKind = '';
    q('statusText').textContent = statusText;
    emit('dsh-tailnet:hostview-phase', { phase: phase, hostId: String(ctx.host.id || ''), code: info && info.code });
  }

  async function open(host) {
    if (disposed) throw new Error('host view is disposed');
    if (current) return;
    const bridge = window.dshDesktop && window.dshDesktop.browser;
    if (!bridge || typeof bridge.acquire !== 'function') throw new Error('Desktop WebView bridge is unavailable');
    let remoteUrl = typeof host.remoteUrl === 'string' ? host.remoteUrl.trim() : '';
    if (!remoteUrl || !/^https?:\/\//i.test(remoteUrl)) throw new Error('invalid remote URL');
    const previousFocus = document.activeElement;
    const layer = buildLayer(host);
    const ctx = {
      host: host, layer: layer, bridge: bridge, lease: null, webview: null, loadTimer: 0,
      previousFocus: previousFocus, phase: 'opening', closed: false, listeners: [],
      onKey: null, releasePromise: null, remoteNavStarted: false,
    };
    current = ctx;
    setPhase(ctx, 'opening');
    document.body.appendChild(layer);
    const backBtn = layer.querySelector('[data-dsh-tailnet="back"]');
    const onBack = function () { close(); };
    backBtn.addEventListener('click', onBack);
    ctx.listeners.push(function () { backBtn.removeEventListener('click', onBack); });

    ctx.onKey = function (event) {
      if (event.key === 'Escape' && current === ctx) {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', ctx.onKey, true);

    emit('dsh-tailnet:hostview-open', { hostId: String(host.id || ''), name: tailnetHostDisplayName(host, t) });

    let leaseInfo;
    try {
      leaseInfo = await bridge.acquire('dsh-host:' + String(host.id || 'host'));
    } catch (error) {
      if (current === ctx) close();
      throw error;
    }
    if (ctx.closed || current !== ctx) {
      // The view was closed while acquire was in flight. Release the lease immediately.
      const lease = leaseInfo && leaseInfo.lease;
      if (lease) Promise.resolve(bridge.release(lease)).catch(function () {});
      return;
    }
    if (!leaseInfo || typeof leaseInfo.lease !== 'string' || typeof leaseInfo.partition !== 'string') {
      close();
      throw new Error('Desktop WebView bridge returned an invalid lease');
    }
    ctx.lease = leaseInfo.lease;

    const webview = document.createElement('webview');
    webview.className = 'dsh-tailnet-webview';
    webview.setAttribute('data-dsh-tailnet', 'remote-webview');
    webview.setAttribute('partition', leaseInfo.partition);
    webview.setAttribute('src', 'about:blank#' + leaseInfo.lease);
    webview.setAttribute('aria-label', t('hostview.region', { name: tailnetHostDisplayName(host, t) }));
    ctx.webview = webview;

    // DSH's anonymous login page is a standalone document that does not boot
    // Client plugins, and completing sign-in replaces the URL, dropping any
    // `?dshHostView=1`. Seed a sessionStorage marker in the guest while the
    // login page is loaded; it survives the same-origin sign-in navigation and
    // the remote copy of this plugin reads it to suppress its own host UI.
    // Only ever runs on the configured remote origin, never on about:blank or
    // a third-party sign-in origin.
    const HOST_VIEW_MARKER_JS = "try{sessionStorage.setItem('dsh-tailnet:host-view','1')}catch(e){}";
    let guestOrigin = '';
    try { guestOrigin = new URL(remoteUrl).origin; } catch (_) {}
    const seedGuestHostViewMarker = function () {
      if (ctx.closed || current !== ctx || !ctx.remoteNavStarted || !ctx.webview || !guestOrigin) return;
      let url = '';
      try { url = ctx.webview.getURL(); } catch (_) { return; }
      let origin = '';
      try { origin = new URL(url).origin; } catch (_) { return; }
      if (origin !== guestOrigin) return;
      try {
        const result = ctx.webview.executeJavaScript(HOST_VIEW_MARKER_JS, true);
        if (result && typeof result.catch === 'function') result.catch(function () {});
      } catch (_) {}
    };
    let loadRequested = false;
    let loadAttempt = 0;
    const loadRemote = function () {
      if (ctx.closed || current !== ctx) return;
      ctx.remoteNavStarted = true;
      const attempt = ++loadAttempt;
      try {
        const result = webview.loadURL(remoteUrl);
        if (result && typeof result.catch === 'function') {
          result.catch(function (error) {
            if (ctx.closed || current !== ctx || attempt !== loadAttempt) return;
            const message = error && error.message ? error.message : String(error);
            if (/ERR_ABORTED|-3\b/i.test(message)) return;
            ctx.phase = 'error';
            setPhase(ctx, 'error', { code: 0, reason: message });
          });
        }
      } catch (error) {
        if (attempt !== loadAttempt) return;
        ctx.phase = 'error';
        setPhase(ctx, 'error', { code: 0, reason: error && error.message ? error.message : String(error) });
      }
    };
    const retryBtn = layer.querySelector('[data-dsh-tailnet="retry"]');
    const onRetry = function () {
      if (ctx.closed || current !== ctx || ctx.phase !== 'error') return;
      const staleAuth = ctx.errorKind === 'stale-auth';
      ctx.phase = 'loading';
      setPhase(ctx, 'loading');
      if (staleAuth && typeof controller.refresh === 'function') {
        // The old remoteUrl still carries the stale launch token. Ask the
        // controller to re-scan and use the host's refreshed URL before retrying.
        Promise.resolve()
          .then(function () { return controller.refresh(); })
          .then(function () {
            if (ctx.closed || current !== ctx) return;
            try {
              const state = typeof controller.getState === 'function' ? controller.getState() : null;
              const hosts = state && state.state && Array.isArray(state.state.hosts) ? state.state.hosts : null;
              const fresh = hosts && hosts.find(function (candidate) {
                return candidate && String(candidate.id) === String(ctx.host.id);
              });
              const nextUrl = fresh && typeof fresh.remoteUrl === 'string' ? fresh.remoteUrl.trim() : '';
              if (nextUrl && /^https?:\/\//i.test(nextUrl)) {
                remoteUrl = nextUrl;
                ctx.host = fresh;
                try { guestOrigin = new URL(nextUrl).origin; } catch (_) {}
              }
            } catch (_) {}
            loadRemote();
          })
          .catch(function () {
            if (ctx.closed || current !== ctx) return;
            loadRemote();
          });
        return;
      }
      loadRemote();
    };
    retryBtn.addEventListener('click', onRetry);
    ctx.listeners.push(function () { retryBtn.removeEventListener('click', onRetry); });
    const onDomReady = function () {
      if (ctx.closed || current !== ctx) return;
      if (loadRequested) {
        // First dom-ready is about:blank (used by the bridge to register the
        // lease). Later ones belong to real remote documents.
        seedGuestHostViewMarker();
        return;
      }
      loadRequested = true;
      setPhase(ctx, 'loading');
      // The Desktop main process records its own guest.once('dom-ready') handler
      // when `did-attach-webview` fires, to capture the about:blank#lease URL
      // before any navigation. Defer loadURL briefly so that bookkeeping runs
      // first; a synchronous loadURL on the first dom-ready can race it and get
      // the guest closed by main. 150 ms is the margin verified by the bridge spike.
      ctx.loadTimer = window.setTimeout(function () {
        ctx.loadTimer = 0;
        loadRemote();
      }, 150);
    };
    const onFinish = function () {
      if (ctx.closed || current !== ctx) return;
      ctx.phase = 'ready';
      setPhase(ctx, 'ready');
      const attempt = loadAttempt;
      let probe;
      try { probe = webview.executeJavaScript(STALE_AUTH_PAGE_PROBE, true); } catch (_) { probe = null; }
      if (probe && typeof probe.then === 'function') {
        probe.then(function (stale) {
          if (stale !== true || ctx.closed || current !== ctx || attempt !== loadAttempt || ctx.phase !== 'ready') return;
          ctx.phase = 'error';
          setPhase(ctx, 'error', { code: 0, kind: 'stale-auth' });
        }).catch(function () {});
      }
    };
    const onFail = function (event) {
      if (ctx.closed || current !== ctx) return;
      if (event && event.isMainFrame === false) return;
      const code = event && typeof event.errorCode === 'number' ? event.errorCode : 0;
      if (code === -3) return;
      ctx.phase = 'error';
      setPhase(ctx, 'error', { code: code, reason: event && event.errorDescription ? String(event.errorDescription) : '' });
    };
    const onCrash = function () {
      if (ctx.closed || current !== ctx) return;
      ctx.phase = 'error';
      setPhase(ctx, 'error', { code: 0, reason: 'renderer process gone' });
    };
    const onStartLoading = function () {
      if (ctx.closed || current !== ctx) return;
      if (ctx.phase === 'error') return;
      // Only the initial load gets the full state card; later navigations keep the page visible.
      if (!loadRequested || ctx.phase === 'opening') setPhase(ctx, 'loading');
    };
    webview.addEventListener('dom-ready', onDomReady);
    webview.addEventListener('did-finish-load', onFinish);
    webview.addEventListener('did-fail-load', onFail);
    webview.addEventListener('render-process-gone', onCrash);
    webview.addEventListener('crashed', onCrash);
    webview.addEventListener('did-start-loading', onStartLoading);
    ctx.listeners.push(function () {
      webview.removeEventListener('dom-ready', onDomReady);
      webview.removeEventListener('did-finish-load', onFinish);
      webview.removeEventListener('did-fail-load', onFail);
      webview.removeEventListener('render-process-gone', onCrash);
      webview.removeEventListener('crashed', onCrash);
      webview.removeEventListener('did-start-loading', onStartLoading);
    });

    // Appending with partition + src already present lets the Desktop main process
    // validate and attach the guest. Its first dom-ready opens the real remote URL.
    layer.querySelector('[data-dsh-tailnet="hostbody"]').appendChild(webview);

    // Give the webview focus once the remote document is ready.
    webview.addEventListener('did-finish-load', function () {
      if (ctx.closed || current !== ctx) return;
      try { webview.focus(); } catch (_) {}
    }, { once: true });
  }

  function close() {
    if (!current) return Promise.resolve();
    const ctx = current;
    current = null;
    ctx.closed = true;
    if (ctx.loadTimer) { window.clearTimeout(ctx.loadTimer); ctx.loadTimer = 0; }
    if (ctx.onKey) window.removeEventListener('keydown', ctx.onKey, true);
    for (const off of ctx.listeners) { try { off(); } catch (_) {} }
    ctx.listeners = [];
    try { if (ctx.webview && ctx.webview.parentElement) ctx.webview.remove(); } catch (_) {}
    try { if (ctx.layer && ctx.layer.parentElement) ctx.layer.parentElement.removeChild(ctx.layer); } catch (_) {}
    if (ctx.previousFocus && ctx.previousFocus.isConnected && typeof ctx.previousFocus.focus === 'function') {
      try { ctx.previousFocus.focus({ preventScroll: true }); } catch (_) {}
    }
    if (ctx.lease && ctx.bridge && typeof ctx.bridge.release === 'function') {
      ctx.releasePromise = Promise.resolve()
        .then(function () { return ctx.bridge.release(ctx.lease); })
        .catch(function (error) { console.warn('[dsh-tailnet] releasing WebView lease failed', error); });
    }
    emit('dsh-tailnet:hostview-closed', { hostId: String(ctx.host.id || '') });
    return ctx.releasePromise || Promise.resolve();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    close();
    try { hideTailnetToast(); } catch (_) {}
  }

  return {
    open: open,
    close: close,
    isOpen: function () { return !!current; },
    getHostId: function () { return current ? String(current.host.id || '') : null; },
    getLease: function () { return current ? current.lease : null; },
    dispose: dispose,
  };
}
