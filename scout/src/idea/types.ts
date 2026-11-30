/** The data types of the idea score (one file, so every step uses the same names). */
import type { RecentVideo } from '../yt/recent.js';

/** One video from the outlier finder's fair-sample run. */
export interface NicheVideo {
  id: string;
  title: string;
  channel: string;
  channelId: string;
  /** Subscribers, null when the channel hides them. */
  subs: number | null;
  views: number;
  durationS: number;
  /** YYYY-MM-DD */
  uploadDate: string | null;
  likes: number | null;
  comments: number | null;
  channelMedian: number;
  /** views / the channel's usual views */
  score: number;
  queries: string[];
  /**
   * 'sweep' for a breakout added from the newest YouTube sweep because one of the idea's searches is a sweep search.
   * It can be cited like any sample video, but it stays out of the niche stats. Absent for the finder's own videos.
   */
  from?: 'sweep';
}

/** One idea to check: written by the agent from the owner's words or from a scouted pitch. */
export interface IdeaInput {
  slug: string;
  title: string;
  /** 3 or 4 searches a viewer would type */
  searches: string[];
  /** the main topic, for the crowding check and the signal match */
  topic: string;
  /** up to 2 searches naming the idea's mechanic in other people's words, for the rival search (the package title is always searched) */
  rivalSearches?: string[];
  effortDays: number;
  trendLifeDays: number;
  /** the rough package at the idea pick (R1, R4): what a stranger sees, and why it should work; evidence gathered before this was asked for has none */
  /** what the viewer sees first and how much of the video is a terminal (asked for, never scored); older evidence has none */
  watch?: { first15s: string; terminalShare: string };
  package: { promise: string; title: string; thumbnail: string; outlierWhy: string; twist: string };
  /** the add-pitches fields except scores */
  pitch: Record<string, unknown>;
}

export interface NicheStats {
  n: number;
  hiddenSubs: number;
  small: number;
  winners: number;
  smallWinners: number;
  breakoutShare: number | null;
  /** the bar smallWinners was counted with; absent in evidence from before there was one (then it is winnerX) */
  smallWin?: { minX: number; minViews: number };
  /** wins on channels whose usual views are very low: a channel that was asleep, not proof of demand */
  sleepyWins?: number;
  thin: boolean;
  day28: { p25: number; p50: number; p75: number } | null;
  viewsPerDay: number | null;
  likesPer1k: number | null;
  commentsPer1k: number | null;
  lengthMin: number | null;
}

export interface Outlook {
  views: { low: number; high: number } | null;
  subs: { low: number; high: number; rough: true; source: string } | null;
  confidence: { n: number; widthX: number | null; checked: number; low: boolean; notes: string[] };
}

export interface EventMatch {
  id: string;
  name: string;
  date: string;
  kind: string;
  source: string;
  daysUntil: number;
}

export interface SignalMatch {
  recent: { id: string; source: string; title: string; score: number; url: string }[];
  asks: { id: string; text: string; likes: number }[];
  /** what the scout's database held when the idea was checked; absent in evidence gathered before this was recorded */
  /** dated events coming up that the idea names (id, days until); absent in evidence gathered before events were added */
  events?: EventMatch[];
  window?: { total: number; newest: string | null; asOf: string };
}

export type PartKey = 'demand' | 'breakout' | 'competition' | 'trend' | 'influence' | 'packaging' | 'impact' | 'feasibility';

export interface Part {
  key: PartKey;
  label: string;
  kind: 'code' | 'judge';
  weight: number;
  score: number | null;
  why: string;
  sources: string[];
  failed?: string;
}

export interface JudgePart {
  score: number;
  why: string;
  refs: string[];
}

export type StrangerKey = 'oneLine' | 'familiar' | 'stake' | 'visual' | 'filmable';
export interface StrangerCheck {
  pass: boolean;
  why: string;
  refs: string[];
}
/** The idea in one line for someone who has never opened a terminal, and five checks of it. */
export interface Stranger {
  line: string;
  /** the keys the channel's idea config asks for; the others are absent */
  checks: Partial<Record<StrangerKey, StrangerCheck>>;
}

/** What the separate scorer agent writes (judge.json). */
export interface Judge {
  packaging: JudgePart;
  impact: JudgePart;
  feasibility: JudgePart & { pass: boolean };
  stranger: Stranger;
  /** ids of the signals that really are about this idea; needed when the evidence lists any */
  matches?: string[];
  /** urls of the videos that are the same idea; needed when the evidence lists any rivals */
  rivals?: string[];
  grades: { entertaining: number; useful: number; trendy: number };
  rulesOk: boolean;
  /** the Idea rule ids (creator-rules.md) the scorer applied; required when rulesOk is true */
  rulesApplied?: string[];
  ruleBroken?: string;
  strong: string;
  risk: string;
  better: string;
}

/** What idea-gather collects (evidence.json). */
export interface Evidence {
  version: 1;
  /** which match rule picked the made videos and signals; absent in evidence gathered before the rule changed */
  matchRule?: number;
  at: string;
  dir: string;
  cheap: boolean;
  idea: IdeaInput;
  sample: NicheVideo[];
  stats: NicheStats | null;
  /** the rivals the scorer confirmed (scored.json only; null until then). Before match rule 3: recent topic videos that matched on words */
  made: RecentVideo[] | null;
  /** the 12-month search on the idea's own words, every video found; null when not searched. Absent before match rule 3 */
  rivalsChecked?: RecentVideo[] | null;
  /** how many videos the crowding check looked at */
  madeChecked: number | null;
  /** every suggestion YouTube gave for the idea's searches (each is a q: ref) */
  suggestions: string[] | null;
  /** the searches YouTube suggests as typed, each with the suggestion that showed it */
  typed: { search: string; suggestion: string }[] | null;
  signals: SignalMatch;
  /** code parts only */
  parts: Part[];
  outlook: Outlook;
  failures: Record<string, string>;
}

export interface ScoredIdea {
  evidence: Evidence;
  judge: Judge;
  parts: Part[];
  total: number;
  partial: boolean;
  capped: boolean;
  verdict: { word: 'go' | 'change' | 'drop'; reason: string };
  pitchId: string | null;
  saved: string;
  /** links to alternative reports, when this idea has them */
  alternatives?: { title: string; report: string; total: number; family?: string; /** code points this alternative shares with the main idea */ sharedPoints?: number }[];
  /** Idea rules the pitch itself misses, found by code (R1, R4, R35, R41) */
  ruleWarnings?: { rule: string; message: string }[];
  /** hook/pick.json exists for the video; until then the titles are placeholders */
  hookTested?: boolean;
}
