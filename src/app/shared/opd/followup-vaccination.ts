/**
 * Follow-up / Review and Vaccination on the OPD note — one definition shared
 * by the form, the OPD print / visit summary and the Today's list label.
 * Stored on OPDAssessment.followUp (text) and .vaccinations (JSON string).
 */

export const FOLLOW_UP_OPTIONS = ['5 days', '1 week', '1 month', '3 months'] as const;
export const FOLLOW_UP_CUSTOM = 'Custom';
/** Dropdown choice that shows a calendar; the picked day is saved as 'YYYY-MM-DD'. */
export const FOLLOW_UP_DATE = 'Pick date';

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True when the saved follow-up is a calendar date ('YYYY-MM-DD'). */
export function isFollowUpDate(v: string | null | undefined): boolean {
  return ISO_DAY.test(String(v ?? '').trim());
}

/** One vaccine row — the columns of the hospital's immunisation card. */
export interface VaccinationEntry {
  vaccine: string;
  /** Card age group, e.g. '6 weeks' — filled from VACCINE_GROUPS. */
  age?: string | null;
  /** 'YYYY-MM-DD' */
  dueDate?: string | null;
  /** 'YYYY-MM-DD' */
  givenOn: string | null;
  brand?: string | null;
  batchNo?: string | null;
  /** 'YYYY-MM' */
  expiry?: string | null;
  /** The card's Signature column — the doctor's name. */
  signedBy?: string | null;
}

/** Vaccines from the hospital's immunisation card (Birth → 18 years), grouped by age. */
export const VACCINE_GROUPS: { age: string; vaccines: string[] }[] = [
  { age: 'Birth', vaccines: ['BCG', 'Hep B1 - Birth Dose', 'OPV 0'] },
  { age: '6 weeks', vaccines: ['DTaP/DTwP 1', 'Hib 1', 'IPV 1', 'Hep B2', 'PCV 1', 'Rota Virus 1'] },
  { age: '10 weeks', vaccines: ['DTaP/DTwP 2', 'Hib 2', 'IPV 2', 'Hep B3', 'PCV 2', 'Rota Virus 2'] },
  { age: '14 weeks', vaccines: ['DTaP/DTwP 3', 'Hib 3', 'IPV 3', 'Hep B4', 'PCV 3', 'Rota Virus 3'] },
  { age: '6 months', vaccines: ['Influenza Vaccine (6 months)'] },
  { age: '7 months', vaccines: ['Influenza Vaccine (7 months)'] },
  { age: '6–9 months', vaccines: ['Typhoid Conjugate Vaccine'] },
  { age: '9 months', vaccines: ['MMR 1'] },
  { age: '12 months', vaccines: ['Hep A1'] },
  { age: '15 months', vaccines: ['PCV B1', 'MMR 2', 'Varicella 1'] },
  { age: '16–18 months', vaccines: ['DTaP/DTwP B1', 'Hib B1', 'IPV B1'] },
  { age: '18–19 months', vaccines: ['Varicella 2', 'Hep A2'] },
  { age: '2 years', vaccines: ['Influenza Vaccine (2 years)', 'MCV'] },
  { age: '3 years', vaccines: ['Influenza Vaccine (3 years)'] },
  { age: '4 years', vaccines: ['Influenza Vaccine (4 years)'] },
  { age: '4–5 years', vaccines: ['IPV B2', 'DTaP/DTwP B2', 'MMR 3'] },
  { age: '5 years', vaccines: ['Influenza Vaccine (5 years)'] },
  { age: '6 years', vaccines: ['Influenza Vaccine (6 years)'] },
  { age: '7 years', vaccines: ['Influenza Vaccine (7 years)'] },
  { age: '8 years', vaccines: ['Influenza Vaccine (8 years)'] },
  { age: '9–14 years', vaccines: ['Tdap/Td', 'HPV 1 (9–14 years)', 'HPV 2 (9–14 years)'] },
  { age: '15–18 years', vaccines: ['HPV 1 (15–18 years)', 'HPV 2 (15–18 years)', 'HPV 3 (15–18 years)'] },
];

/** Card age group for a vaccine name ('' when it isn't on the card). */
export function vaccineAge(vaccine: string | null | undefined): string {
  if (!vaccine) return '';
  return VACCINE_GROUPS.find((g) => g.vaccines.includes(vaccine))?.age ?? '';
}

