import { RecommendRequest } from "@/lib/schemas/recommendation";
import {
  StructuredIntentParsed,
  StructuredIntentSchema,
  ToolAudienceSchema,
  ToolDifficultySchema,
  ToolMediaTypeSchema,
  ToolPricingSchema,
} from "@/lib/schemas/intent";
import { z } from "zod";

type ToolPricing = z.infer<typeof ToolPricingSchema>;
type ToolMediaType = z.infer<typeof ToolMediaTypeSchema>;
type ToolDifficulty = z.infer<typeof ToolDifficultySchema>;
type ToolAudience = z.infer<typeof ToolAudienceSchema>;

interface MockSignalRule {
  patterns: RegExp[];
  capabilities?: string[];
  categories?: string[];
  outputTypes?: ToolMediaType[];
}

const CAPABILITY_RULES: MockSignalRule[] = [
  {
    patterns: [/\bimage\b/, /\bimages\b/, /\bpicture\b/, /\bphoto\b/, /\bvisuals?\b/, /\billustration\b/, /\blogo\b/, /\brender\b/, /\bdraw\b/],
    capabilities: ["image_generation"],
    categories: ["Image Generation"],
    outputTypes: ["IMAGE"],
  },
  {
    patterns: [/\bconcept art\b/, /\bartwork\b/, /\bart\b/],
    capabilities: ["concept_art", "image_generation"],
    categories: ["Image Generation"],
    outputTypes: ["IMAGE"],
  },
  {
    patterns: [/\bimage edit/, /\bedit image/, /\binpaint/, /\bretouch\b/, /\bremove background\b/],
    capabilities: ["image_editing"],
    categories: ["Image Generation"],
    outputTypes: ["IMAGE"],
  },
  {
    patterns: [/\bupscal/, /\bsuper[- ]?resolution\b/, /\benhance image\b/],
    capabilities: ["image_upscaling"],
    categories: ["Image Generation"],
    outputTypes: ["IMAGE"],
  },
  {
    patterns: [/\b3d\b/, /\b3-d\b/, /\bmesh\b/, /\bmodeling\b/],
    capabilities: ["3d_generation"],
    categories: ["3D & Video"],
    outputTypes: ["IMAGE", "VIDEO"],
  },
  {
    patterns: [/\bdebug(?:ging)?\b/, /\bbugs?\b/, /\bstack ?trace\b/, /\btroubleshoot/, /\bfix(?:ing)? (?:my |the )?(?:code|app|error)\b/],
    capabilities: ["debugging", "code_analysis"],
    categories: ["Coding & Development"],
    outputTypes: ["CODE"],
  },
  {
    patterns: [/\bsecurity\b/, /\bvulnerabilit/, /\bsmart contract\b/, /\bpenetration\b/, /\baudit\b/],
    capabilities: ["security_review", "code_analysis"],
    categories: ["Coding & Development"],
    outputTypes: ["CODE"],
  },
  {
    patterns: [/\bcodebase\b/, /\brepository\b/, /\brepo\b/],
    capabilities: ["codebase_chat", "code_analysis"],
    categories: ["Coding & Development"],
    outputTypes: ["CODE"],
  },
  {
    patterns: [/\bcode\b/, /\bcoding\b/, /\bprogram(?:ming)?\b/, /\bsoftware\b/, /\breact\b/, /\btypescript\b/, /\bjavascript\b/, /\bpython\b/, /\brefactor/],
    capabilities: ["code_generation", "code_analysis"],
    categories: ["Coding & Development"],
    outputTypes: ["CODE"],
  },
  {
    patterns: [/\bvoiceover\b/, /\bvoice\b/, /\btts\b/, /\btext[- ]to[- ]speech\b/, /\bspeech\b/, /\bnarrat/],
    capabilities: ["text_to_speech", "audio_generation"],
    categories: ["Voice / Audio"],
    outputTypes: ["AUDIO"],
  },
  {
    patterns: [/\bvoice clon/, /\bclone voice\b/],
    capabilities: ["voice_cloning"],
    categories: ["Voice / Audio"],
    outputTypes: ["AUDIO"],
  },
  {
    patterns: [/\btranscrib/, /\btranscription\b/, /\bmeeting notes\b/],
    capabilities: ["transcription", "summarization"],
    categories: ["Voice / Audio"],
    outputTypes: ["TEXT"],
  },
  {
    patterns: [/\baudio\b/, /\bmusic\b/, /\bsound\b/, /\bpodcast\b/],
    capabilities: ["audio_generation"],
    categories: ["Voice / Audio"],
    outputTypes: ["AUDIO"],
  },
  {
    patterns: [/\bacademic\b/, /\bpeer[- ]reviewed\b/, /\bpapers?\b/, /\bjournal\b/, /\bcitation\b/],
    capabilities: ["academic_search", "document_analysis"],
    categories: ["Research & Analysis"],
    outputTypes: ["TEXT"],
  },
  {
    patterns: [/\bresearch\b/, /\bweb search\b/, /\bfact[- ]check\b/, /\bliterature\b/],
    capabilities: ["web_search", "academic_search"],
    categories: ["Research & Analysis"],
    outputTypes: ["TEXT"],
  },
  {
    patterns: [/\bdata analysis\b/, /\banalyze data\b/, /\bspreadsheet\b/, /\bcsv\b/, /\bdataset\b/],
    capabilities: ["data_analysis"],
    categories: ["Research & Analysis"],
    outputTypes: ["TEXT"],
  },
  {
    patterns: [/\bdocument\b/, /\bpdf\b/, /\bcontract\b/],
    capabilities: ["document_analysis"],
    categories: ["Research & Analysis"],
    outputTypes: ["DOCUMENT"],
  },
  {
    patterns: [/\byoutube\b/, /\bvideo analysis\b/, /\bvideo summary\b/, /\bsummarize.*video\b/],
    capabilities: ["video_analysis", "summarization"],
    categories: ["Video / YouTube"],
    outputTypes: ["TEXT"],
  },
  {
    patterns: [/\bvideo\b/, /\bclips?\b/, /\banimation\b/],
    categories: ["3D & Video", "Video / YouTube"],
    outputTypes: ["VIDEO"],
  },
  {
    patterns: [/\bpresentation\b/, /\bslide ?deck\b/, /\bslides\b/, /\bpitch deck\b/, /\bpowerpoint\b/],
    capabilities: ["presentation_generation"],
    categories: ["Productivity & Presentations"],
    outputTypes: ["PRESENTATION"],
  },
  {
    patterns: [/\bsummariz/, /\bsummary\b/, /\btldr\b/],
    capabilities: ["summarization"],
    categories: ["Writing & Text"],
    outputTypes: ["TEXT"],
  },
  {
    patterns: [/\btranslat/],
    capabilities: ["translation"],
    categories: ["Writing & Text"],
    outputTypes: ["TEXT"],
  },
  {
    patterns: [/\bgrammar\b/, /\bproofread/, /\bspell ?check/],
    capabilities: ["grammar_checking"],
    categories: ["Writing & Text"],
    outputTypes: ["TEXT"],
  },
  {
    patterns: [/\bwrit(?:e|ing)\b/, /\bblog\b/, /\barticle\b/, /\bessay\b/, /\bcopywriting\b/, /\bemail\b/, /\bcontent\b/],
    capabilities: ["text_generation"],
    categories: ["Writing & Text"],
    outputTypes: ["TEXT"],
  },
];

