/* React sidebar bits: the injected "My DSH" group and the official footer action. */

const tailnetH = React.createElement;

function tailnetHostLabel(host, t) {
  if (host && host.self) return t('host.this');
  return (host && (host.name || host.hostName || host.dnsName)) || 'DSH';
}

function TailnetHostRow(props) {
  const host = props.host;
  const t = props.t;
  const self = !!(host && host.self);
  const online = self ? true : !!(host && host.online);
  const name = tailnetHostLabel(host, t);
  const status = online ? t('status.online') : t('status.offline');
  const tipParts = [];
  if (host && host.hostName) tipParts.push(host.hostName);
  if (host && host.dnsName) tipParts.push(host.dnsName);
  if (host && host.os) tipParts.push(host.os);
  const tip = tipParts.length > 0 ? tipParts.join(' · ') : name;
  const attrs = {
    type: 'button',
    className: 'dsh-tailnet-row',
    'data-dsh-tailnet': 'host-row',
    'data-host-id': String((host && host.id) || ''),
    'data-host-name': name,
    'data-host-self': self ? 'true' : 'false',
    'data-online': online ? 'true' : 'false',
    disabled: false,
    title: tip,
    onClick: function () { props.controller.activateHost(host); },
  };
  if (self) {
    attrs['aria-current'] = 'true';
    attrs['data-current'] = 'true';
  }
  return tailnetH('button', attrs,
    tailnetH('span', {
      className: 'dsh-tailnet-rowIcon',
      dangerouslySetInnerHTML: { __html: tailnetIcon(self ? 'laptop' : 'server', 16) },
    }),
    tailnetH('span', { className: 'dsh-tailnet-rowLabel' }, name),
    tailnetH('span', { className: 'dsh-tailnet-rowStatus' },
      tailnetH('span', { className: 'dsh-tailnet-statusDot', 'aria-hidden': 'true' }),
      tailnetH('span', { className: 'dsh-tailnet-statusText' }, status),
    ),
  );
}

function tailnetSidebarHint(snap, t) {
  const state = snap.state;
  const backend = state && state.backend;
  if (snap.status === 'loading' && !state) return { text: t('status.loading'), loading: true };
  if (snap.status === 'error') return { text: t('hint.fetchError'), loading: false };
  if (!state || !backend) return { text: t('status.loading'), loading: true };
  // Tailscale and ZeroTier each count as a healthy backend. `state.zerotier`
  // is absent on older Host versions, so treat it as "not present" and keep
  // the original Tailscale-only hints in that case.
  const zt = state.zerotier && typeof state.zerotier === 'object' ? state.zerotier : null;
  const ztInstalled = !!(zt && zt.installed === true);
  const ztRunning = ztInstalled && zt.running === true;
  const tsUnavailable = !backend.installed || backend.state === 'Unavailable';
  const tsCliError = !tsUnavailable && backend.state === 'CLIError';
  const tsRunning = !tsUnavailable && !tsCliError && !!backend.running;
  if (tsRunning || ztRunning) {
    // Healthy backend. Staying silent with only "This computer" looks broken,
    // so say why no other machine is listed and make the hint open settings.
    const config = state.config || {};
    const remotes = Array.isArray(state.hosts) ? state.hosts.filter(function (h) { return h && !h.self; }) : [];
    if (remotes.length === 0) {
      return { text: t(config.autoDiscover === false ? 'hint.autoDiscoverOff' : 'hint.noRemotes'), loading: false };
    }
    if (config.showOffline === false && remotes.every(function (h) { return !h.online; })) {
      return { text: t('hint.allOfflineHidden'), loading: false };
    }
    return null;
  }
  // Neither backend is usable. A present ZeroTier install that is not
  // connected is the most actionable state, then fall back to the existing
  // Tailscale diagnostics.
  if (ztInstalled && !ztRunning) return { text: t('hint.zerotierNotConnected'), loading: false };
  if (tsCliError) return { text: t('hint.cliError'), loading: false };
  if (!tsUnavailable && !backend.running) return { text: t('hint.notRunning'), loading: false };
  if (zt && !ztInstalled && tsUnavailable) return { text: t('hint.unavailableBoth'), loading: false };
  return { text: t('hint.unavailable'), loading: false };
}

