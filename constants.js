export const APP_VERSION = '2026-02-24-root-single-page-v1';

export const DOCUMENT_STATUS_LABELS = {
  queued: 'Queued',
  loading: 'Loading',
  selectingSkills: 'Selecting Skills',
  analyzing: 'Analyzing',
  applying: 'Applying',
  done: 'Done',
  partial: 'Partial',
  failed: 'Failed',
  retry: 'Retry'
};

export const STORAGE_KEYS = {
  GEMINI_API_KEY: 'legalSkillRedline.geminiApiKey',
  PROMPT_SETTINGS: 'legalSkillRedline.promptSettings',
  PROMPT_SETTINGS_COLLAPSED: 'legalSkillRedline.promptSettingsCollapsed'
};

export const GEMINI_MODEL_OPTIONS = [
  { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
  { value: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro Preview' }
];

export const DEFAULT_GEMINI_MODEL = GEMINI_MODEL_OPTIONS[0].value;

export const GEMINI_MODELS = {
  SKILL_SELECTION: 'gemini-2.5-flash',
  ANALYSIS: 'gemini-2.5-pro'
};

export const FINDING_CATEGORIES = [
  'critical',
  'high',
  'medium',
  'low',
  'drafting',
  'optional',
  'user_input'
];

export const ALLOWED_HIGHLIGHT_COLORS = ['yellow', 'green', 'cyan', 'magenta', 'blue', 'red'];

export const REDLINE_CAP = 8;
export const OPERATION_BATCH_SIZE = 3;

export const MAX_SKILLS_FOR_SELECTION = 777;
export const MAX_SKILL_DESCRIPTION_CHARS = 150;

export const MAX_DOC_CHARS_FOR_SELECTION = 15000;
export const MAX_DOC_CHARS_FOR_ANALYSIS = 80000;
