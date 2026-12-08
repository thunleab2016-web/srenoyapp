// Client-side Google Drive & Google Slides API v1 helpers
import { GoogleApiAuthError } from './googleSheetsApi.ts';

export { GoogleApiAuthError };

export interface DrivePresentationFile {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
  thumbnailLink?: string;
}

export interface SlideTextElement {
  objectId: string;
  label: string;
  placeholderType?: string;
  text: string;
}

export interface SlidePageInfo {
  objectId: string;
  index: number;
  title: string;
  textElements: SlideTextElement[];
  speakerNotes: string;
}

export interface PresentationDetail {
  presentationId: string;
  title: string;
  presentationUrl: string;
  slides: SlidePageInfo[];
}

export interface SlideDraftInput {
  title: string;
  body: string;
}

export function extractPresentationId(input: string): string {
  const trimmed = String(input || '').trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/\/presentation\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  return trimmed;
}

async function googleFetchJson<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401) {
    throw new GoogleApiAuthError();
  }

  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }

  if (!res.ok) {
    const apiMsg = data?.error?.message || `Google Slides API error (${res.status})`;
    if (res.status === 403 && /insufficient|scope|permission/i.test(apiMsg)) {
      throw new GoogleApiAuthError(
        'គណនី Google មិនទាន់បានផ្ដល់សិទ្ធិ Google Slides ទេ — សូមផ្តាច់ ហើយចុច Sign in with Google ម្ដងទៀត។'
      );
    }
    throw new Error(apiMsg);
  }
  return data as T;
}

function readTextElementsText(textElements?: any[]): string {
  if (!Array.isArray(textElements)) return '';
  return textElements
    .map((te) => te?.textRun?.content || '')
    .join('')
    .replace(/\r/g, '');
}

function placeholderLabel(type?: string, idx = 1): string {
  switch (type) {
    case 'TITLE':
    case 'CENTERED_TITLE':
      return 'ចំណងជើង (Title)';
    case 'SUBTITLE':
      return 'ចំណងជើងរង (Subtitle)';
    case 'BODY':
      return 'ខ្លឹមសារ (Body)';
    case 'FOOTER':
      return 'បាតទំព័រ (Footer)';
    default:
      return `ប្រអប់អក្សរ #${idx}`;
  }
}

function parsePresentation(data: any): PresentationDetail {
  const presentationId = String(data?.presentationId || '');
  const title = String(data?.title || 'Untitled Presentation');
  const rawSlides = Array.isArray(data?.slides) ? data.slides : [];

  const slides: SlidePageInfo[] = rawSlides.map((slide: any, idx: number) => {
    const elements: SlideTextElement[] = [];
    const pageElements = Array.isArray(slide?.pageElements) ? slide.pageElements : [];

    pageElements.forEach((pe: any) => {
      if (!pe?.objectId || !pe?.shape) return;
      const shapeType = pe.shape?.shapeType;
      const placeholderType = pe.shape?.placeholder?.type;
      const hasText = Boolean(pe.shape?.text?.textElements);
      if (!hasText && shapeType !== 'TEXT_BOX' && !placeholderType) return;

      const rawText = readTextElementsText(pe.shape?.text?.textElements);
      // Google Slides trailing newline is automatically maintained by the API
      const cleanText = rawText.replace(/\n$/, '');
      elements.push({
        objectId: String(pe.objectId),
        label: placeholderLabel(placeholderType, elements.length + 1),
        placeholderType,
        text: cleanText,
      });
    });

    // Speaker notes
    let speakerNotes = '';
    const notesElements = slide?.slideProperties?.notesPage?.pageElements;
    if (Array.isArray(notesElements)) {
      const notesShape = notesElements.find(
        (ne: any) => ne?.shape?.placeholder?.type === 'BODY'
      );
      if (notesShape?.shape?.text?.textElements) {
        speakerNotes = readTextElementsText(notesShape.shape.text.textElements).trim();
      }
    }

    const titleEl =
      elements.find(
        (e) =>
          e.placeholderType === 'TITLE' ||
          e.placeholderType === 'CENTERED_TITLE'
      ) || elements.find((e) => e.text.trim().length > 0);

    const firstLine = (titleEl?.text || '').split('\n')[0]?.trim() || '';

    return {
      objectId: String(slide?.objectId || `slide_${idx}`),
      index: idx,
      title: firstLine || `ស្លាយទី ${idx + 1}`,
      textElements: elements,
      speakerNotes,
    };
  });

  return {
    presentationId,
    title,
    presentationUrl: `https://docs.google.com/presentation/d/${encodeURIComponent(presentationId)}/edit`,
    slides,
  };
}