const str = (v: unknown): string | null => {
  const s = v == null ? '' : String(v).trim();
  return s || null;
};

/** Saved JSON string (or array) → clean entries. Older rows (vaccine + date only) still load. */
export function parseVaccinations(value: unknown): VaccinationEntry[] {
  let list: unknown = value;
  if (typeof value === 'string') {
    if (!value.trim()) return [];
    try { list = JSON.parse(value); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((v: any) => {
      const vaccine = String(v?.vaccine ?? '').trim();
      return {
        vaccine,
        age: str(v?.age) ?? (vaccineAge(vaccine) || null),
        dueDate: str(v?.dueDate),
        givenOn: str(v?.givenOn),
        brand: str(v?.brand),
        batchNo: str(v?.batchNo),
        expiry: str(v?.expiry),
        signedBy: str(v?.signedBy),
      };
    })
    .filter((v) => v.vaccine);
}

/** "1 week" / "3 months" / custom "10 days", "2 weeks" → days to add, or null if it isn't a period. */
function periodToDate(period: string, from: Date): Date | null {
  const m = period.trim().toLowerCase().match(/^(\d+)\s*(day|days|d|week|weeks|wk|wks|w|month|months|mo|m|year|years|yr|yrs|y)$/);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2][0];
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  if (unit === 'd') d.setDate(d.getDate() + n);
  else if (unit === 'w') d.setDate(d.getDate() + n * 7);
  else if (unit === 'm') d.setMonth(d.getMonth() + n);
  else d.setFullYear(d.getFullYear() + n);
  return d;
}

/** Review date for a follow-up period counted from the visit date (YYYY-MM-DD or Date). */
export function followUpDueDate(followUp: string | null | undefined, visitDate: string | Date | null | undefined): Date | null {
  if (!followUp) return null;
  const iso = String(followUp).trim().match(ISO_DAY);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const base = visitDate ? new Date(visitDate) : new Date();
  if (isNaN(base.getTime())) return null;
  return periodToDate(followUp, base);
}

const fmt = (d: Date, withYear: boolean) =>
  d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });

/** Print line: "Review after 1 week (on 19 Dec 2026)"; custom text that isn't a period prints as typed. */
export function followUpPrintText(followUp: string | null | undefined, visitDate?: string | Date | null): string {
  if (!followUp) return '';
  const due = followUpDueDate(followUp, visitDate);
  if (due && isFollowUpDate(followUp)) return `Review on ${fmt(due, true)}`;
  return due ? `Review after ${followUp} (on ${fmt(due, true)})` : `Review: ${followUp}`;
}

/** Today's list label: "Review: 1 week (19 Dec)". */
export function followUpShortLabel(followUp: string | null | undefined, visitDate?: string | Date | null): string {
  if (!followUp) return '';
  const due = followUpDueDate(followUp, visitDate);
  if (due && isFollowUpDate(followUp)) return `Review: ${fmt(due, false)}`;
  return due ? `Review: ${followUp} (${fmt(due, false)})` : `Review: ${followUp}`;
}

/** 'YYYY-MM-DD' → '12 Dec 2026'; 'YYYY-MM' → 'Dec 2026'; blank → '—'. */
function printDate(v: string | null | undefined): string {
  const m = String(v ?? '').match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (!m) return '—';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, m[3] ? Number(m[3]) : 1);
  return m[3] ? fmt(d, true) : d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

/** Header + rows for the printed vaccination table (same columns as the card). */
export const VACCINATION_PRINT_COLUMNS = ['Age', 'Vaccine', 'Due date', 'Given on', 'Brand', 'Batch / Expiry', 'Signed by'];

export function vaccinationPrintRows(entries: VaccinationEntry[]): string[][] {
  return entries.map((v) => {
    const batch = [v.batchNo, v.expiry ? `Exp ${printDate(v.expiry)}` : ''].filter(Boolean).join(' · ');
    return [
      v.age || vaccineAge(v.vaccine) || '—',
      v.vaccine,
      printDate(v.dueDate),
      printDate(v.givenOn),
      v.brand || '—',
      batch || '—',
      v.signedBy || '—',
    ];
  });
}
