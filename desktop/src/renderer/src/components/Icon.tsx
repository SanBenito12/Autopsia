const PATHS = {
  check: 'M3 8.5 6.5 12 13 4.5',
  cross: 'M4 4l8 8M12 4l-8 8',
  alert: 'M8 3.5v5.5M8 12v.5',
  wait: 'M4 8h8',
  chevron: 'M6 3.5 10.5 8 6 12.5',
  back: 'M10 3.5 5.5 8 10 12.5',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  search: 'M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9ZM10.5 10.5l3 3',
  filter: 'M2.5 4h11M4.5 8h7M6.5 12h3',
  refresh: 'M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3',
  pencil: 'M10.5 2.5l3 3L6 13H3v-3z',
  plus: 'M8 3v10M3 8h10',
  folder: 'M1.5 12.5v-9h5l1.5 2h6.5v7z',
  help: 'M5.8 6a2.2 2.2 0 1 1 3.2 2c-.7.4-1 .8-1 1.5M8 12v.5',
  branch: 'M5 4.6a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM5 14.4a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM11.5 6.6a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM5 4.6v6.8M11.5 6.6c0 3-6.5 1.4-6.5 4',
  gear: 'M2.5 5h6M11.5 5h2M2.5 11h2M7.5 11h6M10 3.2v3.6M6 9.2v3.6',
} as const;

export type IconName = keyof typeof PATHS;

/** Un solo trazo para todos los íconos. Son adorno: el texto o la etiqueta dicen lo que hacen. */
export const Icon = ({ name }: { name: IconName }) => (
  <svg className={`icon icon-${name}`} viewBox="0 0 16 16" aria-hidden="true"><path d={PATHS[name]} /></svg>
);
