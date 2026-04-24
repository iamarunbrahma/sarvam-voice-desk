export const LANGUAGE_OPTIONS = [
  { code: "hi-IN", label: "Hindi", nativeName: "हिन्दी", glyph: "हि" },
  { code: "ta-IN", label: "Tamil", nativeName: "தமிழ்", glyph: "த" },
  { code: "te-IN", label: "Telugu", nativeName: "తెలుగు", glyph: "తె" },
  { code: "kn-IN", label: "Kannada", nativeName: "ಕನ್ನಡ", glyph: "ಕ" },
  { code: "bn-IN", label: "Bengali", nativeName: "বাংলা", glyph: "বা" },
  { code: "mr-IN", label: "Marathi", nativeName: "मराठी", glyph: "म" },
  { code: "gu-IN", label: "Gujarati", nativeName: "ગુજરાતી", glyph: "ગુ" },
  { code: "ml-IN", label: "Malayalam", nativeName: "മലയാളം", glyph: "മ" },
  { code: "pa-IN", label: "Punjabi", nativeName: "ਪੰਜਾਬੀ", glyph: "ਪੰ" },
  { code: "od-IN", label: "Odia", nativeName: "ଓଡ଼ିଆ", glyph: "ଓ" },
  { code: "en-IN", label: "English", nativeName: "English", glyph: "En" },
] as const;

export const SCENARIO_OPTIONS = [
  {
    id: "appointment",
    label: "Appointment",
    tagline: "Clinic front-desk",
    agentName: "clinic front-desk agent",
    prompt:
      "Handle clinic appointment questions. Collect the preferred date, time, department, and patient name when needed.",
    examples: [
      "I need an eye doctor appointment tomorrow morning",
      "Can I reschedule my appointment to next Tuesday?",
      "My name is Priya, book a general check-up",
    ],
  },
  {
    id: "payment",
    label: "Payment",
    tagline: "Bill reminders",
    agentName: "payment support agent",
    prompt:
      "Handle payment reminder calls. Explain the due amount, due date, and next action without sounding threatening.",
    examples: [
      "When is my electricity bill due?",
      "What happens if I miss the due date?",
      "Walk me through the payment steps",
    ],
  },
  {
    id: "helpdesk",
    label: "Civic desk",
    tagline: "Local helpline",
    agentName: "local civic helpdesk agent",
    prompt:
      "Handle local civic service questions. Capture the issue, location, urgency, and one contact detail when needed.",
    examples: [
      "Report a water leak on MG Road",
      "Streetlight not working in my area",
      "Garbage pickup was missed this morning",
    ],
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
