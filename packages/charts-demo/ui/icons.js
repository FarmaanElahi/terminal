const paths = {
  cursor: '<path d="M12 3v5M12 16v5M3 12h5M16 12h5"/><circle cx="12" cy="12" r="3"/>',
  trendline:
    '<circle cx="5.5" cy="18" r="1.7"/><circle cx="18.5" cy="6" r="1.7"/><path d="M6.9 16.7 17.2 7.3"/>',
  ray: '<path d="M4 19 20 5"/><path d="m15.5 5.5 4.5-.5-.5 4.5"/><circle cx="4" cy="19" r="1.5" fill="currentColor" stroke="none"/>',
  hline: '<path d="M3 12h18"/><circle cx="12" cy="12" r="2.1" fill="currentColor" stroke="none"/>',
  vline: '<path d="M12 3v18"/><circle cx="12" cy="12" r="2.1" fill="currentColor" stroke="none"/>',
  cross: '<path d="M3 12h18M12 3v18"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  channel: '<path d="M4 8 20 4M4 20 20 16"/><path d="M4 8v12M20 4v12" opacity=".45"/>',
  rect: '<rect x="4" y="6" width="16" height="12" rx="1.2"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="8.5" ry="5.5"/>',
  triangle: '<path d="M12 5 21 19H3z"/>',
  arc: '<path d="M4 18c2-10 14-10 16 0"/><circle cx="4" cy="18" r="1.4" fill="currentColor" stroke="none"/><circle cx="20" cy="18" r="1.4" fill="currentColor" stroke="none"/>',
  polyline: '<path d="m4 17 5-7 4 4 7-9"/><circle cx="4" cy="17" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="10" r="1.3" fill="currentColor" stroke="none"/><circle cx="13" cy="14" r="1.3" fill="currentColor" stroke="none"/><circle cx="20" cy="5" r="1.3" fill="currentColor" stroke="none"/>',
  arrow: '<path d="M4 19 19 5"/><path d="M12 5h7v7"/>',
  text: '<path d="M5 6h14M12 6v13M8.5 19h7"/>',
  callout: '<path d="M4 5h16v11H9l-4 3v-3H4z"/><path d="M8 9h8M8 12h5"/>',
  download:
    '<path d="M12 3v12M7.5 10.5 12 15l4.5-4.5M4 19h16"/>',
  upload: '<path d="M12 16V4M7.5 8.5 12 4l4.5 4.5M4 20h16"/>',
  save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v6h7V3M8 21v-7h8v7"/>',
  folder: '<path d="M3 6h7l2 2h9v11H3z"/>',
  undo: '<path d="M8.5 7H4.5V3"/><path d="M4.8 7.2c3.1-3.8 9.7-3.7 12.7.2 2.4 3.1 1.7 7.2-1.1 9.6"/>',
  redo: '<path d="M15.5 7h4V3"/><path d="M19.2 7.2c-3.1-3.8-9.7-3.7-12.7.2-2.4 3.1-1.7 7.2 1.1 9.6"/>',
  trash: '<path d="M4 7h16M9 7V5h6v2M6.5 7l.9 13h9.2l.9-13M10 11v5M14 11v5"/>',
  sliders:
    '<path d="M4 7h8M16 7h4M4 17h4M12 17h8"/><circle cx="14" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  gear: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.09a2 2 0 0 1-1-1.74v-.51a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>',
  contrast: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 0 0 0-17Z" fill="currentColor" stroke="none"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.6 2.6 0 1 1 4 2.2c-.9.6-1.5 1.1-1.5 2.3"/><circle cx="12" cy="17.2" r=".9" fill="currentColor" stroke="none"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r=".9" fill="currentColor" stroke="none"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  latest: '<path d="M5 5v14"/><path d="M9 12h11M16 8l4 4-4 4"/>',
  chevron: '<path d="m7 10 5 5 5-5"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  maximize: '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>',
  minimize: '<path d="M8 8H3V3M16 8h5V3M8 16H3v5M16 16h5v5"/>',
  grip: '<circle cx="9" cy="7" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="7" r="1.4" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="9" cy="17" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="17" r="1.4" fill="currentColor" stroke="none"/>',
  bold: '<path d="M7 4h6.2a4 4 0 0 1 0 8H7zM7 12h7a4 4 0 0 1 0 8H7z"/>',
  italic: '<path d="M10 4h8M6 20h8M14 4 10 20"/>',
  "align-left": '<path d="M4 6h16M4 10h10M4 14h16M4 18h8"/>',
  "align-center": '<path d="M4 6h16M7 10h10M4 14h16M8 18h8"/>',
  "align-right": '<path d="M4 6h16M10 10h10M4 14h16M12 18h8"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
  "eye-off": '<path d="M3 3l18 18M10.6 6.1A9.6 9.6 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3.2 3.8M6.1 7.4A16 16 0 0 0 2.5 12S6 18 12 18a9.7 9.7 0 0 0 3.9-.8"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.5-2"/>',
  more: '<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
  "bring-forward": '<rect x="8" y="4" width="12" height="12" rx="1.5" opacity=".45"/><rect x="4" y="8" width="12" height="12" rx="1.5" fill="currentColor" stroke="none"/>',
  "send-backward": '<rect x="8" y="4" width="12" height="12" rx="1.5" fill="currentColor" stroke="none"/><rect x="4" y="8" width="12" height="12" rx="1.5" opacity=".45"/>',
  arrowhead: '<path d="M4 19 19 5M12 5h7v7"/>',
  fill: '<path d="m5 12 7-7 7 7-7 7z"/><path d="M19 15c1.2 1.7 1.8 2.8 1.8 3.6a1.8 1.8 0 0 1-3.6 0c0-.8.6-1.9 1.8-3.6Z" fill="currentColor" stroke="none"/>',
  dash: '<path d="M3 12h4M10 12h4M17 12h4"/>',
  pencil: '<path d="m4 20 4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10zM13.5 6.5l3 3"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  candles:
    '<path d="M7 3v3M7 18v3M17 5v3M17 16v3"/><rect x="4.5" y="6" width="5" height="12" rx="1"/><rect x="14.5" y="8" width="5" height="8" rx="1"/>',
  status:
    '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h8M16 18h4"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="14" cy="18" r="2"/>',
  scale:
    '<path d="M4 20V4M4 20h16"/><path d="M7 16l4-5 3 2 5-6"/><path d="M16 7h3v3"/>',
  canvas:
    '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 15.5 9 10l4 3.5 3-3 4.5 5"/><circle cx="8" cy="8" r="1.4"/>',
  trade:
    '<path d="M4 8h13l-3-3M20 16H7l3 3"/><circle cx="5" cy="8" r="1.6"/><circle cx="19" cy="16" r="1.6"/>',
  bell:
    '<path d="M6 10a6 6 0 0 1 12 0v4l2 3H4l2-3z"/><path d="M10 20h4"/>',
  calendar:
    '<rect x="3.5" y="5.5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3.5v4M16 3.5v4"/><path d="M8 14h2M14 14h2M8 17.5h2M14 17.5h2"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1"/><rect x="13.5" y="13.5" width="7" height="7" rx="1"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
};

export function icon(name, size = 18) {
  const body = paths[name] ?? "";
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
