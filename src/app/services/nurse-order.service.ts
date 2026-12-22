import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../environment/environment.prod';

// Medicines a doctor told a nurse to give, entered by the nurse, waiting for
// the doctor's approval. Backend: src/api/nurse-orders.

export type NurseOrderStatus = 'pending' | 'approved' | 'rejected';

export interface NurseOrder {
  id: string;
  setting: 'ipd' | 'er';
  admissionId: string | null;
  emergencyId: number | null;
  patientLabel: string | null;
  doctorId: number;
  doctorName: string;
  enteredBy: string;
  enteredAt: string;
  drug: string;
  dose: string;
  route: string;
  frequency: string | null;
  duration: string | null;
  instructions: string | null;
  status: NurseOrderStatus;
  decidedAt: string | null;
  decidedBy: string | null;
  rejectReason: string | null;
  overdue: boolean;
}

@Injectable({ providedIn: 'root' })
export class NurseOrderService {
  private base = `${environment.apiUrl}/nurse-orders`;

  constructor(private http: HttpClient) {}

  approvals(status: 'pending' | 'decided' = 'pending'): Observable<NurseOrder[]> {
    return this.http
      .get<{ data: NurseOrder[] }>(`${this.base}/approvals`, { params: new HttpParams().set('status', status) })
      .pipe(map((r) => r.data));
  }

  count(): Observable<{ pending: number; overdue: number }> {
    return this.http.get<{ data: { pending: number; overdue: number } }>(`${this.base}/approvals/count`).pipe(map((r) => r.data));
  }

  approve(id: string): Observable<unknown> {
    return this.http.post(`${this.base}/${id}/approve`, {});
  }

  approveMany(ids: string[]): Observable<{ approved: number; results: Array<{ id: string; ok: boolean; error?: string }> }> {
    return this.http.post<{ data: any }>(`${this.base}/approve-many`, { ids }).pipe(map((r) => r.data));
  }

  reject(id: string, reason: string): Observable<unknown> {
    return this.http.post(`${this.base}/${id}/reject`, { reason });
  }
}
