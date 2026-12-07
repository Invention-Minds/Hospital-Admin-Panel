import { Component, Input, OnChanges, SimpleChanges } from '@angular/core';
import { AppointmentConfirmService } from '../../services/appointment-confirm.service';
import { DoctorServiceService } from '../../services/doctor-details/doctor-service.service';
import { MessageService } from 'primeng/api';
import { AlertService } from '../../services/alert.service';
import {
  AppointmentHistoryService,
  UndoCheckInReason,
  actorLabel,
  byAppointmentSlot,
  istDateTime,
  slotText,
} from '../../services/appointment-history.service';
import { ChangeDetectorRef } from '@angular/core';
import { Subscription } from 'rxjs';
import * as FileSaver from 'file-saver';
import { start } from 'node:repl';
import * as moment from 'moment-timezone';
import { app } from '../../../../server';
import { DownloadOtpService } from '../../shared/download-otp/download-otp.service';
import { escapeHtml } from '../../shared/security/html-escape';

interface Appointment {
  id?: number;
  patientName: string;
  phoneNumber: string;
  doctorName: string;
  doctorId: number;
  department: string;
  date: string;
  time: string;
  status: string;
  email: string;
  smsSent?: boolean;
  emailSent?: boolean;
  messageSent?: boolean;
  requestVia?: string; // Optional property
  created_at?: string;
  checkedIn?: boolean;
  user?: any;
  isEditing?: boolean;
  editedPatientName?: string
  type?: string;
  prnNumber?: any
  checkedInBy?: any;
  checkedInTime?: any;
  prefix?: string;
  patientType?: string;
  // Vitals capture — stamped server-side from the logged-in nursing account.
  arrivedBy?: string | null;
  arrivedTime?: string | null;

}
@Component({
  selector: 'app-appointment-confirm',
  templateUrl: './appointment-confirm.component.html',
  styleUrl: './appointment-confirm.component.css',
  providers: [MessageService]
})
export class AppointmentConfirmComponent {
  confirmedAppointments: Appointment[] = [];

  appointments: any[] = [];
  currentPage = 1;
  itemsPerPage = 10;
  sortColumn: keyof Appointment | undefined = undefined;  // No sorting initially
  sortDirection: string = 'asc';  // Default sorting direction
  selectedValue: string = '';
  completed: boolean = false;
  showAppointmentForm = false;  // Controls the visibility of the modal
  selectedAppointment: Appointment | null = null;
  activeAppointmentId: number | null | undefined = null;
  userId: any = 0;
  isLockedDialogVisible: boolean = false; // To control the visibility of the lock dialog
  cancelledAppointments: Appointment[] = [];
  filteredList: any;
  lastWeekAppointments: any[] = [];
  isLoading: boolean = false;
  today: string = '';
  editedName: string = '';
  isEditing: boolean = false;
  editingAppointmentId: number | null = null;
  showPopup: boolean = false;
  checkinAppointment: any = null;
  checkingIn: boolean = false; // check-in request in progress (button loading)
  appointmentType: string = 'paid'
  searchValue: string = '';
  activeComponent: string = 'confirmed';
  selectedDate: Date | null = null;
  filteredServices: any[] = [];
  username: any;
  showPrnPopup = false;
  enteredPrn = '';
  // PRN entered in the "Missing PRN" popup for the appointment being checked
  // in. Sent with /checkin so the backend syncs name/age/gender from the
  // patient record; null when the appointment already had a PRN.
  prnCapturedAtCheckin: number | null = null;
  lockedUser: string = ''
  searchOptions = [
    { label: 'Patient Name', value: 'patientName' },
    { label: 'PRN', value: 'prnNumber' },
    { label: 'Doctor Name', value: 'doctorName' },
    { label: 'Department', value: 'department' },
  ];
  selectedSearchOption: any = this.searchOptions[0];
  selectedDateRange: Date[] = [];
  // Appointment lifecycle trail popup (who rescheduled / cancelled, when).
  showHistoryDialog = false;
  historyAppointmentId: number | null = null;
  // Undo check-in — correction for a check-in on the wrong appointment.
  showUndoCheckinPopup = false;
  undoCheckinAppointment: Appointment | null = null;
  undoCheckinReasonCode: UndoCheckInReason | '' = '';
  undoCheckinNote = '';
  undoingCheckin = false;
  // Fixed list — free text let staff describe a cancellation as anything else.
  // 'cancel' makes the backend cancel the appointment in the same call.
  undoCheckinReasons: { value: UndoCheckInReason; label: string; hint: string }[] = [
    {
      value: 'wrongly_marked',
      label: 'Wrongly marked — checked in the wrong patient',
      hint: 'The check-in is reversed. Nothing else changes.',
    },
    {
      value: 'cancel',
      label: 'Appointment to be cancelled',
      hint: 'The check-in is reversed AND the appointment is cancelled, freeing the slot. The patient and doctor are notified.',
    },
    {
      value: 'reschedule',
      label: 'Transfer / reschedule to another slot or doctor',
      hint: 'The check-in is reversed. If the doctor has not started the consultation, reschedule from Confirmed Appointments. If it has started, ask the doctor to raise a transfer appointment.',
    },
  ];

  get undoCheckinHint(): string {
    return this.undoCheckinReasons.find((r) => r.value === this.undoCheckinReasonCode)?.hint ?? '';
  }



  constructor(private appointmentService: AppointmentConfirmService, private doctorService: DoctorServiceService, private messageService: MessageService, private cdRef: ChangeDetectorRef, private alertSvc: AlertService, private historyService: AppointmentHistoryService, private downloadOtp: DownloadOtpService) { }

  openHistory(appointment: Appointment): void {
    this.historyAppointmentId = appointment.id ?? null;
    this.showHistoryDialog = true;
  }

  closeHistory(): void {
    this.showHistoryDialog = false;
    this.historyAppointmentId = null;
  }

