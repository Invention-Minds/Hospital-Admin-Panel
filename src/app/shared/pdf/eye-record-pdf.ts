/**
 * The ophthalmology record as pdfMake blocks — ONE builder for every print:
 *
 *   • the eye form's own prescription print and the OPD note print
 *     (live form state, via OphthamologyTemplateComponent), and
 *   • Today's consultations / Patient Info for eye visits (the SAVED record).
 *
 * Pure: callers pass the record and its side data (drops, EOM, diagram marks)
 * and own the letterhead + `pdfMake.createPdf`.
 */

import { CORNEA_PATHS, FUNDUS_PATHS } from './eye-diagram-paths';
import { CS, csHeading, csInfoCard, csKeepHeadings, csKeyValue, csSignOff, csTableLayout, csTh, csTitle } from './consultation-pdf-style';

// ─── Spectacle card (Current Power of Glass / Subjective Refraction) ────────

/** Tick-boxes of the hospital's spectacle prescription card, in card order. */
export const GLASS_OPTIONS: readonly string[] = [
  'Constant use',
  'Distance only',
  'Reading only',
  'Separate glasses for near & distance',
  'Bifocal',
  'Progressive',
  'Resilens',
  'ARC',
  'BL',
  'UV coating',
];

const GLASS_SEP = ', ';

/**
 * The tick-boxes are stored as one comma-separated text column (`curType` /
 * `srType`). Anything that isn't a known option — e.g. free text typed into
 * the old "Type" box — comes back as `other`, so nothing saved earlier is lost.
 */
export function parseGlassOptions(value: unknown): { selected: string[]; other: string } {
  const parts = String(value ?? '')
    .split(GLASS_SEP)
    .map((p) => p.trim())
    .filter(Boolean);
  return {
    selected: GLASS_OPTIONS.filter((o) => parts.includes(o)),
    other: parts.filter((p) => !GLASS_OPTIONS.includes(p)).join(GLASS_SEP),
  };
}

export function joinGlassOptions(selected: string[], other: string): string {
  const ordered = GLASS_OPTIONS.filter((o) => selected.includes(o));
  return [...ordered, other.trim()].filter(Boolean).join(GLASS_SEP);
}