export async function listGooglePresentations(
  accessToken: string,
  searchQuery = ''
): Promise<DrivePresentationFile[]> {
  const escaped = searchQuery.trim().replace(/'/g, "\\'");
  const qParts = [
    "mimeType='application/vnd.google-apps.presentation'",
    'trashed=false',
  ];
  if (escaped) {
    qParts.push(`name contains '${escaped}'`);
  }
  const params = new URLSearchParams({
    q: qParts.join(' and '),
    fields: 'files(id,name,modifiedTime,webViewLink,thumbnailLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '30',
  });
  const data = await googleFetchJson<{ files?: DrivePresentationFile[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  return data.files || [];
}

export async function getPresentation(
  accessToken: string,
  presentationId: string
): Promise<PresentationDetail> {
  const data = await googleFetchJson<any>(
    `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(presentationId)}`,
    accessToken
  );
  return parsePresentation(data);
}

export async function getSlideThumbnailUrl(
  accessToken: string,
  presentationId: string,
  pageObjectId: string
): Promise<string | null> {
  try {
    const data = await googleFetchJson<{ contentUrl?: string }>(
      `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(
        presentationId
      )}/pages/${encodeURIComponent(
        pageObjectId
      )}/thumbnail?thumbnailProperties.thumbnailSize=MEDIUM`,
      accessToken
    );
    return data?.contentUrl || null;
  } catch (err) {
    if (err instanceof GoogleApiAuthError) throw err;
    return null;
  }
}

export async function createBlankPresentation(
  accessToken: string,
  title: string
): Promise<PresentationDetail> {
  const data = await googleFetchJson<any>(
    'https://slides.googleapis.com/v1/presentations',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        title: title.trim() || 'បទបង្ហាញសាលា',
      }),
    }
  );
  return parsePresentation(data);
}

function makeUniqueId(prefix: string, idx: number): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${idx}_${rand}`;
}

export async function createPresentationWithSlides(
  accessToken: string,
  title: string,
  coverSubtitle: string,
  slidesData: SlideDraftInput[]
): Promise<PresentationDetail> {
  const created = await createBlankPresentation(accessToken, title);
  const requests: any[] = [];

  // Populate initial cover slide placeholders if present
  const firstSlide = created.slides[0];
  if (firstSlide) {
    const titleEl = firstSlide.textElements.find(
      (el) => el.placeholderType === 'TITLE' || el.placeholderType === 'CENTERED_TITLE'
    );
    const subEl = firstSlide.textElements.find(
      (el) => el.placeholderType === 'SUBTITLE'
    );
    if (titleEl) {
      requests.push({
        insertText: {
          objectId: titleEl.objectId,
          insertionIndex: 0,
          text: title.trim() || 'បទបង្ហាញសាលា',
        },
      });
    }
    if (subEl && coverSubtitle.trim()) {
      requests.push({
        insertText: {
          objectId: subEl.objectId,
          insertionIndex: 0,
          text: coverSubtitle.trim(),
        },
      });
    }
  }

  // Create additional TITLE_AND_BODY slides with mapped placeholder IDs
  slidesData.forEach((slide, idx) => {
    const slideId = makeUniqueId('slide', idx);
    const titleId = makeUniqueId('title', idx);
    const bodyId = makeUniqueId('body', idx);

    requests.push({
      createSlide: {
        objectId: slideId,
        slideLayoutReference: {
          predefinedLayout: 'TITLE_AND_BODY',
        },
        placeholderIdMappings: [
          {
            layoutPlaceholder: { type: 'TITLE', index: 0 },
            objectId: titleId,
          },
          {
            layoutPlaceholder: { type: 'BODY', index: 0 },
            objectId: bodyId,
          },
        ],
      },
    });

    if (slide.title.trim()) {
      requests.push({
        insertText: {
          objectId: titleId,
          insertionIndex: 0,
          text: slide.title.trim(),
        },
      });
    }

    if (slide.body.trim()) {
      requests.push({
        insertText: {
          objectId: bodyId,
          insertionIndex: 0,
          text: slide.body.trim(),
        },
      });
    }
  });

  if (requests.length > 0) {
    await googleFetchJson(
      `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(
        created.presentationId
      )}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ requests }),
      }
    );
  }

  return getPresentation(accessToken, created.presentationId);
}