function TailnetSidebarGroup(props) {
  const controller = props.controller;
  const snap = React.useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  const t = controller.t;
  const state = snap.state;
  const rawHosts = state && Array.isArray(state.hosts) ? state.hosts : [];
  const selfHost = rawHosts.find(function (h) { return h && h.self; }) || {
    id: 'self', name: t('host.this'), hostName: '', online: true, self: true,
  };
  const hosts = [selfHost].concat(rawHosts.filter(function (h) { return h && !h.self; }));
  const hint = tailnetSidebarHint(snap, t);
  const hintAttrs = {
    type: 'button',
    className: 'dsh-tailnet-hint',
    'data-dsh-tailnet': 'hint',
    'data-kind': hint && hint.loading ? 'loading' : 'action',
    title: t('group.settings'),
    onClick: function () { controller.openSettings(); },
  };
  return tailnetH('div', {
    className: 'dsh-tailnet-group',
    'data-dsh-tailnet': 'group',
    role: 'region',
    'aria-label': t('group.aria'),
  },
  tailnetH('div', { className: 'dsh-tailnet-groupHeader' },
    tailnetH('span', { className: 'dsh-tailnet-groupTitle' }, t('group.title')),
    tailnetH('button', {
      type: 'button',
      className: 'dsh-tailnet-iconBtn',
      'data-dsh-tailnet': 'open-settings',
      'aria-label': t('group.settings'),
      title: t('group.settings'),
      onClick: function () { controller.openSettings(); },
    }, tailnetH('span', {
      className: 'dsh-tailnet-icon',
      dangerouslySetInnerHTML: { __html: tailnetIcon('sliders', 16) },
    })),
  ),
  tailnetH('div', { className: 'dsh-tailnet-rows', role: 'group', 'aria-label': t('group.aria') },
    hosts.map(function (host, index) {
      return tailnetH(TailnetHostRow, {
        key: String((host && host.id) || ('host-' + index)),
        host: host,
        t: t,
        controller: controller,
      });
    }),
  ),
  hint ? tailnetH('button', hintAttrs,
    hint.loading ? null : tailnetH('span', {
      className: 'dsh-tailnet-hintIcon',
      dangerouslySetInnerHTML: { __html: tailnetIcon('alert', 14) },
    }),
    tailnetH('span', { className: 'dsh-tailnet-hintText' }, hint.text),
  ) : null);
}

function TailnetFooterAction(props) {
  const wide = !!props.wide;
  const t = typeof props.t === 'function' ? props.t : function (key) { return key; };
  const label = t('footer.settings');
  return tailnetH('button', {
    type: 'button',
    className: 'dsh-tailnet-footerAction',
    'data-dsh-tailnet': 'footer-settings',
    'data-wide': wide ? 'true' : 'false',
    'aria-label': label,
    title: label,
    onClick: function () {
      if (typeof props.openTailnetSettings === 'function') props.openTailnetSettings();
    },
  },
  tailnetH('span', {
    className: 'dsh-tailnet-footerIcon',
    dangerouslySetInnerHTML: { __html: tailnetIcon('sliders', 16) },
  }),
  wide ? tailnetH('span', { className: 'dsh-tailnet-footerLabel' }, label) : null);
}