  /**
   * Patient + doctor cancellation messages — the same calls the Cancel button
   * makes, so a cancellation raised from the undo dialog reads identically to
   * one raised from the row. The status change itself is already done
   * server-side; this is notification only.
   */
  private sendCancellationNotices(appointment: Appointment): void {
    this.doctorService.getDoctorDetails(appointment.doctorId).subscribe({
      next: (response: any) => {
        const appointmentDetails = {
          patientName: appointment?.patientName,
          doctorName: appointment?.doctorName,
          date: appointment?.date,
          time: appointment?.time,
          doctorPhoneNumber: response?.phone_number,
          patientPhoneNumber: appointment?.phoneNumber,
          status: 'cancelled',
          prefix: appointment?.prefix,
        };
        this.appointmentService.sendSmsMessage(appointmentDetails).subscribe({
          next: () => {},
          error: (error: any) => console.error('Error sending cancellation SMS:', error),
        });
        this.appointmentService.sendWhatsAppMessage(appointmentDetails).subscribe({
          next: () => {},
          error: (error: any) => console.error('Error sending cancellation WhatsApp:', error),
        });
      },
      error: (error: any) => console.error('Error fetching doctor for cancellation notice:', error),
    });
  }

  openUndoCheckin(appointment: Appointment): void {
    this.undoCheckinAppointment = appointment;
    this.undoCheckinReasonCode = '';
    this.undoCheckinNote = '';
    this.showUndoCheckinPopup = true;
  }

  closeUndoCheckin(): void {
    this.showUndoCheckinPopup = false;
    this.undoCheckinAppointment = null;
    this.undoCheckinReasonCode = '';
    this.undoCheckinNote = '';
  }

  /**
   * Reverse a check-in made on the wrong appointment. The backend restores the
   * patient name/age/gender and PRN that check-in overwrote, so the correction
   * has to go through it rather than a plain status flip here.
   */
  confirmUndoCheckin(): void {
    const appointment = this.undoCheckinAppointment;
    if (!appointment?.id) return;
    if (!this.undoCheckinReasonCode) {
      this.messageService.add({ severity: 'warn', summary: 'Reason required', detail: 'Please choose why the check-in is being reversed.' });
      return;
    }

    this.undoingCheckin = true;
    this.historyService.undoCheckIn(appointment.id, this.undoCheckinReasonCode, this.undoCheckinNote.trim()).subscribe({
      next: (res) => {
        this.undoingCheckin = false;
        this.closeUndoCheckin();

        // Spell out anything the reversal changed on screen. When the PRN was
        // typed in at check-in, check-in had pulled the name/age/gender from
        // the patient record — undoing puts the booking's values back, so the
        // row visibly changes and the front desk needs to know why.
        const changes: string[] = [];
        if (res.demographicsRestored) {
          changes.push('Patient name, age and gender have been set back to the details entered at booking.');
        }
        if (res.prnCleared) {
          changes.push('The PRN entered at check-in has been removed.');
        }
        if (res.typeCleared) {
          changes.push('The visit type selected at check-in has been cleared.');
        }
        if (res.paymentReverted) {
          changes.push('Payment is back to unpaid.');
        }
        if (res.appointmentCancelled) {
          changes.push('The appointment has been cancelled and the slot freed.');
        } else {
          changes.push('You can now check in the correct patient.');
        }

        this.messageService.add({
          severity: res.warning ? 'warn' : 'success',
          summary: res.appointmentCancelled ? 'Check-in reversed & appointment cancelled' : 'Check-in reversed',
          detail: res.warning || changes.join(' '),
          life: res.warning || changes.length > 1 ? 10000 : 5000,
        });

        // Where to go next when they picked transfer/reschedule. Shown as its
        // own sticky message so it isn't lost among the change notes.
        if (res.guidance) {
          this.messageService.add({
            severity: 'info', summary: 'What to do next', detail: res.guidance, life: 15000,
          });
        }

        // The backend has already cancelled the appointment — this only sends
        // the patient/doctor the same messages the Cancel button sends.
        if (res.appointmentCancelled) {
          this.sendCancellationNotices(appointment);
        }

        this.loadConfirmedAppointments(this.today);
      },
      error: (error) => {
        this.undoingCheckin = false;
        this.messageService.add({
          severity: 'error',
          summary: 'Could not reverse check-in',
          detail: error?.error?.error || 'Please try again.',
          life: 8000,
        });
      },
    });
  }



  ngOnInit() {
    const today = new Date();
    const year = today.getFullYear();
    const month = (today.getMonth() + 1).toString().padStart(2, '0');
    const day = today.getDate().toString().padStart(2, '0');
    this.today = `${year}-${month}-${day}`;
    this.userId = localStorage.getItem('userid')
    this.username = localStorage.getItem('username')

    // Default load: today + future only (avoids loading 80k+ historical records)
    this.loadConfirmedAppointments(this.today);
    // Show a reschedule in the table once the server has saved it.
    this.rescheduledSub = this.appointmentService.appointmentRescheduled$.subscribe(a => this.onRescheduled(a));
  }
  private rescheduledSub?: Subscription;

  /**
   * Fetch confirmed appointments from backend, optionally filtered by date range.
   * - No params  → defaults to today + future (handled by backend)
   * - fromDate   → from that date onwards
   * - fromDate + toDate → exact range
   */
  loadConfirmedAppointments(fromDate?: string, toDate?: string): void {
    this.isLoading = true;
    this.appointmentService.getConfirmedAppointments(fromDate, toDate).subscribe({
      next: (appointments) => {
        this.confirmedAppointments = appointments;
        this.appointments = appointments;
        this.confirmedAppointments.sort((a, b) => {
          const dateA = new Date(a.created_at!);
          const dateB = new Date(b.created_at!);
          return dateB.getTime() - dateA.getTime();
        });
        this.filteredAppointments = [...this.confirmedAppointments];
        this.currentPage = 1;
        this.isLoading = false;
      },
      error: (error) => {
        console.error('Error fetching appointments:', error);
        this.isLoading = false;
      }
    });
  }


