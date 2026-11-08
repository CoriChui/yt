export type Axis = 'entertaining' | 'useful' | 'trendy';
export const AXES: Axis[] = ['entertaining', 'useful', 'trendy'];

export interface Evidence {
  kind: 'video' | 'signal' | 'search' | 'request' | 'outlier';
  ref: string;
  url: string;
  label: string;
  ratio?: number;
  multiple?: number;
  tier?: 'top' | 'normal';
}

export interface AlreadyMade {
  found: boolean;
  url?: string;
  channel?: string;
  views?: number;
}

/** The title and thumbnail decided before filming, and the outlier videos that show the packaging works. */
export interface Packaging {
  title: string;
  thumbnail: string;
  /** The search the video competes in; one outlier was found by it. Missing on pitches saved before the fit check. */
  query?: string;
  outliers: Evidence[];
}

export interface Pitch {
  id: string;
  createdAt: string;
  title: string;
  build: string;
  whyNow: string;
  axes: Axis[];
  evidence: Evidence[];
  effortDays: number;
  trendLifeDays: number;
  strength: number;
  status: 'candidate' | 'graded' | 'dropped' | 'sent';
  risingAgain: boolean;
  scores?: Record<Axis, number>;
  rank?: number;
  alreadyMade?: AlreadyMade;
  risk?: string;
  sentDailyAt?: string;
  sentAlertAt?: string;
  sentWeeklyAt?: string;
  /** The Short to cut from the video. */
  short?: string;
  /** Where to post the build. */
  promote?: string[];
  /** Required for pitches saved in a session since the packaging gate. */
  packaging?: Packaging;
  /** The upload this pitch became. */
  videoId?: string;
}
