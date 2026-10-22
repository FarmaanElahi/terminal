const paths = {
  cursor: '<path d="M5 3.5 19 11l-6.2 1.8L10 19z" fill="currentColor" stroke="none"/>',
  trendline:
    '<circle cx="5.5" cy="18" r="1.7"/><circle cx="18.5" cy="6" r="1.7"/><path d="M6.9 16.7 17.2 7.3"/>',
  hline: '<path d="M3 12h18"/><circle cx="12" cy="12" r="2.1" fill="currentColor" stroke="none"/>',
  rect: '<rect x="4" y="6" width="16" height="12" rx="1.2"/>',
  undo: '<path d="M8.5 7H4.5V3"/><path d="M4.8 7.2c3.1-3.8 9.7-3.7 12.7.2 2.4 3.1 1.7 7.2-1.1 9.6"/>',
  redo: '<path d="M15.5 7h4V3"/><path d="M19.2 7.2c-3.1-3.8-9.7-3.7-12.7.2-2.4 3.1-1.7 7.2 1.1 9.6"/>',
  trash: '<path d="M4 7h16M9 7V5h6v2M6.5 7l.9 13h9.2l.9-13M10 11v5M14 11v5"/>',
  sliders:
    '<path d="M4 7h8M16 7h4M4 17h4M12 17h8"/><circle cx="14" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.6 2.6 0 1 1 4 2.2c-.9.6-1.5 1.1-1.5 2.3"/><circle cx="12" cy="17.2" r=".9" fill="currentColor" stroke="none"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  chevron: '<path d="m7 10 5 5 5-5"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};

export function icon(name, size = 18) {
  const body = paths[name] ?? "";
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
