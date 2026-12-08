// Client-side Google Drive & Google Sheets API v4 helpers

export interface DriveSpreadsheetFile {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface SheetTabMeta {
  sheetId: number;
  title: string;
  rowCount?: number;
  columnCount?: number;
}

export interface SpreadsheetMeta {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl?: string;
  sheets: SheetTabMeta[];
}

export class GoogleApiAuthError extends Error {
  constructor(message = 'សម័យចូលប្រើប្រាស់ Google បានផុតកំណត់ សូមភ្ជាប់គណនី Google ម្ដងទៀត។') {
    super(message);
    this.name = 'GoogleApiAuthError';
  }
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = String(input || '').trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  return trimmed;
}

function escapeSheetName(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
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
    const apiMsg = data?.error?.message || `Google API error (${res.status})`;
    throw new Error(apiMsg);
  }
  return data as T;
}

export async function listGoogleSpreadsheets(
  accessToken: string,
  searchQuery = ''
): Promise<DriveSpreadsheetFile[]> {
  const escaped = searchQuery.trim().replace(/'/g, "\\'");
  const qParts = ["mimeType='application/vnd.google-apps.spreadsheet'", 'trashed=false'];
  if (escaped) {
    qParts.push(`name contains '${escaped}'`);
  }
  const params = new URLSearchParams({
    q: qParts.join(' and '),
    fields: 'files(id,name,modifiedTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '30',
  });
  const data = await googleFetchJson<{ files?: DriveSpreadsheetFile[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  return data.files || [];
}

export async function getSpreadsheetMeta(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMeta> {
  const params = new URLSearchParams({
    fields:
      'spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title,gridProperties)',
  });
  const data = await googleFetchJson<any>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?${params.toString()}`,
    accessToken
  );
  const sheets: SheetTabMeta[] = Array.isArray(data.sheets)
    ? data.sheets.map((s: any) => ({
        sheetId: Number(s?.properties?.sheetId ?? 0),
        title: String(s?.properties?.title || ''),
        rowCount: s?.properties?.gridProperties?.rowCount,
        columnCount: s?.properties?.gridProperties?.columnCount,
      }))
    : [];
  return {
    spreadsheetId: String(data.spreadsheetId || spreadsheetId),
    title: String(data?.properties?.title || 'Untitled Spreadsheet'),
    spreadsheetUrl: data.spreadsheetUrl,
    sheets,
  };
}

export async function readSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  cellRange = 'A1:AZ5000'
): Promise<string[][]> {
  const range = `${escapeSheetName(sheetTitle)}!${cellRange}`;
  const data = await googleFetchJson<{ values?: unknown[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
    accessToken
  );
  if (!Array.isArray(data.values)) return [];
  return data.values.map((row) =>
    Array.isArray(row) ? row.map((cell) => String(cell ?? '')) : []
  );
}

export async function writeSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  values: (string | number)[][]
): Promise<{ updatedCells: number; updatedRows: number }> {
  const range = `${escapeSheetName(sheetTitle)}!A1`;
  const data = await googleFetchJson<any>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        majorDimension: 'ROWS',
        values,
      }),
    }
  );
  return {
    updatedCells: Number(data?.updatedCells || 0),
    updatedRows: Number(data?.updatedRows || values.length),
  };
}

export async function clearSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string
): Promise<void> {
  const range = `${escapeSheetName(sheetTitle)}!A1:ZZ5000`;
  await googleFetchJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}:clear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
}

export async function appendSheetRow(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  rowValues: (string | number)[]
): Promise<void> {
  const range = `${escapeSheetName(sheetTitle)}!A1`;
  await googleFetchJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        majorDimension: 'ROWS',
        values: [rowValues],
      }),
    }
  );
}

export async function createSpreadsheet(
  accessToken: string,
  title: string,
  sheetTitles: string[] = ['ទិន្នន័យ']
): Promise<SpreadsheetMeta> {
  const data = await googleFetchJson<any>(
    'https://sheets.googleapis.com/v4/spreadsheets',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        properties: { title: title.trim() || 'ទិន្នន័យសាលា' },
        sheets: sheetTitles.map((t) => ({ properties: { title: t } })),
      }),
    }
  );
  const sheets: SheetTabMeta[] = Array.isArray(data.sheets)
    ? data.sheets.map((s: any) => ({
        sheetId: Number(s?.properties?.sheetId ?? 0),
        title: String(s?.properties?.title || ''),
      }))
    : [];
  return {
    spreadsheetId: String(data.spreadsheetId),
    title: String(data?.properties?.title || title),
    spreadsheetUrl: data.spreadsheetUrl,
    sheets,
  };
}

export async function addSheetTab(
  accessToken: string,
  spreadsheetId: string,
  tabTitle: string
): Promise<SheetTabMeta> {
  const data = await googleFetchJson<any>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: { title: tabTitle.trim() },
            },
          },
        ],
      }),
    }
  );
  const added = data?.replies?.[0]?.addSheet?.properties;
  return {
    sheetId: Number(added?.sheetId ?? 0),
    title: String(added?.title || tabTitle.trim()),
  };
}

export async function addSheetTabsBatch(
  accessToken: string,
  spreadsheetId: string,
  tabTitles: string[]
): Promise<SheetTabMeta[]> {
  const cleanTitles = tabTitles.map((t) => t.trim()).filter(Boolean);
  if (cleanTitles.length === 0) return [];
  const data = await googleFetchJson<any>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: cleanTitles.map((title) => ({
          addSheet: {
            properties: { title },
          },
        })),
      }),
    }
  );
  const replies = Array.isArray(data?.replies) ? data.replies : [];
  return replies.map((rep: any, idx: number) => ({
    sheetId: Number(rep?.addSheet?.properties?.sheetId ?? 0),
    title: String(rep?.addSheet?.properties?.title || cleanTitles[idx]),
  }));
}

export async function clearSheetRangesBatch(
  accessToken: string,
  spreadsheetId: string,
  sheetTitles: string[]
): Promise<void> {
  const ranges = sheetTitles.map((t) => `${escapeSheetName(t)}!A1:ZZ5000`);
  if (ranges.length === 0) return;
  await googleFetchJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ ranges }),
    }
  );
}

export async function writeSheetRangesBatch(
  accessToken: string,
  spreadsheetId: string,
  entries: Array<{ title: string; values: (string | number)[][] }>,
  onProgress?: (done: number, total: number) => void
): Promise<{ totalUpdatedCells: number; totalUpdatedRows: number }> {
  if (entries.length === 0) return { totalUpdatedCells: 0, totalUpdatedRows: 0 };

  // Split into safe chunks (~5 tabs per batch request) so large sheets never hit body size limits
  let totalUpdatedCells = 0;
  let totalUpdatedRows = 0;
  const CHUNK_SIZE = 5;

  for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
    const chunk = entries.slice(i, i + CHUNK_SIZE);
    const data = await googleFetchJson<any>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: chunk.map((entry) => ({
            range: `${escapeSheetName(entry.title)}!A1`,
            majorDimension: 'ROWS',
            values: entry.values,
          })),
        }),
      }
    );
    totalUpdatedCells += Number(data?.totalUpdatedCells || 0);
    totalUpdatedRows += Number(data?.totalUpdatedRows || 0);
    if (onProgress) {
      onProgress(Math.min(i + chunk.length, entries.length), entries.length);
    }
  }

  return { totalUpdatedCells, totalUpdatedRows };
}

