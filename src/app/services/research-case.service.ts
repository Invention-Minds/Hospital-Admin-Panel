import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, of, shareReplay, catchError } from 'rxjs';
import { environment } from '../../environment/environment.prod';

// Research case studies — auto-built from research doctors' OPD visits,
// follow-ups and admissions. Backend: src/api/research-case.

export type CaseStatus = 'ONGOING' | 'READY' | 'FINAL' | 'DISMISSED';
export type CaseOutcome = 'IMPROVED' | 'SAME' | 'WORSE' | 'LOST_TO_FOLLOWUP' | 'DISCHARGED' | 'EXPIRED' | 'UNKNOWN';

export interface IcdCode { code: string; description: string; match?: 'code' | 'term' }

export interface ResearchAccess {
  isResearchDoctor: boolean;
  isCommittee: boolean;
  isAdmin: boolean;
  doctorId: number | null;
  graceDays: number;
}

export interface ResearchCaseRow {
  id: string;
  doctorId: number;
  doctorName: string | null;
  department: string | null;
  patientKey?: string;
  ageBand: string | null;
  gender: string | null;
  status: CaseStatus;
  outcome: CaseOutcome | null;
  closeReason: string | null;
  startedAt: string;
  lastVisitAt: string;
  nextDueAt: string | null;
  closedAt: string | null;
  visitCount: number;
  title: string | null;
  diagnosisText: string | null;
  icdCodes: IcdCode[];
  aiStatus: 'NONE' | 'DRAFTED' | 'FAILED';
  finalizedAt: string | null;
  updatedAt: string;
  sections?: Record<string, string>;
}

export interface TimelineEntry {
  day: number;
  type: 'OPD' | 'IPD_ADMISSION' | 'IPD_NOTE' | 'DISCHARGE';
  title: string;
  items: { label: string; value: string }[];
}

export interface ResearchCaseDetail extends ResearchCaseRow {
  canEdit: boolean;
  finalizedBy: string | null;
  lastEditedBy: string | null;
  sections: Record<string, string>;
  icdSuggestions: IcdCode[];
  aiDraftedAt: string | null;
  aiModel: string | null;
  aiError?: string | null;
  timeline: TimelineEntry[];
  sectionKeys: string[];
  outcomes: CaseOutcome[];
}

export interface ResearchDashboard {
  counts: { ongoing: number; ready: number; final: number; dismissed: number };
  ready: ResearchCaseRow[];
  ongoing: ResearchCaseRow[];
  byIcd: { code: string; description: string; count: number }[];
  graceDays: number;
}

export const SECTION_LABELS: Record<string, string> = {
  presentation: 'Presenting complaint',
  history: 'History',
  examination: 'Examination',
  investigations: 'Investigations',
  diagnosis: 'Diagnosis',
  treatment: 'Treatment',
  progress: 'Progress',
  outcome: 'Outcome',
  followUp: 'Follow-up',
  discussion: 'Discussion',
  learningPoints: 'Learning points',
};

export const OUTCOME_LABELS: Record<string, string> = {
  IMPROVED: 'Improved',
  SAME: 'No change',
  WORSE: 'Worsened',
  LOST_TO_FOLLOWUP: 'Lost to follow-up',
  DISCHARGED: 'Discharged',
  EXPIRED: 'Expired',
  UNKNOWN: 'Not known',
};

export const STATUS_LABELS: Record<string, string> = {
  ONGOING: 'Ongoing',
  READY: 'Ready for review',
  FINAL: 'Final',
  DISMISSED: 'Dismissed',
};

export const CLOSE_REASON_LABELS: Record<string, string> = {
  NO_FURTHER_FOLLOWUP: 'Follow-up completed',
  FOLLOWUP_MISSED: 'Did not return for follow-up',
  DISCHARGED: 'Closed at discharge',
  MANUAL: 'Closed by doctor',
};

@Injectable({ providedIn: 'root' })
export class ResearchCaseService {
  private base = `${environment.apiUrl}/research-cases`;
  private me$?: Observable<ResearchAccess>;
  private meFor = '';

  constructor(private http: HttpClient) {}

