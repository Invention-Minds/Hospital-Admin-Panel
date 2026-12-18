import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import * as FileSaver from 'file-saver';
import {
  ResearchAccess, ResearchCaseRow, ResearchCaseService,
  OUTCOME_LABELS, STATUS_LABELS, CLOSE_REASON_LABELS, SECTION_LABELS,
} from '../../services/research-case.service';
import { DownloadOtpService } from '../../shared/download-otp/download-otp.service';

type Tab = 'READY' | 'ONGOING' | 'FINAL' | 'DISMISSED' | 'ALL' | 'COMMITTEE';

@Component({
  selector: 'app-case-studies',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './case-studies.component.html',
  styleUrls: ['./case-studies.css'],
})
export class CaseStudiesComponent implements OnInit {
  me?: ResearchAccess;
  tab: Tab = 'READY';
  rows: ResearchCaseRow[] = [];
  total = 0;
  page = 1;
  pageSize = 25;
  loading = false;
  error = '';
  exporting = false;

  q = '';
  icd = '';
  department = '';
  outcome = '';
  from = '';
  to = '';

  // Start a case from a single visit
  showVisitPicker = false;
  visitQ = '';
  visits: { id: number; name: string | null; uhId: string | null; age: string | null; gender: string | null; date: string; diagnosis: string; doctor: string | null; department: string | null }[] = [];
  visitsLoading = false;

  outcomeLabels = OUTCOME_LABELS;
  statusLabels = STATUS_LABELS;
  closeLabels = CLOSE_REASON_LABELS;
  outcomeKeys = Object.keys(OUTCOME_LABELS);

  constructor(
    private svc: ResearchCaseService,
    private route: ActivatedRoute,
    private router: Router,
    private downloadOtp: DownloadOtpService,
  ) {}

  ngOnInit(): void {
    this.svc.me().subscribe((me) => {
      this.me = me;
      const qp = this.route.snapshot.queryParamMap;
      const st = qp.get('status') as Tab | null;
      if (qp.get('icd')) this.icd = qp.get('icd')!;
      if (me.isResearchDoctor) this.tab = st && ['READY', 'ONGOING', 'FINAL', 'DISMISSED', 'ALL'].includes(st) ? st : 'READY';
      else if (me.isCommittee) this.tab = 'COMMITTEE';
      if (me.isResearchDoctor || me.isCommittee) this.load();
    });
  }

  get isCommitteeTab(): boolean { return this.tab === 'COMMITTEE'; }

  setTab(t: Tab): void {
    this.tab = t;
    this.page = 1;
    this.load();
  }

  private filters(full = false) {
    return {
      scope: this.isCommitteeTab ? 'committee' as const : 'research' as const,
      status: this.isCommitteeTab || this.tab === 'ALL' ? '' : this.tab,
      q: this.q.trim(), icd: this.icd.trim(), department: this.department.trim(), outcome: this.outcome, from: this.from, to: this.to,
      page: full ? 1 : this.page, pageSize: full ? 2000 : this.pageSize, full,
    };
  }

  load(): void {
    this.loading = true;
    this.error = '';
    this.svc.list(this.filters()).subscribe({
      next: (r) => { this.rows = r.items; this.total = r.total; this.loading = false; },
      error: (e) => { this.error = e?.error?.error || 'Could not load case studies'; this.loading = false; },
    });
  }

  search(): void { this.page = 1; this.load(); }
  clear(): void { this.q = ''; this.icd = ''; this.department = ''; this.outcome = ''; this.from = ''; this.to = ''; this.search(); }

  get pages(): number { return Math.max(1, Math.ceil(this.total / this.pageSize)); }
  go(p: number): void { if (p >= 1 && p <= this.pages) { this.page = p; this.load(); } }

  open(r: ResearchCaseRow): void { this.router.navigate(['/case-studies', r.id]); }

  icdText(r: ResearchCaseRow): string { return r.icdCodes.map((c) => c.code).join(', '); }

  // ── Start from a visit ──
  openVisitPicker(): void {
    this.showVisitPicker = true;
    this.visits = [];
    this.visitQ = '';
  }
  loadVisits(): void {
    this.visitsLoading = true;
    this.svc.unlinkedVisits(this.visitQ.trim()).subscribe({
      next: (v) => { this.visits = v; this.visitsLoading = false; },
      error: () => { this.visits = []; this.visitsLoading = false; },
    });
  }
  startFromVisit(id: number): void {
    this.svc.createFromVisit(id).subscribe({
      next: (r) => { this.showVisitPicker = false; this.router.navigate(['/case-studies', r.id]); },
      error: (e) => { this.error = e?.error?.error || 'Could not create the case study'; this.showVisitPicker = false; },
    });
  }

  // ── Excel export (de-identified) ──
  async exportExcel(): Promise<void> {
    if (!(await this.downloadOtp.verify('Research case studies (Excel)'))) return;
    this.exporting = true;
    this.svc.list(this.filters(true)).subscribe({
      next: async (r) => {
        try {
          const { Workbook } = await import('exceljs');
          const wb = new Workbook();
          const ws = wb.addWorksheet('Case studies');
          const sectionKeys = Object.keys(SECTION_LABELS);
          ws.columns = [
            { header: 'No.', key: 'no', width: 6 },
            { header: 'Title', key: 'title', width: 40 },
            { header: 'Doctor', key: 'doctor', width: 22 },
            { header: 'Department', key: 'department', width: 20 },
            { header: 'Age band', key: 'ageBand', width: 10 },
            { header: 'Gender', key: 'gender', width: 10 },
            { header: 'ICD codes', key: 'icd', width: 30 },
            { header: 'Diagnosis (as written)', key: 'diagnosis', width: 30 },
            { header: 'Outcome', key: 'outcome', width: 16 },
            { header: 'How it closed', key: 'closed', width: 22 },
            { header: 'Visits', key: 'visits', width: 8 },
            { header: 'Duration (days)', key: 'days', width: 12 },
            { header: 'Status', key: 'status', width: 14 },
            ...sectionKeys.map((k) => ({ header: SECTION_LABELS[k], key: `s_${k}`, width: 40 })),
          ];
          ws.getRow(1).font = { bold: true };
          r.items.forEach((c, i) => {
            const days = c.closedAt ? Math.round((+new Date(c.closedAt) - +new Date(c.startedAt)) / 86400000) : '';
            ws.addRow({
              no: i + 1, title: c.title || '', doctor: c.doctorName || '', department: c.department || '',
              ageBand: c.ageBand || '', gender: c.gender || '',
              icd: c.icdCodes.map((x) => `${x.code} ${x.description}`).join('; '),
              diagnosis: c.diagnosisText || '', outcome: OUTCOME_LABELS[c.outcome || 'UNKNOWN'],
              closed: CLOSE_REASON_LABELS[c.closeReason || ''] || '', visits: c.visitCount, days,
              status: STATUS_LABELS[c.status],
              ...Object.fromEntries(sectionKeys.map((k) => [`s_${k}`, c.sections?.[k] || ''])),
            });
          });
          ws.getColumn('title').alignment = { wrapText: true, vertical: 'top' };
          const buf = await wb.xlsx.writeBuffer();
          FileSaver.saveAs(new Blob([buf]), `Case_Studies_${new Date().toISOString().slice(0, 10)}.xlsx`);
        } finally {
          this.exporting = false;
        }
      },
      error: (e) => { this.error = e?.error?.error || 'Export failed'; this.exporting = false; },
    });
  }
}
