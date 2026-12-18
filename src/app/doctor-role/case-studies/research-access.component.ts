import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged, switchMap, of, catchError } from 'rxjs';
import { ResearchCaseService } from '../../services/research-case.service';

/** Admin: choose research doctors and research committee members. */
@Component({
  selector: 'app-research-access',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './research-access.component.html',
  styleUrls: ['./case-studies.css'],
})
export class ResearchAccessComponent implements OnInit {
  doctors: { id: number; name: string; departmentName: string; isResearchDoctor: boolean; researchEnabledAt: string | null; userId: number | null }[] = [];
  committee: { id: number; username: string; fullName: string | null; role: string; subAdminType: string | null; isResearchCommittee: boolean; isActive: boolean }[] = [];
  doctorQ = '';
  showOnlyResearch = false;
  userQ = '';
  userResults: { id: number; username: string; fullName: string | null; role: string; subAdminType: string | null; isResearchCommittee: boolean }[] = [];
  loading = true;
  error = '';
  saving: Record<string, boolean> = {};
  private userSearch$ = new Subject<string>();

  constructor(private svc: ResearchCaseService) {}

  ngOnInit(): void {
    this.userSearch$.pipe(
      debounceTime(250),
      distinctUntilChanged(),
      switchMap((q) => (q.trim().length < 2 ? of([]) : this.svc.searchUsers(q.trim()).pipe(catchError(() => of([]))))),
    ).subscribe((r) => (this.userResults = r));
    this.load();
  }

  load(): void {
    this.loading = true;
    this.svc.access().subscribe({
      next: (r) => { this.doctors = r.doctors; this.committee = r.committee; this.loading = false; },
      error: (e) => { this.error = e?.error?.error || 'Could not load research access'; this.loading = false; },
    });
  }

  get filteredDoctors() {
    const q = this.doctorQ.trim().toLowerCase();
    return this.doctors.filter((d) =>
      (!this.showOnlyResearch || d.isResearchDoctor) &&
      (!q || d.name.toLowerCase().includes(q) || (d.departmentName || '').toLowerCase().includes(q)));
  }
  get researchCount(): number { return this.doctors.filter((d) => d.isResearchDoctor).length; }

  toggleDoctor(d: { id: number; isResearchDoctor: boolean; researchEnabledAt: string | null }): void {
    const enabled = !d.isResearchDoctor;
    this.saving['d' + d.id] = true;
    this.svc.setResearchDoctor(d.id, enabled).subscribe({
      next: () => {
        d.isResearchDoctor = enabled;
        if (enabled && !d.researchEnabledAt) d.researchEnabledAt = new Date().toISOString();
        this.saving['d' + d.id] = false;
        this.svc.resetMe();
      },
      error: (e) => { this.error = e?.error?.error || 'Could not update'; this.saving['d' + d.id] = false; },
    });
  }

  onUserQuery(q: string): void { this.userSearch$.next(q); }

  setMember(id: number, enabled: boolean): void {
    this.saving['u' + id] = true;
    this.svc.setCommitteeMember(id, enabled).subscribe({
      next: () => { this.saving['u' + id] = false; this.userQ = ''; this.userResults = []; this.svc.resetMe(); this.load(); },
      error: (e) => { this.error = e?.error?.error || 'Could not update'; this.saving['u' + id] = false; },
    });
  }
}
