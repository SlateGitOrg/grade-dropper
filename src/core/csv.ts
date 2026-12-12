export class CsvError extends Error {
  constructor(
    readonly line: number,
    message: string,
  ) {
    super(`line ${line}: ${message}`);
    this.name = 'CsvError';
  }
}

export interface CsvRecord {
  /** 1-based physical line on which the record starts. */
  line: number;
  fields: string[];
}

/**
 * RFC 4180 parser: comma separated, CRLF or LF records, double-quoted fields that may contain
 * commas, line breaks and doubled quotes. Lines with nothing on them are skipped; a line holding only `""` is a record with one empty field. Every record must have the same
 * number of fields as the first. Errors carry the line on which the offending record starts.
 */
export function parseCsv(text: string): CsvRecord[] {
  const input = text.startsWith('﻿') ? text.slice(1) : text;
  const records: CsvRecord[] = [];
  let fields: string[] = [];
  let field = '';
  let line = 1;
  let recordLine = 1;
  let inQuotes = false;
  let quoteLine = 1;
  let fieldStarted = false;
  let i = 0;

  const endField = (): void => {
    fields.push(field);
    field = '';
    fieldStarted = false;
  };
  const endRecord = (): void => {
    // A field that was opened (even as "") is data; only a line with nothing on it is blank.
    const blank = fields.length === 0 && !fieldStarted && field === '';
    endField();
    if (!blank) records.push({ line: recordLine, fields });
    fields = [];
  };

  while (i < input.length) {
    const ch = input[i] as string;
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        const next = input[i];
        if (next !== undefined && next !== ',' && next !== '\n' && next !== '\r') {
          throw new CsvError(line, 'unexpected character after closing quote');
        }
        continue;
      }
      if (ch === '\n') line++;
      field += ch;
      i++;
      continue;
    }
    if (ch === '"') {
      if (fieldStarted) throw new CsvError(line, 'quote inside an unquoted field');
      inQuotes = true;
      fieldStarted = true;
      quoteLine = line;
      i++;
    } else if (ch === ',') {
      endField();
      i++;
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      i++;
      endRecord();
      line++;
      recordLine = line;
    } else {
      field += ch;
      fieldStarted = true;
      i++;
    }
  }
  if (inQuotes) throw new CsvError(quoteLine, 'unterminated quoted field');
  if (fieldStarted || field !== '' || fields.length > 0) endRecord();

  const width = records[0]?.fields.length ?? 0;
  for (const r of records) {
    if (r.fields.length !== width) {
      throw new CsvError(r.line, `expected ${width} fields but found ${r.fields.length}`);
    }
  }
  return records;
}
