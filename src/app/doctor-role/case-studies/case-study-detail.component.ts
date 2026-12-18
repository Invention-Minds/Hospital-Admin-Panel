import { Component, Inject, OnDestroy, OnInit, PLATFORM_ID } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { Subject, Subscription, debounceTime, distinctUntilChanged, switchMap, of, catchError, map } from 'rxjs';
import {
  IcdCode, ResearchCaseDetail, ResearchCaseService,
  OUTCOME_LABELS, STATUS_LABELS, CLOSE_REASON_LABELS, SECTION_LABELS,
} from '../../services/research-case.service';
import { DiagnosisCodeMasterService } from '../../services/diagnosis-code-master.service';

@Component({
  selector: 'app-case-study-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './case-study-detail.component.html',
  styleUrls: ['./case-studies.css'],
})
export class CaseStudyDetailComponent implements OnInit, OnDestroy {
  c?: ResearchCaseDetail;
  loading = true;
  error = '';
  notice = '';
  busy = '';
  dirty = false;

  title = '';
  sections: Record<string, string> = {};
  icdCodes: IcdCode[] = [];
  outcome = '';

  icdQuery = '';
  icdResults: IcdCode[] = [];
  private icdSearch$ = new Subject<string>();
  private sub?: Subscription;

  sectionLabels = SECTION_LABELS;
  outcomeLabels = OUTCOME_LABELS;
  statusLabels = STATUS_LABELS;
  closeLabels = CLOSE_REASON_LABELS;

  constructor(
    private svc: ResearchCaseService,
    private icdSvc: DiagnosisCodeMasterService,
    private route: ActivatedRoute,
    private router: Router,
    @Inject(PLATFORM_ID) private platformId: object,
  ) {}

  get id(): string { return this.route.snapshot.paramMap.get('id') || ''; }
  get editable(): boolean { return !!this.c?.canEdit && (this.c.status === 'READY' || this.c.status === 'ONGOING'); }
  get sectionKeys(): string[] { return this.c?.sectionKeys?.length ? this.c.sectionKeys : Object.keys(SECTION_LABELS); }
  get hasWriteUp(): boolean { return this.sectionKeys.some((k) => (this.sections[k] || '').trim()); }
  get suggestions(): IcdCode[] {
    const have = new Set(this.icdCodes.map((x) => x.code));
    return (this.c?.icdSuggestions || []).filter((s) => !have.has(s.code));
  }

  ngOnInit(): void {
    this.sub = this.icdSearch$.pipe(
      debounceTime(250),
      distinctUntilChanged(),
      switchMap((q) => q.trim().length < 2
        ? of([] as IcdCode[])
        : this.icdSvc.list({ category: 'icd', search: q.trim(), limit: 20 }).pipe(
            map((r) => r.data.map((d) => ({ code: d.code, description: d.description }))),
            catchError(() => of([] as IcdCode[])),
          )),
    ).subscribe((r) => (this.icdResults = r));
    this.load();
  }

  ngOnDestroy(): void { this.sub?.unsubscribe(); }

  load(): void {
    this.loading = true;
    this.svc.get(this.id).subscribe({
      next: (c) => {
        this.c = c;
        this.title = c.title || '';
        this.sections = { ...c.sections };
        this.icdCodes = [...c.icdCodes];
        this.outcome = c.outcome || 'UNKNOWN';
        this.dirty = false;
        this.loading = false;
      },
      error: (e) => { this.error = e?.error?.error || 'Could not load the case study'; this.loading = false; },
    });
  }

  mark(): void { this.dirty = true; this.notice = ''; }

  onIcdQuery(q: string): void { this.icdSearch$.next(q); }
  addIcd(x: IcdCode): void {
    if (!this.icdCodes.some((i) => i.code === x.code)) this.icdCodes.push({ code: x.code, description: x.description });
    this.icdQuery = '';
    this.icdResults = [];
    this.mark();
  }
  removeIcd(code: string): void { this.icdCodes = this.icdCodes.filter((i) => i.code !== code); this.mark(); }

  save(after?: () => void): void {
    if (!this.c) return;
    this.busy = 'save';
    this.error = '';
    this.svc.update(this.c.id, { title: this.title, sections: this.sections, icdCodes: this.icdCodes, outcome: this.outcome }).subscribe({
      next: () => {
        this.busy = '';
        this.dirty = false;
        if (after) after(); else { this.notice = 'Saved'; }
      },
      error: (e) => { this.busy = ''; this.error = e?.error?.error || 'Could not save'; },
    });
  }

  generate(overwrite: boolean): void {
    if (!this.c) return;
    if (overwrite && this.hasWriteUp && !confirm('Replace the current write-up with a fresh AI draft? Your edits to the sections will be lost.')) return;
    if (this.c.status === 'ONGOING' && !confirm('This closes the case now (the patient is still in follow-up) and writes the case study from the visits so far. Continue?')) return;
    const run = () => {
      this.busy = 'generate';
      this.error = '';
      this.svc.generate(this.c!.id, overwrite).subscribe({
        next: () => { this.busy = ''; this.notice = 'AI draft ready — please review every section'; this.load(); },
        error: (e) => { this.busy = ''; this.error = e?.error?.error || 'AI draft failed'; },
      });
    };
    // Keep the doctor's unsaved edits: save first, then draft only the empty sections.
    if (this.dirty && !overwrite) this.save(run); else run();
  }

  finalize(): void {
    if (!this.c) return;
    if (!this.icdCodes.length) { this.error = 'Add at least one ICD code before finalising'; return; }
    if (!confirm('Mark this case study as final? It becomes visible to the research committee.')) return;
    this.save(() => {
      this.busy = 'finalize';
      this.svc.finalize(this.c!.id).subscribe({
        next: () => { this.busy = ''; this.notice = 'Case study finalised'; this.load(); },
        error: (e) => { this.busy = ''; this.error = e?.error?.error || 'Could not finalise'; },
      });
    });
  }

  dismiss(): void {
    if (!this.c || !confirm('Dismiss this case study? You can reopen it later from the Dismissed tab.')) return;
    this.busy = 'dismiss';
    this.svc.dismiss(this.c.id).subscribe({
      next: () => { this.busy = ''; this.router.navigate(['/case-studies']); },
      error: (e) => { this.busy = ''; this.error = e?.error?.error || 'Could not dismiss'; },
    });
  }

  reopen(): void {
    if (!this.c) return;
    this.busy = 'reopen';
    this.svc.reopen(this.c.id).subscribe({
      next: () => { this.busy = ''; this.notice = 'Reopened for editing'; this.load(); },
      error: (e) => { this.busy = ''; this.error = e?.error?.error || 'Could not reopen'; },
    });
  }

  print(): void {
    if (isPlatformBrowser(this.platformId)) window.print();
  }
}
