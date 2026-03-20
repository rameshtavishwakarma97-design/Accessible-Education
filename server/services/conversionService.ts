import { PDFParse } from 'pdf-parse';
import mammoth from 'mammoth';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { GoogleGenerativeAI } from '@google/generative-ai';

// ─── TYPES ────────────────────────────────────────────────────────────────────

export interface ExtractedPageText {
  pageNumber: number;
  text: string;
}

export interface DocumentExtractionResult {
  rawText: string;
  pages: ExtractedPageText[];
  extractionMethod: 'pdf_text' | 'docx_text' | 'plain_text';
  error?: string;
}

export interface BrailleExportResult {
  asciiBrf: string;
  unicodePreview: string;
  grade: 'grade_1_ascii_brf';
  lineCount: number;
  pageCount: number;
}

// ─── PAGE-LINKED TEXT EXTRACTION ──────────────────────────────────────────────

export async function extractDocumentPages(
  fileBuffer: Buffer,
  mimeType: string,
  filename: string
): Promise<DocumentExtractionResult> {
  const lowerName = filename.toLowerCase();

  if (mimeType === 'application/pdf' || lowerName.endsWith('.pdf')) {
    const parser = new PDFParse({ data: fileBuffer });
    try {
      const result = await parser.getText();
      const pages: ExtractedPageText[] = Array.isArray(result.pages) && result.pages.length > 0
        ? result.pages.map((p: any, idx: number) => ({
            pageNumber: typeof p.num === 'number' ? p.num : idx + 1,
            text: String(p.text || '').trim(),
          }))
        : [{ pageNumber: 1, text: String(result.text || '').trim() }];

      const rawText = (result.text || pages.map((p) => p.text).join('\n\f\n')).trim();
      return {
        rawText,
        pages: pages.filter((p) => p.text.length > 0),
        extractionMethod: 'pdf_text',
      };
    } catch (err: any) {
      console.error('[ConversionService] PDF extraction failed:', err);
      return {
        rawText: '',
        pages: [],
        extractionMethod: 'pdf_text',
        error: err?.message || 'PDF parsing failed',
      };
    } finally {
      await parser.destroy().catch(() => {});
    }
  }

  if (
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    lowerName.endsWith('.docx')
  ) {
    try {
      const result = await mammoth.extractRawText({ buffer: fileBuffer });
      const rawText = (result.value || '').trim();
      const chunks = splitIntoLogicalPages(rawText, 2400);
      return {
        rawText,
        pages: chunks.map((text, idx) => ({ pageNumber: idx + 1, text })),
        extractionMethod: 'docx_text',
      };
    } catch (err: any) {
      console.error('[ConversionService] DOCX extraction failed:', err);
      return {
        rawText: '',
        pages: [],
        extractionMethod: 'docx_text',
        error: err?.message || 'DOCX parsing failed',
      };
    }
  }

  if (mimeType === 'text/plain' || lowerName.endsWith('.txt') || lowerName.endsWith('.md')) {
    const rawText = fileBuffer.toString('utf-8').trim();
    const chunks = splitIntoLogicalPages(rawText, 2400);
    return {
      rawText,
      pages: chunks.map((text, idx) => ({ pageNumber: idx + 1, text })),
      extractionMethod: 'plain_text',
    };
  }

  return {
    rawText: '',
    pages: [],
    extractionMethod: 'plain_text',
    error: `Unsupported document mime type: ${mimeType}`,
  };
}

function splitIntoLogicalPages(text: string, charsPerPage: number): string[] {
  if (!text) return [];
  if (text.includes('\f')) {
    return text.split('\f').map((p) => p.trim()).filter(Boolean);
  }
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const pages: string[] = [];
  let current = '';
  for (const para of paragraphs) {
    if (current.length + para.length > charsPerPage && current.length > 0) {
      pages.push(current.trim());
      current = para;
    } else {
      current = current ? `${current}\n\n${para}` : para;
    }
  }
  if (current.trim()) pages.push(current.trim());
  return pages.length > 0 ? pages : [text];
}

// ─── SIMPLIFIED TEXT (FULL-DOCUMENT CHUNKED, NO SILENT FALLBACK) ─────────────