  sortBy(column: keyof Appointment) {
    if (this.sortColumn === column) {
      this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc'; // Toggle direction
    } else {
      this.sortColumn = column;
      this.sortDirection = 'asc'; // Default to ascending when a new column is clicked
    }
    if (column === 'date') {
      this.filteredAppointments.sort((a, b) => {
        const dateA = new Date(a.date);
        const dateB = new Date(b.date);
        return this.sortDirection === 'asc' ? dateA.getTime() - dateB.getTime() : dateB.getTime() - dateA.getTime();
      });
    }
    this.currentPage = 1; // Reset to the first page when sorting changes
  }

  // Method to sort appointments based on the selected column and direction
  sortedAppointments() {
    if (!this.sortColumn) {
      return [...this.filteredAppointments];
    }


    return [...this.filteredAppointments].sort((a, b) => {
      const valueA = a[this.sortColumn!]; // Use the non-null assertion operator (!) to tell TypeScript sortColumn is defined
      const valueB = b[this.sortColumn!];

      if (typeof valueA === 'string' && typeof valueB === 'string') {
        const comparison = valueA.localeCompare(valueB);
        return this.sortDirection === 'asc' ? comparison : -comparison;
      }

      return 0; // Default to no sorting if types are not strings
    });
  }

  // Method to return paginated appointments after sorting
  getPaginatedAppointments() {
    const sorted = this.sortedAppointments();  // First, sort the data (or not)
    const startIndex = (this.currentPage - 1) * this.itemsPerPage;
    return sorted.slice(startIndex, startIndex + this.itemsPerPage); // Return paginated data
  }

  // Method to calculate total pages
  get totalPages() {
    return Math.ceil(this.filteredAppointments?.length / this.itemsPerPage);
  }

  // Method to go to the previous page
  prevPage() {
    if (this.currentPage > 1) {
      this.currentPage--;
    }
  }

  // Method to go to the next page
  nextPage() {
    if (this.currentPage < this.totalPages) {
      this.currentPage++;
    }
  }

  // Handle page number change
  onPageChange() {
    if (this.currentPage < 1) {
      this.currentPage = 1;
    } else if (this.currentPage > this.totalPages) {
      this.currentPage = this.totalPages;
    }
  }

  filteredAppointments: Appointment[] = [...this.confirmedAppointments];
  filterAppointmentsByDate(selectedDate: Date) {
    const formattedSelectedDate = this.formatDate(selectedDate);

    this.filteredAppointments = this.confirmedAppointments.filter((appointment) => {
      const appointmentDate = appointment.date;
      return appointmentDate >= formattedSelectedDate;
    });
    if (this.selectedValue.trim() !== '') {
      this.filterAppointment();
    }
    this.currentPage = 1; // Reset to the first page when the filter changes
  }

  onSearch(): void {
    // If user picked a date range, fetch fresh data from backend (server-side filter — fast for large data sets)
    if (this.selectedDateRange && this.selectedDateRange.length) {
      const startDate = this.selectedDateRange[0];
      const endDate = this.selectedDateRange[1] ? this.selectedDateRange[1] : startDate;
      if (startDate) {
        const fromDate = this.formatDate(startDate);
        const toDate = endDate ? this.formatDate(endDate) : undefined;
        this.appointmentService.getConfirmedAppointments(fromDate, toDate).subscribe({
          next: (appts) => {
            this.confirmedAppointments = appts;
            this.applyTextSearch();
          },
          error: (err) => console.error('Date range fetch failed', err)
        });
        return;
      }
    }

    // No date range — just text search on current dataset
    this.applyTextSearch();
  }

  /** Apply text/dropdown search filter on the currently loaded confirmedAppointments */
  private applyTextSearch(): void {
    this.filteredServices = this.confirmedAppointments.filter((service) => {
      let matches = true;
      if (this.selectedSearchOption && this.searchValue && service) {
        switch (this.selectedSearchOption) {
          case 'patientName':
            matches = !!service.patientName?.toLowerCase().includes(this.searchValue.toLowerCase());
            break;
          case 'doctorName':
            matches = !!service.doctorName?.toLowerCase().includes(this.searchValue.toLowerCase());
            break;
          case 'departmentName':
            matches = !!service.department?.toLowerCase().includes(this.searchValue.toLowerCase());
            break;
          case 'prnNumber':
            const prnNumber = Number(service.prnNumber);
            const searchNumber = Number(this.searchValue);
            matches = !isNaN(searchNumber) && prnNumber === searchNumber;
            break;
        }
      }
      return matches;
    });
    this.filteredAppointments = this.filteredServices.length || this.searchValue
      ? this.filteredServices
      : [...this.confirmedAppointments];
    this.currentPage = 1;
  }


  refresh() {
    this.selectedDateRange = [];
    this.searchValue = '';
    this.loadConfirmedAppointments(this.today);  // Back to today + future
  }
  async downloadData(): Promise<void> {
    if (!(await this.downloadOtp.verify('Confirmed appointments (CSV)'))) return;
    if (this.filteredServices.length === 0) {
      console.warn('No data to download');
      return;
    }
    this.filteredServices.forEach((service) => {
      // Check if repeatedDates exists and is an array
      if (Array.isArray(service.repeatedDates)) {
        // Map to extract only the date property and join with commas
        const repeatedDates = service.repeatedDates
          .map((rd: any) => rd.date)
          .join(', ');
        service.repeatedDate = repeatedDates;
      } else {
        service.repeatedDate = ''; // Handle cases where repeatedDates is not available
      }
    });
    const csvContent = this.convertToCSV(this.filteredServices);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    FileSaver.saveAs(blob, 'confirmed_appointments.csv');
  }



  // Method to clear input fields
  onClear() {
    this.searchValue = '';
    this.selectedSearchOption = 'firstName';
    this.selectedDateRange = [];
    this.filteredServices = [...this.confirmedAppointments];
  }
  ngOnChanges(changes: SimpleChanges) {
    // Whenever the selected date changes, this will be triggered
    this.filterAppointment();
    if (this.selectedDateRange && this.selectedDateRange.length === 0) {
      this.filterAppointmentsByDate(new Date());
    }

  }
  // Utility to Convert JSON to CSV
  private convertToCSV(data: any[]): string {
    const headers = Object.keys(data[0]).join(',');
    const rows = data
      .map((row) =>
        Object.values(row)
          .map((value) => `"${value}"`)
          .join(',')
      )
      .join('\n');

    return `${headers}\n${rows}`;
  }

