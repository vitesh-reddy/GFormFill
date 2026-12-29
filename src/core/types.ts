export type ProfileFieldKey =
  // Core Identity (with split-name support)
  | 'fullName'
  | 'firstName'
  | 'middleName'
  | 'lastName'
  | 'shortName'
  | 'rollNo'
  | 'gender'
  // Contact
  | 'collegeEmail'
  | 'personalEmail'
  | 'phone'
  | 'altPhone'
  // Academics & Hostel
  | 'course'
  | 'branch'
  | 'yearOfStudy'
  | 'graduationYear'
  | 'collegeName'
  | 'hostel'
  | 'roomNo'
  // Optional fields seen in college/internship forms (never mandatory)
  | 'address'
  | 'currentLocation'
  | 'btechCgpa'
  | 'twelfthCgpa'
  | 'twelfthPercent'
  | 'tenthCgpa'
  | 'tenthPercent'
  | 'certifications'
  | 'projects'
  | 'interests'
  | 'publications';

/** Virtual keys used during matching so ambiguous score/email questions don't tie against themselves. */
export type MatchFieldKey =
  | ProfileFieldKey
  | 'twelfthScore'
  | 'tenthScore'
  | 'defaultEmail';

export type Profile = Partial<Record<ProfileFieldKey, string>>;

export type QuestionType =
  | 'emailCheckbox'
  | 'emailInput'
  | 'shortText'
  | 'paragraph'
  | 'radio'
  | 'dropdown'
  | 'checkbox'
  | 'date'
  | 'time'
  | 'fileUpload'
  | 'unknown';

export type FieldState =
  | 'auto-filled'
  | 'cleared-by-user'
  | 'uncertain'
  | 'manual'
  | 'dismissed'
  | 'upload-reminder'
  | 'skipped';

export interface ValidationRule {
  kind: 'number' | 'range' | 'email' | 'regex' | 'url';
  min?: number;
  max?: number;
  pattern?: string;
  message?: string;
}

export interface ParsedQuestion {
  id: string;
  entryId?: string;
  element: HTMLElement;
  type: QuestionType;
  title: string;
  description: string;
  normalizedTitle: string;
  /** Title with choice parentheticals `(B.Tech/M.Tech/MS)` & format hints `(in BLOCK letters)` removed. */
  coreNormalizedTitle: string;
  /** Slash/pipe-split normalized sub-phrases (e.g., `Discipline/Stream` -> `['discipline', 'stream']`). */
  titleSegments: string[];
  required: boolean;
  options: string[];
  validation?: ValidationRule;
  asksNaIfNone: boolean;
  asksUppercase: boolean;
  /** True when form already has a saved/drafted/initial value for this question. */
  hasSavedValue: boolean;
  control: HTMLElement | null;
}

export interface MatchCandidate {
  matchKey: MatchFieldKey;
  score: number;
  reason: string;
}

export interface MatchResult {
  question: ParsedQuestion;
  action: 'auto-fill' | 'uncertain' | 'upload-reminder' | 'skip';
  top?: MatchCandidate;
  candidates: MatchCandidate[];
  fillNa?: boolean;
}

export interface CustomAliasRule {
  normalizedTitle: string;
  fieldKey: ProfileFieldKey;
}

export interface Settings {
  autoFillEnabled: boolean;
  autoCheckIiitsEmailCheckbox: boolean;
  collegeEmailDomain: string;
  defaultEmailKey: 'collegeEmail' | 'personalEmail';
  defaultScoreScale: 'cgpa' | 'percent';
  fillNaWhenAsked: boolean;
  showSuggestionsOnClear: boolean;
  showSuggestionsOnUncertain: boolean;
}

export interface SuggestionChip {
  label: string;
  value: string;
  fieldKey?: ProfileFieldKey;
  pinTitle?: string;
}

export interface StoredConfig {
  profile: Profile;
  settings: Settings;
  customAliases: CustomAliasRule[];
}

export interface FillReport {
  activeAccountEmail: string | null;
  isCollegeAccount: boolean;
  autoFilled: number;
  resettable: number;
  suggestions: number;
  uploads: number;
  skipped: number;
  items: Array<{
    title: string;
    state: FieldState;
    matchKey?: MatchFieldKey;
    score?: number;
  }>;
}

export const DEFAULT_SETTINGS: Settings = {
  autoFillEnabled: true,
  autoCheckIiitsEmailCheckbox: true,
  collegeEmailDomain: 'iiits.in',
  defaultEmailKey: 'collegeEmail',
  defaultScoreScale: 'cgpa',
  fillNaWhenAsked: true,
  showSuggestionsOnClear: true,
  showSuggestionsOnUncertain: true,
};

export const DEFAULT_CONFIG: StoredConfig = {
  profile: {},
  settings: DEFAULT_SETTINGS,
  customAliases: [],
};
