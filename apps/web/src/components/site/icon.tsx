/** Line icons drawn on a 44 × 44 grid. */
const PATHS = {
  home: 'M12 22l10-9 10 9M15 20v12h14V20',
  bill: 'M14 11h16v23l-4-3-4 3-4-3-4 3zM19 17h7M19 22h7',
  plug: 'M18 12v6M26 12v6M15 18h14v4a7 7 0 0 1-14 0zM22 29v4',
  battery: 'M12 16h18v13H12zM33 20v5M22 18l-3 5h5l-3 5',
  check: 'M14 12h16v20H14zM18 21l3 3 5-6',
  loan: 'M11 18h22M13 18v11M19 18v11M25 18v11M31 18v11M11 32h22M22 11l11 7H11z',
  wire: 'M11 27c4 0 4-10 9-10s4 10 9 10h4M33 23v8',
  fuse: 'M10 22h5M29 22h5M15 17h14v10H15zM19 22h6',
  inverter: 'M13 12h18v20H13zM17 17h10M17 27c2-4 4-4 5 0s3 4 5 0',
  book: 'M13 12h14a3 3 0 0 1 3 3v17H16a3 3 0 0 1-3-3zM18 18h7M18 23h7',
  chat: 'M12 14h20v13H20l-5 5v-5h-3zM18 20h8',
  drop: 'M22 11c6 8 8 11 8 15a8 8 0 0 1-16 0c0-4 2-7 8-15z',
  chart: 'M12 32h20M15 31v-7M22 31V19M29 31V13',
  panel: 'M14 14h16l3 14H11zM22 14v14M12 21h20M22 28v4',
  sum: 'M14 12h16v20H14zM18 17h8M18 23h2M24 23h2M18 28h2M24 28h2',
  gift: 'M12 19h20v13H12zM10 15h24v4H10zM22 15v17M22 15c-6 0-6-6-3-6s3 6 3 6 0-6 3-6 3 6-3 6',
  map: 'M22 32c-6-7-9-10-9-14a9 9 0 0 1 18 0c0 4-3 7-9 14zM22 15v6M19 18h6',
  shop: 'M13 16h18l-2 11H15zM17 31h.1M27 31h.1',
  tool: 'M31 12L20 23M20 23l-6 1-2 8 8-2 1-6z',
  people:
    'M17 20a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM28 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM10 31c0-5 3-8 7-8s7 3 7 8M26 24c4 0 7 2 7 6',
  company: 'M12 32V17h9v15M21 32V11h11v21M10 32h24M25 16h3M25 21h3M25 26h3M15 22h3M15 27h3',
  tag: 'M12 12h10l11 11-10 10-11-11zM17 17h.1',
  job: 'M12 17h20v14H12zM18 17v-4h8v4M12 23h20',
  shield: 'M22 11l10 4v7c0 6-4 9-10 11-6-2-10-5-10-11v-7zM18 22l3 3 5-6',
  me: 'M22 21a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM13 32c0-6 4-8 9-8s9 2 9 8',
  camera: 'M10 17h6l2-3h8l2 3h6v15H10zM22 29a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, className = 'size-11' }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 44 44"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
