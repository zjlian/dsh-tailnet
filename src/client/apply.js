/* Entry fragment: mounts the injected sidebar, settings, footer action and host view. */

function tailnetIsHostViewDocument() {
  try {
    const query = new URLSearchParams(window.location.search);
    if (query.get('dshHostView') === '1') {
      try { window.sessionStorage.setItem('dsh-tailnet:host-view', '1'); } catch (_) {}
      return true;
    }
    // The anonymous DSH login page does not boot Client plugins, so neither the
    // query nor a script-set session flag can survive a normal sign-in there.
    // Two markers survive that navigation: (1) the browsing-context name set
    // by the Web fallback's named window, and (2) sessionStorage injected by
    // our Desktop host view into its WebView guest once the login page loads.
    if (window.name === TAILNET_HOST_VIEW_NAME) {
      try { window.sessionStorage.setItem('dsh-tailnet:host-view', '1'); } catch (_) {}
      return true;
    }
    return window.sessionStorage.getItem('dsh-tailnet:host-view') === '1';
  } catch (_) {
    return false;
  }
}

function applyTailnet(ctx) {
  const hostViewDocument = tailnetIsHostViewDocument();
  if (hostViewDocument) {
    try { document.documentElement.setAttribute('data-dsh-tailnet-host-view', '1'); } catch (_) {}
    return;
  }
  try {
    if (window.top && window.top !== window) return;
  } catch (_) {}

  let styleEl = null;
  try {
    for (const old of Array.from(document.querySelectorAll('style[data-dsh-tailnet-style]'))) {
      if (old.parentElement) old.parentElement.removeChild(old);
    }
    styleEl = document.createElement('style');
    styleEl.setAttribute('data-dsh-tailnet-style', '');
    styleEl.textContent = TAILNET_SIDEBAR_CSS + '\n' + TAILNET_HOSTVIEW_CSS;
    document.head.appendChild(styleEl);
  } catch (error) {
    console.error('[dsh-tailnet] style injection failed', error);
  }

  ctx.effect(function () {
    return ctx.locale.register(TAILNET_NS, { zh: TAILNET_ZH, en: TAILNET_EN });
  }, 'dsh-tailnet: dictionaries');

  const controller = createTailnetController(ctx);
  let sidebar = null;
  let hostView = null;
  let settings = null;
  try {
    hostView = createTailnetHostView({ controller: controller });
  } catch (error) {
    console.error('[dsh-tailnet] host view setup failed', error);
  }
  try {
    settings = createTailnetSettings({ React: React, ReactDOM: ReactDOM, controller: controller });
  } catch (error) {
    console.error('[dsh-tailnet] settings setup failed', error);
  }
  try {
    sidebar = mountTailnetSidebar(controller);
  } catch (error) {
    console.error('[dsh-tailnet] sidebar injection failed', error);
  }
  controller.attach({ sidebar: sidebar, settings: settings, hostView: hostView });

  ctx.slots.inject('sidebar.footer.action', function () {
    return ctx.slots.register({
      name: 'sidebar.footer.action',
      id: 'dsh-tailnet.settings',
      order: 20,
      locale: TAILNET_NS,
      inject: function () {
        return { openTailnetSettings: function () { controller.openSettings(); } };
      },
    }, TailnetFooterAction);
  });

  ctx.effect(function () {
    return ctx.locale.subscribe(function () {
      try { controller.setLocale(ctx.locale.getLocale().active); } catch (_) {}
    });
  }, 'dsh-tailnet: locale changes');

  ctx.effect(function () {
    controller.start();
    return function () {
      try { controller.dispose(); } catch (_) {}
      try {
        if (styleEl && styleEl.parentElement) styleEl.parentElement.removeChild(styleEl);
      } catch (_) {}
    };
  }, 'dsh-tailnet: lifecycle');
}

function __tailnetEntry() {
  return {
    inject: ['slots', 'locale'],
    apply: applyTailnet,
  };
}
