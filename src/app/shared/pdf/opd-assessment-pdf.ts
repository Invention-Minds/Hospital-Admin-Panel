/**
 * Shared OPD assessment PDF body.
 *
 * The OPD assessment form is the single place OPD notes are written, so its
 * layout is also what the patient module's "Print Full OPD Summary" must
 * produce. Both callers build these blocks from the same function so the two
 * printouts can never drift:
 *
 *   • opd-assessment.component  → live form state (children supply the
 *     prescription / investigation / ophthalmology blocks).
 *   • patient-info.component    → a saved OPDAssessment row for one visit.
 *
 * Everything here is pure — no component state, no Angular. Callers own the
 * letterhead wrapper (pageMargins / background / footer) and `pdfMake.createPdf`.
 */

import { PAGE_FOOTER_STYLE } from './jmrh-letterhead';
import {
  VACCINATION_PRINT_COLUMNS, VaccinationEntry, followUpPrintText, parseVaccinations, vaccinationPrintRows,
} from '../opd/followup-vaccination';
import {
  CS, CS_CLOSING_NOTE, CS_HEADING_PART, CS_STYLES, csKeepHeadings, csChips, csHeading, csInfoCard, csKeyValue, csSignOff, csTableLayout, csTh, csTitle,
} from './consultation-pdf-style';

