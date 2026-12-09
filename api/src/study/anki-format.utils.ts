export interface ParsedImportCard {
  front: string;
  back: string;
  tags: string[];
}

const ANKI_DIRECTIVE_RE =
  /^#(separator|html|tags(?:\s+column)?|columns|notetype(?:\s+column)?|deck(?:\s+column)?|guid(?:\s+column)?)\s*:\s*(.*)$/i;

function resolveSeparatorDirective(raw: string): string | null {
  const val = raw.trim().toLowerCase();
  if (val === 'tab' || val === '\\t') return '\t';
  if (val === 'comma' || val === ',') return ',';
  if (val === 'semicolon' || val === ';') return ';';
  if (val === 'pipe' || val === '|') return '|';
  if (val === 'space') return ' ';
  return null;
}

function parseDelimitedRecords(input: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStartedQuoted = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field.length === 0 && !fieldStartedQuoted) {
      inQuotes = true;
      fieldStartedQuoted = true;
      continue;
    }

    if (ch === delimiter) {
      currentRow.push(field);
      field = '';
      fieldStartedQuoted = false;
      continue;
    }

    if (ch === '\n') {
      currentRow.push(field);
      rows.push(currentRow);
      currentRow = [];
      field = '';
      fieldStartedQuoted = false;
      continue;
    }

    field += ch;
  }

  if (field.length > 0 || currentRow.length > 0) {
    currentRow.push(field);
    rows.push(currentRow);
  }

  return rows;
}

export function parseTagList(raw?: string | null): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const token of raw.split(/[\s,]+/)) {
    const cleaned = token.trim();
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      tags.push(cleaned);
    }
  }
  return tags;
}

export function parseCardsImport(
  rawContent: string,
  format?: 'txt' | 'csv',
): ParsedImportCard[] {
  const normalized = rawContent
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const lines = normalized.split('\n');
  let directiveSeparator: string | null = null;
  let tagsColumnIndex = 2;
  let bodyStartLine = 0;

  while (bodyStartLine < lines.length) {
    const line = lines[bodyStartLine].trim();
    if (line === '') {
      bodyStartLine += 1;
      continue;
    }
    const match = ANKI_DIRECTIVE_RE.exec(line);
    if (!match) {
      break;
    }

    const key = match[1].toLowerCase().replace(/\s+/g, ' ');
    const value = match[2].trim();
    if (key === 'separator') {
      directiveSeparator = resolveSeparatorDirective(value);
    } else if (key === 'tags' || key === 'tags column') {
      const colNum = Number(value);
      if (Number.isInteger(colNum) && colNum >= 1) {
        tagsColumnIndex = colNum - 1;
      }
    }
    bodyStartLine += 1;
  }

  const body = lines.slice(bodyStartLine).join('\n');
  if (!body.trim()) {
    return [];
  }

  const firstLine = lines[bodyStartLine] ?? '';
  const delimiter =
    directiveSeparator ??
    (format === 'csv'
      ? ','
      : format === 'txt'
        ? '\t'
        : firstLine.includes('\t')
          ? '\t'
          : ',');

  const records = parseDelimitedRecords(body, delimiter);
  const cards: ParsedImportCard[] = [];

  for (let idx = 0; idx < records.length; idx++) {
    const row = records[idx];
    if (row.every((cell) => cell.trim() === '')) {
      continue;
    }

    const rawFront = (row[0] ?? '').trim();
    const rawBack = (row[1] ?? '').trim();

    if (
      idx === 0 &&
      rawFront.toLowerCase() === 'front' &&
      rawBack.toLowerCase() === 'back' &&
      (row.length <= 2 || (row[2] ?? '').trim().toLowerCase() === 'tags')
    ) {
      continue;
    }

    if (!rawFront || !rawBack) {
      continue;
    }

    const rawTags = tagsColumnIndex < row.length ? row[tagsColumnIndex] : '';
    cards.push({
      front: rawFront,
      back: rawBack,
      tags: parseTagList(rawTags),
    });
  }

  return cards;
}

function escapeDelimitedField(value: string, delimiter: string): string {
  if (
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r') ||
    value.includes(delimiter)
  ) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function exportCardsText(
  cards: ReadonlyArray<{ front: string; back: string; tags: string[] }>,
  format: 'txt' | 'csv' = 'txt',
): string {
  const delimiter = format === 'csv' ? ',' : '\t';
  const header =
    format === 'csv'
      ? 'front,back,tags\n'
      : '#separator:tab\n#html:false\n#tags column:3\n';

  const body = cards
    .map((card) => {
      const tagsStr = card.tags.join(' ');
      return [
        escapeDelimitedField(card.front, delimiter),
        escapeDelimitedField(card.back, delimiter),
        escapeDelimitedField(tagsStr, delimiter),
      ].join(delimiter);
    })
    .join('\n');

  return body ? `${header}${body}\n` : header;
}