const AUDIENCE_RULES: { pattern: RegExp; audience: ToolAudience }[] = [
  { pattern: /\bstudents?\b|\bcollege\b|\buniversity\b|\bhomework\b|\bschool\b/, audience: "STUDENTS" },
  { pattern: /\bdevelopers?\b|\bengineers?\b|\bprogrammers?\b|\bcoders?\b/, audience: "DEVELOPERS" },
  { pattern: /\bdesigners?\b|\bui\/ux\b|\billustrators?\b/, audience: "DESIGNERS" },
  { pattern: /\bmarketers?\b|\bmarketing\b|\bseo\b|\bcampaigns?\b/, audience: "MARKETERS" },
  { pattern: /\bcreators?\b|\byoutubers?\b|\binfluencers?\b|\bstreamers?\b/, audience: "CREATORS" },
  { pattern: /\bbusiness(?:es)?\b|\bstartup\b|\benterprise\b|\bteams?\b/, audience: "BUSINESS" },
  { pattern: /\bprofessionals?\b|\bexecutives?\b/, audience: "PROFESSIONALS" },
];

function matchesAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((re) => re.test(text));
}

/**
 * Deterministic, zero-cost intent extractor for local development and testing.
 * Avoids external LLM calls while preserving the StructuredIntentParsed contract.
 */
