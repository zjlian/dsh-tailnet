/* Small original line icons shared by the injected sidebar and the host view. */

const TAILNET_ICONS = {
  sliders: '<path d="M2 4h7.4M12.4 4H14M2 8h2.2M7.2 8H14M2 12h7.2M12.2 12H14"/><circle cx="10.9" cy="4" r="1.5"/><circle cx="5.6" cy="8" r="1.6"/><circle cx="10.7" cy="12" r="1.5"/>',
  laptop: '<rect x="2.6" y="3.1" width="10.8" height="7.6" rx="1.5"/><path d="M1.4 12.9h13.2M6.3 12.9h3.4"/>',
  server: '<rect x="3.1" y="2.4" width="9.8" height="11.2" rx="1.7"/><path d="M5.6 5.9h2M10.2 5.9h.2M5.6 8.7h2M10.2 8.7h.2M5.6 11.5h2M10.2 11.5h.2"/>',
  arrowLeft: '<path d="M9.3 3.3 4.6 8l4.7 4.7M4.8 8h8.4"/>',
  alert: '<path d="M8 2.3 14 13H2L8 2.3Z"/><path d="M8 6.2v3.3M8 11.4v.1"/>',
  check: '<path d="m3 8.4 3.1 3.1L13 4.7"/>',
  refresh: '<path d="M13.2 6.3A5.5 5.5 0 1 0 13 10M13.2 2.5v3.8H9.5"/>',
};

function tailnetIcon(name, size) {
  const body = TAILNET_ICONS[name] || '';
  const px = Number(size) || 16;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + px + '" height="' + px + '" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + body + '</svg>';
}
