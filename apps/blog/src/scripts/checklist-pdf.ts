interface ChecklistPdfInput {
  title: string;
  description: string;
  items: string[];
  checked: boolean[];
}

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const INK = '0.09 0.10 0.094';
const MUTED = '0.36 0.39 0.37';
const SIGNAL = '0.929 0.302 0.043';

function pdfSafeText(value: string) {
  return value
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '?')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapePdfText(value: string) {
  return pdfSafeText(value)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapText(value: string, maxCharacters: number) {
  const words = pdfSafeText(value).split(' ').filter(Boolean);
  const lines: string[] = [];
  let line = '';

  for (const word of words) {
    if (word.length > maxCharacters) {
      if (line) {
        lines.push(line);
        line = '';
      }

      for (let index = 0; index < word.length; index += maxCharacters) {
        lines.push(word.slice(index, index + maxCharacters));
      }
      continue;
    }

    const next = line ? `${line} ${word}` : word;
    if (next.length > maxCharacters && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }

  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

function text(
  font: 'F1' | 'F2',
  size: number,
  x: number,
  y: number,
  value: string,
  color = INK,
) {
  return `BT /${font} ${size} Tf ${color} rg 1 0 0 1 ${x} ${y} Tm (${escapePdfText(value)}) Tj ET`;
}

function firstPageHeader(title: string, description: string, completed: number, total: number) {
  const commands = [
    `${SIGNAL} rg 48 792 64 5 re f`,
    text('F2', 8, 122, 792, 'FIELD CHECKLIST / GCLARK.US', MUTED),
  ];
  let cursorY = 750;

  for (const line of wrapText(title, 32)) {
    commands.push(text('F2', 24, 48, cursorY, line));
    cursorY -= 29;
  }

  cursorY -= 4;
  for (const line of wrapText(description, 76)) {
    commands.push(text('F1', 10, 48, cursorY, line, MUTED));
    cursorY -= 15;
  }

  cursorY -= 14;
  commands.push(
    text('F2', 8, 48, cursorY, `${completed} OF ${total} COMPLETE`, SIGNAL),
    `${SIGNAL} rg 48 ${cursorY - 12} ${Math.max(3, 499 * (total ? completed / total : 0))} 4 re f`,
    `0.82 G 48 ${cursorY - 12} 499 4 re S`,
  );

  return { commands, cursorY: cursorY - 38 };
}

function continuationHeader(title: string, completed: number, total: number) {
  const commands = [
    `${SIGNAL} rg 48 792 64 5 re f`,
    text('F2', 8, 122, 792, 'FIELD CHECKLIST / CONTINUED', MUTED),
    text('F2', 16, 48, 750, title),
    text('F1', 8, 48, 729, `${completed} OF ${total} COMPLETE`, SIGNAL),
  ];

  return { commands, cursorY: 700 };
}

function itemCommands(item: string, index: number, checked: boolean, cursorY: number) {
  const lines = wrapText(item, 70);
  const rowHeight = Math.max(42, lines.length * 14 + 20);
  const boxX = 51;
  const boxY = cursorY - 20;
  const commands = [
    `0.82 g 48 ${cursorY - rowHeight} 499 0.6 re f`,
    text('F2', 7, 518, cursorY - 10, String(index + 1).padStart(2, '0'), MUTED),
  ];

  if (checked) {
    commands.push(
      `${SIGNAL} rg ${boxX} ${boxY} 13 13 re f`,
      `1.7 w ${INK} RG ${boxX + 2.5} ${boxY + 6.5} m ${boxX + 5.3} ${boxY + 3.5} l ${boxX + 11} ${boxY + 10.5} l S`,
    );
  } else {
    commands.push(`0.35 G 0.9 w ${boxX} ${boxY} 13 13 re S`);
  }

  lines.forEach((line, lineIndex) => {
    commands.push(text(checked ? 'F1' : 'F2', 10, 78, cursorY - 12 - lineIndex * 14, line));
  });

  return { commands, rowHeight };
}

function footer(pageNumber: number, pageCount: number) {
  return [
    `${SIGNAL} rg 48 44 499 1 re f`,
    text('F2', 7, 48, 28, 'GRIFFIN CLARK / GCLARK.US', INK),
    text('F1', 7, 226, 28, 'THE SYSTEMS BEHIND THE AGENTS', MUTED),
    text('F2', 7, 510, 28, `${pageNumber}/${pageCount}`, MUTED),
  ];
}

export function buildChecklistPdf({ title, description, items, checked }: ChecklistPdfInput) {
  const completed = checked.filter(Boolean).length;
  const pages: string[][] = [];
  let page = firstPageHeader(title, description, completed, items.length);
  let commands = [...page.commands];
  let cursorY = page.cursorY;

  items.forEach((item, index) => {
    const rendered = itemCommands(item, index, Boolean(checked[index]), cursorY);

    if (cursorY - rendered.rowHeight < 78) {
      pages.push(commands);
      page = continuationHeader(title, completed, items.length);
      commands = [...page.commands];
      cursorY = page.cursorY;
    }

    const next = itemCommands(item, index, Boolean(checked[index]), cursorY);
    commands.push(...next.commands);
    cursorY -= next.rowHeight;
  });

  pages.push(commands);

  pages.forEach((pageCommands, index) => {
    pageCommands.push(...footer(index + 1, pages.length));
  });

  const objects: string[] = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>';

  const pageReferences: string[] = [];
  pages.forEach((pageCommands, index) => {
    const pageObject = 5 + index * 2;
    const contentObject = pageObject + 1;
    const stream = pageCommands.join('\n');
    pageReferences.push(`${pageObject} 0 R`);
    objects[pageObject] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObject} 0 R >>`;
    objects[contentObject] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });

  objects[2] = `<< /Type /Pages /Count ${pages.length} /Kids [${pageReferences.join(' ')}] >>`;

  let pdf = '%PDF-1.4\n%GC\n';
  const offsets: number[] = [0];
  const encoder = new TextEncoder();

  for (let objectNumber = 1; objectNumber < objects.length; objectNumber += 1) {
    offsets[objectNumber] = encoder.encode(pdf).length;
    pdf += `${objectNumber} 0 obj\n${objects[objectNumber]}\nendobj\n`;
  }

  const xrefOffset = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length}\n`;
  pdf += '0000000000 65535 f \n';

  for (let objectNumber = 1; objectNumber < objects.length; objectNumber += 1) {
    pdf += `${String(offsets[objectNumber]).padStart(10, '0')} 00000 n \n`;
  }

  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return encoder.encode(pdf);
}

export function checklistPdfFilename(title: string) {
  const slug = pdfSafeText(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

  return `${slug || 'checklist'}.pdf`;
}