const TAILNET_SIDEBAR_CSS = `
.dsh-tailnet-injected { flex: none; min-width: 0; box-sizing: border-box; }
.dsh-tailnet-group {
  flex: none; min-width: 0; box-sizing: border-box;
  padding-bottom: 8px;
  color: var(--dsw-alias-label-primary);
}
.dsh-tailnet-groupHeader {
  display: flex; align-items: center; justify-content: flex-end; gap: 4px;
  height: 36px; box-sizing: border-box; overflow: hidden;
  padding-left: var(--dsh-sidebar-row-padding, 12px);
  margin-right: -4px; padding-right: 1px;
  border-radius: var(--dsw-radius-md, 12px);
  color: var(--dsw-alias-label-tertiary);
}
.dsh-tailnet-groupTitle {
  position: relative; left: -1px; flex: 1; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 14px; line-height: 20px; font-weight: 400;
}
.dsh-tailnet-iconBtn {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; padding: 0; border: none;
  border-radius: var(--dsw-radius-sm, 8px); background: transparent;
  color: var(--dsw-alias-label-secondary); cursor: pointer;
}
@media (hover: hover) {
  .dsh-tailnet-iconBtn:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
.dsh-tailnet-iconBtn:focus-visible,
.dsh-tailnet-row:focus-visible,
.dsh-tailnet-hint:focus-visible,
.dsh-tailnet-footerAction:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #2d6fa8));
  outline-offset: -2px;
}
.dsh-tailnet-icon { display: inline-flex; align-items: center; justify-content: center; }
.dsh-tailnet-rows { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dsh-tailnet-row {
  display: flex; align-items: center; gap: var(--dsh-sidebar-label-gap, 6px);
  width: 100%; height: 32px; box-sizing: border-box;
  border: none; border-inline: var(--dsh-sidebar-paint-inset, 3px) solid transparent;
  border-radius: var(--dsw-radius-md, 12px);
  background-color: transparent; background-clip: padding-box;
  padding: 0 8px;
  padding-inline-start: calc(var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 3px));
  color: var(--dsw-alias-label-primary); font-family: inherit;
  font-size: 14px; line-height: 20px; text-align: left;
  cursor: pointer; -webkit-user-select: none; user-select: none;
}
@media (hover: hover) {
  .dsh-tailnet-row:hover { background-color: var(--dsw-alias-interactive-bg-hover); }
}
.dsh-tailnet-row[data-current="true"] { background-color: var(--dsw-alias-interactive-bg-hover); }
.dsh-tailnet-row[data-online="false"] .dsh-tailnet-rowLabel { color: var(--dsw-alias-label-secondary); }
.dsh-tailnet-rowIcon {
  flex: none; width: 16px; height: 20px;
  display: inline-flex; align-items: center; justify-content: center;
  color: var(--dsw-alias-label-tertiary);
}
.dsh-tailnet-rowLabel {
  flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dsh-tailnet-rowStatus {
  flex: none; display: inline-flex; align-items: center; gap: 4px;
  margin-inline-end: -1px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px; line-height: 16px; white-space: nowrap;
}
.dsh-tailnet-statusDot {
  width: 6px; height: 6px; border-radius: 50%; flex: none;
  background: var(--dsw-alias-state-success-primary, #22c55e);
}
.dsh-tailnet-row[data-online="false"] .dsh-tailnet-statusDot {
  background: var(--dsw-alias-state-idle-primary, #d4d4d4);
}
.dsh-tailnet-hint {
  display: flex; align-items: center; gap: 6px;
  width: 100%; min-height: 28px; box-sizing: border-box;
  margin-top: 2px; padding: 3px 8px;
  padding-inline-start: var(--dsh-sidebar-row-padding, 12px);
  border: none; border-inline: var(--dsh-sidebar-paint-inset, 3px) solid transparent;
  border-radius: var(--dsw-radius-md, 12px);
  background: transparent; background-clip: padding-box;
  color: var(--dsw-alias-label-tertiary); font-family: inherit;
  font-size: 12px; line-height: 18px; text-align: left; cursor: pointer;
}
@media (hover: hover) {
  .dsh-tailnet-hint:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); }
}
.dsh-tailnet-hintIcon { flex: none; display: inline-flex; align-items: center; justify-content: center; color: var(--dsw-alias-state-warn-primary, #d97706); }
.dsh-tailnet-hintText { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.dsh-tailnet-footerAction {
  flex: none; display: flex; align-items: center; gap: 8px;
  box-sizing: border-box; width: calc(100% + 4px); height: 40px;
  margin: 4px -2px 0; padding: 0 10px 0 8px;
  border: none; border-radius: var(--dsw-radius-md, 12px);
  background: transparent; color: var(--dsw-alias-label-primary);
  font-family: inherit; font-size: 14px; line-height: 20px;
  cursor: pointer; overflow: hidden; text-align: left;
}
@media (hover: hover) {
  .dsh-tailnet-footerAction:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
.dsh-tailnet-footerAction[data-wide="false"] {
  width: 36px; height: 36px; margin: 2px 0; padding: 0; justify-content: center;
  gap: 0; border-radius: 50%;
}
.dsh-tailnet-footerIcon { flex: none; display: inline-flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-secondary); }
.dsh-tailnet-footerLabel { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* The group lives inside the sidebar's own scroll region and must not catch the
   shell's window-drag surface. */
.dsh-tailnet-group button, .dsh-tailnet-footerAction { -webkit-app-region: no-drag; }
`;

