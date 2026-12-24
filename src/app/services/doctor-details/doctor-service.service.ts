import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Doctor } from '../../models/doctor.model';
import { Department } from '../../models/department.model';
import { environment } from '../../../environment/environment.prod';

export interface DoctorChangeLogEntry {
  id: string;
  at: string;
  action: string;
  doctorId: number;
  doctorName: string;
  summary: string;
  changes: { field: string; from: string | null; to: string | null }[];
  details: Record<string, any>;
  affectedBookings: number;
  doneBy: string;
}

/** One doctor's arrival today: when, and who marked it ("Name (Job title)"). */
export interface DoctorArrival {
  doctorId: number;
  arrivedAt: string;
  markedBy: string | null;
  markedByLabel: string | null;
  /** Today-only room; null = the doctor's usual room. */
  roomNo?: string | null;
  /** Set once the doctor ended consultation for the day. */
  endedAt?: string | null;
  endedBy?: string | null;
}

/** Room hand-over options for Mark arrived (see POST /attendance/mark). */
export interface MarkArrivedOptions {
  roomNo?: string;
  roomScope?: 'today' | 'permanent';
  /** End this doctor's day first — they are in the room being taken. */
  endDoctorId?: number;
}

export interface DoctorChangeLogPage {
  data: DoctorChangeLogEntry[];
  total: number;
  page: number;
  limit: number;
  from: string;
  to: string;
}

@Injectable({
  providedIn: 'root',
})
export class DoctorServiceService {
  private doctors: Doctor[] = []; // Cache to store doctors locally
  private apiUrl = `${environment.apiUrl}`; // Replace with your actual backend URL

  // BehaviorSubject for managing doctor state across components
  private doctorSubject = new BehaviorSubject<Doctor | null>(null);
  doctor$ = this.doctorSubject.asObservable();

  constructor(private http: HttpClient) { }

  // Sets the selected doctor to the BehaviorSubject
  setDoctor(doctor: Doctor): void {
    this.doctorSubject.next(doctor);
  }