  // Method to handle date change (e.g., when the user selects a date from a date picker)
  onDateChange(newDate: Date) {
    this.filterAppointmentsByDate(newDate);
  }


  filterAppointment() {
    this.filteredList = [...this.confirmedAppointments];

    // Handle filtering by date range if selected
    if (this.selectedDateRange && this.selectedDateRange.length === 2) {
      const startDate = this.selectedDateRange[0];
      const endDate = this.selectedDateRange[1] ? this.selectedDateRange[1] : startDate; // Use endDate if provided, otherwise use startDate

      if (startDate && endDate) {
        if (startDate.getTime() !== endDate.getTime()) {
          const normalizedEndDate = new Date(endDate);
          normalizedEndDate.setHours(23, 59, 59, 999);  // Set to the last millisecond of the day

          this.filteredList = this.filteredList.filter((appointment: Appointment) => {
            const appointmentDate = new Date(appointment.date);  // Assuming 'date' is in string format like 'YYYY-MM-DD'
            return appointmentDate >= startDate && appointmentDate <= normalizedEndDate;
          });
        }
        else if (startDate.getTime() === endDate.getTime()) {
          const startDate = this.selectedDateRange[0];

          this.filteredList = this.filteredList.filter((appointment: Appointment) => {
            const appointmentDate = new Date(appointment.date);
            return appointmentDate.toDateString() === startDate.toDateString();  // Compare the date portion only
          });
        }
      }
      else {
        this.filteredAppointments = []
      }
    }

    else {
      this.filteredAppointments = [...this.confirmedAppointments];
    }

    if (this.selectedValue.trim() !== '') {
      const searchLower = this.selectedValue.toLowerCase();
      this.filteredList = this.filteredList.filter((appointment: Appointment) => {
        let match = false;
        switch (this.selectedSearchOption) {
          case 'patientName':
            match = appointment.patientName ? appointment.patientName.toLowerCase().includes(searchLower) : false;
            break;
          case 'phoneNumber':
            match = appointment.phoneNumber ? appointment.phoneNumber.toLowerCase().includes(searchLower) : false;
            break;
          case 'doctorName':
            match = appointment.doctorName ? appointment.doctorName.toLowerCase().includes(searchLower) : false;
            break;
          case 'department':
            match = appointment.department ? appointment.department.toLowerCase().includes(searchLower) : false;
            break;
          default:
            match = true; // No filtering
        }
        return match;
      });
    }
    else {
      this.filteredAppointments = [...this.confirmedAppointments];
    }

    // Update the filtered appointments with the final result
    this.filteredAppointments = this.filteredList;
    this.currentPage = 1; // Reset to first page whenever new filters are applied
  }