function mountTailnetSidebar(controller) {
  const doc = document;
  const hostBox = doc.createElement('div');
  hostBox.className = 'dsh-tailnet-injected';
  hostBox.setAttribute('data-dsh-tailnet', 'sidebar-host');
  const root = ReactDOM.createRoot(hostBox);
  root.render(tailnetH(TailnetSidebarGroup, { controller: controller }));

  let observedRegion = null;
  let resizeObserver = null;
  let raf = 0;
  let disposed = false;

  function updateVisibility(region) {
    if (!hostBox) return;
    if (!region || !region.isConnected) { hostBox.style.display = 'none'; return; }
    const width = region.clientWidth || region.getBoundingClientRect().width;
    hostBox.style.display = width >= 180 ? '' : 'none';
  }

  function place() {
    if (disposed) return;
    const slot = doc.querySelector('[data-sidebar-scrollport] [data-slot="sidebar.workspaces"]');
    if (!slot) {
      if (observedRegion && !observedRegion.isConnected) observedRegion = null;
      return;
    }
    const region = slot.parentElement;
    if (!region) return;
    if (observedRegion !== region) {
      observedRegion = region;
      if (typeof ResizeObserver === 'function') {
        if (!resizeObserver) resizeObserver = new ResizeObserver(function () { updateVisibility(observedRegion); });
        resizeObserver.disconnect();
        resizeObserver.observe(region);
      }
    }
    if (hostBox.parentElement !== region || hostBox.nextElementSibling !== slot) {
      region.insertBefore(hostBox, slot);
    }
    updateVisibility(region);
  }

  function schedule() {
    if (disposed || raf) return;
    raf = window.requestAnimationFrame(function () {
      raf = 0;
      try { place(); } catch (error) { console.error('[dsh-tailnet] sidebar placement failed', error); }
    });
  }

  const observer = new MutationObserver(function () { schedule(); });
  observer.observe(doc.body, { childList: true, subtree: true });
  const onResize = function () { schedule(); };
  window.addEventListener('resize', onResize);
  place();

  return {
    destroy: function () {
      if (disposed) return;
      disposed = true;
      try { observer.disconnect(); } catch (_) {}
      if (resizeObserver) { try { resizeObserver.disconnect(); } catch (_) {} }
      window.removeEventListener('resize', onResize);
      if (raf) { try { window.cancelAnimationFrame(raf); } catch (_) {} raf = 0; }
      try { root.unmount(); } catch (_) {}
      if (hostBox && hostBox.parentElement) hostBox.parentElement.removeChild(hostBox);
    },
  };
}