  addOrUpdateExtraSlot(extraSlotData: any): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/extraslot-count/add`, extraSlotData);
  }

  // Delete a doctor
  deleteDoctor(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/doctors/${id}`);
  }

  deactivateDoctor(id: number): Observable<any> {
    return this.http.patch<any>(`${this.apiUrl}/doctors/${id}/deactivate`, {});
  }

  activateDoctor(id: number): Observable<any> {
    return this.http.patch<any>(`${this.apiUrl}/doctors/${id}/activate`, {});
  }

  /** Doctor Updates page — who changed which doctor, and when. */
  getDoctorChangeLog(filters: { from: string; to: string; doctorId?: number | null; action?: string | null; page: number; limit: number }): Observable<DoctorChangeLogPage> {
    let params = new HttpParams()
      .set('from', filters.from)
      .set('to', filters.to)
      .set('page', String(filters.page))
      .set('limit', String(filters.limit));
    if (filters.doctorId) params = params.set('doctorId', String(filters.doctorId));
    if (filters.action) params = params.set('action', filters.action);
    return this.http.get<DoctorChangeLogPage>(`${this.apiUrl}/doctors/change-log`, { params });
  }
  // Get all doctors
  // getDoctors(): Observable<Doctor[]> {
  //   return this.http.get<Doctor[]>(`${this.apiUrl}/doctors`);
  // }
  getDoctors(date?: string): Observable<Doctor[]> {
    let url = `${this.apiUrl}/doctors`;
    if (date) {
      url += `?date=${date}`;
    }
    return this.http.get<Doctor[]>(url);
  }

  getActiveDoctors(date?: string): Observable<Doctor[]> {
    let url = `${this.apiUrl}/doctors/active-doctors`;
    if (date) {
      url += `?date=${date}`;
    }
    return this.http.get<Doctor[]>(url);
  }

  getInactiveDoctors(): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/doctors/inactive-doctors`);
  }


  getAllDoctors(date?: string): Observable<Doctor[]> {
    let url = `${this.apiUrl}/doctors/get-doctor-details`;
    if (date) {
      url += `?date=${date}`;
    }
    return this.http.get<Doctor[]>(url);
  }

  // Paged + filtered doctor details for the Doctor Availability board
  getDoctorsPaged(date: string, page: number, limit: number, department: string, search: string): Observable<{
    doctors: Doctor[];
    total: number;
    page: number;
    totalPages: number;
    allDoctors: { id: number; name: string }[];
  }> {
    const params = new HttpParams()
      .set('date', date)
      .set('page', page)
      .set('limit', limit)
      .set('department', department)
      .set('search', search);
    return this.http.get<{
      doctors: Doctor[];
      total: number;
      page: number;
      totalPages: number;
      allDoctors: { id: number; name: string }[];
    }>(`${this.apiUrl}/doctors/get-doctor-details-paged`, { params });
  }

  getFutureBookedSlotDuration(doctorId: string, date: string): Observable<any> {
    const params = new HttpParams().set('doctorId', doctorId)
      .set('date', date);
    return this.http.get(`${this.apiUrl}/doctors/futureslotsForSlotDuration`, { params });
  }

  getFutureBookedSlots(doctorId: string, date: string, individualAvailability: boolean = false, dayOfWeek?: number): Observable<any> {
    let params = new HttpParams()
      .set('doctorId', doctorId)
      .set('date', date)
      .set('individualAvailability', individualAvailability.toString()); // Add individual availability flag

    // If individual availability is true, also add the day of the week
    if (individualAvailability && dayOfWeek !== undefined) {
      params = params.set('dayOfWeek', dayOfWeek);
    }

    return this.http.get(`${this.apiUrl}/doctors/futureBookedSlots`, { params });
  }


  // Create new doctor
  createDoctor(doctor: Doctor): Observable<Doctor> {
    return this.http.post<Doctor>(`${this.apiUrl}/doctors`, doctor);
  }

  // Update doctor details
  updateDoctor(doctor: Doctor): Observable<void> {
    return this.http.put<void>(`${this.apiUrl}/doctors/${doctor.id}`, doctor);
  }
  updateDoctorUserId(doctorId: number, userId: string): Observable<any> {
    return this.http.patch(`${this.apiUrl}/doctors/${doctorId}/user-id`, { userId });
  }
  updateDoctorRoom(doctorId: number, roomNo: string): Observable<any> {
    return this.http.put(`${this.apiUrl}/doctors/${doctorId}/room`, { roomNo });
  }

  // Get all departments
  getDepartments(): Observable<Department[]> {
    return this.http.get<Department[]>(`${this.apiUrl}/departments`);
  }
  getBookedSlots(doctorId: number, date: string): Observable<{ time: string; complete: boolean }[]> {
    const bookedSlotsUrl = `${this.apiUrl}/doctors/booked-slots?doctorId=${doctorId}&date=${date}`;
    return this.http.get<{ time: string; complete: boolean }[]>(bookedSlotsUrl);
  }
  // Method to mark a booked slot as complete
  markSlotAsComplete(doctorId: number, date: string, time: string, userId: string): Observable<any> {
    const markCompleteUrl = `${this.apiUrl}/doctors/mark-complete`;
    const body = { doctorId, date, time, userId };

    return this.http.post<any>(markCompleteUrl, body);
  }
  /**
   * Release a booked slot (POST /doctors/cancel-booked-slot).
   *
   * Pass `appointmentId` whenever the slot is being released on behalf of one
   * appointment — e.g. the old slot in a reschedule. Without it the backend can
   * only match on doctor/date/time and will remove every hold at that time,
   * including another patient's confirmed slot.
   */
  getCancelledSlots(doctorId: number, date: string, time: string, appointmentId?: number): Observable<any> {
    const bookingData = { doctorId, date, time, appointmentId };
    return this.http.post(`${environment.apiUrl}/doctors/cancel-booked-slot`, bookingData);
  }
  addUnavailableDates(doctorId: number, startDate: string, endDate: string, unavailableDates: string[], userId: string): Observable<any> {
    return this.http.post(`${this.apiUrl}/doctors/unavailable-dates`, {
      doctorId,
      startDate,
      endDate,
      unavailableDates,
      userId
    });
  }
  getUnavailableDates(doctorId: number): Observable<{ date: string }[]> {
    return this.http.get<{ date: string }[]>(`${this.apiUrl}/doctors/unavailable-dates?doctorId=${doctorId}`);
  }
  getDoctorDetails(doctorId: number): Observable<Doctor> {
    return this.http.get<Doctor>(`${this.apiUrl}/doctors/${doctorId}`);
  }

  // getUnavailableSlots(doctorId: number): Observable<{ date: string, time: string }[]> {
  //   return this.http.get<{ date: string, time: string }[]>(`${this.apiUrl}/doctors/${doctorId}/unavailableSlots`);
  // }
  getUnavailableSlots(doctorId: number): Observable<{ [date: string]: string[] }> {
    return this.http.get<{ [date: string]: string[] }>(`${this.apiUrl}/doctors/${doctorId}/unavailableSlots`);
  }



  addUnavailableSlots(doctorId: number, date: string, times: string[], userId: string): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/doctors/unavailableSlots`, { doctorId, date, times, userId });
  }


  markDatesAsAvailable(doctorId: number, startDate: string, endDate: string): Observable<any> {
    return this.http.patch(`${this.apiUrl}/doctors/${doctorId}/mark-available`, {
      startDate,
      endDate
    });
  }
  addExtraSlots(doctorId: number, date: string, time: string[], userId: string): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/doctors/add-extra-slots`, { doctorId, date, time, userId });
  }
  getExtraSlots(doctorId: number, date?: string): Observable<{ date: string; time: string }[]> {
    let url = `${this.apiUrl}/doctors/${doctorId}/extraSlots`;
    if (date) {
      url += `?date=${date}`;
    }
    return this.http.get<{ date: string; time: string }[]>(url);
  }
  getDoctorById(doctorId: number): Observable<Doctor> {
    return this.http.get<Doctor>(`${this.apiUrl}/doctors/${doctorId}`);
  }
  getDoctorByUserId(userId: number): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/doctors/get-doctor-by-userId/${userId}`);
  }

  // Daily doctor-arrival ("came today") — backed by a JSON file on the server, no DB.
  getTodayAttendance(): Observable<{ date: string; doctorIds: number[]; arrivals?: DoctorArrival[] }> {
    return this.http.get<{ date: string; doctorIds: number[]; arrivals?: DoctorArrival[] }>(`${this.apiUrl}/attendance/today`);
  }
  /** 409 { code: 'ROOM_OCCUPIED', room, occupiedBy: { doctorId, name } } when the room is taken. */
  markArrived(doctorId: number, options: MarkArrivedOptions = {}): Observable<{ date: string; doctorIds: number[] }> {
    return this.http.post<{ date: string; doctorIds: number[] }>(`${this.apiUrl}/attendance/mark`, { doctorId, ...options });
  }
  /** Doctor done for the day. 409 { code: 'PATIENTS_WAITING', waiting } unless force. */
  endConsultationDay(doctorId: number, force = false): Observable<{ date: string; endedAt: string; alreadyEnded?: boolean }> {
    return this.http.post<{ date: string; endedAt: string; alreadyEnded?: boolean }>(`${this.apiUrl}/attendance/end`, { doctorId, force });
  }
  unmarkArrived(doctorId: number): Observable<{ date: string; doctorIds: number[] }> {
    return this.http.post<{ date: string; doctorIds: number[] }>(`${this.apiUrl}/attendance/unmark`, { doctorId });
  }
  getBulkFutureBookedSlots(startDate: string, endDate: string, doctorIds: number[]): Observable<any> {
    return this.http.post(`${this.apiUrl}/doctors/bulk-future-slots`, { startDate, endDate, doctorIds });
  }
  
  setUnavailableForDoctors(data: { doctorIds: number[], startDate: string, endDate: string }) {
    return this.http.post(`${this.apiUrl}/doctors/add-unavailable-dates`, data);
  }
  getDoctorWithDepartment(): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/doctors/docbydept`);
  } 
  getFourDoctor():Observable<any>{
    return this.http.get<any>(`${this.apiUrl}/doctors/top-doctors`)
  }

  
  removeUnavailableDate(doctorId: number, date: string): Observable<any> {
    return this.http.post(`${this.apiUrl}/unavailable-dates/remove`, { doctorId, date });
  }
  addUnavailableDatesForMultiple(doctorId: number, dates: string[], userId: string): Observable<any> {
    return this.http.post(`${this.apiUrl}/unavailable-dates/add-multiple`, {
      doctorId,
      dates,
      userId,
    });
  }
  uploadDoctorSignature(doctorId: number, file: File): Observable<any> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http.post(`${this.apiUrl}/doctors/${doctorId}/signature`, formData);
  }
  
}
