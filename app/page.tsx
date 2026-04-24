import { VoiceAgent } from "@/components/VoiceAgent";
import { hasSarvamKey } from "@/lib/sarvam";

export default function Home() {
  return <VoiceAgent isLiveConfigured={hasSarvamKey()} />;
}
