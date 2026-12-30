export type StyleGuide = {
  layout: string;
  motion: string;
  rhythm: string;
  sound?: string;
  adapt: string;
  avoid: string;
};
export type StyleEntry = {
  id: string;
  name: string;
  use: string;
  text: string;
  colors: string[];
  origin?: "shared" | "local";
  tags?: string[];
  guide?: StyleGuide;
  /** 仅共享案例使用。源码位置记录可复核的事实，试讲和声音建议是新设计。 */
  code?: {
    category: "Remotion" | "Vibe Motion";
    stack: string;
    repo: string;
    commit: string;
    path: string;
    stars: number;
    checked: string;
    license: string;
    lines: { from: number; to: number; finding: string }[];
    voice: string;
    soundIdea: string;
  };
  source?: {
    label: string;
    url?: string;
    basis: "viewed" | "notes";
    audio: "heard" | "unavailable" | "silent";
  };
  moments?: {
    start: number;
    end: number;
    cue: string;
    picture: string;
    sound?: string;
  }[];
};
export type StyleCatalog = {
  cards: StyleEntry[];
  pending: { id: string; url: string }[];
  warnings: string[];
};
export function libraryRoot(): string;
export function cleanUrl(value: string): string;
export function validateCard(raw: unknown, shared?: boolean): StyleEntry;
export function catalog(sharedDir?: string, root?: string): StyleCatalog;
export function saveCard(
  raw: unknown,
  root?: string,
  existing?: StyleEntry[],
): { id: string; name: string; saved: boolean; path?: string };
export function queue(
  value: string,
  root?: string,
): { state: string; url: string };
export function exportGuide(
  id: string,
  dir: string,
  root?: string,
): { path: string; message: string };
export function operate(
  action: string,
  value?: string,
  options?: {
    root?: string;
    sharedDir?: string;
    existing?: StyleEntry[];
    output?: string;
  },
): unknown;