function chunkTextForModel(rawText: string, maxChars = 6000): string[] {
  const paragraphs = rawText.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = '';
  for (const p of paragraphs) {
    if ((current + '\n\n' + p).length > maxChars && current.length > 0) {
      chunks.push(current.trim());
      current = p;
    } else {
      current = current ? `${current}\n\n${p}` : p;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

export async function generateSimplifiedText(rawText: string): Promise<string> {
  if (!rawText || rawText.trim().length === 0) {
    throw new Error('Cannot simplify empty extracted text.');
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured; simplified generation cannot run.');
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const modelName = process.env.GEMINI_MODEL || 'gemini-flash-lite-latest';
  const model = genAI.getGenerativeModel({ model: modelName });
  const chunks = chunkTextForModel(rawText.trim(), 6000);
  const simplifiedChunks: string[] = [];

  for (let i = 0; i < chunks.length; i++) {
    const prompt = [
      'You are an academic accessibility editor.',
      'Rewrite the passage below into clear, short sentences (max 2 sentences per paragraph) suitable for learners with dyslexia or ADHD.',
      'Keep every technical term intact and explain it briefly in parentheses on first mention.',
      'Do NOT invent analogies, examples, or numbers that are not present in the source.',
      `Preserve section boundaries. Chunk ${i + 1} of ${chunks.length}.`,
      '',
      'SOURCE PASSAGE:',
      chunks[i],
    ].join('\n');

    const result = await model.generateContent(prompt);
    const text = result.response.text()?.trim();
    if (!text) {
      throw new Error(`Model returned empty output for chunk ${i + 1}/${chunks.length}.`);
    }
    simplifiedChunks.push(text);
  }

  return simplifiedChunks.join('\n\n');
}

// ─── TRANSCRIPT ───────────────────────────────────────────────────────────────

export function generateTranscript(rawText: string, filename: string): string {
  if (!rawText || rawText.trim().length === 0) {
    throw new Error(`No text content could be extracted from ${filename}.`);
  }

  const cleaned = rawText
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\f/g, '\n\n--- Page Break ---\n\n')
    .trim();

  return `TRANSCRIPT\nSource: ${filename}\nGenerated: ${new Date().toISOString()}\n\n${'─'.repeat(50)}\n\n${cleaned}`;
}

// ─── GRADE 1 NORTH AMERICAN ASCII BRAILLE (.BRF) + UNICODE PREVIEW ────────────

// Standard NABCC (North American Braille Computer Code) Grade 1 mapping for refreshable displays/embossers
const ASCII_BRAILLE_NUMBERS: Record<string, string> = {
  '1': 'A', '2': 'B', '3': 'C', '4': 'D', '5': 'E',
  '6': 'F', '7': 'G', '8': 'H', '9': 'I', '0': 'J',
};

const ASCII_BRAILLE_PUNCT: Record<string, string> = {
  '.': '4', ',': '1', ';': '2', ':': '3', '?': '8',
  '!': '6', '-': '-', '(': '7', ')': '7', '"': '8',
  "'": "'", '/': '/', '%': '.0', '+': '"6', '=': '"7',
};

const ASCII_TO_UNICODE_CELL: Record<string, string> = {
  ' ': '⠀', 'A': '⠁', 'B': '⠃', 'C': '⠉', 'D': '⠙', 'E': '⠑',
  'F': '⠋', 'G': '⠛', 'H': '⠓', 'I': '⠊', 'J': '⠚', 'K': '⠅',
  'L': '⠇', 'M': '⠍', 'N': '⠝', 'O': '⠕', 'P': '⠏', 'Q': '⠟',
  'R': '⠗', 'S': '⠎', 'T': '⠞', 'U': '⠥', 'V': '⠧', 'W': '⠺',
  'X': '⠭', 'Y': '⠽', 'Z': '⠵', '#': '⠼', ',': '⠠', '.': '⠨',
  '1': '⠂', '2': '⠆', '3': '⠒', '4': '⠲', '5': '⠢', '6': '⠖',
  '7': '⠶', '8': '⠦', '9': '⠔', '0': '⠴', '-': '⠤', "'": '⠄',
  '/': '⠌', '"': '⠐',
};

function encodeWordToAsciiBraille(word: string): string {
  // Check if entire alphabetic word is uppercase (length >= 2) -> double capital indicator ',,'
  const lettersOnly = word.replace(/[^A-Za-z]/g, '');
  const isAllCapsWord = lettersOnly.length >= 2 && lettersOnly === lettersOnly.toUpperCase();

  let out = isAllCapsWord ? ',,' : '';
  let inNumberMode = false;

  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    if (ch >= '0' && ch <= '9') {
      if (!inNumberMode) {
        out += '#';
        inNumberMode = true;
      }
      out += ASCII_BRAILLE_NUMBERS[ch];
      continue;
    }

    if (inNumberMode && (ch === '.' || ch === ',')) {
      out += ch === '.' ? '4' : '1';
      continue;
    }
    inNumberMode = false;

    if (ch >= 'A' && ch <= 'Z') {
      if (!isAllCapsWord) out += ',';
      out += ch;
    } else if (ch >= 'a' && ch <= 'z') {
      out += ch.toUpperCase();
    } else if (ASCII_BRAILLE_PUNCT[ch]) {
      out += ASCII_BRAILLE_PUNCT[ch];
    }
  }
  return out;
}

function wrapBrailleLines(asciiText: string, maxCells = 40, linesPerPage = 25): {
  formatted: string;
  lineCount: number;
  pageCount: number;
} {
  const rawParagraphs = asciiText.split(/\n+/);
  const allLines: string[] = [];

  for (const para of rawParagraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      allLines.push('');
      continue;
    }
    let currentLine = '';
    for (const rawWord of words) {
      const encoded = encodeWordToAsciiBraille(rawWord);
      if (!encoded) continue;

      if (encoded.length > maxCells) {
        if (currentLine) {
          allLines.push(currentLine);
          currentLine = '';
        }
        for (let idx = 0; idx < encoded.length; idx += maxCells) {
          allLines.push(encoded.slice(idx, idx + maxCells));
        }
        continue;
      }

      if (!currentLine) {
        currentLine = encoded;
      } else if (currentLine.length + 1 + encoded.length <= maxCells) {
        currentLine += ' ' + encoded;
      } else {
        allLines.push(currentLine);
        currentLine = encoded;
      }
    }
    if (currentLine) allLines.push(currentLine);
  }

  const pages: string[] = [];
  for (let i = 0; i < allLines.length; i += linesPerPage) {
    pages.push(allLines.slice(i, i + linesPerPage).join('\r\n'));
  }

  return {
    formatted: pages.join('\r\n\f'),
    lineCount: allLines.length,
    pageCount: Math.max(1, pages.length),
  };
}

export function generateBrailleExport(text: string): BrailleExportResult {
  const sanitized = text
    .normalize('NFKD')
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, ' ')
    .trim();

  const headerText = 'ACCESSED GRADE 1 BRF EXPORT\n\n';
  const { formatted, lineCount, pageCount } = wrapBrailleLines(headerText + sanitized, 40, 25);

  const unicodePreview = formatted
    .split('')
    .map((ch) => {
      if (ch === '\r' || ch === '\n' || ch === '\f') return ch;
      return ASCII_TO_UNICODE_CELL[ch] ?? '⠀';
    })
    .join('');

  return {
    asciiBrf: formatted,
    unicodePreview,
    grade: 'grade_1_ascii_brf',
    lineCount,
    pageCount,
  };
}

