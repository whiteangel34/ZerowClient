'use strict';
/* ZerowClient icon set (same designs as the in-game Zerow icons): thin strokes, open arcs,
   small power-cell dots. 24x24, drawn in currentColor; the second tone uses opacity. */
const ZICONS = {
  play: '<path d="M19.6 8.2A8.6 8.6 0 1 1 15.4 4" class="d"/><path d="M10 8.2v7.6l6.2-3.8z" fill="currentColor" stroke="none"/>',
  versions: '<path d="M12 4.5l7.5 4-7.5 4-7.5-4z" fill="currentColor" stroke="none"/><path d="M4.5 12.5l7.5 4 7.5-4"/><path d="M4.5 16.3l7.5 4 7.5-4" class="d"/>',
  gauge: '<path d="M5.6 18.4A8.6 8.6 0 1 1 18.4 18.4"/><path d="M12 13.4l4.2-4.4"/><circle cx="12" cy="13.4" r="1.6" fill="currentColor" stroke="none"/><path d="M7 13.4h1.4M12 8.4V7M17 13.4h-1.4" class="d"/>',
  cube: '<path d="M12 3.2l7.6 4.4v8.8L12 20.8l-7.6-4.4V7.6z"/><path d="M12 12V3.2M12 12l-7.6 4.4M12 12l7.6 4.4" class="d"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
  doctor: '<path d="M12 3.4l7 2.6v5.6c0 4.3-3 7.7-7 9-4-1.3-7-4.7-7-9V6z"/><path d="M7.6 12.4h2.4l1.3-2.8 2 5.4 1.4-2.6h1.7" class="d"/>',
  settings: '<path d="M4.6 7h14.8M4.6 12h14.8M4.6 17h14.8" class="d"/><path d="M4.6 7h10.6M4.6 12h5.4M4.6 17h8.6"/><circle cx="15.2" cy="7" r="1.9" fill="currentColor" stroke="none"/><circle cx="10" cy="12" r="1.9" fill="currentColor" stroke="none"/><circle cx="13.2" cy="17" r="1.9" fill="currentColor" stroke="none"/>',
  zerow: '<path d="M8.4 11V7.6a3.6 3.6 0 0 1 7.2 0V11"/><rect x="5.6" y="11" width="12.8" height="9.4" rx="3"/><circle cx="12" cy="14.8" r="1.3" fill="currentColor" stroke="none"/><path d="M11.4 15.6h1.2l.4 2.4h-2z" fill="currentColor" stroke="none"/><path d="M2.6 9.4c1.4-.2 2.4.4 3 1.4M21.4 9.4c-1.4-.2-2.4.4-3 1.4" class="d"/>',
  sun: '<circle cx="12" cy="12" r="3.6" fill="currentColor" stroke="none"/><path d="M12 3.4v3M12 17.6v3M3.4 12h3M17.6 12h3"/><path d="M5.9 5.9l1.8 1.8M16.3 16.3l1.8 1.8M5.9 18.1l1.8-1.8M16.3 7.7l1.8-1.8" class="d"/>',
  layers: '<path d="M12 4.5l7.5 4-7.5 4-7.5-4z" fill="currentColor" stroke="none"/><path d="M4.5 12.5l7.5 4 7.5-4"/><path d="M4.5 16.3l7.5 4 7.5-4" class="d"/>',
  route: '<circle cx="6" cy="17.5" r="2.2"/><circle cx="18" cy="6.5" r="2.2" fill="currentColor" stroke="none"/><path d="M8 16.2c3.4-2.2 1.4-6.6 5-8.4 1.2-.6 2.2-.9 2.8-1" class="d"/>',
  chip: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><rect x="9.6" y="9.6" width="4.8" height="4.8" rx="1" fill="currentColor" stroke="none"/><path d="M9.5 3.6v2.6M14.5 3.6v2.6M9.5 17.8v2.6M14.5 17.8v2.6M3.6 9.5h2.6M3.6 14.5h2.6M17.8 9.5h2.6M17.8 14.5h2.6" class="d"/>',
  spark: '<path d="M12 3.6l1.9 6.5 6.5 1.9-6.5 1.9-1.9 6.5-1.9-6.5-6.5-1.9 6.5-1.9z" fill="currentColor" stroke="none"/><circle cx="18.6" cy="5.4" r="1.2" fill="currentColor" stroke="none" class="d"/>',
  friends: '<circle cx="9" cy="8.8" r="3.2"/><path d="M3.4 19.6c.7-3.4 3-5 5.6-5s4.9 1.6 5.6 5" /><path d="M15.4 5.8a3.1 3.1 0 0 1 0 6M17.2 14.8c1.8.6 3 2.2 3.4 4.8" class="d"/>',
  chat: '<path d="M4.6 6.4a2.4 2.4 0 0 1 2.4-2.4h10a2.4 2.4 0 0 1 2.4 2.4v7.2a2.4 2.4 0 0 1-2.4 2.4H10l-4 3.6V16h0a1.4 1.4 0 0 1-1.4-1.4z"/><circle cx="9" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="10" r="1" fill="currentColor" stroke="none"/>',
  invite: '<path d="M4 11.6L20 4.4l-4.6 15.2-4-5.6z"/><path d="M11.4 14l3-3.2" class="d"/>',
  join: '<path d="M10.4 4.6h6.6a2.4 2.4 0 0 1 2.4 2.4v10a2.4 2.4 0 0 1-2.4 2.4h-6.6" class="d"/><path d="M4.6 12h9.8M11 8.4l3.6 3.6L11 15.6"/>',
  send: '<path d="M5 12l14-7-4.6 14.2-3-5.6z" fill="currentColor" stroke="none" opacity=".9"/>',
  addfriend: '<circle cx="10" cy="8.6" r="3.4"/><path d="M3.8 19.8c.7-3.6 3.2-5.4 6.2-5.4 1.4 0 2.6.3 3.6 1" class="d"/><path d="M17.6 13.6v6M14.6 16.6h6"/>',
  profile: '<circle cx="12" cy="8.6" r="3.6"/><path d="M5 20.2c.8-3.8 3.6-5.6 7-5.6s6.2 1.8 7 5.6" class="d"/>',
  key: '<circle cx="8" cy="14.6" r="3.6"/><path d="M10.6 12l7.6-7.6M15.4 6.8l2.2 2.2M17.4 4.8l1.8 1.8" class="d"/>',
  upload: '<path d="M12 15.5V5M7.8 9.2L12 5l4.2 4.2"/><path d="M5 15v3.2c0 1 .8 1.8 1.8 1.8h10.4c1 0 1.8-.8 1.8-1.8V15" class="d"/>',
  gpu: '<rect x="3.6" y="7" width="16.8" height="10" rx="2"/><circle cx="9.4" cy="12" r="2.6" class="d"/><path d="M14.6 10.4h3M14.6 13.6h3M6.4 17v2.6" class="d"/>',
  power: '<path d="M7.4 6.6a7.6 7.6 0 1 0 9.2 0"/><path d="M12 3.4v7.4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  reload: '<path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19.4 4.2v4.4H15" />',
  folder: '<path d="M3.8 8.6V18c0 1 .8 1.8 1.8 1.8h12.8c1 0 1.8-.8 1.8-1.8v-7.6c0-1-.8-1.8-1.8-1.8H11L9.2 6H5.6c-1 0-1.8.8-1.8 1.8z"/>',
};

function zicon(name, extra = '') {
  return `<svg class="zi ${extra}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ZICONS[name] || ZICONS.cube}</svg>`;
}

function applyIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => { if (!el.dataset.iconDone) { el.innerHTML = zicon(el.dataset.icon); el.dataset.iconDone = '1'; } });
}
