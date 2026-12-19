/**
 * pdfMake building blocks in the server "Consultation Summary" look
 * (Backend record-pdf.service.ts → renderOpdNotePdf): teal title, light-teal
 * patient card, teal-bar section headings, teal-header striped tables and the
 * closing note + signature block. Used by the browser-built prints (eye-
 * department visit summary, OPD form print, standalone eye prescription) so
 * every printout a patient receives looks the same. Look only — no data logic.
 */

export const CS = {
  teal: '#0098A3',
  tealSoft: '#E6F5F6',
  ink: '#1C2B33',
  muted: '#5E6E76',
  rule: '#CFE3E5',
  zebra: '#F6FAFA',
};

/** Styles every caller passes to pdfMake (sectionHeader keeps the
 *  keep-heading-with-content rule working — see keepHeadingsWithContent). */
export const CS_STYLES = {
  header: { fontSize: 16, bold: true, color: CS.ink },
  subheader: { fontSize: 13, bold: true, color: CS.ink },
  sectionHeader: { fontSize: 10.5, bold: true, color: CS.teal, characterSpacing: 0.5, margin: [0, 12, 0, 6] },
};

/**
 * Marks the heading's own inner cells, so keepHeadingsWithContent doesn't count
 * them as "content after the heading". Deliberately not defined in any styles
 * dictionary — pdfMake ignores unknown style names (same trick as the
 * letterhead's PAGE_FOOTER_STYLE).
 */
export const CS_HEADING_PART = 'csHeadingPart';

/** Section heading: teal bar + UPPERCASE teal title + thin rule underneath. */
export function csHeading(title: string): any {
  const t = String(title || '').replace(/:\s*$/, '').toUpperCase();
  return {
    style: 'sectionHeader',
    table: {
      widths: [3, '*'],
      body: [[
        { text: ' ', fillColor: CS.teal, fontSize: 9, style: CS_HEADING_PART },
        { text: t, margin: [7, 0, 0, 0], style: CS_HEADING_PART },
      ]],
    },
    layout: {
      hLineWidth: (i: number, node: any) => (i === node.table.body.length ? 0.6 : 0),
      hLineColor: () => CS.rule,
      vLineWidth: () => 0,
      paddingLeft: () => 0,
      paddingRight: () => 0,
      paddingTop: () => 0,
      paddingBottom: () => 4,
    },
  };
}

/**
 * Glues every csHeading to the block right after it (one unbreakable group),
 * so a heading is never left alone at the foot of a page. pdfMake's
 * pageBreakBefore can't do this for tables: it runs before a table decides to
 * move its header row to the next page.
 */
export function csKeepHeadings(nodes: any[]): any[] {
  const out: any[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const next = nodes[i + 1];
    if (n?.style === 'sectionHeader' && next && next.style !== 'sectionHeader') {
      out.push({ unbreakable: true, stack: [n, next] });
      i++;
    } else {
      out.push(n);
    }
  }
  return out;
}

/** Title row: big teal title on the left, muted date text on the right. */
export function csTitle(title: string, right?: string): any {
  return {
    columns: [
      { width: '*', text: title, fontSize: 17, bold: true, color: CS.teal },
      { width: 'auto', text: right || '', alignment: 'right', fontSize: 9.5, color: CS.muted, margin: [0, 6, 0, 0] },
    ],
    margin: [0, 0, 0, 10],
  };
}

/** Light-teal card of label / value cells, three per row. */
export function csInfoCard(cells: [string, string][]): any {
  const cell = ([k, v]: [string, string]) => ({
    stack: [
      { text: k.toUpperCase(), fontSize: 7.5, color: CS.muted, characterSpacing: 0.4 },
      { text: v && String(v).trim() ? String(v) : '—', fontSize: 10.5, bold: true, color: CS.ink, margin: [0, 2, 0, 0] },
    ],
  });
  const rows: any[][] = [];
  for (let i = 0; i < cells.length; i += 3) {
    const row: any[] = cells.slice(i, i + 3).map(cell);
    while (row.length < 3) row.push({ text: '' });
    rows.push(row);
  }
  return {
    table: { widths: ['*', '*', '*'], body: rows },
    layout: {
      fillColor: () => CS.tealSoft,
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      paddingLeft: (i: number) => (i === 0 ? 12 : 6),
      paddingRight: () => 6,
      paddingTop: (i: number) => (i === 0 ? 10 : 4),
      paddingBottom: (i: number, node: any) => (i === node.table.body.length - 1 ? 10 : 4),
    },
    margin: [0, 0, 0, 12],
  };
}

