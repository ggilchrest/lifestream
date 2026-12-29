const paths = {
  new:'M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7 M16 3l5 5 M8 16l1-5L18 2l5 5-9 9z',
  search:'M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  chat:'M21 11a9 9 0 0 1-9 9 10 10 0 0 1-4-1l-6 3 2-6a9 9 0 1 1 17-5',
  grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  book:'M12 5v16 M12 5C9 2 5 3 2 4v15c4-1 7-1 10 2 3-3 6-3 10-2V4c-3-1-7-2-10 1',
  settings:'M19.20 12.00 L19.11 13.13 L20.75 14.10 L19.67 16.70 L17.82 16.23 L17.09 17.09 L16.23 17.82 L16.70 19.67 L14.10 20.75 L13.13 19.11 L12.00 19.20 L10.87 19.11 L9.90 20.75 L7.30 19.67 L7.77 17.82 L6.91 17.09 L6.18 16.23 L4.33 16.70 L3.25 14.10 L4.89 13.13 L4.80 12.00 L4.89 10.87 L3.25 9.90 L4.33 7.30 L6.18 7.77 L6.91 6.91 L7.77 6.18 L7.30 4.33 L9.90 3.25 L10.87 4.89 L12.00 4.80 L13.13 4.89 L14.10 3.25 L16.70 4.33 L16.23 6.18 L17.09 6.91 L17.82 7.77 L19.67 7.30 L20.75 9.90 L19.11 10.87z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  file:'M5 2h9l5 5v15H5z M14 2v6h5 M8 12h8 M8 16h8',
  person:'M16 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-3c0-5 16-5 16 0v3z',
  globe:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M2 12h20 M12 2c-6 6-6 14 0 20 6-6 6-14 0-20',
  display:'M2 3h20v14H2z M12 17v5 M8 22h8',
  dots:'M12 4h.01 M12 12h.01 M12 20h.01',
  plus:'M12 4v16 M4 12h16',
  up:'M12 20V4 M5 11l7-7 7 7',
  stop:'M6 6h12v12H6z',
  mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z M5 10v2a7 7 0 0 0 14 0v-2 M12 19v3 M8 22h8',
  muted:'M3 3l18 18 M9 3a3 3 0 0 1 6 2v6 M9 9v3a3 3 0 0 0 5 2 M5 10v2a7 7 0 0 0 12 5 M19 10v2 M12 19v3',
  previewHeight:'M5 6l7 6 7-6 M5 12l7 6 7-6',
  waveform:'M3 10v4 M7.5 6v12 M12 3v18 M16.5 8v8 M21 10v4',
  fullscreen:'M8 3H3v5 M16 3h5v5 M3 16v5h5 M16 21h5v-5',
  expand:'M15 3h6v6 M21 3l-7 7 M9 21H3v-6 M3 21l7-7',
  close:'M5 5l14 14 M5 19L19 5',
  privacy:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  menu:'M3 5h18 M3 12h18 M3 19h18',
  collapse:'M5 5v14 M18 5l-7 7 7 7',
};
export function icon(name) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  for(const [key,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(key,value);
  const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',paths[name]??paths.chat);svg.append(path);return svg;
}
export function installIcons(root=document){for(const button of root.querySelectorAll('[data-icon]'))if(!button.querySelector('svg[data-daily-icon]')){const svg=icon(button.dataset.icon);svg.setAttribute('data-daily-icon',button.dataset.icon);button.prepend(svg);}}
