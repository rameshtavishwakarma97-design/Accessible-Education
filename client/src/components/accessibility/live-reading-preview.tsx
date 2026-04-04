import {
  SUPPORTED_LANGUAGES,
  type BilingualDisplayMode,
  type ReadingDepthMode,
  type SupportedLanguage,
} from "@shared/lessonContract";

interface LiveReadingPreviewProps {
  primaryLanguage: SupportedLanguage;
  bilingualMode: BilingualDisplayMode;
  readingDepth: ReadingDepthMode;
  dyslexiaFont: boolean;
  lineSpacing: number;
  captionsEnabled?: boolean;
  brailleReady?: boolean;
  compact?: boolean;
}

const SAMPLES: Record<
  SupportedLanguage,
  { original: string; bilingual: string; simplified: string }
> = {
  hi: {
    original:
      "The Sinoatrial (SA) Node fires at 70 to 80 beats per minute, initiating atrial systole before a 0.1 s delay at the AV Node.",
    bilingual:
      "साइनोएट्रियल नोड (Sinoatrial Node) प्रति मिनट 70 से 80 बार विद्युत संकेत उत्पन्न करता है, जिससे आलिंद संकुचन प्रारंभ होता है और एवी नोड (AV Node) पर 0.1 सेकंड का विराम मिलता है।",
    simplified:
      "1. साइनोएट्रियल नोड (Sinoatrial Node) हृदय की धड़कन प्रारंभ करता है (70–80 प्रति मिनट)। 2. एवी नोड (AV Node) संकेत को 0.1 सेकंड रोकता है ताकि निलय रक्त से भर सकें।",
  },
  mr: {
    original:
      "The Sinoatrial (SA) Node fires at 70 to 80 beats per minute, initiating atrial systole before a 0.1 s delay at the AV Node.",
    bilingual:
      "सायनोएट्रियल नोड (Sinoatrial Node) दर मिनिटाला 70 ते 80 वेळा विद्युत संकेत निर्माण करतो आणि एव्ही नोड (AV Node) येथे 0.1 सेकंदाचा विराम देतो.",
    simplified:
      "1. सायनोएट्रियल नोड (Sinoatrial Node) हृदयाचे ठोके सुरू करतो. 2. एव्ही नोड (AV Node) संकेत 0.1 सेकंद थांबवतो जेणेकरून निलय रक्ताने पूर्ण भरतील.",
  },
  ta: {
    original:
      "The Sinoatrial (SA) Node fires at 70 to 80 beats per minute, initiating atrial systole before a 0.1 s delay at the AV Node.",
    bilingual:
      "சைனோஏட்ரியல் கணு (Sinoatrial Node) நிமிடத்திற்கு 70 முதல் 80 முறை மின் தூண்டலைத் தொடங்கி, ஏ.வி கணுவில் (AV Node) 0.1 வினாடி தாமதத்தை ஏற்படுத்துகிறது.",
    simplified:
      "1. சைனோஏட்ரியல் கணு (Sinoatrial Node) இதயத் துடிப்பைத் தொடங்குகிறது. 2. ஏ.வி கணு (AV Node) 0.1 வினாடி தாமதம் தந்து கீழ் அறைகள் நிரம்ப உதவுகிறது.",
  },
  bn: {
    original:
      "The Sinoatrial (SA) Node fires at 70 to 80 beats per minute, initiating atrial systole before a 0.1 s delay at the AV Node.",
    bilingual:
      "সাইনোঅ্যাট্রিয়াল নোড (Sinoatrial Node) প্রতি মিনিটে ৭০ থেকে ৮০ বার বৈদ্যুতিক সংকেত সৃষ্টি করে এবং এভি নোডে (AV Node) ০.১ সেকেন্ডের বিরতি দেয়।",
    simplified:
      "১. সাইনোঅ্যাট্রিয়াল নোড (Sinoatrial Node) হৃদস্পন্দন শুরু করে। ২. এভি নোড (AV Node) সংকেত ০.১ সেকেন্ড থামিয়ে নিলয় পূর্ণ হতে সাহায্য করে।",
  },
  en: {
    original:
      "The Sinoatrial (SA) Node fires at 70 to 80 beats per minute, initiating atrial systole before a 0.1 s delay at the AV Node.",
    bilingual:
      "The Sinoatrial (SA) Node acts as the heart's natural pacemaker at 70–80 bpm. A brief 0.1 s delay at the AV Node lets ventricles fill before pumping.",
    simplified:
      "1. The SA Node starts every heartbeat (70–80 bpm). 2. The AV Node pauses the signal for 0.1 s so lower chambers fill.",
  },
};

export function LiveReadingPreview({
  primaryLanguage,
  bilingualMode,
  readingDepth,
  dyslexiaFont,
  lineSpacing,
  captionsEnabled = false,
  brailleReady = false,
  compact = false,
}: LiveReadingPreviewProps) {
  const sample = SAMPLES[primaryLanguage] || SAMPLES.hi;
  const langMeta = SUPPORTED_LANGUAGES[primaryLanguage];
  const adaptedText = readingDepth === "simplified" ? sample.simplified : sample.bilingual;

  return (
    <div
      className={`rounded-xl bg-surface-inverse-card p-4 text-surface-inverse-foreground ${
        compact ? "space-y-3" : "space-y-4"
      }`}
      aria-label="Live reading preview"
      data-testid="live-reading-preview"
    >
      <div className="flex items-center justify-between gap-2 text-xs text-surface-inverse-muted">
        <span>Preview sample</span>
        <span>
          {langMeta.nativeName} · {readingDepth === "simplified" ? "Simplified" : "Standard"}
        </span>
      </div>

      <div
        className={`reading-prose text-sm text-surface-inverse-foreground ${
          dyslexiaFont ? "tracking-wide" : ""
        }`}
        style={{
          lineHeight: lineSpacing,
          fontFamily: dyslexiaFont
            ? "'Atkinson Hyperlegible', 'Noto Sans Devanagari', 'Noto Sans Tamil', 'Noto Sans Bengali', system-ui, sans-serif"
            : undefined,
        }}
      >
        {bilingualMode === "side_by_side" && primaryLanguage !== "en" ? (
          <div className={`grid gap-3 ${compact ? "grid-cols-1" : "sm:grid-cols-2 sm:divide-x sm:divide-white/10"}`}>
            <p className="text-surface-inverse-muted">{sample.original}</p>
            <p className={compact ? "pt-2 border-t border-white/10" : "sm:pl-3"}>
              {adaptedText}
            </p>
          </div>
        ) : (
          <p>{adaptedText}</p>
        )}
      </div>

      {(captionsEnabled || brailleReady) && (
        <div className="pt-2 border-t border-white/10 flex flex-wrap gap-3 text-xs text-surface-inverse-accent">
          {captionsEnabled && <span>Captions cue: [00:00] AV node delays 0.1 s</span>}
          {brailleReady && <span className="font-mono">BRF: ,SA ,NODE #GJ-#HJ BPM</span>}
        </div>
      )}
    </div>
  );
}
