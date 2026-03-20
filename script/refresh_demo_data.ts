import "dotenv/config";
import fs from "fs";
import path from "path";
import { eq, inArray } from "drizzle-orm";
import { db } from "../server/db";
import {
  schools,
  departments,
  courses,
  courseOfferings,
  enrollments,
  contentItems,
  conversionJobs,
  assessments,
  submissions,
  threads,
  messages,
  announcements,
} from "../shared/schema";
import {
  SUPPORTED_LANGUAGES,
  type CanonicalLessonGraph,
  type LanguageAdaptation,
  type SupportedLanguage,
} from "../shared/lessonContract";
import { generateBrailleExport, generateTranscript, generateAudioFile } from "../server/services/conversionService";

function daysFromNow(days: number, hour = 18): Date {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d;
}

function hoursAgo(hours: number): Date {
  return new Date(Date.now() - hours * 3600 * 1000);
}

function makeAdaptation(params: {
  language: SupportedLanguage;
  status: "APPROVED" | "READY_FOR_REVIEW";
  sections: Array<{
    pageNumber: number;
    heading: string;
    originalText: string;
    bilingualText: string;
    simplifiedText: string;
    inlineTerms: Array<{ term: string; localizedNote: string; definitionEn: string; pronunciationGuide?: string }>;
    diagrams?: Array<{ diagramId: string; pageNumber: number; title: string; spokenDescription: string; stepsLocalized: string[] }>;
  }>;
  flags?: LanguageAdaptation["fidelityAudit"]["flags"];
  reviewDurationSec?: number;
}): LanguageAdaptation {
  const nowIso = new Date().toISOString();
  const flags = params.flags || [];
  return {
    language: params.language,
    provider: `gemini:gemini-3.1-flash-lite`,
    status: params.status,
    generatedAt: nowIso,
    estimatedCostUsd: Number((0.0018 * params.sections.length + 0.0012).toFixed(4)),
    sections: params.sections.map((s) => ({
      id: `sec-p${s.pageNumber}`,
      pageNumber: s.pageNumber,
      heading: s.heading,
      originalText: s.originalText,
      bilingualText: s.bilingualText,
      simplifiedText: s.simplifiedText,
      inlineTerms: s.inlineTerms,
      diagramNarrations: s.diagrams || [],
    })),
    fidelityAudit: {
      checkedAt: nowIso,
      provider: "gemini:gemini-3.1-flash-lite",
      totalClaimsChecked: Math.max(6, params.sections.length * 4),
      flaggedCount: flags.length,
      resolvedCount: params.status === "APPROVED" ? flags.length : 0,
      flags,
      ...(params.status === "APPROVED"
        ? {
            reviewedByTeacherId: "t1",
            reviewDurationSec: params.reviewDurationSec ?? 48,
            approvedAt: nowIso,
          }
        : {}),
    },
    derivedAssets: {
      audioStatus: params.status === "APPROVED" ? "COMPLETED" : "PENDING",
      brailleStatus: params.status === "APPROVED" ? "COMPLETED" : "PENDING",
      brailleGrade: "grade_1_ascii_brf",
      captionsStatus: "COMPLETED",
      offlineBundleReady: params.status === "APPROVED",
      ...(params.status === "APPROVED" ? { generatedAt: nowIso } : {}),
    },
  };
}

async function writeLocalArtifacts(contentId: string, title: string, rawText: string) {
  const dir = path.join(process.cwd(), "uploads", "converted", contentId);
  fs.mkdirSync(dir, { recursive: true });

  const transcript = generateTranscript(rawText, `${title}.txt`);
  fs.writeFileSync(path.join(dir, "transcript.txt"), transcript, "utf-8");

  const brf = generateBrailleExport(rawText);
  fs.writeFileSync(path.join(dir, "braille.brf"), brf.asciiBrf, "utf-8");

  const audio = await generateAudioFile(rawText, `${title}.txt`);
  fs.writeFileSync(path.join(dir, "audio.txt"), audio.buffer);

  fs.writeFileSync(path.join(dir, "simplified.txt"), rawText, "utf-8");

  return {
    transcriptPath: `uploads/converted/${contentId}/transcript.txt`,
    braillePath: `uploads/converted/${contentId}/braille.brf`,
    audioPath: `uploads/converted/${contentId}/audio.txt`,
    simplifiedPath: `uploads/converted/${contentId}/simplified.txt`,
  };
}