export async function addTextSlide(
  accessToken: string,
  presentationId: string,
  slideTitle: string,
  slideBody: string
): Promise<PresentationDetail> {
  const slideId = makeUniqueId('slide', 0);
  const titleId = makeUniqueId('title', 0);
  const bodyId = makeUniqueId('body', 0);

  const requests: any[] = [
    {
      createSlide: {
        objectId: slideId,
        slideLayoutReference: {
          predefinedLayout: 'TITLE_AND_BODY',
        },
        placeholderIdMappings: [
          {
            layoutPlaceholder: { type: 'TITLE', index: 0 },
            objectId: titleId,
          },
          {
            layoutPlaceholder: { type: 'BODY', index: 0 },
            objectId: bodyId,
          },
        ],
      },
    },
  ];

  if (slideTitle.trim()) {
    requests.push({
      insertText: {
        objectId: titleId,
        insertionIndex: 0,
        text: slideTitle.trim(),
      },
    });
  }

  if (slideBody.trim()) {
    requests.push({
      insertText: {
        objectId: bodyId,
        insertionIndex: 0,
        text: slideBody.trim(),
      },
    });
  }

  await googleFetchJson(
    `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(
      presentationId
    )}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ requests }),
    }
  );

  return getPresentation(accessToken, presentationId);
}

export async function updateSlideTexts(
  accessToken: string,
  presentationId: string,
  updates: Array<{ objectId: string; previousText: string; nextText: string }>
): Promise<PresentationDetail> {
  const requests: any[] = [];

  for (const item of updates) {
    if (item.previousText === item.nextText) continue;
    if (item.previousText.length > 0) {
      requests.push({
        deleteText: {
          objectId: item.objectId,
          textRange: { type: 'ALL' },
        },
      });
    }
    if (item.nextText.length > 0) {
      requests.push({
        insertText: {
          objectId: item.objectId,
          insertionIndex: 0,
          text: item.nextText,
        },
      });
    }
  }

  if (requests.length > 0) {
    await googleFetchJson(
      `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(
        presentationId
      )}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ requests }),
      }
    );
  }

  return getPresentation(accessToken, presentationId);
}

export async function duplicateSlide(
  accessToken: string,
  presentationId: string,
  slideObjectId: string
): Promise<PresentationDetail> {
  await googleFetchJson(
    `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(
      presentationId
    )}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            duplicateObject: {
              objectId: slideObjectId,
            },
          },
        ],
      }),
    }
  );
  return getPresentation(accessToken, presentationId);
}

export async function deleteSlide(
  accessToken: string,
  presentationId: string,
  slideObjectId: string
): Promise<PresentationDetail> {
  await googleFetchJson(
    `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(
      presentationId
    )}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            deleteObject: {
              objectId: slideObjectId,
            },
          },
        ],
      }),
    }
  );
  return getPresentation(accessToken, presentationId);
}