/** Header cell for csTableLayout tables (white on teal). */
export function csTh(text: string, extra: any = {}): any {
  return { text, bold: true, color: '#FFFFFF', fontSize: 8.5, ...extra };
}

/** Table look: `headerRows` teal header row(s), striped body, thin rules, no verticals. */
export function csTableLayout(headerRows = 1): any {
  return {
    fillColor: (row: number) => (row < headerRows ? CS.teal : (row - headerRows) % 2 === 1 ? CS.zebra : null),
    hLineWidth: (i: number, node: any) => (i === 0 || i <= headerRows ? 0 : i === node.table.body.length ? 0.6 : 0.5),
    hLineColor: () => CS.rule,
    vLineWidth: () => 0,
    paddingLeft: () => 6,
    paddingRight: () => 6,
    paddingTop: () => 5,
    paddingBottom: () => 5,
  };
}

/** Label / value rows (no header): muted label column, striped rows. */
export function csKeyValue(rows: [string, string][], labelWidth: number | string = 'auto'): any {
  return {
    table: {
      widths: [labelWidth, '*'],
      body: rows.map(([k, v]) => [
        { text: k, color: CS.muted, bold: true, fontSize: 9.5 },
        { text: v && String(v).trim() ? String(v) : '—', color: CS.ink },
      ]),
    },
    layout: {
      fillColor: (row: number) => (row % 2 === 1 ? CS.zebra : null),
      hLineWidth: (i: number, node: any) => (i === 0 || i === node.table.body.length ? 0 : 0.5),
      hLineColor: () => CS.rule,
      vLineWidth: () => 0,
      paddingLeft: () => 6,
      paddingRight: () => 8,
      paddingTop: () => 4,
      paddingBottom: () => 4,
    },
    margin: [0, 0, 0, 10],
  };
}

/** Small bordered "chips" in one row (vitals). Empty values are skipped. */
export function csChips(items: [string, string | undefined | null][]): any | null {
  const filled = items.filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '');
  if (!filled.length) return null;
  return {
    table: {
      body: [filled.map(([k, v]) => ({ text: [{ text: `${k} `, color: CS.muted }, { text: String(v), bold: true, color: CS.ink }], fontSize: 9.5 }))],
    },
    layout: {
      hLineWidth: () => 0.8,
      vLineWidth: () => 0.8,
      hLineColor: () => CS.rule,
      vLineColor: () => CS.rule,
      paddingLeft: () => 9,
      paddingRight: () => 9,
      paddingTop: () => 4,
      paddingBottom: () => 4,
    },
    margin: [0, 0, 0, 10],
  };
}

/** Closing note on the left, doctor's signature / name / reg. no. on the right. */
export function csSignOff(o: {
  note?: string;
  doctorName?: string;
  role?: string;
  regNo?: string;
  signature?: string;
  recordedBy?: string;
}): any {
  const right: any[] = [];
  if (o.signature) right.push({ image: o.signature, fit: [140, 45], alignment: 'right' });
  if (o.doctorName) right.push({ text: o.doctorName, bold: true, fontSize: 10, color: CS.ink, alignment: 'right', margin: [0, 4, 0, 0] });
  if (o.role) right.push({ text: o.role, fontSize: 8.5, color: CS.muted, alignment: 'right' });
  if (o.regNo) right.push({ text: `Medical Reg. No: ${o.regNo}`, fontSize: 8.5, color: CS.muted, alignment: 'right' });
  const left: any[] = [];
  if (o.note) left.push({ text: o.note, fontSize: 8.5, color: CS.muted });
  if (o.recordedBy) left.push({ text: o.recordedBy, fontSize: 8.5, color: CS.muted, margin: [0, 6, 0, 0] });
  return {
    columns: [{ width: '58%', stack: left }, { width: '*', text: '' }, { width: '36%', stack: right }],
    margin: [0, 18, 0, 0],
    unbreakable: true,
  };
}

export const CS_CLOSING_NOTE =
  'This is a summary of your out-patient consultation for your reference. Take medicines only as prescribed. '
  + 'In an emergency, come to the hospital or call the number below.';
