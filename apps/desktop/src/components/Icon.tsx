import type { SVGProps } from "react";

const paths = {
  relay: "M3 8h15m-4-4 4 4-4 4M21 16H6m4-4-4 4 4 4",
  cookie: "M21 12a9 9 0 1 1-9-9 4 4 0 0 0 5 5 4 4 0 0 0 4 4ZM8 8h.01M7 14h.01M12 17h.01M14 12h.01",
  collection: "M4 5h5l2 2h9v12H4V5ZM4 10h16",
  folder: "M3 6h6l2 2h10v11H3V6Z",
  "folder-plus": "M3 6h6l2 2h10v11H3V6Zm9 5v5m-2.5-2.5h5",
  plus: "M12 5v14M5 12h14",
  search: "M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13Zm5-1 5 5",
  upload: "M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5",
  settings: "M4 7h16M4 17h16M8 4v6m8 4v6",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm8-7.87a4 4 0 0 1 0 7.75",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm0-16v6l4 2",
  message: "M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a9 9 0 0 1-.9-4A8.5 8.5 0 0 1 12.5 3 8.5 8.5 0 0 1 21 11.5Z",
  send: "m22 2-7 20-4-9-9-4L22 2ZM22 2 11 13",
  terminal: "m5 7 5 5-5 5m8 0h6",
  code: "m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18",
  x: "m6 6 12 12M6 18 18 6",
  edit: "m15 4 5 5M4 20l4-1 13-13a2.8 2.8 0 0 0-4-4L4 15v5Z",
  trash: "M3 6h18M8 6V3h8v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  "chevron-down": "m6 9 6 6 6-6",
  "chevron-right": "m9 6 6 6-6 6",
  "arrow-right": "M4 12h16m-6-6 6 6-6 6",
  copy: "M9 9h12v12H9V9ZM15 5V3H3v12h2",
  check: "m5 12 4 4L19 6",
  panel: "M3 4h18v16H3V4Zm6 0v16",
  mail: "M3 5h18v14H3V5Zm0 0 9 8 9-8",
  logout: "M9 21H3V3h6m6 4 5 5-5 5M8 12h12",
  shield: "m12 3 9 4v5c0 5-9 10-9 10S3 17 3 12V7l9-4Zm-4 9 3 3 5-6",
  activity: "M2 12h5l3-8 4 16 3-8h5",
} as const;

export type IconName = keyof typeof paths;
export function Icon({ name, size = 16, ...props }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...props}><path d={paths[name]} /></svg>;
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return <span className="brand"><span className="brand-mark"><Icon name="relay" size={21} /></span>{!compact && <span>relay<span className="brand-period">.</span></span>}</span>;
}