  /** Cached per logged-in user; a failure (e.g. module not deployed) means "no access". */
  me(): Observable<ResearchAccess> {
    const who = typeof window !== 'undefined' && window.localStorage ? localStorage.getItem('username') || '' : '';
    if (!who) return of({ isResearchDoctor: false, isCommittee: false, isAdmin: false, doctorId: null, graceDays: 7 });
    if (who !== this.meFor) { this.me$ = undefined; this.meFor = who; }
    if (!this.me$) {
      this.me$ = this.http.get<ResearchAccess>(`${this.base}/me`).pipe(
        catchError(() => of({ isResearchDoctor: false, isCommittee: false, isAdmin: false, doctorId: null, graceDays: 7 })),
        shareReplay(1),
      );
    }
    return this.me$;
  }

  resetMe(): void { this.me$ = undefined; }

  dashboard(refresh = false): Observable<ResearchDashboard> {
    return this.http.get<ResearchDashboard>(`${this.base}/dashboard`, { params: refresh ? { refresh: '1' } : {} });
  }

  list(f: { scope?: 'research' | 'committee'; status?: string; outcome?: string; icd?: string; q?: string; from?: string; to?: string; department?: string; doctorId?: number | null; page?: number; pageSize?: number; full?: boolean }):
    Observable<{ total: number; page: number; pageSize: number; items: ResearchCaseRow[] }> {
    let p = new HttpParams();
    for (const [k, v] of Object.entries(f)) {
      if (v === undefined || v === null || v === '' || v === false) continue;
      p = p.set(k, k === 'full' ? '1' : String(v));
    }
    return this.http.get<{ total: number; page: number; pageSize: number; items: ResearchCaseRow[] }>(`${this.base}/cases`, { params: p });
  }

  get(id: string): Observable<ResearchCaseDetail> {
    return this.http.get<ResearchCaseDetail>(`${this.base}/cases/${id}`);
  }

  update(id: string, body: { title?: string; sections?: Record<string, string>; icdCodes?: IcdCode[]; outcome?: string }): Observable<{ ok: boolean }> {
    return this.http.put<{ ok: boolean }>(`${this.base}/cases/${id}`, body);
  }

  generate(id: string, overwrite = false): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>(`${this.base}/cases/${id}/generate`, { overwrite });
  }

  finalize(id: string) { return this.http.post<{ ok: boolean }>(`${this.base}/cases/${id}/finalize`, {}); }
  dismiss(id: string) { return this.http.post<{ ok: boolean }>(`${this.base}/cases/${id}/dismiss`, {}); }
  reopen(id: string) { return this.http.post<{ ok: boolean }>(`${this.base}/cases/${id}/reopen`, {}); }

  unlinkedVisits(q = ''): Observable<{ id: number; name: string | null; uhId: string | null; age: string | null; gender: string | null; date: string; diagnosis: string; doctor: string | null; department: string | null }[]> {
    return this.http.get<any[]>(`${this.base}/visits`, { params: q ? { q } : {} });
  }

  createFromVisit(assessmentId: number): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`${this.base}/cases`, { assessmentId });
  }

  // Admin
  access(): Observable<{ doctors: { id: number; name: string; departmentName: string; isResearchDoctor: boolean; researchEnabledAt: string | null; userId: number | null }[]; committee: { id: number; username: string; fullName: string | null; role: string; subAdminType: string | null; isResearchCommittee: boolean; isActive: boolean }[] }> {
    return this.http.get<any>(`${this.base}/access`);
  }
  searchUsers(q: string): Observable<{ id: number; username: string; fullName: string | null; role: string; subAdminType: string | null; isResearchCommittee: boolean }[]> {
    return this.http.get<any[]>(`${this.base}/access/users`, { params: { q } });
  }
  setResearchDoctor(id: number, enabled: boolean) { return this.http.put<{ ok: boolean }>(`${this.base}/access/doctor/${id}`, { enabled }); }
  setCommitteeMember(id: number, enabled: boolean) { return this.http.put<{ ok: boolean }>(`${this.base}/access/user/${id}`, { enabled }); }
}
