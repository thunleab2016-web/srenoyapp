import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export interface IdPhotoFaceBox {
  x: number; // 0..1000 left edge of head/hair
  y: number; // 0..1000 top edge of head/hair
  width: number; // 0..1000 width of head
  height: number; // 0..1000 height from top of hair to chin
}

export interface IdPhotoInspectionResult {
  hasFullFace: boolean;
  faceCount: number;
  hasWhiteShirt: boolean;
  hasBlueBackground: boolean;
  compliant: boolean;
  faceBox: IdPhotoFaceBox;
  chinY: number; // 0..1000
  neckCenterX: number; // 0..1000
  shoulderY: number; // 0..1000
  shoulderSpan: number; // 0..1000
  detectedGender: 'male' | 'female' | 'unknown';
  reasonKh: string;
}

let cachedAi: GoogleGenAI | null = null;
let cachedApiKey = '';

function getGeminiClient(): GoogleGenAI {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('MISSING_GEMINI_API_KEY');
  }
  if (!cachedAi || cachedApiKey !== apiKey) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKey = apiKey;
  }
  return cachedAi;
}

function clampNorm(val: unknown, fallback: number, min = 0, max = 1000): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export async function inspectIdPhotoWithGemini(
  imageDataUrl: string,
  subjectType: 'student' | 'staff'
): Promise<IdPhotoInspectionResult> {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(
    String(imageDataUrl || '').trim()
  );
  if (!match) {
    throw new Error('INVALID_IMAGE_FORMAT');
  }

  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const base64Data = match[2];

  const ai = getGeminiClient();

  const roleContext =
    subjectType === 'student'
      ? 'Cambodian high school student ID card photo'
      : 'Cambodian school staff/teacher official ID profile photo';

  const prompt = [
    `Inspect this portrait photograph for a ${roleContext}.`,
    `Official ID card photo requirements:`,
    `1. hasFullFace: TRUE only if there is a clear, front-facing human face with forehead, both eyes, nose, mouth, and chin completely visible (not covered by mask/hand/sunglasses, not side profile, not cut off, not too blurry, and not an object/cartoon/blank photo).`,
    `2. faceCount: exact number of human faces visible in the photo (must be 1 for compliance).`,
    `3. hasWhiteShirt: TRUE only if the person is wearing a clean white collared shirt/blouse/uniform top (not colored, patterned, dark, sleeveless, or t-shirt with loud graphics).`,
    `4. hasBlueBackground: TRUE only if the background behind the person is a clean, plain solid blue ID card backdrop (not white wall, room interior, outdoor scenery, curtain, or other color).`,
    `5. compliant: TRUE only if hasFullFace is true, faceCount is 1, hasWhiteShirt is true, AND hasBlueBackground is true.`,
    `6. Provide accurate normalized 0-1000 coordinates (0=left/top, 1000=right/bottom) for the person's full head (including hair) in faceBox {x, y, width, height}, plus chinY (bottom of chin), neckCenterX (horizontal center of neck), shoulderY (where the top of the collar/shoulders starts below the neck), and shoulderSpan (width across shoulders).`,
    `7. detectedGender: "male", "female", or "unknown".`,
    `8. reasonKh: Write a short, polite, clear Khmer sentence summarizing the check result (for example, explaining clearly if the face is incomplete/not visible, or if the shirt is not white, or if the background is not blue, or confirming all requirements are met).`,
  ].join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: base64Data,
          },
        },
        { text: prompt },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          hasFullFace: { type: Type.BOOLEAN },
          faceCount: { type: Type.INTEGER },
          hasWhiteShirt: { type: Type.BOOLEAN },
          hasBlueBackground: { type: Type.BOOLEAN },
          compliant: { type: Type.BOOLEAN },
          faceBox: {
            type: Type.OBJECT,
            properties: {
              x: { type: Type.NUMBER },
              y: { type: Type.NUMBER },
              width: { type: Type.NUMBER },
              height: { type: Type.NUMBER },
            },
          },
          chinY: { type: Type.NUMBER },
          neckCenterX: { type: Type.NUMBER },
          shoulderY: { type: Type.NUMBER },
          shoulderSpan: { type: Type.NUMBER },
          detectedGender: { type: Type.STRING },
          reasonKh: { type: Type.STRING },
        },
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('EMPTY_AI_RESPONSE');
  }

  let parsed: Record<string, any>;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('INVALID_AI_JSON');
  }

  const faceCount = Math.max(0, Math.round(Number(parsed.faceCount ?? (parsed.hasFullFace ? 1 : 0)) || 0));
  const hasFullFace = Boolean(parsed.hasFullFace) && faceCount === 1;
  const hasWhiteShirt = Boolean(parsed.hasWhiteShirt);
  const hasBlueBackground = Boolean(parsed.hasBlueBackground);
  const compliant = hasFullFace && hasWhiteShirt && hasBlueBackground;

  const rawBox = parsed.faceBox || {};
  const fbX = clampNorm(rawBox.x, 260, 0, 900);
  const fbY = clampNorm(rawBox.y, 120, 0, 850);
  const fbW = clampNorm(rawBox.width, 480, 120, 1000 - fbX);
  const fbH = clampNorm(rawBox.height, 460, 140, 1000 - fbY);

  const chinY = clampNorm(parsed.chinY, Math.min(950, fbY + fbH), 150, 980);
  const neckCenterX = clampNorm(parsed.neckCenterX, fbX + Math.round(fbW / 2), 100, 900);
  const shoulderY = clampNorm(parsed.shoulderY, Math.min(960, chinY + Math.round(fbH * 0.22)), chinY + 10, 990);
  const shoulderSpan = clampNorm(parsed.shoulderSpan, Math.min(960, Math.round(fbW * 1.95)), 240, 1000);

  const rawGender = String(parsed.detectedGender || '').toLowerCase();
  const detectedGender: 'male' | 'female' | 'unknown' =
    rawGender === 'male' ? 'male' : rawGender === 'female' ? 'female' : 'unknown';

  let reasonKh = String(parsed.reasonKh || '').trim();
  if (!reasonKh) {
    if (!hasFullFace) {
      reasonKh =
        faceCount > 1
          ? 'រូបភាពមានមនុស្សច្រើនជាង ១ នាក់! សូមប្រើរូបភាពដែលមានមុខបុគ្គលតែម្នាក់ពេញលេញ។'
          : 'រូបភាពមិនមានផ្ទៃមុខពេញលេញ និងច្បាស់លាស់ទេ! សូមថត ឬជ្រើសរូបដែលឃើញមុខពេញលេញ។';
    } else if (compliant) {
      reasonKh = 'រូបភាពត្រឹមត្រូវតាមស្តង់ដារកាតសម្គាល់ខ្លួន (មុខពេញលេញ · អាវពណ៌ស · ផ្ទៃខាងក្រោយពណ៌ខៀវ)។';
    } else {
      const missing: string[] = [];
      if (!hasWhiteShirt) missing.push('អាវមិនទាន់ពណ៌ស');
      if (!hasBlueBackground) missing.push('ផ្ទៃខាងក្រោយមិនទាន់ពណ៌ខៀវ');
      reasonKh = `រកឃើញផ្ទៃមុខពេញលេញ ប៉ុន្តែ${missing.join(' និង')} — អ្នកអាចចុចប្រើ AI ដើម្បីកែសម្រួលឱ្យត្រូវស្តង់ដារបាន!`;
    }
  }

  return {
    hasFullFace,
    faceCount,
    hasWhiteShirt,
    hasBlueBackground,
    compliant,
    faceBox: { x: fbX, y: fbY, width: fbW, height: fbH },
    chinY,
    neckCenterX,
    shoulderY,
    shoulderSpan,
    detectedGender,
    reasonKh,
  };
}