function parseDioptre(v: unknown): number | null {
  const s = String(v ?? '').trim().toLowerCase();
  if (s === '' || s === 'plano' || s === 'pl') return s === '' ? null : 0;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

export function formatDioptre(n: number): string {
  if (Math.abs(n) < 0.005) return '0.00';
  return n > 0 ? `+${n.toFixed(2)}` : n.toFixed(2);
}

/**
 * Near-vision power from the distance power + ADD: N.V sphere = D.V sphere +
 * ADD, cylinder and axis unchanged. `null` when no ADD is recorded (no near
 * correction needed). A blank D.V sphere counts as plano.
 *
 * Keys follow the form's scheme: D.V = `<prefix>SphR`, ADD = `<prefix>AddSphR`.
 */
export function nearPower(
  data: any,
  prefix: string,
  side: 'R' | 'L',
): { sph: string; cyl: string; axis: string } | null {
  const add = parseDioptre(data?.[`${prefix}AddSph${side}`]);
  if (add === null || add === 0) return null;
  const dv = parseDioptre(data?.[`${prefix}Sph${side}`]) ?? 0;
  const keep = (k: string) => {
    const v = data?.[`${prefix}${k}${side}`];
    return v === null || v === undefined || v === '' ? '-' : String(v);
  };
  return { sph: formatDioptre(dv + add), cyl: keep('Cyl'), axis: keep('Axis') };
}

// ─── Diagnosis ──────────────────────────────────────────────────────────────

/** The free-text diagnosis box, one diagnosis per line. */
export function diagnosisLines(text: unknown): string[] {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

// ─── Diagrams ───────────────────────────────────────────────────────────────

export interface EyeDiagramMark {
  diagram: string;
  eye: string;
  x: number;
  y: number;
  size: number;
  color: string;
  label: string;
}

export type EomGrid = Record<string, Record<string, number | string | null | undefined>>;

const EOM_DIRS = ['upLeft', 'up', 'upRight', 'left', 'right', 'downLeft', 'down', 'downRight'];

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/** One eye's diagram as an SVG string, in the form's own coordinates. */
function diagramSvg(diagram: string, eye: string, marks: EyeDiagramMark[]): { svg: string; width: number } | null {
  const dots = marks
    .filter((m) => m.diagram === diagram && m.eye === eye)
    .map((m) => `<circle cx="${+m.x}" cy="${+m.y}" r="${+m.size || 3}" fill="${esc(String(m.color))}"/>`)
    .join('');

  const side = eye === 'OS' ? 'OS' : 'OD';
  if (diagram === 'eye') {
    return {
      width: 200,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120" width="200" height="120">`
        + `<ellipse cx="100" cy="60" rx="90" ry="40" stroke="#555" fill="none"/>`
        + `<circle cx="100" cy="60" r="25" stroke="#555" fill="none"/>${dots}</svg>`,
    };
  }
  const outline = diagram === 'cornea' ? CORNEA_PATHS[side] : diagram === 'fundus' ? FUNDUS_PATHS[side] : null;
  if (!outline) return null;
  const strokeW = diagram === 'cornea' ? 2 : 0.5;
  return {
    width: 150,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 273 273" width="273" height="273">`
      + outline.map((d) => `<path d="${d}" stroke="#000" stroke-width="${strokeW}" fill="none"/>`).join('')
      + `${dots}</svg>`,
  };
}

const DIAGRAM_TITLES: Record<string, string> = { eye: 'Eye', cornea: 'Cornea', fundus: 'Fundus' };

function diagramBlocks(marks: EyeDiagramMark[]): any[] {
  const out: any[] = [];
  for (const diagram of ['eye', 'cornea', 'fundus']) {
    const forDiagram = marks.filter((m) => m.diagram === diagram);
    if (!forDiagram.length) continue;
    const cols = ['OD', 'OS'].map((eye) => {
      const d = diagramSvg(diagram, eye, marks);
      return {
        width: '*',
        stack: [
          { text: eye === 'OD' ? 'Right (OD)' : 'Left (OS)', bold: true, alignment: 'center', margin: [0, 0, 0, 4] },
          d ? { svg: d.svg, width: d.width, alignment: 'center' } : { text: '-' },
        ],
      };
    });
    // Legend: what each colour on this diagram means. A drawn swatch — the
    // PDF font has no "●" glyph.
    const legend = Array.from(new Set(forDiagram.map((m) => `${m.color}|${m.label}`))).map((k) => {
      const [color, label] = k.split('|');
      return {
        columns: [
          { width: 12, canvas: [{ type: 'rect', x: 0, y: 2, w: 8, h: 8, color }] },
          { width: '*', text: label || '-', fontSize: 9 },
        ],
        margin: [0, 0, 0, 2],
      };
    });
    // Title, both eyes and the colour legend stay on one page.
    out.push({
      unbreakable: true,
      stack: [
        { text: DIAGRAM_TITLES[diagram], bold: true, color: CS.ink, margin: [0, 6, 0, 4] },
        { columns: cols, columnGap: 10, margin: [0, 0, 0, 4] },
        ...(legend.length ? [{ stack: legend, margin: [0, 0, 0, 14] }] : []),
      ],
    });
  }
  return out;
}

function eomHasValues(eom: EomGrid | null | undefined): boolean {
  if (!eom) return false;
  return ['OD', 'OS'].some((eye) =>
    EOM_DIRS.some((dir) => {
      const v = eom[eye]?.[dir];
      return v !== null && v !== undefined && v !== '' && Number(v) !== 0;
    }),
  );
}

/** EOM grade per gaze direction, laid out like the form's 3×3 star. */
function eomBlocks(eom: EomGrid): any[] {
  const cell = (eye: string, dir: string) => {
    const v = eom[eye]?.[dir];
    return { text: v === null || v === undefined || v === '' ? '0' : String(v), alignment: 'center' };
  };
  const grid = (eye: string) => ({
    width: '*',
    stack: [
      { text: eye === 'OD' ? 'Right (OD)' : 'Left (OS)', bold: true, alignment: 'center', margin: [0, 0, 0, 4] },
      {
        table: {
          widths: ['*', '*', '*'],
          body: [
            [cell(eye, 'upLeft'), cell(eye, 'up'), cell(eye, 'upRight')],
            [cell(eye, 'left'), { text: '•', alignment: 'center' }, cell(eye, 'right')],
            [cell(eye, 'downLeft'), cell(eye, 'down'), cell(eye, 'downRight')],
          ],
        },
        layout: {
          hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => CS.rule, vLineColor: () => CS.rule,
          fillColor: (row: number, _n: any, col: number) => (row === 1 && col === 1 ? CS.tealSoft : null),
        },
      },
    ],
  });
  return [{
    unbreakable: true,
    stack: [
      { text: 'Extraocular Movements (EOM)', bold: true, color: CS.ink, margin: [0, 6, 0, 4] },
      { columns: [grid('OD'), grid('OS')], columnGap: 20, margin: [0, 0, 0, 16] },
    ],
  }];
}

// ─── The builder ────────────────────────────────────────────────────────────

export interface EyePrintSections {
  va: boolean; cgp: boolean; ar: boolean; sr: boolean; iop: boolean; drops: boolean;
  exam: boolean; pupil: boolean; diagram: boolean; diagnosis: boolean; plan: boolean;
}

export const ALL_EYE_PRINT_SECTIONS: EyePrintSections = {
  va: true, cgp: true, ar: true, sr: true, iop: true, drops: true,
  exam: true, pupil: true, diagram: true, diagnosis: true, plan: true,
};

export interface EyeDropLike {
  drugName: string;
  eye: string;
  dropCount: number;
  purpose?: string | null;
  remarks?: string | null;
  instilledAt: string;
  instilledBy?: string | null;
}

export interface EyeRecordPdfInput {
  /** Form state or the saved OphthalmologyPrescription row. */
  data: any;
  /** Standalone eye prescription (own title + patient strip) vs inside a note. */
  withHeader: boolean;
  sections?: EyePrintSections;
  /** False while an optometrist's work-up awaits the doctor's verification. */
  workupOnPrint: boolean;
  drops?: EyeDropLike[];
  /** Parsed EOM grid; falls back to `data.eomData` (JSON string) when absent. */
  eom?: EomGrid | null;
  /** Diagram marks; falls back to `data.diagramMarks` when absent. */
  marks?: EyeDiagramMark[] | null;
  now?: Date;
}

/** Work-up gate for a SAVED record (the form computes its own). */
export function savedWorkupOnPrint(record: any): boolean {
  const status = record?.workupStatus || 'pending';
  return !record?.recordedAt || status === 'verified' || status === 'amended';
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (raw && typeof raw === 'object') return raw as T;
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

export function buildEyeRecordPdf(input: EyeRecordPdfInput): any[] {
  const data = input.data ?? {};
  const s = input.sections ?? ALL_EYE_PRINT_SECTIONS;
  const workupOnPrint = input.workupOnPrint;
  const drops = input.drops ?? [];
  const eom = input.eom ?? parseJson<EomGrid | null>(data.eomData, null);
  const marks = input.marks ?? (Array.isArray(data.diagramMarks) ? data.diagramMarks : []);
  const now = input.now ?? new Date();
  const get = (v: any) => (v !== null && v !== undefined && v !== '' ? String(v) : '-');

  const diagList: any[] = parseJson<any[]>(data.diagnosisList, []);
  const diagText = diagnosisLines(data.diagnosis);

  const content: any[] = [];

  if (input.withHeader) {
    content.push(
      csTitle('OPHTHALMOLOGY PRESCRIPTION', `Date: ${now.getDate()} ${now.toLocaleString('en-GB', { month: 'short' })} ${now.getFullYear()}`),
      csInfoCard([
        ['Patient', get(data.patientName)],
        ['PRN', get(data.prn)],
        ['Age / Sex', `${get(data.patientAge)} / ${get(data.patientGender)}`],
      ]),
    );
  }

  if (data.recordedBy) {
    content.push({
      text: `Work-up recorded by ${data.recordedBy}${data.verifiedBy ? ` · verified by ${data.verifiedBy}` : ' · NOT VERIFIED by the doctor'}`,
      italics: true,
      fontSize: 9,
      color: CS.muted,
      margin: [0, 0, 0, 8],
    });
  }

  // An optometrist's refraction is provisional until the doctor verifies it —
  // unverified measurements never leave the building as the doctor's word.
  if (!workupOnPrint) {
    content.push({
      text: 'Refraction work-up pending doctor verification — measurements withheld from this printout.',
      italics: true,
      color: '#7a5300',
      margin: [0, 0, 0, 12],
    });
  }

  /** Header row + body rows in the shared teal table look. */
  const grid = (head: string[], rows: string[][], widths: any[]) => ({
    table: { headerRows: 1, keepWithHeaderRows: 1, widths, body: [head.map((h) => csTh(h)), ...rows] },
    layout: csTableLayout(1),
    margin: [0, 0, 0, 16],
  });
  const simpleEyeTable = (rows: string[][]) => grid(['Eye', 'Sph', 'Cyl', 'Axis', 'V/A'], rows, ['*', '*', '*', '*', '*']);

  /** Spectacle-card layout: Right | Left side by side, D.V and N.V rows. */
  const spectacleCard = (title: string, prefix: string, ipdKey: string, typeKey: string, validity: boolean) => {
    const nvR = nearPower(data, prefix, 'R');
    const nvL = nearPower(data, prefix, 'L');
    const hd = (t: string) => ({ text: t, bold: true, alignment: 'center', fontSize: 8.5, color: CS.teal });
    const c = (t: string) => ({ text: t, alignment: 'center' });
    const eyeHead = (t: string) => ({ text: t, colSpan: 4, bold: true, alignment: 'center', color: '#FFFFFF', fontSize: 9 });
    const add = (side: 'R' | 'L') => get(data[`${prefix}AddSph${side}`]);
    const opts = parseGlassOptions(data[typeKey]);
    const glasses = [...opts.selected, ...(opts.other ? [opts.other] : [])];

    const block: any[] = [
      csHeading(title),
      {
        layout: {
          // Row 0: teal eye headings · row 1: soft-teal SPH/CYL/AXIS/VA · then D.V / N.V
          fillColor: (row: number, _n: any, col: number) =>
            row === 0 ? (col === 0 ? null : CS.teal) : row === 1 ? (col === 0 ? null : CS.tealSoft) : row === 3 ? CS.zebra : null,
          hLineWidth: (i: number) => (i <= 1 ? 0 : 0.5),
          hLineColor: () => CS.rule,
          vLineWidth: (i: number) => (i === 5 ? 1 : 0),
          vLineColor: () => '#FFFFFF',
          paddingTop: () => 4,
          paddingBottom: () => 4,
        },
        table: {
          headerRows: 2,
          widths: [30, '*', '*', '*', '*', '*', '*', '*', '*'],
          body: [
            ['', eyeHead('RIGHT EYE'), '', '', '', eyeHead('LEFT EYE'), '', '', ''],
            ['', hd('SPH'), hd('CYL'), hd('AXIS'), hd('VA'), hd('SPH'), hd('CYL'), hd('AXIS'), hd('VA')],
            [
              { text: 'D.V', bold: true },
              c(get(data[`${prefix}SphR`])), c(get(data[`${prefix}CylR`])), c(get(data[`${prefix}AxisR`])), c(get(data[`${prefix}VAR`])),
              c(get(data[`${prefix}SphL`])), c(get(data[`${prefix}CylL`])), c(get(data[`${prefix}AxisL`])), c(get(data[`${prefix}VAL`])),
            ],
            [
              { text: 'N.V', bold: true },
              c(nvR?.sph ?? '-'), c(nvR?.cyl ?? '-'), c(nvR?.axis ?? '-'), c(get(data[`${prefix}AddVAR`])),
              c(nvL?.sph ?? '-'), c(nvL?.cyl ?? '-'), c(nvL?.axis ?? '-'), c(get(data[`${prefix}AddVAL`])),
            ],
          ],
        },
        margin: [0, 0, 0, 6],
      },
      {
        text: [
          { text: 'ADD  ', color: CS.muted, bold: true }, `Right ${add('R')} · Left ${add('L')}`,
          { text: '      IPD  ', color: CS.muted, bold: true }, get(data[ipdKey]),
        ],
        margin: [0, 0, 0, 4],
      },
    ];
    if (glasses.length) block.push({ text: [{ text: 'Glasses  ', color: CS.muted, bold: true }, glasses.join(', ')], margin: [0, 0, 0, 4] });
    if (validity) block.push({ text: 'This prescription is valid for three months.', italics: true, fontSize: 9, color: CS.muted, margin: [0, 0, 0, 4] });
    block.push({ text: '', margin: [0, 0, 0, 14] });
    // Small card: keep heading, table and ADD / glasses lines on one page.
    return [{ unbreakable: true, stack: block }];
  };

  if (s.va && workupOnPrint) {
    content.push(
      csHeading('Visual Acuity'),
      grid(['Type', 'Right', 'Left'], [
        ['Unaided', get(data.uaVr), get(data.uaVl)],
        ['With Glasses', get(data.glVr), get(data.glVl)],
        ['Near', get(data.nearVr), get(data.nearVl)],
      ], ['*', '*', '*']),
    );
  }

  if (s.cgp && workupOnPrint) {
    content.push(...spectacleCard('Current Power of Glass', 'cur', 'curIPD', 'curType', false));
  }

  if (s.ar && workupOnPrint) {
    content.push(
      csHeading('Auto Refraction (AR) — Before Dilation'),
      simpleEyeTable([
        ['Right', get(data.arSphR), get(data.arCylR), get(data.arAxisR), get(data.arVAR)],
        ['Left', get(data.arSphL), get(data.arCylL), get(data.arAxisL), get(data.arVAL)],
      ]),
      { text: [{ text: 'AR IPD  ', color: CS.muted, bold: true }, get(data.arIPD)], margin: [0, 0, 0, 16] },
    );
    const hasDilated = [
      data.arDilSphR, data.arDilCylR, data.arDilAxisR, data.arDilVAR,
      data.arDilSphL, data.arDilCylL, data.arDilAxisL, data.arDilVAL, data.arDilIPD,
    ].some((v) => v !== null && v !== undefined && v !== '');
    if (hasDilated) {
      content.push(
        csHeading('Auto Refraction (AR) — After Dilation'),
        simpleEyeTable([
          ['Right', get(data.arDilSphR), get(data.arDilCylR), get(data.arDilAxisR), get(data.arDilVAR)],
          ['Left', get(data.arDilSphL), get(data.arDilCylL), get(data.arDilAxisL), get(data.arDilVAL)],
        ]),
        { text: [{ text: 'AR IPD  ', color: CS.muted, bold: true }, get(data.arDilIPD)], margin: [0, 0, 0, 16] },
      );
    }
  }

  if (s.sr && workupOnPrint) {
    content.push(...spectacleCard('Subjective Refraction — Spectacle Prescription', 'sr', 'srIPD', 'srType', true));
  }

  if (s.iop && workupOnPrint) {
    content.push(csHeading('IOP / NCT'), csKeyValue([['Right', get(data.iopR)], ['Left', get(data.iopL)]], 80));
  }

  if (s.drops && drops.length) {
    content.push(
      csHeading('Drops Instilled in OPD'),
      grid(['Time', 'Drug', 'Eye', 'Drops', 'Purpose', 'Given by', 'Remarks'], drops.map((d) => [
        new Date(d.instilledAt).toLocaleTimeString(),
        d.drugName,
        d.eye,
        String(d.dropCount),
        d.purpose || '-',
        d.instilledBy || '-',
        d.remarks || '-',
      ]), ['auto', '*', 'auto', 'auto', 'auto', 'auto', '*']),
    );
  }

  if (s.exam) {
    content.push(
      csHeading('Eye Examination'),
      grid(['Field', 'Right', 'Left'], [
        ['Eyelids & Adnexa', get(data.eyelidsR), get(data.eyelidsL)],
        ['EOM', get(data.eomR), get(data.eomL)],
        ['Cornea', get(data.corneaR), get(data.corneaL)],
        ['Anterior Chamber', get(data.anteriorChR), get(data.anteriorChL)],
        ['Conjunctiva', get(data.conjunctivaR), get(data.conjunctivaL)],
        ['Sclera', get(data.scleraR), get(data.scleraL)],
        ['Iris', get(data.irisR), get(data.irisL)],
        ['Pupil', get(data.pupilR), get(data.pupilL)],
        ['Lens', get(data.lensR), get(data.lensL)],
        ['Fundus', get(data.fundusR), get(data.fundusL)],
      ], ['*', '*', '*']),
    );
  }

  if (s.pupil) {
    content.push(
      csHeading('Pupillary Reaction'),
      csKeyValue([['Right', get(data.pupilReactionR)], ['Left', get(data.pupilReactionL)]], 80),
    );
  }

  if (s.diagram) {
    const drawn = diagramBlocks(marks);
    const eomOut = eom && eomHasValues(eom) ? eomBlocks(eom) : [];
    if (drawn.length || eomOut.length) {
      content.push(csHeading('Diagrams'), ...drawn, ...eomOut);
    }
  }

  if (s.diagnosis && (diagList.length || diagText.length)) {
    content.push(
      csHeading('Diagnosis'),
      {
        ul: [
          ...diagList.map((d: any) => `${d.code} - ${d.label}`),
          ...diagText,
        ],
        markerColor: CS.teal,
        margin: [0, 0, 0, 16],
      },
    );
  }

  if (s.plan) {
    content.push(
      csHeading('Advice'),
      { text: get(data.advice), margin: [0, 0, 0, 8] },
      csHeading('Review After'),
      { text: get(data.reviewAfter), margin: [0, 0, 0, 10] },
    );
  }

  if (data.doctor?.signBase64) {
    content.push(csSignOff({
      signature: data.doctor.signBase64,
      doctorName: data.doctor.name || '',
      role: 'Consultant Ophthalmologist',
    }));
  }

  // Standalone print: same body size / colour as the visit summary.
  return input.withHeader ? [{ fontSize: 10, color: CS.ink, stack: csKeepHeadings(content) }] : content;
}