export function generateBraille(text: string): string {
  return generateBrailleExport(text).asciiBrf;
}

// ─── HIGH CONTRAST PDF (LEGACY COMPATIBILITY, WEB WCAG AAA IS PRIMARY) ──────

export async function generateHighContrastPdf(
  originalBuffer: Buffer
): Promise<Buffer | null> {
  try {
    const pdfDoc = await PDFDocument.load(originalBuffer);
    const pages = pdfDoc.getPages();
    const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    for (const page of pages) {
      const { width, height } = page.getSize();
      page.drawRectangle({
        x: 4,
        y: 4,
        width: width - 8,
        height: height - 8,
        borderColor: rgb(1, 0.84, 0),
        borderWidth: 3,
        opacity: 0,
      });
      page.drawText('ACCESSED ACCESSIBLE COPY — USE WEB READER FOR WCAG AAA CONTRAST', {
        x: 12,
        y: height - 18,
        size: 8,
        font,
        color: rgb(0.05, 0.45, 0.5),
        opacity: 0.9,
      });
    }

    pdfDoc.setTitle(`[ACCESSIBLE] ${pdfDoc.getTitle() ?? 'Document'}`);
    pdfDoc.setSubject('Accessible Course Document');
    pdfDoc.setKeywords(['accessible', 'WCAG', 'AccessEd']);

    const pdfBytes = await pdfDoc.save();
    return Buffer.from(pdfBytes);
  } catch (err) {
    console.error('[ConversionService] Accessible PDF copy failed:', err);
    return null;
  }
}

// ─── AUDIO SCRIPT GENERATION ──────────────────────────────────────────────────

export async function generateAudioFile(
  rawText: string,
  filename: string
): Promise<{ buffer: Buffer; mimeType: string; extension: string }> {
  const script = rawText
    .replace(/\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\*\*/g, '')
    .trim();

  const audioScript = `AUDIO_SCRIPT\nSource: ${filename}\nDuration: ~${Math.max(
    1,
    Math.ceil(script.split(' ').length / 130)
  )} minutes at average reading speed\n\n${'─'.repeat(50)}\n\n${script}`;

  return {
    buffer: Buffer.from(audioScript, 'utf-8'),
    mimeType: 'text/plain',
    extension: 'txt',
  };
}
