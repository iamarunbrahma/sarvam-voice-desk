import { getLanguage, getScenario, type LanguageCode, type ScenarioId } from "@/lib/options";
import type { TurnResult } from "@/lib/sarvam";

const fallbackTranscript: Record<LanguageCode, string> = {
  "hi-IN": "मुझे कल सुबह डॉक्टर की अपॉइंटमेंट चाहिए।",
  "ta-IN": "நாளை காலை மருத்துவருக்கு நேரம் வேண்டும்.",
  "te-IN": "రేపు ఉదయం డాక్టర్ అపాయింట్మెంట్ కావాలి.",
  "kn-IN": "ನಾಳೆ ಬೆಳಗ್ಗೆ ವೈದ್ಯರ ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಬೇಕು.",
  "bn-IN": "আগামীকাল সকালে ডাক্তারের অ্যাপয়েন্টমেন্ট চাই.",
  "mr-IN": "मला उद्या सकाळी डॉक्टरांची अपॉइंटमेंट हवी आहे.",
  "gu-IN": "મારે કાલે સવારે ડોક્ટરની એપોઇન્ટમેન્ટ જોઈએ છે.",
  "ml-IN": "നാളെ രാവിലെ ഡോക്ടറുടെ അപ്പോയിന്റ്മെന്റ് വേണം.",
  "pa-IN": "ਮੈਨੂੰ ਕੱਲ੍ਹ ਸਵੇਰੇ ਡਾਕਟਰ ਦੀ ਅਪਾਇੰਟਮੈਂਟ ਚਾਹੀਦੀ ਹੈ।",
  "od-IN": "ମତେ କାଲି ସକାଳେ ଡାକ୍ତରଙ୍କ ଆପଏଣ୍ଟମେଣ୍ଟ ଦରକାର।",
  "en-IN": "I need a doctor appointment tomorrow morning.",
};

const fallbackReply: Record<LanguageCode, string> = {
  "hi-IN": "ठीक है, मैं आपकी मदद कर दूंगा। कृपया मरीज का नाम और पसंदीदा समय बताइए।",
  "ta-IN": "சரி, நான் உதவுகிறேன். நோயாளியின் பெயரும் விருப்பமான நேரமும் சொல்லுங்கள்.",
  "te-IN": "సరే, నేను సహాయం చేస్తాను. రోగి పేరు మరియు మీకు అనుకూలమైన సమయం చెప్పండి.",
  "kn-IN": "ಸರಿ, ನಾನು ಸಹಾಯ ಮಾಡುತ್ತೇನೆ. ರೋಗಿಯ ಹೆಸರು ಮತ್ತು ನಿಮಗೆ ಅನುಕೂಲವಾದ ಸಮಯ ತಿಳಿಸಿ.",
  "bn-IN": "ঠিক আছে, আমি সাহায্য করছি। রোগীর নাম এবং পছন্দের সময় বলুন।",
  "mr-IN": "ठीक आहे, मी मदत करतो. रुग्णाचे नाव आणि पसंतीची वेळ सांगा.",
  "gu-IN": "બરાબર, હું મદદ કરું છું. દર્દીનું નામ અને અનુકૂળ સમય જણાવો.",
  "ml-IN": "ശരി, ഞാൻ സഹായിക്കാം. രോഗിയുടെ പേരും അനുയോജ്യമായ സമയവും പറയൂ.",
  "pa-IN": "ਠੀਕ ਹੈ, ਮੈਂ ਮਦਦ ਕਰਦਾ ਹਾਂ। ਮਰੀਜ਼ ਦਾ ਨਾਮ ਅਤੇ ਪਸੰਦੀਦਾ ਸਮਾਂ ਦੱਸੋ।",
  "od-IN": "ଠିକ ଅଛି, ମୁଁ ସହାୟତା କରିବି। ରୋଗୀଙ୍କ ନାମ ଏବଂ ଭଲ ସମୟ କୁହନ୍ତୁ।",
  "en-IN": "Sure, I can help. Please share the patient name and your preferred time.",
};

const followUpReply: Record<LanguageCode, string> = {
  "hi-IN": "समझ गया। क्या आप कोई और जानकारी साझा कर सकते हैं?",
  "ta-IN": "புரிந்தது. மேலும் எதையாவது பகிர முடியுமா?",
  "te-IN": "అర్థమైంది. మరిన్ని వివరాలు ఇవ్వగలరా?",
  "kn-IN": "ಅರ್ಥವಾಯಿತು. ಇನ್ನಷ್ಟು ವಿವರಗಳನ್ನು ಹಂಚಿಕೊಳ್ಳಬಹುದೇ?",
  "bn-IN": "বুঝেছি। আরও কিছু বিস্তারিত জানাতে পারবেন?",
  "mr-IN": "समजले. आणखी काही तपशील देता का?",
  "gu-IN": "સમજી ગયો. શું તમે બીજી વિગતો આપી શકો?",
  "ml-IN": "മനസ്സിലായി. കൂടുതൽ വിവരങ്ങൾ പങ്കിടാമോ?",
  "pa-IN": "ਸਮਝ ਲਿਆ। ਕੀ ਤੁਸੀਂ ਹੋਰ ਜਾਣਕਾਰੀ ਦੇ ਸਕਦੇ ਹੋ?",
  "od-IN": "ବୁଝିଲି। ଆଉ କିଛି ସୂଚନା ଦେଇ ପାରିବେ କି?",
  "en-IN": "Got it. Could you share a few more details?",
};

export function runMockTurn({
  text,
  language,
  scenario,
  history,
}: {
  text: string;
  language: LanguageCode;
  scenario: ScenarioId;
  history: Array<{ role: "user" | "assistant"; content: string }>;
}): TurnResult {
  const selectedLanguage = getLanguage(language);
  const selectedScenario = getScenario(scenario);
  const isFollowUp = history.length > 0;

  return {
    mode: "mock",
    transcript: text || fallbackTranscript[language],
    detectedLanguage: language,
    reply: isFollowUp ? followUpReply[language] : fallbackReply[language],
    audioBase64: null,
    audioMime: null,
    requestIds: {
      stt: text ? null : "mock-stt",
      chat: "mock-chat",
      tts: null,
    },
    warnings: [
      `Mock mode: add SARVAM_API_KEY to call Sarvam for ${selectedScenario.label} in ${selectedLanguage.label}.`,
    ],
  };
}
