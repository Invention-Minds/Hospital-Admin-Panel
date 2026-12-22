import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NurseOrder, NurseOrderService } from '../../services/nurse-order.service';

/**
 * Doctor's Approvals: medicines nurses entered on the doctor's behalf (IPD and
 * ER). They are already in effect; the doctor approves (signs) or rejects
 * (stops it and tells the nurse). Only the named doctor sees them — the API
 * scopes the list to the caller's doctor profile.
 */
@Component({
  selector: 'app-approvals',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './approvals.component.html',
  styleUrls: ['./approvals.component.css'],
})
export class ApprovalsComponent implements OnInit {
  tab: 'pending' | 'decided' = 'pending';
  rows: NurseOrder[] = [];
  loading = true;
  error = '';
  busy = false;
  selected = new Set<string>();

  rejecting: NurseOrder | null = null;
  rejectReason = '';
  rejectError = '';

  constructor(private api: NurseOrderService) {}

  ngOnInit(): void {
    this.load();
  }

  setTab(t: 'pending' | 'decided'): void {
    if (this.tab === t) return;
    this.tab = t;
    this.load();
  }

  load(): void {
    this.loading = true;
    this.error = '';
    this.selected.clear();
    this.api.approvals(this.tab).subscribe({
      next: (r) => {
        this.rows = r;
        this.loading = false;
      },
      error: (e) => {
        this.error = e?.status === 403 ? 'Approvals are for doctors. Your login is not linked to a doctor profile.' : e?.error?.error || 'Could not load approvals.';
        this.loading = false;
      },
    });
  }

  get overdueCount(): number {
    return this.rows.filter((r) => r.overdue).length;
  }

  get allSelected(): boolean {
    return this.rows.length > 0 && this.selected.size === this.rows.length;
  }

  toggle(id: string): void {
    if (this.selected.has(id)) this.selected.delete(id);
    else this.selected.add(id);
  }

  toggleAll(): void {
    if (this.allSelected) this.selected.clear();
    else this.rows.forEach((r) => this.selected.add(r.id));
  }

  approve(r: NurseOrder): void {
    this.busy = true;
    this.api.approve(r.id).subscribe({
      next: () => this.afterChange(),
      error: (e) => this.fail(e),
    });
  }

  approveSelected(): void {
    if (!this.selected.size) return;
    this.busy = true;
    this.api.approveMany([...this.selected]).subscribe({
      next: (res) => {
        const failed = res.results.filter((x) => !x.ok);
        if (failed.length) this.error = `${res.approved} approved, ${failed.length} not: ${failed[0].error ?? 'error'}`;
        this.afterChange(!failed.length);
      },
      error: (e) => this.fail(e),
    });
  }

  openReject(r: NurseOrder): void {
    this.rejecting = r;
    this.rejectReason = '';
    this.rejectError = '';
  }

  confirmReject(): void {
    if (!this.rejecting) return;
    const reason = this.rejectReason.trim();
    if (!reason) {
      this.rejectError = 'Say why, so the nurse knows what to do.';
      return;
    }
    this.busy = true;
    this.api.reject(this.rejecting.id, reason).subscribe({
      next: () => {
        this.rejecting = null;
        this.afterChange();
      },
      error: (e) => {
        this.busy = false;
        this.rejectError = e?.error?.error || 'Could not reject.';
      },
    });
  }

  private afterChange(clearError = true): void {
    this.busy = false;
    if (clearError) this.error = '';
    this.load();
  }

  private fail(e: any): void {
    this.busy = false;
    this.error = e?.error?.error || 'Something went wrong.';
    this.load();
  }

  where(r: NurseOrder): string {
    return r.setting === 'er' ? 'ER' : 'IPD';
  }
}
