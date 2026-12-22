export interface ProbeState {
  game: number;
  locks: number;
  line: string | null;
  step: string | null;
  set: number;
  supported: boolean;
  response: string[];
  coachLine: string;
  refusals: string[];
  nextComfort: [number | null, number | null] | null;
  today: [number, number];
  own: boolean;
  shared: boolean;
  review: boolean;
  whyOpen: boolean;
  whySection: string | null;
  hash: string;
}

export interface Probe {
  state(): ProbeState;
}

declare global {
  interface Window {
    __wargraph: Probe;
  }
}

export function installProbe(state: () => ProbeState): void {
  window.__wargraph = { state };
}