/** Vaccination section as a table with the immunisation card's columns; nothing when empty. */
function vaccinationTable(entries: VaccinationEntry[]): any[] {
  if (!entries.length) return [];
  return [
    csHeading("Vaccination"),
    {
      table: {
        headerRows: 1,
        keepWithHeaderRows: 1,
        widths: ["auto", "*", "auto", "auto", "auto", "auto", "auto"],
        body: [
          VACCINATION_PRINT_COLUMNS.map((c) => csTh(c)),
          ...vaccinationPrintRows(entries).map((r) => r.map((c) => ({ text: c, fontSize: 9 }))),
        ],
      },
      layout: csTableLayout(),
      margin: [0, 0, 0, 14],
    },
  ];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-12-19' → '19 Dec 2026'; anything else is printed as given. */
function fmtVisitDate(v?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
  return m ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : String(v || '');
}

/** Pain score as four bands in one row; the chosen band is filled teal. */
function painBands(selected?: string): any {
  const bands: [string, string][] = [['0', 'No hurt'], ['1-3', 'Mild'], ['4-7', 'Moderate'], ['8-10', 'Severe']];
  return {
    table: {
      widths: ['*', '*', '*', '*'],
      body: [bands.map(([k, label]) => {
        const on = selected === k;
        return {
          text: [{ text: `${k}  `, bold: true }, { text: on ? `${label} (selected)` : label }],
          alignment: 'center', fontSize: 9.5,
          color: on ? '#FFFFFF' : CS.ink, fillColor: on ? CS.teal : null,
        };
      })],
    },
    layout: {
      hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => CS.rule, vLineColor: () => CS.rule,
      paddingTop: () => 5, paddingBottom: () => 5,
    },
    margin: [0, 0, 0, 10],
  };
}

/** Assessment fields, in the `formData` shape the OPD form already uses. */
export interface OpdAssessmentPdfData {
  patientName?: string;
  age?: string;
  gender?: string;
  uhid?: string;
  height?: string;
  weight?: string;
  date?: string;
  consultant?: string;
  department?: string;
  assessmentTime?: string;

  hr?: string; rr?: string; pulse?: string; bp?: string; temp?: string; spo2?: string;

  dietType?: string;
  enteralFeed?: string;
  npo?: boolean;
  allergies?: string;
  knownDrugAllergy?: boolean | null;
  drugAllergyDetails?: string | null;
  painScore?: string;
  otherScreening?: boolean;
  counsellingImplants?: boolean;

  history?: string;
  examination?: string;
  diagnosis?: string;
  investigation?: string;
  treatmentPlan?: string;

  /** Vaccines given at this visit (saved JSON string or array). */
  vaccinations?: unknown;
  /** Follow-up / Review period, e.g. '1 week' or custom text. */
  followUp?: string;

  staffName?: string;
  staffEmpId?: string;
  doctorName?: string;
  kmcNo?: string;
  doctorSign?: string;
}

export interface OpdAssessmentPdfInput {
  d: OpdAssessmentPdfData;
  /** Department template fields (already ordered + grouped). */
  templatedBlocks?: any[];
  /** Ophthalmology eye record — eye departments only. */
  eyeBlocks?: any[];
  /** Structured lab / radiology orders. */
  investigationBlocks?: any[];
  /** Prescription drug rows. */
  prescriptionBlocks?: any[];
  /**
   * Renders a free-text/hand-written section, or [] when blank — a template
   * user fills the template's fields, not these, and empty headings followed
   * by a dash are noise on a printout.
   */
  noteSection: (label: string, value: any) => any[];
}

/** Styles the blocks below reference. Callers spread this into docDefinition. */
export const OPD_ASSESSMENT_PDF_STYLES = CS_STYLES;

/**
 * pdfMake `pageBreakBefore` for these documents: never leave a section heading
 * stranded at the foot of a page while its content starts on the next one.
 * Callers put it on the doc definition: `pageBreakBefore: keepHeadingsWithContent`.
 */
export function keepHeadingsWithContent(
  currentNode: any,
  followingNodesOnPage: any[],
  nodesOnNextPage: any[],
): boolean {
  const isHeading = currentNode?.style === 'sectionHeader' || currentNode?.style === 'section';
  if (!isHeading) return false;
  // The page footer is reported among the page's nodes — it isn't content —
  // and neither are the heading's own inner cells (csHeading is a small table).
  const contentAfter = followingNodesOnPage.filter((n) => n?.style !== PAGE_FOOTER_STYLE && n?.style !== CS_HEADING_PART);
  return contentAfter.length === 0 && nodesOnNextPage.length > 0;
}

export function buildOpdAssessmentContent(input: OpdAssessmentPdfInput): any[] {
  const { d, noteSection } = input;

  const vitals = csChips([
    ['HR', d.hr], ['RR', d.rr], ['Pulse', d.pulse], ['BP', d.bp], ['Temp', d.temp], ['SpO₂', d.spo2],
    ['Ht', d.height], ['Wt', d.weight],
  ]);
  const visitLine = ['Visit date: ' + (fmtVisitDate(d.date) || '—'), d.assessmentTime].filter(Boolean).join(' · ');

  // Same look as the server "Consultation Summary" (consultation-pdf-style.ts).
  // Wrapped in one stack so the body text size / colour apply everywhere.
  return [{ fontSize: 10, color: CS.ink, stack: csKeepHeadings([
    // Hospital header is supplied by the letterhead background.
    csTitle("CONSULTATION SUMMARY", visitLine),

    // Patient card
    csInfoCard([
      ['Patient', d.patientName || ''],
      ['PRN', d.uhid || ''],
      ['Age / Sex', [d.age, d.gender].filter((v) => v && String(v).trim()).join(' / ')],
      ['Consultant', d.consultant || d.doctorName || ''],
      ['Department', d.department || ''],
      ['Visit', 'Out-patient (OPD)'],
    ]),

    // Vitals as chips (blank readings are left out)
    ...(vitals ? [csHeading("Vitals"), vitals] : []),

    // Allergies — drug allergy first (prescribing safety), then food
    csHeading("Allergies"),
    csKeyValue([
      ['Known drug allergy', d.knownDrugAllergy === true ? `Yes – ${d.drugAllergyDetails || ''}`.replace(/ – $/, '') : d.knownDrugAllergy === false ? 'No' : '—'],
      ['Food allergies', d.allergies || 'None'],
    ], 90),

    // Nutrition
    csHeading("Nutritional Assessment"),
    csKeyValue([
      ['Oral diet', d.dietType || ''],
      ['Enteral feed', d.enteralFeed || ''],
      ['NPO', d.npo ? 'Yes' : 'No'],
    ], 90),

    // Pain Score (all bands, the selected one highlighted)
    csHeading("Pain Score"),
    painBands(d.painScore),

    // Screening
    csHeading("Screening"),
    csKeyValue([
      ['Requirement for any other screening', d.otherScreening ? 'Yes' : 'No'],
      ['Counselling on implants', d.counsellingImplants ? 'Yes' : 'No'],
    ], 200),

    // Department-specific templated fields — the doctor's own template.
    ...(input.templatedBlocks ?? []),

    // Ophthalmology eye record — eye departments only.
    ...(input.eyeBlocks ?? []),

    // Free-text / hand-written sections; blank ones are omitted.
    ...noteSection("History:", d.history),
    ...noteSection("Examination:", d.examination),
    ...noteSection("Diagnosis:", d.diagnosis),
    ...noteSection("Investigation:", d.investigation),

    // Structured lab/radiology orders.
    ...(input.investigationBlocks ?? []),

    ...noteSection("Treatment Plan:", d.treatmentPlan),

    // Prescription drug rows.
    ...(input.prescriptionBlocks ?? []),

    // Vaccines given at this visit, then Follow-up / Review — the last
    // clinical lines of the note.
    ...vaccinationTable(parseVaccinations(d.vaccinations)),
    ...input.noteSection("Follow-up / Review:", followUpPrintText(d.followUp, d.date)),

    // Closing note + staff on the left, doctor's signature block on the right
    csSignOff({
      note: CS_CLOSING_NOTE,
      recordedBy: d.staffName || d.staffEmpId
        ? `Recorded by ${d.staffName || '—'}${d.staffEmpId ? ` (Emp ID ${d.staffEmpId})` : ''}`
        : undefined,
      signature: d.doctorSign || undefined,
      doctorName: d.doctorName || '—',
      role: `Consultant${d.department ? ` · ${d.department}` : ''}`,
      regNo: d.kmcNo || undefined,
    }),
  ]) }];
}

/** Shared pdfMake table layout: shaded header row, light grid, padding. */
export const OPD_PDF_GRID_LAYOUT: any = csTableLayout(1);

/** Prescription drug rows — identical table for both printouts. */
export function buildPrescriptionBlocks(tablets: any[], remarks?: string | string[] | null): any[] {
  // Prescription remarks: one or several (the visit summary can hold more than one prescription).
  const notes = [...new Set((Array.isArray(remarks) ? remarks : [remarks])
    .map((r) => String(r ?? '').trim()).filter(Boolean))];
  const remarksBlock = notes.length
    ? [{ text: [{ text: 'Remarks: ', bold: true }, notes.join('\n')], fontSize: 9, margin: [0, -8, 0, 15] }]
    : [];
  if (!tablets || !tablets.length) {
    return notes.length ? [csHeading('Medicines prescribed'), { ...remarksBlock[0], margin: [0, 5, 0, 15] }] : [];
  }
  return [
    csHeading('Medicines prescribed'),
    {
      table: {
        headerRows: 1,
        keepWithHeaderRows: 1,
        widths: ['*', 'auto', 'auto', 'auto', '*'],
        body: [
          [csTh('Medicine'), csTh('Frequency'), csTh('Duration'), csTh('Qty'), csTh('Instructions')],
          ...tablets.map((t: any) => [
            { text: [t.brandName, t.genericName].filter(Boolean).join(' / ') || '-', bold: true },
            { text: t.frequency || '-' },
            { text: t.duration || '-' },
            { text: t.quantity || '-' },
            { text: t.instructions || '-' },
          ]),
        ],
      },
      layout: OPD_PDF_GRID_LAYOUT,
      margin: [0, 5, 0, 15],
    },
    ...remarksBlock,
  ];
}

/**
 * Lab / radiology orders. `labByDept` groups tests under their category, the
 * same shape the order grid emits, so a saved order and a live one print alike.
 */
export function buildInvestigationBlocks(inv: {
  labByDept: { department: string; tests: string[] }[];
  radiologyNames: string[];
  radiology?: any;
  remarks?: string;
}): any[] {
  const labGroups = inv?.labByDept ?? [];
  const radNames = inv?.radiologyNames ?? [];
  if (!labGroups.length && !radNames.length) return [];

  const content: any[] = [csHeading('Investigations')];

  if (labGroups.length) {
    content.push({
      table: {
        headerRows: 1,
        keepWithHeaderRows: 1,
        widths: ['auto', '*'],
        body: [
          [csTh('Category'), csTh('Tests')],
          ...labGroups.map((g) => [
            { text: g.department, bold: true, color: CS.muted },
            { text: g.tests.join(', ') },
          ]),
        ],
      },
      layout: OPD_PDF_GRID_LAYOUT,
      margin: [0, 5, 0, 12],
    });
  }

  if (radNames.length) {
    content.push({ text: `Radiology: ${radNames.join(', ')}`, margin: [0, 0, 0, 6] });
    const r: any = inv.radiology || {};
    const safety: string[] = [];
    if (r.priority) safety.push(`Priority: ${r.priority}`);
    if (r.clinicalDetails) safety.push(`Clinical details: ${r.clinicalDetails}`);
    if (r.serumCreatinine) {
      safety.push(`S. Creatinine: ${r.serumCreatinine}${r.creatinineDoneOn ? ` (done ${r.creatinineDoneOn})` : ''}`);
    }
    if (r.weightKg) safety.push(`Weight: ${r.weightKg} kg`);
    if (r.pregnancy) safety.push(`Pregnancy: Yes${r.lmp ? `, LMP ${r.lmp}` : ''}`);
    if (r.allergyHistory) safety.push(`Allergy: ${r.allergyHistory}`);
    const comorbid = [...(r.comorbidities || [])];
    if (r.otherComorbidity) comorbid.push(r.otherComorbidity);
    if (comorbid.length) safety.push(`History: ${comorbid.join(', ')}`);
    if (r.consentGiven) safety.push('Consent obtained');
    if (safety.length) content.push({ text: safety.join('   •   '), fontSize: 9, margin: [0, 0, 0, 12] });
  }

  if (inv.remarks?.trim()) {
    content.push({ text: `Remarks: ${inv.remarks.trim()}`, fontSize: 9, margin: [0, 0, 0, 12] });
  }

  return content;
}

/**
 * Blank-safe label + value for a free-text section — the default
 * `noteSection` implementation, shared so both printouts drop empty sections
 * the same way.
 */
export function plainNoteSection(label: string, value: any): any[] {
  const blank = value === null || value === undefined || String(value).trim() === '';
  if (blank) return [];
  const isImage = typeof value === 'string' && value.startsWith('data:image');
  return [
    csHeading(label),
    isImage
      ? { image: value, width: 400, margin: [0, 2, 0, 12] }
      : { text: String(value), lineHeight: 1.2, margin: [0, 0, 0, 10] },
  ];
}