async function run() {
  console.log("[DemoRefresh] Starting clean demo data refresh...");

  // 1. Remove messy leftover test uploads
  const garbageIds = [
    "38c57a52-1f34-47cf-b981-cae3db5d65ca",
    "e5ae16b7-0543-4122-8983-840c7f70b1aa",
    "c961def2-64e1-43fd-81f4-0993ec480b5f",
    "ef30451b-b0a2-40e9-8730-c28ddd7e66b6",
    "ab648165-f35e-403b-9ef3-a05fa0db317c",
    "892a5336-9d40-4097-ae91-d597b3fafcba",
    "17bd2ad8-3cf3-4d67-aad8-f8568ff901d8",
    "8f4443c7-2545-4503-8463-f1a5a880a7ea",
  ];
  await db.delete(conversionJobs).where(inArray(conversionJobs.contentId, garbageIds));
  await db.delete(contentItems).where(inArray(contentItems.id, garbageIds));
  console.log("[DemoRefresh] Removed leftover test content items.");

  // 2. Ensure School of Health Sciences + Department of Physiology + MED101 Human Physiology
  const existingSchool = await db.select().from(schools).where(eq(schools.id, "sch_med"));
  if (existingSchool.length === 0) {
    await db.insert(schools).values({
      id: "sch_med",
      instituteId: "inst1",
      name: "School of Medical & Health Sciences",
      code: "SMHS",
    });
  }

  const existingDept = await db.select().from(departments).where(eq(departments.id, "dept_med"));
  if (existingDept.length === 0) {
    await db.insert(departments).values({
      id: "dept_med",
      schoolId: "sch_med",
      instituteId: "inst1",
      name: "Department of Human Physiology",
      code: "PHYS",
    });
  }

  const existingMedCourse = await db.select().from(courses).where(eq(courses.id, "c_med1"));
  if (existingMedCourse.length === 0) {
    await db.insert(courses).values({
      id: "c_med1",
      instituteId: "inst1",
      departmentId: "dept_med",
      code: "MED101",
      name: "Human Physiology",
      description:
        "First-year MBBS & Life Sciences physiology covering cardiovascular conduction, hemodynamics, respiratory mechanics, and renal homeostasis.",
      credits: 4,
      courseType: "core",
      prerequisites: [],
    });
  }

  const existingMedOffering = await db
    .select()
    .from(courseOfferings)
    .where(eq(courseOfferings.id, "co_med1"));
  if (existingMedOffering.length === 0) {
    await db.insert(courseOfferings).values({
      id: "co_med1",
      courseId: "c_med1",
      termId: "term1",
      instituteId: "inst1",
      term: "Winter",
      year: 2026,
      divisions: ["A"],
      teachers: [
        { teacherId: "t1", sectionNames: ["A"], assignedAt: new Date().toISOString() },
        { teacherId: "t2", sectionNames: ["A"], assignedAt: new Date().toISOString() },
      ],
      studentCount: 64,
      capacity: 80,
      enrollmentType: "admin_assigned",
      isActive: true,
    });
  }

  // Enroll Maya (s1) in MED101 so she immediately sees Human Physiology + Engineering courses
  const existingMedEnroll = await db
    .select()
    .from(enrollments)
    .where(eq(enrollments.courseOfferingId, "co_med1"));
  if (!existingMedEnroll.some((e) => e.studentId === "s1")) {
    await db.insert(enrollments).values({
      studentId: "s1",
      courseOfferingId: "co_med1",
      sectionName: "A",
      enrollmentType: "admin_assigned",
      status: "active",
      progress: 55,
    });
  }

  // 3. Build Subject-Accurate Canonical Lesson Graphs & Proper Regional Adaptations (NO Hinglish!)

  // ── A. MED101: Cardiac Cycle & Electrical Conduction System ────────────────
  const cardiacPage1En =
    "The human heart contracts in a steady rhythm because specialized heart muscle cells generate spontaneous electrical impulses. The Sinoatrial (SA) Node located in the upper wall of the right atrium serves as the natural pacemaker, firing 70 to 80 times per minute. The electrical wave spreads across both upper chambers to trigger atrial contraction, then pauses for 0.1 seconds at the Atrioventricular (AV) Node so the lower ventricles can fill completely with blood before contracting.";
  const cardiacPage2En =
    "Cardiac Output (CO) measures the volume of blood pumped by each ventricle in one minute and equals Heart Rate multiplied by Stroke Volume. In a resting adult, a Heart Rate of 72 beats per minute and a Stroke Volume of 70 mL produce a Cardiac Output of about 5.04 liters per minute. According to the Frank-Starling Law, greater blood return stretches the ventricular muscle fibers, increasing contraction strength and boosting Stroke Volume.";

  const cardiacDiag1 = {
    diagramId: "diag-med-1",
    pageNumber: 1,
    title: "Figure 1.1: Cardiac Electrical Conduction Pathway",
    spokenDescription:
      "Follow the signal from upper-right to bottom-up: start at the Sinoatrial Node on the top right chamber wall, travel down-center to the Atrioventricular Node where the 0.1 second delay occurs, run straight down the central wall through the Bundle of His, and fan upward across both lower chambers via Purkinje fibers.",
    stepsLocalized: [
      "Electrical impulse begins at the Sinoatrial (SA) Node in the upper right atrium.",
      "Signal sweeps across both atria, causing coordinated atrial contraction.",
      "Impulse pauses for 0.1 seconds at the Atrioventricular (AV) Node for complete ventricular filling.",
      "Signal travels rapidly down the Bundle of His and left/right bundle branches.",
      "Purkinje fibers activate ventricular muscle from the bottom apex upward.",
    ],
  };

  const cardiacGraph: CanonicalLessonGraph = {
    version: 1,
    sourceLanguage: "en",
    subjectDomain: "Human Physiology (First-Year MBBS)",
    extractionMethod: "multimodal_vision",
    extractedAt: new Date().toISOString(),
    pageCount: 2,
    wordCount: 148,
    extractedPages: [
      {
        pageNumber: 1,
        heading: "Electrical Conduction Pathway of the Heart",
        rawText: cardiacPage1En,
        paragraphs: [{ id: "p1-1", text: cardiacPage1En }],
        diagrams: [
          {
            id: cardiacDiag1.diagramId,
            pageNumber: 1,
            title: cardiacDiag1.title,
            altSummary:
              "Four-chamber heart schematic tracing impulses from SA Node to AV Node, Bundle of His, and Purkinje fibers.",
            steps: cardiacDiag1.stepsLocalized,
            spatialAudioScript: cardiacDiag1.spokenDescription,
          },
        ],
      },
      {
        pageNumber: 2,
        heading: "Cardiac Output & Frank-Starling Law",
        rawText: cardiacPage2En,
        paragraphs: [{ id: "p2-1", text: cardiacPage2En }],
        diagrams: [],
      },
    ],
    captions: [
      {
        id: "cap-med-1",
        startSec: 0,
        endSec: 16,
        speaker: "Dr. Meera Singh",
        text: "Without the 0.1 second pause at the AV Node, both atria and ventricles would squeeze at the same moment and reduce filling.",
      },
      {
        id: "cap-med-2",
        startSec: 16,
        endSec: 34,
        speaker: "Dr. Meera Singh",
        text: "Remember the resting numbers for viva exams: 72 beats per minute times 70 milliliters equals roughly 5.04 liters per minute.",
      },
    ],
    lockedTerms: [
      {
        term: "Sinoatrial (SA) Node",
        category: "anatomy",
        definitionEn: "Natural pacemaker cluster in the upper right atrium initiating each heartbeat at 70–80 bpm.",
        pronunciationGuide: "sy-no-AY-tree-al node",
        firstPage: 1,
      },
      {
        term: "Atrioventricular (AV) Node",
        category: "anatomy",
        definitionEn: "Electrical relay between atria and ventricles creating a 0.1 second filling delay.",
        pronunciationGuide: "ay-tree-oh-ven-TRIK-yoo-ler node",
        firstPage: 1,
      },
      {
        term: "Cardiac Output (CO)",
        category: "physiology",
        definitionEn: "Volume of blood pumped by each ventricle per minute (CO = Heart Rate × Stroke Volume).",
        pronunciationGuide: "KAR-dee-ak OUT-put",
        firstPage: 2,
      },
      {
        term: "Stroke Volume (SV)",
        category: "physiology",
        definitionEn: "Volume of blood ejected by one ventricle during a single heartbeat (~70 mL at rest).",
        pronunciationGuide: "strohk VOL-yoom",
        firstPage: 2,
      },
      {
        term: "Frank-Starling Law",
        category: "physiology",
        definitionEn: "Increased blood filling stretches ventricular muscle fibers and strengthens contraction.",
        pronunciationGuide: "frank STAR-ling law",
        firstPage: 2,
      },
    ],
  };

  const cardiacTermsP1 = [
    {
      term: "Sinoatrial (SA) Node",
      localizedNote: "दाएं आलिंद की ऊपरी भित्ति में स्थित प्राकृतिक गति-प्रेरक",
      definitionEn: "Natural pacemaker cluster in the upper right atrium initiating each heartbeat.",
      pronunciationGuide: "sy-no-AY-tree-al node",
    },
    {
      term: "Atrioventricular (AV) Node",
      localizedNote: "आलिंद और निलय के बीच 0.1 सेकंड का विराम देने वाला केंद्र",
      definitionEn: "Electrical relay between atria and ventricles creating a 0.1 second delay.",
      pronunciationGuide: "ay-tree-oh-ven-TRIK-yoo-ler node",
    },
  ];
  const cardiacTermsP2 = [
    {
      term: "Cardiac Output (CO)",
      localizedNote: "प्रति मिनट एक निलय द्वारा पंप किए गए रक्त की कुल मात्रा",
      definitionEn: "Volume of blood pumped by each ventricle per minute (~5.04 L/min at rest).",
      pronunciationGuide: "KAR-dee-ak OUT-put",
    },
    {
      term: "Stroke Volume (SV)",
      localizedNote: "एक धड़कन में निलय द्वारा बाहर भेजे गए रक्त की मात्रा (लगभग 70 मि.ली.)",
      definitionEn: "Blood ejected by one ventricle during a single contraction (~70 mL at rest).",
      pronunciationGuide: "strohk VOL-yoom",
    },
    {
      term: "Frank-Starling Law",
      localizedNote: "रक्त भराव बढ़ने पर हृदय पेशी का खिंचाव और संकुचन बल बढ़ना",
      definitionEn: "Greater ventricular stretch from venous return increases contraction force.",
      pronunciationGuide: "frank STAR-ling law",
    },
  ];

  const cardiacAdaptations: Record<string, LanguageAdaptation> = {
    hi: makeAdaptation({
      language: "hi",
      status: "APPROVED",
      reviewDurationSec: 52,
      sections: [
        {
          pageNumber: 1,
          heading: "हृदय का विद्युत संवहन मार्ग",
          originalText: cardiacPage1En,
          bilingualText:
            "मानव हृदय एक नियमित लय में संकुचित होता है क्योंकि हृदय की विशेष पेशी कोशिकाएँ स्वतः विद्युत आवेग उत्पन्न करती हैं। दाएँ आलिंद की ऊपरी भित्ति में स्थित साइनोएट्रियल नोड (Sinoatrial (SA) Node) प्राकृतिक गति-प्रेरक के रूप में कार्य करता है और प्रति मिनट 70 से 80 बार आवेग उत्पन्न करता है। यह विद्युत तरंग दोनों ऊपरी कक्षों में फैलकर आलिंद संकुचन प्रारंभ करती है, तथा फिर एट्रियोवेंट्रिकुलर नोड (Atrioventricular (AV) Node) पर 0.1 सेकंड के लिए रुकती है ताकि निचले निलय संकुचन से पहले रक्त से पूरी तरह भर सकें।",
          simplifiedText:
            "1. साइनोएट्रियल नोड (Sinoatrial (SA) Node) हृदय की प्रत्येक धड़कन शुरू करता है (प्रति मिनट 70 से 80 बार)।\n2. विद्युत संकेत पहले दोनों ऊपरी आलिंदों को संकुचित करता है।\n3. एट्रियोवेंट्रिकुलर नोड (Atrioventricular (AV) Node) संकेत को 0.1 सेकंड रोकता है ताकि निलय रक्त से पूरी तरह भर सकें।",
          inlineTerms: cardiacTermsP1,
          diagrams: [cardiacDiag1],
        },
        {
          pageNumber: 2,
          heading: "हृदय निर्गम और फ्रैंक-स्टार्लिंग नियम",
          originalText: cardiacPage2En,
          bilingualText:
            "हृदय निर्गम (Cardiac Output (CO)) वह रक्त की मात्रा है जिसे प्रत्येक निलय एक मिनट में पंप करता है, और यह हृदय गति तथा प्रघात आयतन (Stroke Volume (SV)) के गुणनफल के बराबर होता है। विश्राम की अवस्था में एक स्वस्थ वयस्क की हृदय गति 72 धड़कन प्रति मिनट और प्रघात आयतन 70 मिलीलीटर होता है, जिससे लगभग 5.04 लीटर प्रति मिनट हृदय निर्गम प्राप्त होता है। फ्रैंक-स्टार्लिंग नियम (Frank-Starling Law) के अनुसार, शिराओं से अधिक रक्त लौटने पर निलय की पेशी तंतुओं में खिंचाव बढ़ता है, जिससे संकुचन की शक्ति और प्रघात आयतन दोनों बढ़ जाते हैं।",
          simplifiedText:
            "1. हृदय निर्गम (Cardiac Output (CO)) = हृदय गति × प्रघात आयतन (Stroke Volume (SV))।\n2. विश्राम में यह मान लगभग 72 × 70 मिलीलीटर = 5.04 लीटर प्रति मिनट होता है।\n3. फ्रैंक-स्टार्लिंग नियम (Frank-Starling Law): निलय में जितना अधिक रक्त भरता है, हृदय उतनी अधिक शक्ति से रक्त पंप करता है।",
          inlineTerms: cardiacTermsP2,
        },
      ],
    }),
    mr: makeAdaptation({
      language: "mr",
      status: "APPROVED",
      reviewDurationSec: 44,
      sections: [
        {
          pageNumber: 1,
          heading: "हृदयाचा विद्युत वहन मार्ग",
          originalText: cardiacPage1En,
          bilingualText:
            "मानवी हृदय नियमित लयीत आकुंचन पावते कारण हृदयाच्या विशेष स्नायू पेशी स्वतःहून विद्युत आवेग निर्माण करतात. उजव्या आलिंदाच्या वरच्या भिंतीवर असलेला सायनोएट्रियल नोड (Sinoatrial (SA) Node) नैसर्गिक गती-प्रेरक म्हणून काम करतो आणि दर मिनिटाला 70 ते 80 वेळा संकेत देतो. ही विद्युत लहरी दोन्ही वरच्या कप्प्यांत पसरून आलिंद आकुंचन घडवून आणते, आणि त्यानंतर एट्रियोवेंट्रिकुलर नोड (Atrioventricular (AV) Node) येथे 0.1 सेकंद थांबते ज्यामुळे खालचे निलय आकुंचनापूर्वी रक्ताने पूर्ण भरतात.",
          simplifiedText:
            "1. सायनोएट्रियल नोड (Sinoatrial (SA) Node) दर मिनिटाला 70 ते 80 वेळा हृदयाचे ठोके सुरू करतो.\n2. एट्रियोवेंट्रिकुलर नोड (Atrioventricular (AV) Node) संकेत 0.1 सेकंद थांबवतो जेणेकरून निलय रक्ताने पूर्ण भरतील.",
          inlineTerms: cardiacTermsP1,
          diagrams: [cardiacDiag1],
        },
        {
          pageNumber: 2,
          heading: "हृदय निर्गम आणि फ्रँक-स्टार्लिंग नियम",
          originalText: cardiacPage2En,
          bilingualText:
            "हृदय निर्गम (Cardiac Output (CO)) म्हणजे प्रत्येक निलयाने एका मिनिटात पंप केलेल्या रक्ताचे प्रमाण होय, जे हृदय गती आणि प्रघात आकारमान (Stroke Volume (SV)) यांच्या गुणाकाराइतके असते. विश्रांतीच्या अवस्थेत प्रौढ व्यक्तीची हृदय गती 72 ठोके प्रति मिनिट आणि प्रघात आकारमान 70 मिलीलीटर असते, ज्यामुळे सुमारे 5.04 लिटर प्रति मिनिट हृदय निर्गम मिळतो. फ्रँक-स्टार्लिंग नियमानुसार (Frank-Starling Law), अधिक रक्त परत आल्याने निलयाचे स्नायू ताणले जातात आणि आकुंचनाची ताकद वाढते.",
          simplifiedText:
            "1. हृदय निर्गम (Cardiac Output (CO)) = हृदय गती × प्रघात आकारमान (Stroke Volume (SV)) (सुमारे 5.04 लिटर/मिनिट).\n2. फ्रँक-स्टार्लिंग नियम (Frank-Starling Law): निलयात अधिक रक्त भरल्यास हृदय अधिक जोराने आकुंचन पावते.",
          inlineTerms: cardiacTermsP2,
        },
      ],
    }),
    ta: makeAdaptation({
      language: "ta",
      status: "APPROVED",
      reviewDurationSec: 46,
      sections: [
        {
          pageNumber: 1,
          heading: "இதயத்தின் மின் கடத்தல் பாதை",
          originalText: cardiacPage1En,
          bilingualText:
            "மனித இதயம் சீரான தாளத்தில் சுருங்குகிறது, ஏனெனில் இதயத்தின் சிறப்புத் தசைச் செல்கள் தாமாகவே மின் தூண்டல்களை உருவாக்குகின்றன. வலது மேலறையின் மேல் சுவரில் அமைந்துள்ள சைனோஏட்ரியல் கணு (Sinoatrial (SA) Node) இயற்கை வேகக்கட்டுப்பாட்டாளராகச் செயல்பட்டு நிமிடத்திற்கு 70 முதல் 80 முறை தூண்டலை அனுப்புகிறது. இந்த மின் அலை இரு மேலறைகளிலும் பரவி சுருக்கத்தைத் தொடங்கி, பின்னர் ஏட்ரியோவென்ட்ரிகுலர் கணுவில் (Atrioventricular (AV) Node) 0.1 வினாடி தாமதிக்கிறது; இதனால் கீழறைகள் சுருங்கும் முன் இரத்தத்தால் முழுமையாக நிரம்புகின்றன.",
          simplifiedText:
            "1. சைனோஏட்ரியல் கணு (Sinoatrial (SA) Node) நிமிடத்திற்கு 70–80 முறை இதயத் துடிப்பைத் தொடங்குகிறது.\n2. ஏட்ரியோவென்ட்ரிகுலர் கணு (Atrioventricular (AV) Node) 0.1 வினாடி தாமதம் தருவதால் கீழறைகள் இரத்தத்தால் முழுமையாக நிரம்புகின்றன.",
          inlineTerms: cardiacTermsP1,
          diagrams: [cardiacDiag1],
        },
        {
          pageNumber: 2,
          heading: "இதய வெளியேற்றம் மற்றும் பிராங்க்-ஸ்டார்லிங் விதி",
          originalText: cardiacPage2En,
          bilingualText:
            "இதய வெளியேற்றம் (Cardiac Output (CO)) என்பது ஒரு நிமிடத்தில் ஒவ்வொரு கீழறையும் வெளியேற்றும் இரத்தத்தின் அளவாகும்; இது இதயத் துடிப்பு வீதத்தையும் வீச்சுக் கொள்ளளவையும் (Stroke Volume (SV)) பெருக்குவதற்குச் சமம். ஓய்வில் உள்ள பெரியவருக்கு நிமிடத்திற்கு 72 துடிப்புகளும் 70 மில்லி லிட்டர் வீச்சுக் கொள்ளளவும் சேர்ந்து சுமார் 5.04 லிட்டர் இதய வெளியேற்றத்தைத் தருகின்றன. பிராங்க்-ஸ்டார்லிங் விதியின்படி (Frank-Starling Law), அதிக இரத்தம் திரும்பும்போது கீழறைத் தசை நார்கள் நீண்டு சுருக்க வலிமையை அதிகரிக்கின்றன.",
          simplifiedText:
            "1. இதய வெளியேற்றம் (Cardiac Output (CO)) = துடிப்பு வீதம் × வீச்சுக் கொள்ளளவு (Stroke Volume (SV)) (ஓய்வில் ~5.04 லிட்டர்/நிமிடம்).\n2. பிராங்க்-ஸ்டார்லிங் விதி (Frank-Starling Law): இரத்த நிரப்புதல் அதிகரிக்கும்போது இதயத்தின் சுருக்க வலிமை உயர்கிறது.",
          inlineTerms: cardiacTermsP2,
        },
      ],
    }),
    bn: makeAdaptation({
      language: "bn",
      status: "APPROVED",
      reviewDurationSec: 49,
      sections: [
        {
          pageNumber: 1,
          heading: "হৃদপিণ্ডের বৈদ্যুতিক পরিবহন পথ",
          originalText: cardiacPage1En,
          bilingualText:
            "মানুষের হৃদপিণ্ড একটি নিয়মিত ছন্দে সংকুচিত হয়, কারণ হৃদপিণ্ডের বিশেষ পেশিকোষগুলো স্বতঃস্ফূর্তভাবে বৈদ্যুতিক সংকেত তৈরি করে। ডান অলিন্দের উপরের প্রাচীরে অবস্থিত সাইনোঅ্যাট্রিয়াল নোড (Sinoatrial (SA) Node) প্রাকৃতিক গতি-নিয়ন্ত্রক হিসেবে কাজ করে এবং প্রতি মিনিটে ৭০ থেকে ৮০ বার সংকেত পাঠায়। এই বৈদ্যুতিক তরঙ্গ উভয় অলিন্দে ছড়িয়ে পড়ে সংকোচন ঘটায় এবং এরপর অ্যাট্রিওভেন্ট্রিকুলার নোডে (Atrioventricular (AV) Node) ০.১ সেকেন্ড থেমে থাকে, যাতে নিলয়গুলো সংকোচনের আগে রক্তে সম্পূর্ণ পূর্ণ হতে পারে।",
          simplifiedText:
            "১. সাইনোঅ্যাট্রিয়াল নোড (Sinoatrial (SA) Node) প্রতি মিনিটে ৭০–৮০ বার হৃদস্পন্দন শুরু করে।\n২. অ্যাট্রিওভেন্ট্রিকুলার নোড (Atrioventricular (AV) Node) ০.১ সেকেন্ড বিরতি দেয়, ফলে নিলয় রক্তে সম্পূর্ণ পূর্ণ হয়।",
          inlineTerms: cardiacTermsP1,
          diagrams: [cardiacDiag1],
        },
        {
          pageNumber: 2,
          heading: "কার্ডিয়াক আউটপুট এবং ফ্র্যাঙ্ক-স্টার্লিং সূত্র",
          originalText: cardiacPage2En,
          bilingualText:
            "হৃদ-নির্গমন (Cardiac Output (CO)) হলো প্রতিটি নিলয় এক মিনিটে যে পরিমাণ রক্ত পাম্প করে তার পরিমাপ, যা হৃদস্পন্দনের হার এবং স্ট্রোক ভলিউমের (Stroke Volume (SV)) গুণফলের সমান। বিশ্রামরত একজন প্রাপ্তবয়স্কের হৃদস্পন্দনের হার প্রতি মিনিটে ৭২ বার এবং স্ট্রোক ভলিউম ৭০ মিলিলিটার হওয়ায় হৃদ-নির্গমন প্রায় ৫.০৪ লিটার প্রতি মিনিট হয়। ফ্র্যাঙ্ক-স্টার্লিং সূত্র (Frank-Starling Law) অনুযায়ী, শিরার মাধ্যমে বেশি রক্ত ফিরে এলে নিলয়ের পেশিতন্তু প্রসারিত হয় এবং সংকোচনের শক্তি বৃদ্ধি পায়।",
          simplifiedText:
            "১. হৃদ-নির্গমন (Cardiac Output (CO)) = হৃদস্পন্দনের হার × স্ট্রোক ভলিউম (Stroke Volume (SV)) (প্রায় ৫.০৪ লিটার/মিনিট)।\n২. ফ্র্যাঙ্ক-স্টার্লিং সূত্র (Frank-Starling Law): নিলয়ে রক্তের পরিমাণ বাড়লে হৃদপিণ্ড আরও বেশি শক্তি নিয়ে পাম্প করে।",
          inlineTerms: cardiacTermsP2,
        },
      ],
    }),
  };

  const cardiacArtifacts = await writeLocalArtifacts(
    "ci_med1",
    "Cardiac Cycle & Electrical Conduction System",
    `${cardiacPage1En}\n\n${cardiacPage2En}`
  );

  const existingMed1 = await db.select().from(contentItems).where(eq(contentItems.id, "ci_med1"));
  const med1Payload = {
    title: "Chapter 1: Cardiac Cycle & Electrical Conduction System",
    description:
      "First-year MBBS Physiology chapter covering the SA Node pacemaker, AV Node delay, Cardiac Output, and Frank-Starling Law.",
    courseOfferingId: "co_med1",
    ownerTeacherId: "t1",
    uploadedBy: "t1",
    type: "pdf",
    contentType: "pdf" as const,
    fileSize: "1.8 MB",
    sourceLanguage: "en",
    publishStatus: "published" as const,
    formats: ["original", "transcript", "simplified", "audio", "braille"],
    canonicalGraph: cardiacGraph,
    languageAdaptations: cardiacAdaptations,
    estimatedCostUsd: 0.014,
    reviewDurationSec: 48,
    transcriptPath: cardiacArtifacts.transcriptPath,
    transcriptStatus: "COMPLETED",
    simplifiedPath: cardiacArtifacts.simplifiedPath,
    simplifiedStatus: "APPROVED",
    audioPath: cardiacArtifacts.audioPath,
    audioStatus: "COMPLETED",
    braillePath: cardiacArtifacts.braillePath,
    brailleStatus: "COMPLETED",
    availableFormats: {
      transcript: { path: cardiacArtifacts.transcriptPath, status: "COMPLETED" },
      simplified: { path: cardiacArtifacts.simplifiedPath, status: "APPROVED" },
      audio: { path: cardiacArtifacts.audioPath, status: "COMPLETED" },
      braille: { path: cardiacArtifacts.braillePath, status: "COMPLETED" },
    },
    updatedAt: hoursAgo(6),
  };

  if (existingMed1.length === 0) {
    await db.insert(contentItems).values({ id: "ci_med1", ...med1Payload, createdAt: hoursAgo(24) });
  } else {
    await db.update(contentItems).set(med1Payload).where(eq(contentItems.id, "ci_med1"));
  }

  // ── B. MED101 Pending Review Chapter (for Faculty Fidelity Queue Demo) ─────
  const respTextEn =
    "During quiet inspiration, contraction of the diaphragm flattens its dome and expands thoracic volume, dropping intrapleural pressure from -5 cmH2O to -7.5 cmH2O. Oxygen diffuses across the alveolar-capillary membrane driven by a partial pressure gradient from 104 mmHg in the alveoli to 40 mmHg in deoxygenated venous blood.";
  const respGraph: CanonicalLessonGraph = {
    version: 1,
    sourceLanguage: "en",
    subjectDomain: "Human Physiology (First-Year MBBS)",
    extractionMethod: "multimodal_vision",
    extractedAt: new Date().toISOString(),
    pageCount: 1,
    wordCount: 52,
    extractedPages: [
      {
        pageNumber: 1,
        heading: "Mechanics of Breathing & Alveolar Diffusion",
        rawText: respTextEn,
        paragraphs: [{ id: "p1-1", text: respTextEn }],
        diagrams: [],
      },
    ],
    captions: [],
    lockedTerms: [
      {
        term: "Intrapleural Pressure",
        category: "physiology",
        definitionEn: "Sub-atmospheric pressure inside the pleural cavity keeping lungs expanded (-5 to -7.5 cmH2O).",
        firstPage: 1,
      },
      {
        term: "Alveolar-Capillary Membrane",
        category: "anatomy",
        definitionEn: "Thin respiratory barrier across which oxygen and carbon dioxide diffuse.",
        firstPage: 1,
      },
    ],
  };

  const respAdaptationHi = makeAdaptation({
    language: "hi",
    status: "READY_FOR_REVIEW",
    sections: [
      {
        pageNumber: 1,
        heading: "श्वसन की यांत्रिकी और कूपिकीय विसरण",
        originalText: respTextEn,
        bilingualText:
          "सामान्य अंतःश्वसन के दौरान मध्यपट के संकुचन से वक्ष गुहा का आयतन बढ़ता है, जिससे अंतःफुफ्फुसावरणी दाब (Intrapleural Pressure) -5 cmH2O से घटकर -7.5 cmH2O हो जाता है। ऑक्सीजन वायुकोशों के 104 mmHg आंशिक दाब से शिरापरक रक्त के 40 mmHg आंशिक दाब की ओर कूपिका-केशिका झिल्ली (Alveolar-Capillary Membrane) के आर-पार विसरित होती है।",
        simplifiedText:
          "1. साँस अंदर लेने पर मध्यपट सिकुड़ता है और अंतःफुफ्फुसावरणी दाब (Intrapleural Pressure) -5 से -7.5 cmH2O तक गिरता है।\n2. ऑक्सीजन 104 mmHg से 40 mmHg की दिशा में कूपिका-केशिका झिल्ली (Alveolar-Capillary Membrane) से रक्त में जाती है।",
        inlineTerms: [
          {
            term: "Intrapleural Pressure",
            localizedNote: "फुफ्फुसावरण गुहा के भीतर का ऋणात्मक दाब",
            definitionEn: "Sub-atmospheric pressure in the pleural cavity (-5 to -7.5 cmH2O).",
          },
          {
            term: "Alveolar-Capillary Membrane",
            localizedNote: "वायुकोश और रक्त केशिका के बीच गैस विनिमय झिल्ली",
            definitionEn: "Thin barrier where oxygen and carbon dioxide exchange occurs.",
          },
        ],
      },
    ],
    flags: [
      {
        id: "flag-med2-hi-1",
        sectionId: "sec-p1",
        pageNumber: 1,
        severity: "medium",
        reason: "altered_number",
        sourceExcerpt: "dropping intrapleural pressure from -5 cmH2O to -7.5 cmH2O",
        adaptedExcerpt: "अंतःफुफ्फुसावरणी दाब (Intrapleural Pressure) -5 cmH2O से घटकर -7.5 cmH2O हो जाता है",
        explanation:
          "Verify clinical sign convention: confirm that -5 cmH2O to -7.5 cmH2O is clearly read as more negative pressure during inspiration.",
        suggestedFix:
          "सामान्य अंतःश्वसन के दौरान मध्यपट के संकुचन से वक्ष गुहा का आयतन बढ़ता है, जिससे अंतःफुफ्फुसावरणी दाब (Intrapleural Pressure) अधिक ऋणात्मक होकर -5 cmH2O से -7.5 cmH2O तक पहुँच जाता है। ऑक्सीजन वायुकोशों के 104 mmHg आंशिक दाब से शिरापरक रक्त के 40 mmHg आंशिक दाब की ओर कूपिका-केशिका झिल्ली (Alveolar-Capillary Membrane) के आर-पार विसरित होती है।",
        status: "pending",
      },
    ],
  });

  const respArtifacts = await writeLocalArtifacts("ci_med2", "Respiratory Mechanics", respTextEn);
  const existingMed2 = await db.select().from(contentItems).where(eq(contentItems.id, "ci_med2"));
  const med2Payload = {
    title: "Chapter 2: Respiratory Mechanics & Alveolar Gas Exchange",
    description: "Diaphragm contraction, intrapleural pressure changes, and partial pressure gradients in oxygen diffusion.",
    courseOfferingId: "co_med1",
    ownerTeacherId: "t1",
    uploadedBy: "t1",
    type: "pdf",
    contentType: "pdf" as const,
    fileSize: "1.4 MB",
    sourceLanguage: "en",
    publishStatus: "review_required" as const,
    formats: ["original", "transcript", "simplified", "audio", "braille"],
    canonicalGraph: respGraph,
    languageAdaptations: { hi: respAdaptationHi },
    estimatedCostUsd: 0.004,
    transcriptPath: respArtifacts.transcriptPath,
    transcriptStatus: "COMPLETED",
    simplifiedPath: respArtifacts.simplifiedPath,
    simplifiedStatus: "READYFORREVIEW",
    audioPath: respArtifacts.audioPath,
    audioStatus: "COMPLETED",
    braillePath: respArtifacts.braillePath,
    brailleStatus: "COMPLETED",
    availableFormats: {
      transcript: { path: respArtifacts.transcriptPath, status: "COMPLETED" },
      simplified: { path: respArtifacts.simplifiedPath, status: "READYFORREVIEW" },
      audio: { path: respArtifacts.audioPath, status: "COMPLETED" },
      braille: { path: respArtifacts.braillePath, status: "COMPLETED" },
    },
    updatedAt: hoursAgo(2),
  };

  if (existingMed2.length === 0) {
    await db.insert(contentItems).values({ id: "ci_med2", ...med2Payload, createdAt: hoursAgo(3) });
  } else {
    await db.update(contentItems).set(med2Payload).where(eq(contentItems.id, "ci_med2"));
  }

  // ── C. CS301 / CS302 / CS303 / CS304 Subject-Accurate Lessons ──────────────
  interface SubjectSeed {
    id: string;
    courseOfferingId: string;
    title: string;
    domain: string;
    publishStatus: "published" | "review_required";
    enText: string;
    hiText: string;
    hiSimple: string;
    mrText: string;
    mrSimple: string;
    taText: string;
    taSimple: string;
    bnText: string;
    bnSimple: string;
    terms: Array<{ term: string; definitionEn: string; localizedNote: string }>;
  }

  const csLessons: SubjectSeed[] = [
    {
      id: "ci2",
      courseOfferingId: "co1",
      title: "Chapter 5: Backpropagation & Gradient Descent",
      domain: "Machine Learning (B.Tech CS)",
      publishStatus: "published",
      enText:
        "Backpropagation trains neural networks by measuring prediction error with a Loss Function and applying the Chain Rule backward from the output layer to every weight. Gradient Descent then nudges each weight in the opposite direction of its gradient scaled by the Learning Rate so the error decreases step by step.",
      hiText:
        "पश्च-प्रसारण (Backpropagation) एक हानि फलन (Loss Function) की सहायता से पूर्वानुमान त्रुटि को मापकर और निर्गम परत से प्रत्येक भार तक शृंखला नियम (Chain Rule) लागू करके तंत्रिका नेटवर्क को प्रशिक्षित करता है। इसके बाद ढाल अवरोहण (Gradient Descent) प्रत्येक भार को अधिगम दर (Learning Rate) के अनुसार उसके ढाल की विपरीत दिशा में समायोजित करता है ताकि त्रुटि क्रमशः घटती जाए।",
      hiSimple:
        "1. पहले हानि फलन (Loss Function) से उत्तर की त्रुटि मापी जाती है।\n2. पश्च-प्रसारण (Backpropagation) शृंखला नियम (Chain Rule) से प्रत्येक भार की त्रुटि गणना करता है।\n3. ढाल अवरोहण (Gradient Descent) अधिगम दर (Learning Rate) के अनुसार भारों को सुधारता है।",
      mrText:
        "बॅकप्रोपॅगेशन (Backpropagation) हे हानी फलनाद्वारे (Loss Function) अंदाजातील त्रुटी मोजते आणि आउटपुट स्तरापासून प्रत्येक वजनापर्यंत साखळी नियम (Chain Rule) वापरून न्यूरल नेटवर्कला प्रशिक्षित करते. त्यानंतर ग्रेडियंट डिसेंट (Gradient Descent) प्रत्येक वजन शिक्षण दरानुसार (Learning Rate) विरुद्ध दिशेने बदलते ज्यामुळे त्रुटी टप्प्याटप्प्याने कमी होते.",
      mrSimple:
        "1. हानी फलन (Loss Function) चुकीचे प्रमाण मोजते.\n2. बॅकप्रोपॅगेशन (Backpropagation) प्रत्येक वजनाचा वाटा शोधते.\n3. ग्रेडियंट डिसेंट (Gradient Descent) त्रुटी कमी करण्यासाठी वजने अद्यतनित करते.",
      taText:
        "பின்னோக்குப் பரவல் (Backpropagation) இழப்புச் சார்பு (Loss Function) மூலம் கணிப்புப் பிழையை அளந்து, வெளியீட்டு அடுக்கிலிருந்து ஒவ்வொரு எடைக்கும் சங்கிலி விதியைப் (Chain Rule) பயன்படுத்தி நரம்பியல் வலையமைப்பைப் பயிற்றுவிக்கிறது. பின்னர் சாய்வு இறக்கம் (Gradient Descent) கற்றல் வீதத்திற்கு (Learning Rate) ஏற்ப எடைகளை மாற்றி பிழையைக் குறைக்கிறது.",
      taSimple:
        "1. இழப்புச் சார்பு (Loss Function) பிழையைக் கணக்கிடுகிறது.\n2. பின்னோக்குப் பரவல் (Backpropagation) ஒவ்வொரு எடையின் பங்கையும் கண்டறிகிறது.\n3. சாய்வு இறக்கம் (Gradient Descent) பிழையைக் குறைக்க எடைகளைச் சரிசெய்கிறது.",
      bnText:
        "ব্যাকপ্রোপাগেশন (Backpropagation) একটি লস ফাংশন (Loss Function) ব্যবহার করে অনুমানের ত্রুটি পরিমাপ করে এবং আউটপুট স্তর থেকে প্রতিটি ওজন পর্যন্ত শৃঙ্খল নিয়ম (Chain Rule) প্রয়োগ করে নিউরাল নেটওয়ার্ককে প্রশিক্ষণ দেয়। এরপর গ্রেডিয়েন্ট ডিসেন্ট (Gradient Descent) লার্নিং রেট (Learning Rate) অনুযায়ী প্রতিটি ওজন সমন্বয় করে যাতে ত্রুটি ধাপে ধাপে কমে আসে।",
      bnSimple:
        "১. লস ফাংশন (Loss Function) অনুমানের ভুল নির্ণয় করে।\n২. ব্যাকপ্রোপাগেশন (Backpropagation) প্রতিটি ওজনের ত্রুটি হিসাব করে।\n৩. গ্রেডিয়েন্ট ডিসেন্ট (Gradient Descent) ধাপে ধাপে ওজন সংশোধন করে।",
      terms: [
        { term: "Backpropagation", definitionEn: "Algorithm computing error gradients backward through network layers.", localizedNote: "निर्गम से पीछे की ओर त्रुटि ढाल गणना की विधि" },
        { term: "Loss Function", definitionEn: "Mathematical metric quantifying the gap between predicted and true values.", localizedNote: "पूर्वानुमान और वास्तविक मान के अंतर का माप" },
        { term: "Gradient Descent", definitionEn: "Optimization method updating weights opposite to the loss gradient.", localizedNote: "त्रुटि घटाने हेतु भार अद्यतन की विधि" },
        { term: "Learning Rate", definitionEn: "Step-size hyperparameter controlling how far weights move per update.", localizedNote: "प्रत्येक चरण में भार परिवर्तन का आकार" },
      ],
    },
    {
      id: "ci3",
      courseOfferingId: "co1",
      title: "Lab 4: TensorFlow Basics & Tensors",
      domain: "Machine Learning (B.Tech CS)",
      publishStatus: "published",
      enText:
        "A Tensor is a multi-dimensional array with a uniform data type and fixed shape used for fast GPU computation. In TensorFlow, GradientTape records forward operations inside a computation block so automatic differentiation can compute exact gradients during training.",
      hiText:
        "टेंसर (Tensor) एक समान डेटा प्रकार और निश्चित आकार वाला बहु-आयामी सरणी ढाँचा है जिसका उपयोग तीव्र गणना के लिए किया जाता है। टेंसरफ्लो में ग्रेडिएंटटेप (GradientTape) अग्र संक्रियाओं को अभिलेखित करता है ताकि स्वचालित अवकलन (Automatic Differentiation) प्रशिक्षण के समय सटीक ढाल की गणना कर सके।",
      hiSimple:
        "1. टेंसर (Tensor) संख्याओं की बहु-आयामी सारणी है।\n2. ग्रेडिएंटटेप (GradientTape) गणना के चरण याद रखता है ताकि स्वचालित अवकलन (Automatic Differentiation) त्रुटि ढाल निकाल सके।",
      mrText:
        "टेन्सर (Tensor) हा समान डेटा प्रकार आणि निश्चित आकार असलेला बहुआयामी संच आहे जो वेगवान गणनेसाठी वापरला जातो. टेन्सरफ्लोमध्ये ग्रेडियंटटेप (GradientTape) पुढील क्रियांची नोंद ठेवतो जेणेकरून स्वयंचलित अवकलन (Automatic Differentiation) अचूक ढाल काढू शकेल.",
      mrSimple:
        "1. टेन्सर (Tensor) म्हणजे बहुआयामी संख्यांचा संच.\n2. ग्रेडियंटटेप (GradientTape) प्रशिक्षणासाठी अचूक ढाल मोजण्यास मदत करतो.",
      taText:
        "டென்சர் (Tensor) என்பது ஒரே தரவு வகையும் நிலையான வடிவமும் கொண்ட பலபரிமாண அணி ஆகும். டென்சர்ஃப்ளோவில் கிரேடியன்ட்டேப் (GradientTape) முன்னோக்குச் செயல்பாடுகளைப் பதிவு செய்து, தானியங்கி வகையிடல் (Automatic Differentiation) மூலம் துல்லியமான சாய்வுகளைக் கணக்கிடுகிறது.",
      taSimple:
        "1. டென்சர் (Tensor) என்பது பலபரிமாண எண் அணி.\n2. கிரேடியன்ட்டேப் (GradientTape) பயிற்சியின்போது சாய்வுகளைத் தானாகக் கணக்கிடுகிறது.",
      bnText:
        "টেনসর (Tensor) হলো অভিন্ন ডেটা ধরন ও নির্দিষ্ট আকৃতির একটি বহুমাত্রিক বিন্যাস যা দ্রুত গণনার জন্য ব্যবহৃত হয়। টেনসরফ্লোতে গ্রেডিয়েন্টটেপ (GradientTape) সম্মুখ ধাপগুলো সংরক্ষণ করে, যাতে স্বয়ংক্রিয় অন্তরকলন (Automatic Differentiation) সঠিক ঢাল নির্ণয় করতে পারে।",
      bnSimple:
        "১. টেনসর (Tensor) হলো বহুমাত্রিক সংখ্যার সারণি।\n২. গ্রেডিয়েন্টটেপ (GradientTape) প্রশিক্ষণের সময় সঠিক ঢাল নির্ণয় করে।",
      terms: [
        { term: "Tensor", definitionEn: "Multi-dimensional array of uniform data type optimized for hardware accelerators.", localizedNote: "समान डेटा प्रकार की बहु-आयामी सरणी" },
        { term: "GradientTape", definitionEn: "TensorFlow context manager recording operations for reverse-mode differentiation.", localizedNote: "स्वचालित ढाल गणना हेतु संक्रिया अभिलेखक" },
        { term: "Automatic Differentiation", definitionEn: "Exact derivative evaluation of computer programs via computational graphs.", localizedNote: "कंप्यूटर ग्राफ द्वारा सटीक अवकलन" },
      ],
    },
    {
      id: "ci5",
      courseOfferingId: "co2",
      title: "Data Pipeline Architecture",
      domain: "Data Engineering (B.Tech CS)",
      publishStatus: "published",
      enText:
        "Modern data platforms combine Batch Processing for scheduled historical loads with Stream Processing for low-latency live events. A Staging Layer isolates raw source records before transformations populate analytical tables in a Data Warehouse.",
      hiText:
        "आधुनिक डेटा प्रणालियाँ निर्धारित ऐतिहासिक भार के लिए बैच प्रसंस्करण (Batch Processing) और कम विलंबता वाली तात्कालिक घटनाओं के लिए धारा प्रसंस्करण (Stream Processing) को जोड़ती हैं। एक मध्यवर्ती परत (Staging Layer) कच्चे अभिलेखों को सुरक्षित रखती है, जिसके बाद रूपांतरण करके डेटा भंडार (Data Warehouse) की विश्लेषणात्मक तालिकाएँ तैयार की जाती हैं।",
      hiSimple:
        "1. बैच प्रसंस्करण (Batch Processing) बड़े पुराने डेटा को तय समय पर चलाता है।\n2. धारा प्रसंस्करण (Stream Processing) तात्कालिक घटनाओं को तुरंत संसाधित करता है।\n3. मध्यवर्ती परत (Staging Layer) कच्चे डेटा को डेटा भंडार (Data Warehouse) में जाने से पहले सँभालती है।",
      mrText:
        "आधुनिक डेटा प्रणाली नियोजित ऐतिहासिक नोंदींसाठी बॅच प्रक्रिया (Batch Processing) आणि तात्काळ घटनांसाठी प्रवाह प्रक्रिया (Stream Processing) एकत्र करतात. स्टेजिंग स्तर (Staging Layer) कच्च्या नोंदी वेगळ्या ठेवतो आणि रूपांतरणानंतर डेटा वेअरहाऊस (Data Warehouse) मध्ये विश्लेषणासाठी साठवतो.",
      mrSimple:
        "1. बॅच प्रक्रिया (Batch Processing) नियोजित वेळी मोठा डेटा हाताळते.\n2. प्रवाह प्रक्रिया (Stream Processing) थेट घटनांवर त्वरित काम करते.",
      taText:
        "நவீன தரவுத் தளங்கள் திட்டமிட்ட வரலாற்றுப் பதிவுகளுக்குத் தொகுப்புச் செயலாக்கத்தையும் (Batch Processing) உடனடி நிகழ்வுகளுக்கு ஓடைச் செயலாக்கத்தையும் (Stream Processing) இணைக்கின்றன. இடைநிலை அடுக்கு (Staging Layer) மூலத் தரவுகளைப் பிரித்து, மாற்றத்திற்குப் பின் தரவுக் கிடங்கில் (Data Warehouse) சேமிக்கிறது.",
      taSimple:
        "1. தொகுப்புச் செயலாக்கம் (Batch Processing) பழைய தரவை நேர அட்டவணையில் இயக்குகிறது.\n2. ஓடைச் செயலாக்கம் (Stream Processing) நேரடி நிகழ்வுகளை உடனடியாகச் செயலாக்குகிறது.",
      bnText:
        "আধুনিক ডেটা প্ল্যাটফর্মগুলো নির্ধারিত ঐতিহাসিক তথ্যের জন্য ব্যাচ প্রসেসিং (Batch Processing) এবং তাৎক্ষণিক ঘটনার জন্য স্ট্রিম প্রসেসিং (Stream Processing) একত্রিত করে। একটি স্টেজিং স্তর (Staging Layer) কাঁচা তথ্য আলাদা করে রাখে এবং রূপান্তরের পর ডেটা ওয়্যারহাউসে (Data Warehouse) সংরক্ষণ করে।",
      bnSimple:
        "১. ব্যাচ প্রসেসিং (Batch Processing) নির্ধারিত সময়ে বড় ডেটা প্রক্রিয়া করে।\n২. স্ট্রিম প্রসেসিং (Stream Processing) তাৎক্ষণিক ঘটনা সাথে সাথে প্রক্রিয়া করে।",
      terms: [
        { term: "Batch Processing", definitionEn: "Processing bounded datasets on a fixed schedule.", localizedNote: "निर्धारित अंतराल पर डेटा प्रसंस्करण" },
        { term: "Stream Processing", definitionEn: "Continuous processing of unbounded live event streams.", localizedNote: "तात्कालिक घटनाओं का निरंतर प्रसंस्करण" },
        { term: "Data Warehouse", definitionEn: "Central analytical repository storing structured historical tables.", localizedNote: "केंद्रीय विश्लेषणात्मक डेटा भंडार" },
      ],
    },
    {
      id: "ci6",
      courseOfferingId: "co2",
      title: "ETL Best Practices Guide",
      domain: "Data Engineering (B.Tech CS)",
      publishStatus: "published",
      enText:
        "Reliable ETL pipelines enforce Idempotency so re-running a failed job never creates duplicate rows. Schema Validation checks column types at ingestion time before malformed records silently corrupt downstream dashboards.",
      hiText:
        "विश्वसनीय ईटीएल पाइपलाइन समतुल्यता (Idempotency) सुनिश्चित करती हैं ताकि किसी विफल कार्य को पुनः चलाने पर दोहरी पंक्तियाँ न बनें। संरचना सत्यापन (Schema Validation) प्रवेश के समय ही स्तंभ प्रकारों की जाँच करता है जिससे त्रुटिपूर्ण अभिलेख आगे के विवरणों को दूषित न करें।",
      hiSimple:
        "1. समतुल्यता (Idempotency) दोबारा चलाने पर दोहराव रोकती है।\n2. संरचना सत्यापन (Schema Validation) गलत डेटा को शुरुआत में ही रोक देता है।",
      mrText:
        "विश्वसनीय ईटीएल पाइपलाइन आयडेम्पोटन्सी (Idempotency) पाळतात ज्यामुळे अयशस्वी काम पुन्हा चालवल्यास दुबार नोंदी तयार होत नाहीत. स्कीमा पडताळणी (Schema Validation) प्रवेशावेळीच स्तंभांचे प्रकार तपासते.",
      mrSimple:
        "1. आयडेम्पोटन्सी (Idempotency) दुबार नोंदी टाळते.\n2. स्कीमा पडताळणी (Schema Validation) चुकीचा डेटा सुरुवातीलाच अडवते.",
      taText:
        "நம்பகமான ஈடிஎல் குழாய்கள் ஐடெம்போடென்சியை (Idempotency) உறுதிசெய்வதால் தோல்வியடைந்த பணியை மீண்டும் இயக்கும்போது நகல் வரிசைகள் உருவாகாது. திட்டச் சரிபார்ப்பு (Schema Validation) தரவு உள்ளிடும்போதே வகைகளைச் சோதிக்கிறது.",
      taSimple:
        "1. ஐடெம்போடென்சி (Idempotency) நகல் பதிவுகளைத் தடுக்கிறது.\n2. திட்டச் சரிபார்ப்பு (Schema Validation) தவறான தரவை ஆரம்பத்திலேயே கண்டறிகிறது.",
      bnText:
        "নির্ভরযোগ্য ইটিএল পাইপলাইন আইডেমপোটেন্সি (Idempotency) বজায় রাখে, ফলে ব্যর্থ কাজ পুনরায় চালালেও দ্বৈত সারি তৈরি হয় না। স্কিমা যাচাইকরণ (Schema Validation) প্রবেশের সময়ই কলামের ধরন পরীক্ষা করে।",
      bnSimple:
        "১. আইডেমপোটেন্সি (Idempotency) দ্বৈত সারি তৈরি হওয়া আটকায়।\n২. স্কিমা যাচাইকরণ (Schema Validation) শুরুতেই ভুল তথ্য চিহ্নিত করে।",
      terms: [
        { term: "Idempotency", definitionEn: "Property guaranteeing repeated execution yields the exact same database state.", localizedNote: "पुनरावृत्ति पर समान परिणाम सुनिश्चित करना" },
        { term: "Schema Validation", definitionEn: "Enforcing expected field names, data types, and constraints on incoming data.", localizedNote: "प्रवेश पर स्तंभ प्रकार और नियम जाँच" },
      ],
    },
    {
      id: "ci7",
      courseOfferingId: "co3",
      title: "TCP/IP Protocol Suite",
      domain: "Computer Networks (B.Tech CS)",
      publishStatus: "published",
      enText:
        "The Transmission Control Protocol (TCP) establishes a reliable connection using a Three-Way Handshake (SYN, SYN-ACK, ACK) and retransmits lost packets in order. In contrast, the User Datagram Protocol (UDP) skips handshakes to minimize latency for live audio and video calls.",
      hiText:
        "संचरण नियंत्रण प्रोटोकॉल (Transmission Control Protocol (TCP)) त्रि-स्तरीय अभिवादन (Three-Way Handshake) द्वारा विश्वसनीय संयोजन स्थापित करता है और खोए हुए पैकेटों को सही क्रम में पुनः भेजता है। इसके विपरीत, उपयोगकर्ता डेटाग्राम प्रोटोकॉल (User Datagram Protocol (UDP)) विलंबता कम रखने के लिए बिना पूर्व-संपर्क के सीधे ध्वनि और वीडियो प्रसारण भेजता है।",
      hiSimple:
        "1. टीसीपी (Transmission Control Protocol (TCP)) त्रि-स्तरीय अभिवादन (Three-Way Handshake) से विश्वसनीय संयोजन बनाता है।\n2. यूडीपी (User Datagram Protocol (UDP)) तेज गति के लिए बिना प्रतीक्षा के डेटा भेजता है।",
      mrText:
        "ट्रान्समिशन कंट्रोल प्रोटोकॉल (Transmission Control Protocol (TCP)) त्रि-मार्गी हस्तांदोलनाद्वारे (Three-Way Handshake) विश्वसनीय जोडणी तयार करतो आणि हरवलेले पॅकेट क्रमाने पुन्हा पाठवतो. याउलट युझर डेटाग्राम प्रोटोकॉल (User Datagram Protocol (UDP)) थेट ध्वनी व व्हिडिओसाठी कमी विलंबाने डेटा पाठवतो.",
      mrSimple:
        "1. टीसीपी (TCP) खात्रीशीर आणि क्रमाने डेटा पोहोचवतो.\n2. यूडीपी (UDP) वेगवान थेट संवादासाठी कमी विलंबाने काम करतो.",
      taText:
        "பரிமாற்றக் கட்டுப்பாட்டு நெறிமுறை (Transmission Control Protocol (TCP)) முப்பரிமாண கைகுலுக்கல் (Three-Way Handshake) மூலம் நம்பகமான இணைப்பை உருவாக்கி, தவறிய பொட்டலங்களை மீண்டும் அனுப்புகிறது. மாறாக, பயனர் தரவுத்தொகுப்பு நெறிமுறை (User Datagram Protocol (UDP)) நேரடி ஒலி மற்றும் காணொளிக்குக் குறைந்த தாமதத்துடன் செயல்படுகிறது.",
      taSimple:
        "1. டிசிபி (TCP) நம்பகமான வரிசைப்படுத்தப்பட்ட பரிமாற்றம் தருகிறது.\n2. யுடிபி (UDP) குறைந்த தாமதத்துடன் நேரடி அழைப்புகளுக்குப் பயன்படுகிறது.",
      bnText:
        "ট্রান্সমিশন কন্ট্রোল প্রোটোকল (Transmission Control Protocol (TCP)) ত্রিমুখী হ্যান্ডশেকের (Three-Way Handshake) মাধ্যমে নির্ভরযোগ্য সংযোগ স্থাপন করে এবং হারানো প্যাকেটগুলো ক্রমানুসারে পুনরায় পাঠায়। অন্যদিকে, ইউজার ডেটাগ্রাম প্রোটোকল (User Datagram Protocol (UDP)) সরাসরি অডিও ও ভিডিও কলের জন্য কম বিলম্বে তথ্য পাঠায়।",
      bnSimple:
        "১. টিসিপি (TCP) নির্ভরযোগ্য সংযোগ ও সঠিক ক্রম নিশ্চিত করে।\n২. ইউডিপি (UDP) দ্রুত সরাসরি যোগাযোগের জন্য কম বিলম্বে তথ্য পাঠায়।",
      terms: [
        { term: "Transmission Control Protocol (TCP)", definitionEn: "Connection-oriented transport protocol guaranteeing ordered, lossless delivery.", localizedNote: "विश्वसनीय व क्रमबद्ध डेटा परिवहन प्रोटोकॉल" },
        { term: "Three-Way Handshake", definitionEn: "SYN, SYN-ACK, and ACK exchange that establishes a TCP session.", localizedNote: "टीसीपी सत्र शुरू करने की तीन-चरणीय प्रक्रिया" },
        { term: "User Datagram Protocol (UDP)", definitionEn: "Connectionless transport protocol prioritizing low latency over retransmission.", localizedNote: "कम विलंबता वाला संयोजन-रहित प्रोटोकॉल" },
      ],
    },
    {
      id: "ci_se1",
      courseOfferingId: "co4",
      title: "Agile Development & SDLC Models",
      domain: "Software Engineering (B.Tech CS)",
      publishStatus: "published",
      enText:
        "Agile methodologies deliver working software in short, fixed-length iterations called Sprints instead of waiting until the end of a sequential Waterfall cycle. Continuous Integration runs automated tests on every code commit to catch integration defects early.",
      hiText:
        "त्वरित विकास पद्धतियाँ (Agile) क्रमिक जलप्रपात मॉडल (Waterfall) के अंत तक प्रतीक्षा करने के बजाय स्प्रिंट (Sprints) नामक छोटे निश्चित अंतरालों में कार्यशील सॉफ्टवेयर प्रदान करती हैं। सतत एकीकरण (Continuous Integration) प्रत्येक कोड परिवर्तन पर स्वचालित परीक्षण चलाकर प्रारंभिक चरण में ही त्रुटियाँ पकड़ लेता है।",
      hiSimple:
        "1. एजाइल (Agile) छोटे-छोटे स्प्रिंट (Sprints) में कार्यशील सॉफ्टवेयर तैयार करता है।\n2. सतत एकीकरण (Continuous Integration) हर बदलाव पर स्वतः परीक्षण चलाता है।",
      mrText:
        "अॅजाइल पद्धती (Agile) क्रमिक वॉटरफॉल चक्राच्या (Waterfall) शेवटाची वाट न पाहता स्प्रिंट्स (Sprints) नावाच्या लहान टप्प्यांमध्ये कार्यरत सॉफ्टवेअर देतात. सतत एकत्रीकरण (Continuous Integration) प्रत्येक कोड बदलावर स्वयंचलित चाचण्या चालवते.",
      mrSimple:
        "1. अॅजाइल (Agile) लहान स्प्रिंट्स (Sprints) मध्ये सॉफ्टवेअर तयार करते.\n2. सतत एकत्रीकरण (Continuous Integration) सुरुवातीलाच दोष शोधते.",
      taText:
        "விரைவு மேம்பாட்டு முறைகள் (Agile) வரிசைமுறை நீர்வீழ்ச்சி மாதிரியின் (Waterfall) இறுதிவரை காத்திருக்காமல் ஸ்பிரிண்ட்ஸ் (Sprints) எனப்படும் குறுகிய கால கட்டங்களில் செயல்படும் மென்பொருளை வழங்குகின்றன. தொடர்ச்சியான ஒருங்கிணைப்பு (Continuous Integration) ஒவ்வொரு மாற்றத்திலும் தானியங்கி சோதனைகளை இயக்குகிறது.",
      taSimple:
        "1. விரைவு முறை (Agile) சிறிய ஸ்பிரிண்ட்ஸ் (Sprints) மூலம் மென்பொருளை உருவாக்குகிறது.\n2. தொடர்ச்சியான ஒருங்கிணைப்பு (Continuous Integration) பிழைகளை முன்கூட்டியே கண்டறிகிறது.",
      bnText:
        "অ্যাজাইল পদ্ধতি (Agile) ধারাবাহিক ওয়াটারফল চক্রের (Waterfall) শেষ পর্যন্ত অপেক্ষা না করে স্প্রিন্ট (Sprints) নামক সংক্ষিপ্ত পর্যায়ে কার্যকর সফটওয়্যার সরবরাহ করে। নিরবচ্ছিন্ন একীকরণ (Continuous Integration) প্রতিটি কোড পরিবর্তনে স্বয়ংক্রিয় পরীক্ষা চালায়।",
      bnSimple:
        "১. অ্যাজাইল (Agile) ছোট ছোট স্প্রিন্টে (Sprints) কার্যকর সফটওয়্যার তৈরি করে।\n২. নিরবচ্ছিন্ন একীকরণ (Continuous Integration) শুরুতেই ত্রুটি ধরে ফেলে।",
      terms: [
        { term: "Sprints", definitionEn: "Short time-boxed iterations (typically 1–2 weeks) producing shippable increments.", localizedNote: "निश्चित अवधि के छोटे विकास चक्र" },
        { term: "Continuous Integration", definitionEn: "Practice of merging code frequently with automated build and test verification.", localizedNote: "प्रत्येक कोड बदलाव पर स्वचालित परीक्षण" },
      ],
    },
  ];

  for (const l of csLessons) {
    const graph: CanonicalLessonGraph = {
      version: 1,
      sourceLanguage: "en",
      subjectDomain: l.domain,
      extractionMethod: "pdf_text",
      extractedAt: new Date().toISOString(),
      pageCount: 1,
      wordCount: l.enText.split(/\s+/).filter(Boolean).length,
      extractedPages: [
        {
          pageNumber: 1,
          heading: l.title,
          rawText: l.enText,
          paragraphs: [{ id: "p1-1", text: l.enText }],
          diagrams: [],
        },
      ],
      captions: [],
      lockedTerms: l.terms.map((t) => ({ ...t, category: "exam_term", firstPage: 1 })),
    };

    const adaptations: Record<string, LanguageAdaptation> = {
      hi: makeAdaptation({
        language: "hi",
        status: "APPROVED",
        reviewDurationSec: 38,
        sections: [{ pageNumber: 1, heading: l.title, originalText: l.enText, bilingualText: l.hiText, simplifiedText: l.hiSimple, inlineTerms: l.terms }],
      }),
      mr: makeAdaptation({
        language: "mr",
        status: "APPROVED",
        reviewDurationSec: 35,
        sections: [{ pageNumber: 1, heading: l.title, originalText: l.enText, bilingualText: l.mrText, simplifiedText: l.mrSimple, inlineTerms: l.terms }],
      }),
      ta: makeAdaptation({
        language: "ta",
        status: "APPROVED",
        reviewDurationSec: 40,
        sections: [{ pageNumber: 1, heading: l.title, originalText: l.enText, bilingualText: l.taText, simplifiedText: l.taSimple, inlineTerms: l.terms }],
      }),
      bn: makeAdaptation({
        language: "bn",
        status: "APPROVED",
        reviewDurationSec: 39,
        sections: [{ pageNumber: 1, heading: l.title, originalText: l.enText, bilingualText: l.bnText, simplifiedText: l.bnSimple, inlineTerms: l.terms }],
      }),
    };

    const artifacts = await writeLocalArtifacts(l.id, l.title, l.enText);
    const payload = {
      title: l.title,
      courseOfferingId: l.courseOfferingId,
      ownerTeacherId: "t1",
      uploadedBy: "t1",
      type: "pdf",
      contentType: "pdf" as const,
      sourceLanguage: "en",
      publishStatus: l.publishStatus,
      formats: ["original", "transcript", "simplified", "audio", "braille"],
      canonicalGraph: graph,
      languageAdaptations: adaptations,
      estimatedCostUsd: 0.011,
      reviewDurationSec: 38,
      transcriptPath: artifacts.transcriptPath,
      transcriptStatus: "COMPLETED",
      simplifiedPath: artifacts.simplifiedPath,
      simplifiedStatus: "APPROVED",
      audioPath: artifacts.audioPath,
      audioStatus: "COMPLETED",
      braillePath: artifacts.braillePath,
      brailleStatus: "COMPLETED",
      availableFormats: {
        transcript: { path: artifacts.transcriptPath, status: "COMPLETED" },
        simplified: { path: artifacts.simplifiedPath, status: "APPROVED" },
        audio: { path: artifacts.audioPath, status: "COMPLETED" },
        braille: { path: artifacts.braillePath, status: "COMPLETED" },
      },
      updatedAt: hoursAgo(12),
    };

    const existing = await db.select().from(contentItems).where(eq(contentItems.id, l.id));
    if (existing.length === 0) {
      await db.insert(contentItems).values({ id: l.id, ...payload, createdAt: hoursAgo(36) });
    } else {
      await db.update(contentItems).set(payload).where(eq(contentItems.id, l.id));
    }
  }

  // Also ensure ci4 (CNN, review_required) has actual CNN content (not MBBS!)
  const cnnEn =
    "Convolutional Neural Networks (CNNs) extract spatial hierarchies from images by sliding learnable Kernels across pixel grids to generate Feature Maps. Pooling layers then downsample those maps to build translation invariance and reduce parameter counts.";
  const cnnGraph: CanonicalLessonGraph = {
    version: 1,
    sourceLanguage: "en",
    subjectDomain: "Machine Learning (B.Tech CS)",
    extractionMethod: "pdf_text",
    extractedAt: new Date().toISOString(),
    pageCount: 1,
    wordCount: 38,
    extractedPages: [
      {
        pageNumber: 1,
        heading: "Convolutional Layers & Feature Maps",
        rawText: cnnEn,
        paragraphs: [{ id: "p1-1", text: cnnEn }],
        diagrams: [],
      },
    ],
    captions: [],
    lockedTerms: [
      { term: "Convolutional Neural Networks (CNNs)", category: "ml", definitionEn: "Deep neural architecture designed for grid-structured visual data.", firstPage: 1 },
      { term: "Feature Maps", category: "ml", definitionEn: "Activation grids produced after applying convolution filters to an input.", firstPage: 1 },
    ],
  };
  await db
    .update(contentItems)
    .set({
      canonicalGraph: cnnGraph,
      languageAdaptations: {
        hi: makeAdaptation({
          language: "hi",
          status: "READY_FOR_REVIEW",
          sections: [
            {
              pageNumber: 1,
              heading: "कन्वोल्यूशनल परतें और फीचर मैप्स",
              originalText: cnnEn,
              bilingualText:
                "कन्वोल्यूशनल न्यूरल नेटवर्क (Convolutional Neural Networks (CNNs)) छवि के पिक्सेल ग्रिड पर सीखने योग्य कर्नेल चलाकर स्थानिक विशेषताओं के मानचित्र (Feature Maps) तैयार करते हैं। इसके बाद पूलिंग परतें इन मानचित्रों का आकार घटाकर प्राचलों की संख्या कम करती हैं।",
              simplifiedText:
                "1. सीएनएन (Convolutional Neural Networks (CNNs)) छवि से फीचर मैप्स (Feature Maps) निकालता है।\n2. पूलिंग परत आकार घटाकर गणना को तेज बनाती है।",
              inlineTerms: [
                { term: "Feature Maps", localizedNote: "फ़िल्टर लागू होने के बाद प्राप्त सक्रियण मानचित्र", definitionEn: "Activation outputs produced by convolution filters." },
              ],
            },
          ],
          flags: [
            {
              id: "flag-cnn-hi-1",
              sectionId: "sec-p1",
              pageNumber: 1,
              severity: "low",
              reason: "dropped_term",
              sourceExcerpt: "build translation invariance and reduce parameter counts",
              adaptedExcerpt: "आकार घटाकर प्राचलों की संख्या कम करती हैं",
              explanation: "The Hindi draft condensed 'translation invariance'. Confirm if you want the exact English term included.",
              suggestedFix:
                "कन्वोल्यूशनल न्यूरल नेटवर्क (Convolutional Neural Networks (CNNs)) छवि के पिक्सेल ग्रिड पर सीखने योग्य कर्नेल चलाकर स्थानिक विशेषताओं के मानचित्र (Feature Maps) तैयार करते हैं। इसके बाद पूलिंग परतें स्थानांतरण अपरिवर्तनीयता (Translation Invariance) बनाते हुए प्राचलों की संख्या कम करती हैं।",
              status: "pending",
            },
          ],
        }),
      },
      publishStatus: "review_required",
      updatedAt: hoursAgo(4),
    })
    .where(eq(contentItems.id, "ci4"));

  // Sync Conversion Queue cleanly for faculty review demo
  await db.delete(conversionJobs).where(inArray(conversionJobs.id, ["cj_med2", "cj_cnn_hi"]));
  await db.insert(conversionJobs).values([
    {
      id: "cj_med2",
      contentId: "ci_med2",
      courseOfferingId: "co_med1",
      contentTitle: "Chapter 2: Respiratory Mechanics & Alveolar Gas Exchange (Hindi)",
      courseName: "MED101 Human Physiology",
      teacherName: "Prof. Anand Rao",
      formatType: "simplified",
      tier: 2,
      status: "ready_for_review",
      outputPath: "adaptation:hi",
      updatedAt: hoursAgo(2),
    },
    {
      id: "cj_cnn_hi",
      contentId: "ci4",
      courseOfferingId: "co1",
      contentTitle: "Lecture 9: Convolutional Neural Networks (Hindi)",
      courseName: "CS301 Machine Learning",
      teacherName: "Prof. Anand Rao",
      formatType: "simplified",
      tier: 2,
      status: "ready_for_review",
      outputPath: "adaptation:hi",
      updatedAt: hoursAgo(4),
    },
  ]);

  // 4. Refresh Assessments with upcoming December 2026 / January 2027 dates + real questions + 1 completed grade
  await db
    .update(assessments)
    .set({ dueDate: daysFromNow(3, 23), publishStatus: "published" })
    .where(eq(assessments.id, "a1"));

  await db
    .update(assessments)
    .set({
      dueDate: daysFromNow(6, 23),
      publishStatus: "published",
      questionCount: 2,
      maxScore: 20,
      questions: [
        {
          id: "a2q1",
          type: "multiple_choice",
          text: "Which loss function is standard for Ordinary Least Squares linear regression?",
          options: [
            { id: "o1", text: "Mean Squared Error (MSE)" },
            { id: "o2", text: "Binary Cross-Entropy" },
            { id: "o3", text: "Hinge Loss" },
            { id: "o4", text: "KL Divergence" },
          ],
          correctAnswers: [0],
          marks: 10,
        },
        {
          id: "a2q2",
          type: "short_answer",
          text: "Why does feature scaling improve convergence speed in Gradient Descent?",
          marks: 10,
        },
      ],
    })
    .where(eq(assessments.id, "a2"));

  await db
    .update(assessments)
    .set({
      dueDate: daysFromNow(10, 14),
      publishStatus: "published",
      questionCount: 2,
      maxScore: 30,
      questions: [
        {
          id: "a3q1",
          type: "multiple_choice",
          text: "Why is idempotency important in scheduled ETL jobs?",
          options: [
            { id: "o1", text: "It prevents duplicate records when a failed job retries" },
            { id: "o2", text: "It removes the need for schemas" },
            { id: "o3", text: "It encrypts raw CSV files" },
            { id: "o4", text: "It disables logging" },
          ],
          correctAnswers: [0],
          marks: 15,
        },
        {
          id: "a3q2",
          type: "short_answer",
          text: "Compare Batch Processing and Stream Processing with one campus or industry use case each.",
          marks: 15,
        },
      ],
    })
    .where(eq(assessments.id, "a3"));

  await db
    .update(assessments)
    .set({
      dueDate: daysFromNow(14, 17),
      publishStatus: "published",
      questionCount: 2,
      maxScore: 25,
      questions: [
        {
          id: "a4q1",
          type: "multiple_choice",
          text: "Which packet sequence completes a TCP Three-Way Handshake?",
          options: [
            { id: "o1", text: "SYN -> SYN-ACK -> ACK" },
            { id: "o2", text: "ACK -> FIN -> SYN" },
            { id: "o3", text: "GET -> POST -> OK" },
            { id: "o4", text: "SYN -> FIN -> RST" },
          ],
          correctAnswers: [0],
          marks: 15,
        },
        {
          id: "a4q2",
          type: "short_answer",
          text: "Explain why live voice calls typically prefer UDP over TCP.",
          marks: 10,
        },
      ],
    })
    .where(eq(assessments.id, "a4"));

  // Add a fresh MED101 Human Physiology Quiz
  const existingMedQuiz = await db.select().from(assessments).where(eq(assessments.id, "a_med1"));
  const medQuizPayload = {
    title: "Physiology Quiz 1: Cardiac Cycle & Hemodynamics",
    courseOfferingId: "co_med1",
    ownerTeacherId: "t1",
    type: "quiz" as const,
    questionCount: 2,
    durationMinutes: 25,
    dueDate: daysFromNow(2, 20),
    maxScore: 20,
    publishStatus: "published",
    questions: [
      {
        id: "mq1",
        type: "multiple_choice",
        text: "What is the primary physiological reason for the 0.1 second delay at the Atrioventricular (AV) Node?",
        options: [
          { id: "mo1", text: "Allow ventricles to fill completely before ventricular contraction" },
          { id: "mo2", text: "Increase heart rate above 120 bpm at rest" },
          { id: "mo3", text: "Prevent oxygen diffusion in the lungs" },
          { id: "mo4", text: "Reduce Stroke Volume to zero" },
        ],
        correctAnswers: [0],
        marks: 10,
      },
      {
        id: "mq2",
        type: "short_answer",
        text: "State the resting formula for Cardiac Output (CO) and explain the Frank-Starling Law.",
        marks: 10,
      },
    ],
  };
  if (existingMedQuiz.length === 0) {
    await db.insert(assessments).values({ id: "a_med1", ...medQuizPayload });
  } else {
    await db.update(assessments).set(medQuizPayload).where(eq(assessments.id, "a_med1"));
  }

  // Mark a5 as graded/completed for Maya (s1) so the Completed section looks realistic
  await db
    .update(assessments)
    .set({ dueDate: daysFromNow(-4, 18), maxScore: 45, publishStatus: "published" })
    .where(eq(assessments.id, "a5"));

  const existingSub = await db
    .select()
    .from(submissions)
    .where(eq(submissions.assessmentId, "a5"));
  if (!existingSub.some((s) => s.studentId === "s1")) {
    await db.insert(submissions).values({
      assessmentId: "a5",
      studentId: "s1",
      courseOfferingId: "co3",
      status: "graded",
      totalScore: 41,
      appliedTimeMultiplier: 1.5,
      timeStartedAt: hoursAgo(96),
      timeSubmittedAt: hoursAgo(95),
    });
  }

  // 5. Clean Messages & Threads (remove "Test message from Playwright", add realistic recent timestamps)
  await db.delete(messages).where(eq(messages.threadId, "mt1"));
  await db
    .update(threads)
    .set({
      lastMessage: "Hindi and Marathi notes for Chapter 5 are approved and ready in your course.",
      lastMessageTime: hoursAgo(1),
      unreadCount: 1,
    })
    .where(eq(threads.id, "mt1"));

  await db.insert(messages).values([
    {
      id: "m1_fresh",
      threadId: "mt1",
      senderId: "s1",
      senderName: "Maya Sharma",
      senderRole: "student",
      type: "text",
      content: "Sir, will the Hindi side-by-side notes for Backpropagation be ready before Quiz 1?",
      read: true,
      createdAt: hoursAgo(3),
    },
    {
      id: "m2_fresh",
      threadId: "mt1",
      senderId: "t1",
      senderName: "Prof. Anand Rao",
      senderRole: "teacher",
      type: "text",
      content: "Hindi and Marathi notes for Chapter 5 are approved and ready in your course. Braille BRF is also available for download.",
      read: false,
      createdAt: hoursAgo(1),
    },
  ]);

  await db
    .update(threads)
    .set({ lastMessageTime: hoursAgo(8), unreadCount: 0 })
    .where(eq(threads.id, "mt2"));
  await db
    .update(threads)
    .set({ lastMessageTime: hoursAgo(26), unreadCount: 1 })
    .where(eq(threads.id, "mt3"));

  // Add MED101 thread
  const existingMedThread = await db.select().from(threads).where(eq(threads.id, "mt_med1"));
  if (existingMedThread.length === 0) {
    await db.insert(threads).values({
      id: "mt_med1",
      instituteId: "inst1",
      scope: "course_offering",
      courseOfferingId: "co_med1",
      courseName: "MED101 Human Physiology",
      participants: [
        { id: "t2", name: "Dr. Meera Singh", role: "teacher" },
        { id: "s1", name: "Maya Sharma", role: "student" },
      ],
      lastMessage: "Chapter 1 Cardiac Conduction is verified in Hindi, Marathi, Tamil, and Bengali.",
      lastMessageTime: hoursAgo(0.4),
      unreadCount: 1,
    });
    await db.insert(messages).values([
      {
        id: "m_med1",
        threadId: "mt_med1",
        senderId: "t2",
        senderName: "Dr. Meera Singh",
        senderRole: "teacher",
        type: "text",
        content:
          "Chapter 1 Cardiac Conduction is verified in Hindi, Marathi, Tamil, and Bengali. Try the Active-Recall Exam Coach before Friday's quiz.",
        read: false,
        createdAt: hoursAgo(0.4),
      },
    ]);
  }

  // 6. Refresh Announcements to December 2026
  await db
    .update(announcements)
    .set({
      title: "Bilingual Study Packs Live Across Hindi, Marathi, Tamil & Bengali",
      content:
        "Verified regional-language study packs with side-by-side English exam terminology, Grade 1 Braille BRF exports, and offline caching are now active for MED101 and CS301–CS304.",
      publishedAt: hoursAgo(5),
      createdAt: hoursAgo(5),
    })
    .where(eq(announcements.id, "an1"));

  await db
    .update(announcements)
    .set({ publishedAt: hoursAgo(22), createdAt: hoursAgo(22) })
    .where(eq(announcements.id, "an2"));
  await db
    .update(announcements)
    .set({ publishedAt: hoursAgo(48), createdAt: hoursAgo(48) })
    .where(eq(announcements.id, "an3"));
  await db
    .update(announcements)
    .set({ publishedAt: hoursAgo(72), createdAt: hoursAgo(72) })
    .where(eq(announcements.id, "an4"));

  console.log("[DemoRefresh] Done! All courses, lessons, languages, assessments, messages, and announcements are demo-ready.");
  process.exit(0);
}

run().catch((err) => {
  console.error("[DemoRefresh] Failed:", err);
  process.exit(1);
});
