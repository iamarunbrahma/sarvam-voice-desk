export const LANGUAGE_OPTIONS = [
  { code: "hi-IN", label: "Hindi", nativeName: "हिन्दी" },
  { code: "ta-IN", label: "Tamil", nativeName: "தமிழ்" },
  { code: "te-IN", label: "Telugu", nativeName: "తెలుగు" },
  { code: "kn-IN", label: "Kannada", nativeName: "ಕನ್ನಡ" },
  { code: "bn-IN", label: "Bengali", nativeName: "বাংলা" },
  { code: "mr-IN", label: "Marathi", nativeName: "मराठी" },
  { code: "gu-IN", label: "Gujarati", nativeName: "ગુજરાતી" },
  { code: "ml-IN", label: "Malayalam", nativeName: "മലയാളം" },
  { code: "pa-IN", label: "Punjabi", nativeName: "ਪੰਜਾਬੀ" },
  { code: "od-IN", label: "Odia", nativeName: "ଓଡ଼ିଆ" },
  { code: "en-IN", label: "English", nativeName: "English" },
] as const;

export const SCENARIO_OPTIONS = [
  {
    id: "appointment",
    label: "Appointment",
    agentName: "clinic front-desk agent",
    prompt:
      "Handle clinic appointment questions. Collect the preferred date, time, department, and patient name when needed.",
  },
  {
    id: "payment",
    label: "Payment reminder",
    agentName: "payment support agent",
    prompt:
      "Handle payment reminder calls. Explain the due amount, due date, and next action without sounding threatening.",
  },
  {
    id: "helpdesk",
    label: "Civic helpdesk",
    agentName: "local civic helpdesk agent",
    prompt:
      "Handle local civic service questions. Capture the issue, location, urgency, and one contact detail when needed.",
  },
] as const;

export type LanguageCode = (typeof LANGUAGE_OPTIONS)[number]["code"];
export type ScenarioId = (typeof SCENARIO_OPTIONS)[number]["id"];

export const DEFAULT_LANGUAGE: LanguageCode = "hi-IN";
export const DEFAULT_SCENARIO: ScenarioId = "appointment";

export function isLanguageCode(value: unknown): value is LanguageCode {
  return LANGUAGE_OPTIONS.some((language) => language.code === value);
}

export function isScenarioId(value: unknown): value is ScenarioId {
  return SCENARIO_OPTIONS.some((scenario) => scenario.id === value);
}

export function getLanguage(code: LanguageCode) {
  return LANGUAGE_OPTIONS.find((language) => language.code === code) ?? LANGUAGE_OPTIONS[0];
}

export function getScenario(id: ScenarioId) {
  return SCENARIO_OPTIONS.find((scenario) => scenario.id === id) ?? SCENARIO_OPTIONS[0];
}