  async downloadLastWeekData(): Promise<void> {
    if (!(await this.downloadOtp.verify('Last week appointments (Excel)'))) return;
    // Excel export library is loaded only when the user exports.
    const XLSX = await import('xlsx');
    this.loadLastWeekAppointments();
    if (this.lastWeekAppointments && this.lastWeekAppointments.length > 0) {

      const selectedFields = this.lastWeekAppointments.map((appointment: Appointment) => ({
        'Patient Name': appointment.patientName,
        'Patient Phone Number': appointment.phoneNumber,
        'Patient Email': appointment.email,
        'Doctor Name': appointment.doctorName,
        'Department': appointment.department,
        'Appointment Date': appointment.date,
        'Appointment Time': appointment.time,
        'Appointment Created Time': appointment.created_at,
        'Request Via': appointment.requestVia,
        'Whatsapp Sent': appointment.smsSent ? 'Yes' : 'No',
        'Email Sent': appointment.emailSent ? 'Yes' : 'No',
        'SMS Sent': appointment.messageSent ? 'Yes' : 'No',
        'Status': appointment.status,
        'Appointment Handled By': appointment.user?.username || '-'
      }));
      // Step 1: Convert the filtered data to a worksheet
      const worksheet = XLSX.utils.json_to_sheet(selectedFields);

      // Step 2: Create a new workbook and add the worksheet
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Last Week Appointments');

      // Step 3: Write the workbook to a binary string
      const excelBuffer = XLSX.write(workbook, {
        bookType: 'xlsx',
        type: 'array',
      });

      // Step 4: Create a Blob from the binary string
      const blob = new Blob([excelBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

      // Step 5: Trigger the download
      const link = document.createElement('a');
      const url = window.URL.createObjectURL(blob);
      link.href = url;
      link.download = 'filtered_appointments.xlsx';
      link.click();
      window.URL.revokeObjectURL(url);
    } else {
      console.warn('No data available to download');
    }
  }
  // Method to download the filtered data as Excel
  async downloadFilteredData(): Promise<void> {
    if (!(await this.downloadOtp.verify('Confirmed appointments (Excel)'))) return;
    // Excel export library is loaded only when the user exports.
    const XLSX = await import('xlsx');
    // filteredServices is only populated by a search or Clear, so on a fresh
    // load it's empty and the download used to silently do nothing. Fall back
    // to the rows actually on screen.
    // Sorted copy so the sheet matches the print-out: chronological by slot.
    const rows: Appointment[] = [...((this.filteredServices && this.filteredServices.length > 0)
      ? this.filteredServices
      : this.filteredAppointments)].sort(byAppointmentSlot);

    if (rows && rows.length > 0) {
      // One request for the whole export: who booked / rescheduled / cancelled.
      const trailById = await this.historyService.getEventSummaries(
        rows.map((a) => Number(a.id)).filter((id) => !!id)
      );

      const selectedFields = rows.map((appointment: Appointment) => {
        const trail = trailById[String(appointment.id)];
        if (appointment.created_at) {
          const createdAt = new Date(appointment?.created_at);
          const indianTime = moment.tz(createdAt, "America/New_York").tz("Asia/Kolkata");
          const indianDate = indianTime.format('YYYY-MM-DD');
          const indianTimeOnly = indianTime.format('HH:mm:ss');
          appointment.created_at = indianDate + ' ' + indianTimeOnly;
        }
        return {
          'Patient Name': appointment.patientName,
          'Patient Phone Number': appointment.phoneNumber,
          'Patient Email': appointment.email,
          'Doctor Name': appointment.doctorName,
          'Department': appointment.department,
          'Appointment Date': appointment.date,
          'Appointment Time': appointment.time,
          'Appointment Created Time': appointment.created_at,
          'Request Via': appointment.requestVia,
          'Whatsapp Sent': appointment.smsSent ? 'Yes' : 'No',
          'Email Sent': appointment.emailSent ? 'Yes' : 'No',
          'SMS Sent': appointment.messageSent ? 'Yes' : 'No',
          'Status': appointment.status,
          'Appointment Handled By': appointment.user?.username || '-',
          'Checked In By': appointment.checkedInBy || '-',
          'Checked In Time': istDateTime(appointment.checkedInTime ?? null),
          // Stamped by the backend from the logged-in nursing account.
          'Vitals By': appointment.arrivedBy || '-',
          'Vitals At': istDateTime(appointment.arrivedTime ?? null),
          // --- Lifecycle trail ---------------------------------------------
          'Booked By': trail ? actorLabel(trail.bookedBy, trail.bookedByType) : '-',
          'Booked At': istDateTime(trail?.bookedAt ?? null),
          'Rescheduled (times)': trail?.rescheduleCount ?? 0,
          'Last Rescheduled By': trail?.lastRescheduledAt
            ? actorLabel(trail.lastRescheduledBy, trail.lastRescheduledByType)
            : '-',
          'Last Rescheduled At': istDateTime(trail?.lastRescheduledAt ?? null),
          'Previous Slot': trail
            ? slotText(trail.previousDate, trail.previousTime, trail.previousDoctorName)
            : '-',
        };

      });

      // Step 1: Convert the filtered data to a worksheet
      const worksheet = XLSX.utils.json_to_sheet(selectedFields);

      // Step 2: Create a new workbook and add the worksheet
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, `Confirmed Appointments`);

      // Step 3: Write the workbook to a binary string
      const excelBuffer = XLSX.write(workbook, {
        bookType: 'xlsx',
        type: 'array',
      });

      // Step 4: Create a Blob from the binary string
      const blob = new Blob([excelBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

      // Step 5: Trigger the download
      const link = document.createElement('a');
      const url = window.URL.createObjectURL(blob);
      link.href = url;
      link.download = 'Confirmed Appointment.xlsx';
      link.click();
      window.URL.revokeObjectURL(url);
    } else {
      console.warn('No data available to download');
    }
  }
  async printAppointmentDetails(): Promise<void> {
    if (!(await this.downloadOtp.verify('Confirmed appointments (Print)'))) return;
    // Use whichever list has data — filteredServices populates on search, otherwise use filteredAppointments
    // Sorted copy: the filter still decides WHICH rows print, this only decides
    // their order — chronological by slot, which is how a queue list reads.
    const sourceList = [...((this.filteredServices && this.filteredServices.length)
      ? this.filteredServices
      : this.filteredAppointments)].sort(byAppointmentSlot);

    if (!sourceList || sourceList.length === 0) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Nothing to print',
        detail: 'No appointments in the current view. Adjust filters and try again.',
        life: 4000
      });
      return;
    }

    const selectedFields = sourceList.map((appointment: Appointment) => {
      if (appointment.created_at) {
        const createdAt = new Date(appointment?.created_at);
        const indianTime = moment.tz(createdAt, "America/New_York").tz("Asia/Kolkata");
        const indianDate = indianTime.format('YYYY-MM-DD');
        const indianTimeOnly = indianTime.format('HH:mm:ss');
        appointment.created_at = indianDate + ' ' + indianTimeOnly;
      }
      return {
        'Patient Name': appointment.patientName,
        'Patient PhoneNumber': appointment.phoneNumber,
        'Patient Email': appointment.email,
        'Doctor Name': appointment.doctorName,
        'Department': appointment.department,
        'Appointment Date': appointment.date,
        'Appointment Time': appointment.time,
        'Appointment Created Time': appointment.created_at,
        'Request Via': appointment.requestVia,
        'Whatsapp Sent': appointment.smsSent ? 'Yes' : 'No',
        'Email Sent': appointment.emailSent ? 'Yes' : 'No',
        'SMS Sent': appointment.messageSent ? 'Yes' : 'No',
        'Status': appointment.status,
        'Appointment Handled By': appointment.user?.username || '-',
      };

    });
    let printWindow = window.open('', '', 'width=800,height=600');

    let tableHTML = `
        <html>
        <head>
          <title>Appointment Details</title>
          <style>
            table {
              width: 100%;
              border-collapse: collapse;
              margin: 20px 0;
              font-size: 16px;
              text-align: left;
            }
            th, td {
              border: 1px solid #ddd;
              padding: 8px;
            }
            th {
              background-color: #f2f2f2;
            }
          </style>
        </head>
        <body>
          <h2>Confirmed Appointment Details</h2>
          <table>
            <thead>
              <tr>
                ${Object.keys(selectedFields[0]).map(key => `<th>${escapeHtml(key)}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${selectedFields.map((row: any) => `<tr>${Object.values(row).map(value => `<td>${escapeHtml(value)}</td>`).join('')}</tr>`).join('')}
            </tbody>
          </table>
        </body>
        </html>
      `;

    printWindow!.document.write(tableHTML);
    printWindow!.document.close();
    printWindow!.print();
  }
  loadLastWeekAppointments(): void {
    const today = new Date();
    const lastWeek = new Date(today.setDate(today.getDate() - 7));

    // Assuming confirmedAppointments is populated from an API with all appointments
    this.lastWeekAppointments = this.confirmedAppointments.filter((appointment) => {
      const appointmentDate = new Date(appointment.date);
      return appointmentDate >= lastWeek && appointmentDate <= new Date();
    });
  }

  // Utility method to format the date in 'dd/mm/yy' format
  formatDate(date: Date): string {
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0'); // Months are 0-based
    const year = date.getFullYear().toString().slice(-4); // Get last two digits of year
    return `${year}-${month}-${day}`;
  }
  saveToLocalStorage(): void {
    localStorage.setItem('appointments', JSON.stringify(this.appointments));
  }
  enableEdit(appointment: any) {
    this.editingAppointmentId = appointment.id;
    this.editedName = appointment.patientName // Preserve original name
  }

  cancelEdit() {
    this.editingAppointmentId = null;
  }

  async saveEditedName(appointment: any) {
    if (!this.editedName.trim()) return;

    try {
      appointment.patientName = this.editedName // Update UI
      this.editingAppointmentId = null;
      appointment.nameChangedBy = this.userId
      this.appointmentService.updateAppointment(appointment)
      this.showToast('Patient name updated successfully', 'success'); // Show success message
    } catch (error) {
      console.error('Error updating patient name:', error);
      this.showToast('Failed to update name', 'error'); // Show error message
    }
  }

  showToast(message: string, type: string) {
    this.messageService.add({ severity: type, summary: message });
  }

  openCheckinPopup(appointment: any) {
    this.showPopup = true;
    this.checkinAppointment = appointment
  }
  closePopup() {
    // Check-in abandoned — the popup's PRN was never saved, so don't leave it
    // showing on the row as if it were.
    if (this.prnCapturedAtCheckin !== null && this.checkinAppointment) {
      this.checkinAppointment.prnNumber = null;
    }
    this.prnCapturedAtCheckin = null;
    this.showPopup = false;
    this.checkinAppointment = null;
  }

  completeAppointment(appointment: Appointment) {
    const appointmentId = appointment.id;
    if (appointment.date > this.today) {
      this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Cannot check-in for future appointments!' });
      return;
    }
    if (appointmentId === undefined) return;

    appointment.type = this.appointmentType;
    appointment.checkedIn = true;
    this.checkingIn = true;

    // Sequence: persist the appointment (type/checkedIn) FIRST, THEN /checkin —
    // so the backend's paid-type logic reads the saved type, and the two writes
    // don't race. The generic update must not carry the check-in stamp, so send
    // a copy with checkedInTime/checkedInBy removed (backend also strips them).
    const payload: any = { ...appointment };
    delete payload.checkedInTime;
    delete payload.checkedInBy;

    this.appointmentService.updateAppointmentObs(payload).subscribe({
      next: () => {
        this.appointmentService.checkedinAppointment(
          appointmentId,
          this.username,
          this.prnCapturedAtCheckin ?? undefined,
        ).subscribe({
          next: () => {
            this.checkingIn = false;
            this.prnCapturedAtCheckin = null;
            this.messageService.add({ severity: 'success', summary: 'Success', detail: 'Checked in successfully!' });
            appointment.checkedIn = true; // Update the UI to reflect the checked-in status
            this.showPopup = false;
            this.checkinAppointment = null;
            this.appointmentService.fetchAppointments();
          },
          error: (error) => {
            this.checkingIn = false;
            console.error('Error during check-in:', error);
            this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to check-in' });
          },
        });
      },
      error: (error) => {
        this.checkingIn = false;
        console.error('Error saving appointment before check-in:', error);
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to save appointment' });
      },
    });
    this.saveToLocalStorage();
  }

  prnCheck(appointment: any): void {
    this.prnCapturedAtCheckin = null;
    const prn = appointment.prnNumber !== undefined && appointment.prnNumber !== null
      ? appointment.prnNumber.toString().trim()
      : '';

    if (!prn) {
      this.checkinAppointment = appointment;
      this.showPrnPopup = true;
      return;
    }


    this.handleCheckin(appointment);
  }

  submitPrn(prnValue: string): void {
    if (!prnValue || !/^\d+$/.test(prnValue.trim()) || Number(prnValue.trim()) <= 0) {
      this.messageService.add({
        severity: 'error',
        summary: 'Invalid PRN',
        detail: 'Please enter a valid PRN number.'
      });
      return;
    }

    // Assign PRN to appointment. Not saved here: completeAppointment PUTs the
    // whole appointment and then /checkin saves the PRN and syncs name/age/
    // gender from the patient record. A separate save here would race that.
    const prn = Number(prnValue.trim());
    this.checkinAppointment.prnNumber = prn;
    this.prnCapturedAtCheckin = prn;
    this.enteredPrn = ''

    // Close PRN popup and proceed
    this.showPrnPopup = false;

    // Continue with next checks
    this.handleCheckin(this.checkinAppointment);

    // handleCheckin refused (already checked in / outside the time window), so
    // the check-in popup never opened and this PRN will never be saved.
    if (!this.showPopup) {
      this.checkinAppointment.prnNumber = null;
      this.prnCapturedAtCheckin = null;
    }
  }

  handleCheckin(appointment: any): void {
    if (appointment.checkedIn) {
      this.messageService.add({ severity: 'warn', summary: 'Already Checked In', detail: 'You have already checked in for this appointment.' });
      return;
    }

    if (!this.isCheckInEnabled(appointment)) {
      this.messageService.add({ severity: 'warn', summary: 'Check-in Not Allowed', detail: `You can check-in only ${this.checkInWindowLabel} before or ${this.checkInWindowLabel} after the slot time.` });
      return;
    }

    // If within valid time, show check-in popup
    this.showPopup = true;
    this.checkinAppointment = appointment;
  }

  /** How long either side of the slot time check-in stays open. */
  readonly checkInWindowMinutes = 300;

  /** The same window in words. The toast is built from this rather than
   *  repeating the number, which is how it came to claim 90 minutes while
   *  the rule below allowed 300. */
  get checkInWindowLabel(): string {
    const mins = this.checkInWindowMinutes;
    if (mins % 60 !== 0) return `${mins} minutes`;
    const hours = mins / 60;
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }

  isCheckInEnabled(appointment: any): boolean {
    const currentTime = new Date();

    // Parse the appointment time (e.g., "12:40 PM")
    const [time, period] = appointment.time.split(' ');
    const [hours, minutes] = time.split(':').map(Number);

    // Convert to 24-hour format
    const appointmentDate = new Date();
    appointmentDate.setHours(period === 'PM' && hours !== 12 ? hours + 12 : (period === 'AM' && hours === 12 ? 0 : hours));
    appointmentDate.setMinutes(minutes);
    appointmentDate.setSeconds(0);

    // Define the time window, either side of the slot
    const windowMs = this.checkInWindowMinutes * 60000;
    const startWindow = new Date(appointmentDate.getTime() - windowMs);
    const endWindow = new Date(appointmentDate.getTime() + windowMs);

    // Enable if the current time is within the window
    return currentTime >= startWindow && currentTime <= endWindow;
  }

  cancelExpiredAppointments() {
    const currentTime = new Date();
    const today = currentTime.toISOString().split('T')[0]; // Format: YYYY-MM-DD
    const expiredAppointments = this.confirmedAppointments.filter((appointment: any) => {
      if (appointment.checkedIn === false && appointment.date) { // Ensure checkedIn is false and date exists
        const appointmentDateStr = appointment.date.split('T')[0]; // Extract YYYY-MM-DD
        if (appointmentDateStr !== today) return false; // Skip if not today's appointment

        if (!appointment.time) return false; // Skip if time is missing

        const [time, period] = appointment.time.split(' '); // e.g., "07:50 PM"
        if (!time || !period) return false; // Skip if time is invalid

        const [hours, minutes] = time.split(':').map(Number);
        if (isNaN(hours) || isNaN(minutes)) return false; // Skip if conversion fails

        // ✅ Convert to 24-hour format
        const appointmentDate = new Date();
        appointmentDate.setHours(
          period === 'PM' && hours !== 12 ? hours + 12 :
            period === 'AM' && hours === 12 ? 0 : hours
        );
        appointmentDate.setMinutes(minutes);
        appointmentDate.setSeconds(0);

        // ✅ Add 30 minutes buffer
        const cancelTime = new Date(appointmentDate.getTime() + 30 * 60000); // Add 30 min

        // ✅ Cancel only if current time is past the cancelTime
        return currentTime.getTime() > cancelTime.getTime();
      }
      return false;
    });

    if (expiredAppointments.length === 0) {
      return;
    }
    this.appointmentService.bulkCancel(expiredAppointments).subscribe({
      next: () => {
        this.isLoading = false;
        this.messageService.add({
          severity: 'success',
          summary: 'Success',
          detail: 'Expired appointments have been canceled successfully!'
        });
        this.filterAppointment(); // Refresh the list
      },
      error: (err) => {
        this.isLoading = false;
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: 'Failed to cancel expired appointments.'
        });
        console.error('❌ Error canceling appointments:', err);
      }
    });
  }




  /**
   * Drop an appointment from this table once the server has saved the cancel.
   * Nothing else reloads the confirmed list after a cancel, so the row used to
   * linger until the page or tab was reopened.
   */
  private removeFromConfirmedTable(id: number | null | undefined): void {
    if (id == null) return;
    this.confirmedAppointments = this.confirmedAppointments.filter(a => a.id !== id);
    this.appointments = this.appointments.filter(a => a.id !== id);
    this.filteredAppointments = this.filteredAppointments.filter(a => a.id !== id);
  }

  /** The cancel did not save — the row stays, so tell staff to try again. */
  private showCancelFailed(error: unknown): void {
    console.error('Error cancelling appointment:', error);
    this.messageService.add({ severity: 'error', summary: 'Not cancelled', detail: 'The appointment could not be cancelled. Please try again.' });
  }

  /**
   * Called (via the service) only after the server saved a reschedule; show the
   * new doctor / date / time in this row (the form edits its own copy, not the row).
   */
  onRescheduled(updated: Appointment): void {
    if (updated?.id == null) return;
    const merge = (list: any[]) => list.map(a => (a.id === updated.id ? { ...a, ...updated } : a));
    this.confirmedAppointments = merge(this.confirmedAppointments);
    this.appointments = merge(this.appointments);
    this.filteredAppointments = merge(this.filteredAppointments);
  }

  cancelAppointment(appointment: Appointment) {
    const cancelled: Appointment = {
      ...appointment,
      status: 'cancelled',
      smsSent: true,
      emailSent: true,
      messageSent: true,
      requestVia: appointment.requestVia
    };
    this.appointmentService.cancelAppointmentObs(cancelled).subscribe({
      next: () => this.removeFromConfirmedTable(appointment.id),
      error: (error) => this.showCancelFailed(error),
    });
    // Scoped: only this appointment's hold on the slot is released.
    this.doctorService.getCancelledSlots(appointment.doctorId, appointment.date, appointment.time, appointment.id).subscribe({
      next: (response) => {
      },
      error: (error) => {
        console.error('Error fetching cancelled slots:', error);
      }
    });
    this.doctorService.getDoctorDetails(appointment.doctorId).subscribe({
      next: (response) => {
        const doctorPhoneNumber = response?.phone_number;
        const appointmentDetails = {
          patientName: appointment?.patientName,
          doctorName: appointment?.doctorName,
          date: appointment?.date,
          time: appointment?.time,
          doctorPhoneNumber: doctorPhoneNumber,
          patientPhoneNumber: appointment?.phoneNumber,
          status: 'cancelled',
          prefix: appointment?.prefix
        }
        this.appointmentService.sendSmsMessage(appointmentDetails).subscribe({
          next: (response) => {
            this.messageService.add({ severity: 'success', summary: 'Success', detail: 'SMS message sent successfully!' });
          },
          error: (error) => {
            console.error('Error sending SMS message:', error);
          }
        });
        this.appointmentService.sendWhatsAppMessage(appointmentDetails).subscribe({
          next: (response) => {
            this.messageService.add({ severity: 'success', summary: 'Success', detail: 'WhatsApp message sent successfully!' });
          },
          error: (error) => {
            console.error('Error sending WhatsApp message:', error);
          }
        });
      }

    });
    const appointmentDetails = {
      patientName: appointment?.patientName,
      doctorName: appointment?.doctorName,
      date: appointment?.date,
      time: appointment?.time,
    };
    const patientEmail = appointment.email;

    const emailStatus = 'cancelled';
    this.appointmentService.sendEmail(patientEmail, emailStatus, appointmentDetails, 'patient').subscribe({
      next: (response) => {
        this.messageService.add({ severity: 'success', summary: 'Success', detail: 'Email sent to patient successfully!' });
      },
      error: (error) => {
        console.error('Error sending email to patient:', error);
      },
    });
    this.filterAppointment();
  }
  submitAppointment(appointment: Appointment | null, status: string, requestVia: any) {


    if (!appointment) {
      console.error('No appointment selected for submission.');
      return; // Early return if appointment is null or undefined
    }

    const confirmedAppointment: Appointment = {
      ...appointment,  // Copy all properties from the original appointment
      smsSent: true,
      emailSent: true,
      messageSent: true,
      requestVia: appointment.requestVia, // Determine requestVia
    };

    if (status === 'Confirm') {
      confirmedAppointment.status = 'confirmed'; // Set the status to confirmed
      this.appointmentService.addConfirmedAppointment(confirmedAppointment);
      this.messageService.add({ severity: 'success', summary: 'Success', detail: 'Appointment confirmed successfully!' });
      this.cancelledAppointments = this.cancelledAppointments.filter(a => a.id !== appointment.id);

    } else if (status === 'Cancel') {
      confirmedAppointment.status = 'Cancelled'; // Update the status
      this.appointmentService.cancelAppointmentObs(confirmedAppointment).subscribe({
        next: () => this.removeFromConfirmedTable(appointment.id),
        error: (error) => this.showCancelFailed(error),
      });
      this.messageService.add({ severity: 'success', summary: 'Success', detail: 'Appointment cancelled successfully!' });
      this.doctorService.getDoctorDetails(appointment.doctorId).subscribe({
        next: (response) => {
          const doctorPhoneNumber = response?.phone_number;
          const appointmentDetails = {
            patientName: appointment?.patientName,
            doctorName: appointment?.doctorName,
            date: appointment?.date,
            time: appointment?.time,
            doctorPhoneNumber: doctorPhoneNumber,
            patientPhoneNumber: appointment?.phoneNumber,
            status: 'cancelled',
            prefix: appointment?.prefix
          }
          this.appointmentService.sendSmsMessage(appointmentDetails).subscribe({
            next: (response) => {
              this.messageService.add({ severity: 'success', summary: 'Success', detail: 'SMS message sent successfully!' });
            },
            error: (error) => {
              console.error('Error sending SMS message:', error);
            }
          });
          this.appointmentService.sendWhatsAppMessage(appointmentDetails).subscribe({
            next: (response) => {
              this.messageService.add({ severity: 'success', summary: 'Success', detail: 'WhatsApp message sent successfully!' });
            },
            error: (error) => {
              console.error('Error sending WhatsApp message:', error);
            }
          });
        }

      });
      const appointmentDetails = {
        patientName: appointment?.patientName,
        doctorName: appointment?.doctorName,
        date: appointment?.date,
        time: appointment?.time,
      };
      const patientEmail = appointment.email;

      const emailStatus = 'cancelled';
      this.appointmentService.sendEmail(patientEmail, emailStatus, appointmentDetails, 'patient').subscribe({
        next: (response) => {
          this.messageService.add({ severity: 'success', summary: 'Success', detail: 'Email sent to patient successfully!' });
        },
        error: (error) => {
          console.error('Error sending email to patient:', error);
        },
      });
    }

    // Additional filtering and updates
    // this.closeAppointmentForm();
    this.filterAppointment(); // Refresh the filtered appointments
  }
  closeAppointmentForm() {
    this.showAppointmentForm = false;
    if (this.activeAppointmentId !== null) {
      // Call backend to unlock the appointment
      this.appointmentService.unlockAppointment(this.activeAppointmentId!).subscribe({
        next: () => {

          this.activeAppointmentId = null;
          this.selectedAppointment = null; // Close the form
        },
        error: (error) => {
          console.error('Error unlocking appointment:', error);
        }
      });
    }

  }
  ngOnDestroy(): void {
    this.rescheduledSub?.unsubscribe();
    if (this.activeAppointmentId !== null) {
      this.closeAppointmentForm();
    }
  }
  openAppointmentForm(appointment: Appointment): void {
    this.lockAndAccessAppointment(appointment);
  }
  lockAndAccessAppointment(appointment: Appointment): void {
    const appointmentId = appointment.id!;
    this.appointmentService.lockAppointment(appointmentId, this.userId).subscribe({
      next: (response) => {
        this.activeAppointmentId = appointmentId;
        this.selectedAppointment = { ...appointment };
        this.showAppointmentForm = true;

      },
      error: (error) => {
        if (error.status === 409) {
          // Show lock modal if the appointment is locked by another user
          this.isLockedDialogVisible = true;
          this.lockedUser = error.error?.lockedByUsername
          console.warn('The appointment is currently locked by another user.');
        } else if (error.status === 401) {
          // If unauthorized, do NOT redirect automatically, show a custom message instead
          console.error('Unauthorized access - maybe the session expired.');
          this.alertSvc.show('You are not authorized to access this resource. Please re-authenticate.', { severity: 'danger', title: 'Unauthorized' });
        } else {
          console.error('Error locking the appointment:', error);
        }
      }

    });
  }
  handleLockedDialogClose(): void {
    // Hide the locked dialog
    this.isLockedDialogVisible = false;
  }
}