export function extractMockIntent(request: RecommendRequest): StructuredIntentParsed {
  const originalQuery = request.query.trim();
  const q = originalQuery.toLowerCase();

  let requiredPricing: ToolPricing | null = null;
  if (/\bfree\b|\bno[- ]cost\b|\bzero[- ]cost\b|\bgratis\b/.test(q)) {
    requiredPricing = "FREE";
  } else if (/\bpaid\b|\bpremium\b|\bcommercial\b/.test(q)) {
    requiredPricing = "PAID";
  }

  let apiRequirement: StructuredIntentParsed["apiRequirement"] = "NONE";
  if (/\benterprise api\b/.test(q)) {
    apiRequirement = "ENTERPRISE";
  } else if (/\b(?:public|paid|rest|developer) api\b/.test(q)) {
    apiRequirement = "PUBLIC_OR_PAID";
  } else if (/\bapi\b|\bsdk\b|\bwebhook\b|\bprogrammatic(?:ally)?\b/.test(q)) {
    apiRequirement = "ANY";
  }

  let preferredDifficulty: ToolDifficulty | null = null;
  if (/\bbeginner\b|\bno experience\b|\bnewbie\b|\bbasics?\b/.test(q)) {
    preferredDifficulty = "BEGINNER";
  } else if (/\badvanced\b|\bexpert\b|\bpower user\b/.test(q)) {
    preferredDifficulty = "ADVANCED";
  } else if (/\bintermediate\b/.test(q)) {
    preferredDifficulty = "INTERMEDIATE";
  } else if (request.experienceLevel) {
    const mapped = request.experienceLevel.toUpperCase();
    if (mapped === "BEGINNER" || mapped === "INTERMEDIATE" || mapped === "ADVANCED") {
      preferredDifficulty = mapped;
    }
  }

  const semanticCapabilities = new Set<string>();
  const inferredCategories = new Set<string>();
  const requiredOutputTypes = new Set<ToolMediaType>();

  for (const rule of CAPABILITY_RULES) {
    if (matchesAny(q, rule.patterns)) {
      rule.capabilities?.forEach((c) => semanticCapabilities.add(c));
      rule.categories?.forEach((cat) => inferredCategories.add(cat));
      rule.outputTypes?.forEach((out) => requiredOutputTypes.add(out));
    }
  }

  const inferredAudiences = new Set<ToolAudience>();
  for (const rule of AUDIENCE_RULES) {
    if (rule.pattern.test(q)) {
      inferredAudiences.add(rule.audience);
    }
  }

  const signalCount =
    semanticCapabilities.size +
    inferredCategories.size +
    requiredOutputTypes.size +
    (requiredPricing !== null ? 1 : 0) +
    (apiRequirement !== "NONE" ? 1 : 0);

  const isAmbiguous = signalCount === 0;
  const overall: StructuredIntentParsed["confidence"]["overall"] = isAmbiguous
    ? "LOW"
    : semanticCapabilities.size >= 2 || (semanticCapabilities.size >= 1 && (requiredPricing !== null || apiRequirement !== "NONE"))
      ? "HIGH"
      : "MEDIUM";

  return StructuredIntentSchema.parse({
    originalQuery,
    requiredPricing,
    requiredInputTypes: [],
    requiredOutputTypes: Array.from(requiredOutputTypes),
    preferredDifficulty,
    inferredAudiences: Array.from(inferredAudiences),
    inferredCategories: Array.from(inferredCategories),
    semanticCapabilities: Array.from(semanticCapabilities),
    apiRequirement,
    confidence: {
      overall,
      ambiguous: isAmbiguous,
    },
  });
}

