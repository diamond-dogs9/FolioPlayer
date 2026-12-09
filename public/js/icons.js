// Icons from the visual sheets (24px grid, filled), plus a few quiet line icons for chrome.
// Sized in rem so icons grow and shrink with the interface size, like the text
const svg = (w, body) => `<svg style="width:${w / 16}rem;height:${w / 16}rem" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;

export const icon = {
  desktop: (w = 20) => svg(w, '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M9 20h6M12 16v4"/></g>'),
  phone: (w = 20) => svg(w, '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/></g>'),
  shuffle: (w = 18) => svg(w, '<g transform="translate(-0.5 0)"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h3c4 0 6 10 10 10h3M4 17h3c1.6 0 2.8-1.6 4-3.6M13 9.6C14.2 8 15.4 7 17 7h3M18 4l3 3-3 3M18 14l3 3-3 3"/></g></g>'),
  repeat: (w = 18) => svg(w, '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 11V9a2 2 0 0 1 2-2h12M16 4l3 3-3 3M19 13v2a2 2 0 0 1-2 2H5M8 20l-3-3 3-3"/></g>'),
  repeat1: (w = 18) => svg(w, '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 11V9a2 2 0 0 1 2-2h12M16 4l3 3-3 3M19 13v2a2 2 0 0 1-2 2H5M8 20l-3-3 3-3M12 10.5v4"/></g>'),
  prev: (w = 22) => svg(w, '<g transform="translate(-1 0)"><path d="M6 5h2v14H6zM20 5v14L9 12z" fill="currentColor"/></g>'),
  next: (w = 22) => svg(w, '<g transform="translate(1 0)"><path d="M16 5h2v14h-2zM4 5v14l11-7z" fill="currentColor"/></g>'),
  pause: (w = 24) => svg(w, '<path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/>'),
  // play is centred on the triangle's centroid (x 12), which is where the eye puts its middle
  play: (w = 24) => svg(w, '<path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l10.6-6.8a.8.8 0 0 0 0-1.4L9.2 4.5A.8.8 0 0 0 8 5.2z" fill="currentColor"/>'),
  down: (w = 18) => svg(w, '<path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'),
  left: (w = 16) => svg(w, '<path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'),
  lyrics: (w = 18) => svg(w, '<path d="M4 7h16M4 12h11M4 17h7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>'),
  search: (w = 16) => svg(w, '<circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M16 16l4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>'),
  settings: (w = 18) => svg(w, '<path d="M4 7h9M17 7h3M4 17h3M11 17h9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="15" cy="7" r="2" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="9" cy="17" r="2" fill="none" stroke="currentColor" stroke-width="1.6"/>'),
  info: (w = 18) => svg(w, '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 11v5M12 8v.01" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>'),
  globe: (w = 14) => svg(w, '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M4 12h16M12 4c2.5 2.5 2.5 13.5 0 16M12 4c-2.5 2.5-2.5 13.5 0 16" fill="none" stroke="currentColor" stroke-width="1.6"/>'),
  check: (w = 14) => svg(w, '<path d="M5 12l5 5 9-10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'),
  home: (w = 20) => svg(w, '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-5h-6v5H5a1 1 0 0 1-1-1z"/></g>'),
  library: (w = 20) => svg(w, '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 6h14M5 12h14M5 18h9"/></g>'),
  albums: (w = 20) => svg(w, '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="12" cy="12" r="3.5"/></g>'),
  artists: (w = 20) => svg(w, '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c1-4 4-6 7-6s6 2 7 6"/></g>'),
  folders: (w = 20) => svg(w, '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/></g>'),
  queue: (w = 18) => svg(w, '<g transform="translate(-0.5 -1.5)"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h12M4 12h12M4 17h8M18 14v6l3-3z"/></g></g>'),
  qadd: (w = 18) => svg(w, '<g transform="translate(-1 -2)"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h11M4 12h11M4 17h7M18 13v8M14 17h8"/></g></g>'),
  grip: (w = 18) => svg(w, '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 9h8M8 15h8"/></g>'),
  x: (w = 16) => svg(w, '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></g>'),
  playlists: (w = 20) => svg(w, '<g transform="translate(-0.5 -0.75)"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h11M4 11h11M4 16h6"/><circle cx="16.5" cy="17" r="2.5"/><path d="M19 17V8l2-1"/></g></g>'),
  plus: (w = 18) => svg(w, '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></g>'),
  pladd: (w = 18) => svg(w, '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="11" height="11" rx="2.5"/><path d="M9.5 7.5v4M7.5 9.5h4M19 9v10a1 1 0 0 1-1 1H9"/></g>'),
  image: (w = 18) => svg(w, '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.5"/><path d="M20 16l-5-5-8 8"/></g>'),
  edit: (w = 18) => svg(w, '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19h4L19 9l-4-4L5 15zM13 7l4 4"/></g>'),
  more: (w = 20) => svg(w, '<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></g>'),
};