/**
 * Service for extracting Structured Intent from a user query.
 * Uses deterministic mock extraction when INTENT_PROVIDER="mock",
 * and preserves live Google Gemini extraction otherwise.
 */
export const intentService = {
  async extractIntent(request: RecommendRequest): Promise<StructuredIntentParsed> {
    if (process.env.INTENT_PROVIDER === "mock") {
      return extractMockIntent(request);
    }

    try {
      const [{ generateObject }, { google }] = await Promise.all([
        import("ai"),
        import("@ai-sdk/google"),
      ]);

      // Provide the user context and explicit requirements to the model
      let prompt = `User Query: "${request.query}"\n`;
      if (request.experienceLevel) {
        prompt += `User Experience Level Context: ${request.experienceLevel}\n`;
      }
      if (request.preferredCategories && request.preferredCategories.length > 0) {
        prompt += `User Preferred Categories Context: ${request.preferredCategories.join(", ")}\n`;
      }

      const { object } = await generateObject({
        model: google("gemini-3.6-flash"),
        schema: StructuredIntentSchema,
        system: `You are an AI tool intent extraction engine.
Convert the user's natural-language request into the provided StructuredIntent schema.
Extract explicit requirements accurately.
Do not hallucinate missing constraints.
Use hard constraints only for explicit requirements.
Use soft signals for preferences and inferred context.
Return only structured data matching the schema.

Allowed values for ToolPricing: "FREE" | "PAID"
Allowed values for ToolMediaType: "TEXT" | "IMAGE" | "AUDIO" | "VIDEO" | "CODE" | "DOCUMENT" | "PRESENTATION"
Allowed values for ToolDifficulty: "BEGINNER" | "INTERMEDIATE" | "ADVANCED"
Allowed values for ToolAudience: "STUDENTS" | "PROFESSIONALS" | "CREATORS" | "MARKETERS" | "DEVELOPERS" | "DESIGNERS" | "BUSINESS"

Rules:
- If a constraint is not explicitly stated, return null (for scalars) or [] (for arrays).
- Never invent constraints.
- requiredPricing is a hard constraint (e.g. if the user says "free").
- apiRequirement is a hard constraint. Set to "NONE" by default. Set to "ANY" if they just ask for an API. Set to "ENTERPRISE" if they explicitly need an enterprise API. Set to "PUBLIC_OR_PAID" if they explicitly want a public/paid API.
- requiredInputTypes / requiredOutputTypes are soft constraints for older integrations (do not rely on them heavily).
- preferredDifficulty is a soft signal. Treat "professional" as ADVANCED, "no experience" as BEGINNER, etc.
- inferredAudiences are soft signals (e.g. "for college" = STUDENTS).
- semanticCapabilities must be chosen from the following exact vocabulary:
  TEXT: text_generation, text_analysis, summarization, translation, grammar_checking, presentation_generation
  CODE: code_generation, code_analysis, debugging, security_review, codebase_chat
  IMAGE: image_generation, image_editing, image_upscaling, concept_art, 3d_generation
  AUDIO: text_to_speech, voice_cloning, audio_generation, transcription
  RESEARCH: web_search, academic_search, document_analysis, data_analysis, video_analysis
- If the query is vague (e.g., "Help me work faster"), set confidence.ambiguous = true and return empty arrays/nulls.`,
        prompt: prompt,
      });

      return object;
    } catch (error) {
      console.error("Gemini Intent Extraction Error:", error);
      throw new Error("Failed to extract intent from query");
    }
  },
};
