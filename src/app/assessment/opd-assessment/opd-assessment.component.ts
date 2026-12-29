import { Component, OnInit, Input, Output, EventEmitter, ViewChild, ElementRef, NgZone, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { HandWrittenComponent } from '../hand-written/hand-written.component';
import { OpdAssessmentsService } from '../../services/opd-assessment/opd-assessments.service';
import { MessageService } from 'primeng/api';
import { loadPdfMake } from '../../shared/pdf/pdfmake-loader';
import { DownloadOtpService } from '../../shared/download-otp/download-otp.service';
import { AppointmentConfirmService } from '../../services/appointment-confirm.service';
import { InvestigationOrderComponent } from '../investigation-order/investigation-order.component';
import { getJmrhPdfBranding } from '../../shared/pdf/jmrh-letterhead';
import { PrescriptionCaptureComponent } from '../../shared/ui/prescription-capture/prescription-capture.component';
import { groupAndSort } from '../../shared/ui/template-form-renderer/template-form-renderer.component';
import { OphthamologyTemplateComponent } from '../../prescriptions/ophthamology-template/ophthamology-template.component';
import {
  buildOpdAssessmentContent,
  buildInvestigationBlocks,
  buildPrescriptionBlocks,
  keepHeadingsWithContent,
  OPD_ASSESSMENT_PDF_STYLES,
} from '../../shared/pdf/opd-assessment-pdf';
import {
  FOLLOW_UP_CUSTOM, FOLLOW_UP_DATE, FOLLOW_UP_OPTIONS, isFollowUpDate, VACCINE_GROUPS, VaccinationEntry, followUpPrintText, parseVaccinations, vaccineAge,
} from '../../shared/opd/followup-vaccination';
import { VoiceOpdService } from '../../services/voice-opd/voice-opd.service';
import { DieteticsService } from '../../services/dietetics.service';
import { openServerPdf, serverPdfErrorMessage } from '../../shared/pdf/open-server-pdf';
import {
  AdmitContext,
  AdmittedEvent,
} from '../../shared/ui/admit-to-ipd-modal/admit-to-ipd-modal.component';
import {
  FieldDef,
  NoteTemplate,
  NoteTemplateService,
} from '../../services/note-template.service';

@Component({
  selector: 'app-opd-assessment',
  templateUrl: './opd-assessment.component.html',
  styleUrl: './opd-assessment.component.css',
  providers: [MessageService]
})
export class OpdAssessmentComponent {
  @ViewChild('historyComp') historyComp!: HandWrittenComponent;
  @ViewChild('examinationComp') examinationComp!: HandWrittenComponent;
  @ViewChild('investigationComp') investigationComp!: HandWrittenComponent;
  @ViewChild('treatmentPlanComp') treatmentPlanComp!: HandWrittenComponent;


  private sectionRefs: { [key: string]: HandWrittenComponent } = {};


  ngAfterViewInit() {
    this.sectionRefs = {
      history: this.historyComp,
      examination: this.examinationComp,
      investigation: this.investigationComp,
      treatmentPlan: this.treatmentPlanComp
    };
    console.log('✅ sectionRefs ready:', this.sectionRefs);
    this.watchSections();
    this.fitToScreen();
    if (typeof window !== 'undefined') window.addEventListener('resize', this.onWindowResize);
  }

  ngOnDestroy() {
    this.releaseScans();
    this.stopWatchingSections?.();
    if (typeof window !== 'undefined') window.removeEventListener('resize', this.onWindowResize);
  }

  private host = inject(ElementRef);
  private onWindowResize = () => this.fitToScreen();

  /** Sizes the form to the screen below the dashboard header (see .opd-shell CSS). */
  private fitToScreen(): void {
    if (typeof window === 'undefined') return;
    const shell = (this.host.nativeElement as HTMLElement).querySelector('.opd-shell') as HTMLElement | null;
    if (!shell) return;
    const top = shell.getBoundingClientRect().top + window.scrollY;
    shell.style.setProperty('--opd-top', `${Math.max(0, Math.round(top)) + 8}px`);
  }

  // ── Section menu (layout only) ─────────────────────────────────────────
  get navSections(): { id: string; label: string }[] {
    return [
      { id: 'opd-sec-patient', label: 'Patient & Vitals' },
      { id: 'opd-sec-nutrition', label: 'Nutrition & Pain' },
      { id: 'opd-sec-assessment', label: 'Assessment' },
      ...(this.showOphthalmology ? [{ id: 'opd-sec-ophthalmology', label: 'Ophthalmology' }] : []),
      { id: 'opd-sec-prescription', label: 'Prescription' },
      { id: 'opd-sec-investigations', label: 'Investigations' },
      { id: 'opd-sec-screening', label: 'Screening' },
      { id: 'opd-sec-vaccination', label: 'Vaccination' },
      { id: 'opd-sec-followup', label: 'Follow-up' },
      { id: 'opd-sec-doctor', label: 'Staff & Doctor' },
    ];
  }
  trackSection = (_: number, s: { id: string }) => s.id;

  // Doctor / staff / consultant come from the appointment, so they're shown as
  // text; these open the editable boxes (also opened when a value is missing).
  editSigner = false;
  editConsultant = false;
  get signerIncomplete(): boolean {
    const f = this.formData || {};
    return ![f.doctorName, f.kmcNo, f.staffName, f.staffEmpId].every(v => String(v ?? '').trim());
  }
  activeSection = 'opd-sec-patient';
  private zone = inject(NgZone);

  scrollToSection(id: string): void {
    this.activeSection = id;
    if (typeof document === 'undefined') return;
    const root = this.host.nativeElement as HTMLElement;
    const el = root.querySelector('#' + id) as HTMLElement | null;
    const pane = root.querySelector('.opd-body') as HTMLElement | null;
    if (!el) return;
    // Desktop: scroll only the sections pane, so the strip and menu don't move.
    if (pane && pane.scrollHeight > pane.clientHeight) {
      pane.scrollTo({ top: pane.scrollTop + el.getBoundingClientRect().top - pane.getBoundingClientRect().top, behavior: 'smooth' });
    } else {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  /** Highlights the menu item of the section at the top of the sections pane
   *  (the last one once the pane is scrolled to the bottom). Listens outside
   *  Angular and only re-renders when the highlighted section changes. */
  private watchSections(): void {
    if (typeof window === 'undefined') return;
    const root = this.host.nativeElement as HTMLElement;
    const pane = root.querySelector('.opd-body') as HTMLElement | null;
    if (!pane) return;
    const update = () => {
      const secs = Array.from(root.querySelectorAll('.opd-sec')) as HTMLElement[];
      if (!secs.length) return;
      const paneScrolls = pane.scrollHeight > pane.clientHeight + 1;
      const atBottom = paneScrolls
        ? pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 4
        : window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      const line = (paneScrolls ? pane.getBoundingClientRect().top : 0) + 40;
      let id = secs[0].id;
      if (atBottom) id = secs[secs.length - 1].id;
      else for (const s of secs) { if (s.getBoundingClientRect().top <= line) id = s.id; else break; }
      if (id !== this.activeSection) this.zone.run(() => { this.activeSection = id; });
    };
    this.zone.runOutsideAngular(() => {
      pane.addEventListener('scroll', update, { passive: true });
      window.addEventListener('scroll', update, { passive: true });
    });
    this.stopWatchingSections = () => {
      pane.removeEventListener('scroll', update);
      window.removeEventListener('scroll', update);
    };
  }
  private stopWatchingSections: (() => void) | null = null;


  @Input() appointmentId: number | undefined | null = null;
  // Doctor placing investigation orders from this assessment (passed by parent).
  @Input() doctorId: number | undefined | null = null;
  @Output() close = new EventEmitter<void>(); // 🔴 Notify parent to close
  @Output() saved = new EventEmitter<any>();  // 🔴 Emit saved/updated record
  @Output() sendWhatsapp = new EventEmitter<void>(); // 🟢 Parent WhatsApps the visit summary
  @Input() sendingWhatsapp = false; // parent-driven loading state for the WhatsApp button
  // Ophthalmology department form — the full appointment row it needs, plus the
  // parent's department gate. Both are inert for every other department.
  @Input() appointment: any = null;
  @Input() showOphthalmology = false;

  // Embedded lab/radiology order grid; orders are dispatched on note save.
  @ViewChild('investigationOrderComp') investigationOrderComp?: InvestigationOrderComponent;
  // Embedded prescription capture; read for the complete-assessment PDF.
  @ViewChild('prescriptionComp') prescriptionComp?: PrescriptionCaptureComponent;
  // Ophthalmology form (eye departments only) — its sections are appended to
  // this note's PDF so one print carries the whole OPD note.
  @ViewChild('eyeComp') eyeComp?: OphthamologyTemplateComponent;
  formData: any = {
    // Patient Info
    patientName: '',
    age: '',
    gender: '',
    uhid: '',
    consultant: '',
    department: '',
    date: '',
    assessmentTime: '',
    height: '',
    weight: '',

    // Vitals
    hr: '',
    rr: '',
    pulse: '',
    bp: '',
    temp: '',
    spo2: '',

    // Nutrition
    dietType: '',
    enteralFeed: '',
    npo: false,
    allergies: '',
    knownDrugAllergy: null as boolean | null,
    drugAllergyDetails: '',

    // Pain Score
    painScore: '',

    // Screening
    otherScreening: false,
    counsellingImplants: false,

    // Handwritten
    history: '',
    examination: '',
    investigation: '',
    treatmentPlan: '',

    // Staff
    staffName: '',
    staffEmpId: '',

    // Doctor
    doctorName: '',
    kmcNo: '',
    doctorSign: ''
  };
  mediaRecorder!: MediaRecorder;
  audioChunks: Blob[] = [];
  isRecording = false;

  isSubmitting = false;
  isEditMode = false;

  // Sprint 3f — Admit-to-IPD wiring.
  admitModalVisible = false;
  admitContext: AdmitContext | null = null;

  // Phase 3 (WF-2) — Refer-for-Admission wiring.
  referModalVisible = false;
  referSubmitting = false;
  referErrorMessage = '';
  referSuccessMessage = '';
  referForm = {
    diagnosis: '',
    urgency: 'routine' as 'routine' | 'urgent' | 'emergency',
    preferredBedType: 'general',
    admissionType: 'elective',
  };

  // ─── Note-template integration ──────────────────────────────────────
  // Same pattern as the discharge component: load active templates for the
  // patient's department, let the doctor pick one, render its fields[] via
  // the dynamic renderer, persist via templatedValueMap on save.
  availableTemplates: NoteTemplate[] = [];
  selectedTemplateId = '';
  templateValues: Record<string, unknown> = {};
  activeTemplateFields: FieldDef[] = [];

  // Phase 9.21 — AI auto-fill from dictation.
  aiDictation = '';
  aiDrafting = false;
  aiError = '';
  voiceProcessing = false;

  /** Name of the currently-selected template (for the voice hint). */
  get selectedTemplateName(): string {
    return this.availableTemplates.find((t) => t.id === this.selectedTemplateId)?.name ?? '';
  }
  loadingTemplates = false;

  constructor(
    private opdService: OpdAssessmentsService,
    private messageService: MessageService,
    private appointmentService: AppointmentConfirmService,
    private voiceOPDService: VoiceOpdService,
    private noteTemplateService: NoteTemplateService,
    private downloadOtp: DownloadOtpService,
  ) { }

  /** Admit button enables only after the assessment has been persisted (has an id). */
  get admitEligible(): boolean {
    console.log(this.isEditMode, this.formData?.id, this.appointmentId);
    return !!(this.isEditMode && this.formData?.id && this.appointmentId);
  }

  ngOnInit(): void {
    // if (this.appointmentId) {
    //   this.isEditMode = true;
    //   this.loadAssessment(this.appointmentId);
    //   // fetch appointment details
    //   this.loadAppointmentDetails(this.appointmentId);
    // } else {
    //   this.resetForm();
    // }
  //     if (this.appointmentId) {
  //   this.loadAssessment(this.appointmentId);
  // } else {
  //   this.resetForm();
  //   if (this.appointmentId) {
  //     this.loadAppointmentDetails(this.appointmentId);
  //   }
  // }
    if (this.appointmentId) {
    this.loadAssessment(this.appointmentId);
  } else {
    this.resetForm();
  }
    this.loadDietTypes();
  }

  // ── Diet type options come from the diet master (Dietetics → Setup) ──────
  // NPO and tube feeds are left out: the form has its own NPO and Enteral feed
  // fields. Falls back to the old fixed list if the master can't be loaded.
  private dietetics = inject(DieteticsService);
  private static readonly FALLBACK_DIETS = [
    'Liquid diet', 'Normal Soft diet', 'Diabetic Diet', 'Low salt', 'Salt free', 'Renal diet', 'Low fat cholesterol',
  ];
  dietTypes: string[] = OpdAssessmentComponent.FALLBACK_DIETS;
  private loadDietTypes(): void {
    this.dietetics.listDiets({ activeOnly: true }).subscribe({
      next: (rows) => {
        const names = (rows || [])
          .filter(d => d.kind !== 'FEED' && !/^\s*npo\b/i.test(d.name))
          .map(d => d.name);
        if (names.length) this.dietTypes = names;
      },
      error: () => { /* keep the fallback list */ },
    });
  }
  /** A saved value that isn't in the current list (old note / renamed diet). */
  get dietTypeIsOld(): boolean {
    const v = (this.formData?.dietType || '').trim();
    return !!v && !this.dietTypes.includes(v);
  }
  resetForm() {
    this.formData = {
      patientName: '',
      age: '',
      gender: '',
      uhid: '',
      phone: '',
      consultant: '',
      department: '',
      date: '',
      assessmentTime: '',
      hr: '',
      rr: '',
      pulse: '',
      bp: '',
      temp: '',
      spo2: '',
      dietType: '',
      enteralFeed: '',
      npo: false,
      allergies: '',
      knownDrugAllergy: null,
      drugAllergyDetails: '',
      painScore: '',
      otherScreening: false,
      counsellingImplants: false,
      history: '',
      examination: '',
      diagnosis: '',
      investigation: '',
      treatmentPlan: '',
      staffName: '',
      staffEmpId: '',
      doctorName: '',
      kmcNo: '',
      doctorSign: '',
      followUp: '',
    };
    this.setFollowUpChoice('');
    this.vaccinations = [];
  }

  // ─── Follow-up / Review + Vaccination (end of the note) ─────────────────
  readonly followUpOptions = FOLLOW_UP_OPTIONS;
  readonly followUpCustom = FOLLOW_UP_CUSTOM;
  readonly followUpDateChoice = FOLLOW_UP_DATE;
  readonly vaccineGroups = VACCINE_GROUPS;
  /** Dropdown value: one of followUpOptions, 'Custom', or '' (none). */
  followUpChoice = '';
  followUpCustomText = '';
  /** 'YYYY-MM-DD' picked on the calendar when followUpChoice is 'Pick date'. */
  followUpDate = '';
  vaccinations: VaccinationEntry[] = [];

  private setFollowUpChoice(saved: string | null | undefined): void {
    const v = (saved ?? '').trim();
    this.followUpDate = '';
    if (!v) { this.followUpChoice = ''; this.followUpCustomText = ''; }
    else if (isFollowUpDate(v)) { this.followUpChoice = FOLLOW_UP_DATE; this.followUpDate = v; this.followUpCustomText = ''; }
    else if ((FOLLOW_UP_OPTIONS as readonly string[]).includes(v)) { this.followUpChoice = v; this.followUpCustomText = ''; }
    else { this.followUpChoice = FOLLOW_UP_CUSTOM; this.followUpCustomText = v; }
  }

  /** The follow-up value saved on the note ('' = none). */
  get followUpValue(): string {
    if (this.followUpChoice === FOLLOW_UP_DATE) return isFollowUpDate(this.followUpDate) ? this.followUpDate : '';
    return this.followUpChoice === FOLLOW_UP_CUSTOM ? this.followUpCustomText.trim() : this.followUpChoice;
  }

  /** Earliest date the calendar allows: the visit day (today if unknown). */
  get followUpMinDate(): string {
    const d = this.formData?.date ? new Date(this.formData.date) : new Date();
    const base = isNaN(d.getTime()) ? new Date() : d;
    const p = (n: number) => String(n).padStart(2, '0');
    return `${base.getFullYear()}-${p(base.getMonth() + 1)}-${p(base.getDate())}`;
  }

  /** "on 19 Dec 2026" hint under the dropdown. */
  get followUpHint(): string {
    return followUpPrintText(this.followUpValue, this.formData?.date || null);
  }

  addVaccination(): void {
    this.vaccinations = [...this.vaccinations, { vaccine: '', age: null, givenOn: this.todayIso() }];
  }

  /** Age column follows the vaccine picked (its group on the immunisation card). */
  onVaccineChange(v: VaccinationEntry): void {
    v.age = vaccineAge(v.vaccine) || null;
  }

  /** Rows to save: named vaccines only; Signature = the note's doctor where not already set. */
  private vaccinationsForSave(): VaccinationEntry[] {
    const doctor = (this.formData?.doctorName || '').trim() || null;
    return this.vaccinations
      .filter((v) => v.vaccine)
      .map((v) => ({ ...v, age: v.age || vaccineAge(v.vaccine) || null, signedBy: v.signedBy || doctor }));
  }

  removeVaccination(i: number): void {
    this.vaccinations = this.vaccinations.filter((_, idx) => idx !== i);
  }

  private todayIso(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  onHandWrittenSaved(value: string, current: string) {
    console.log('Saved handwriting for:', current);
    this.formData[current] = value;

    // 🟢 Re-enable all handwriting sections after save
    this.setActivePad(''); // empty disables none (enables all)

    const order = ['history', 'examination', 'investigation', 'treatmentPlan'];
    const nextIndex = order.indexOf(current) + 1;

    if (nextIndex < order.length) {
      const nextKey = order[nextIndex];
      console.log('Focusing on next section:', nextKey);

      const nextComponent = this.sectionRefs[nextKey];
      const nextCanvas = nextComponent?.canvasRef?.nativeElement;

      console.log('Canvas to focus:', nextCanvas);

      if (nextCanvas) {
        nextCanvas.scrollIntoView({ behavior: 'smooth', block: 'start' });
        nextCanvas.classList.add('highlight-section');
        setTimeout(() => nextCanvas.classList.remove('highlight-section'), 1000);
        setTimeout(() => nextCanvas.focus(), 600); // optional
      }
    }
  }





  // loadAssessment(appointmentId: number) {
  //   this.opdService.getAssessmentByAppointmentId(appointmentId).subscribe({
  //     next: (data) => {
  //       if (data) {

  //         this.formData = {
  //           // Patient Info
  //           patientName: data.name || '',
  //           age: data.age || '',
  //           gender: data.gender || '',
  //           uhid: data.uhId || '',
  //           consultant: data.consultant || '',
  //           department: data.department || '',
  //           date: data.date || '',
  //           assessmentTime: data.assessmentTime || '',
  //           height: data.height || '',
  //           weight: data.weight || '',

  //           // Vitals
  //           hr: data.hr || '',
  //           rr: data.rr || '',
  //           pulse: data.pulse || '',
  //           bp: data.bp || '',
  //           temp: data.temp || '',
  //           spo2: data.spo2 || '',

  //           // Nutrition
  //           dietType: data.oralDiet || '',
  //           enteralFeed: data.enteralFeed || '',
  //           npo: data.npo || false,
  //           allergies: data.allergies || '',

  //           // Pain Score
  //           painScore: data.painScore || '',

  //           // Screening
  //           otherScreening: data.screeningReq || false,
  //           counsellingImplants: data.implantCounsel || false,

  //           // Handwritten
  //           history: data.history || '',
  //           examination: data.examination || '',
  //           investigation: data.investigation || '',
  //           treatmentPlan: data.treatmentPlan || '',

  //           // Staff
  //           staffName: data.staffName || '',
  //           staffEmpId: data.staffEmpId || '',

  //           // Doctor
  //           doctorName: data.doctorName || '',
  //           kmcNo: data.kmcNo || '',
  //         };

  //         this.isEditMode = true;
  //       }
  //     },
  //     error: (err) => {
  //       console.error('Error loading OPD assessment', err);
  //     }
  //   });
  // }
// ── Scanned written note (uploaded from the doctor's app; view only here) ──
scanPages: { id: string; uploadedAt: string; thumbUrl: string | null }[] = [];
scanView: { index: number; url: string | null } | null = null;
private scanUrls: string[] = [];

private releaseScans(): void {
  this.scanUrls.forEach((u) => URL.revokeObjectURL(u));
  this.scanUrls = [];
  this.scanPages = [];
  this.scanView = null;
}

loadScans(appointmentId: number): void {
  this.releaseScans();
  this.opdService.getScannedPages(appointmentId).subscribe({
    next: (r) => {
      this.scanPages = (r?.data ?? []).map((p) => ({ id: p.id, uploadedAt: p.uploadedAt, thumbUrl: null }));
      this.scanPages.forEach((p) =>
        this.opdService.getScannedPage(appointmentId, p.id, true).subscribe({
          next: (blob) => {
            const url = URL.createObjectURL(blob);
            this.scanUrls.push(url);
            p.thumbUrl = url;
          },
          error: () => { /* the tile shows "Couldn't load" */ },
        }),
      );
    },
    // Not a doctor, or an older server without scans: just don't show the section.
    error: () => { this.scanPages = []; },
  });
}

openScan(index: number): void {
  if (!this.appointmentId || !this.scanPages[index]) return;
  this.scanView = { index, url: null };
  this.opdService.getScannedPage(this.appointmentId, this.scanPages[index].id).subscribe({
    next: (blob) => {
      const url = URL.createObjectURL(blob);
      this.scanUrls.push(url);
      if (this.scanView?.index === index) this.scanView = { index, url };
    },
    error: () => {
      this.scanView = null;
      this.messageService.add({ severity: 'error', summary: 'Scanned note', detail: "Couldn't load the page." });
    },
  });
}

stepScan(delta: number): void {
  if (!this.scanView) return;
  const next = this.scanView.index + delta;
  if (next >= 0 && next < this.scanPages.length) this.openScan(next);
}

closeScan(): void {
  this.scanView = null;
}

loadAssessment(appointmentId: number) {
  this.loadScans(appointmentId);
  this.opdService.getAssessmentByAppointmentId(appointmentId).subscribe({
    next: (data) => {
      if (data) {
        // ✅ Assessment exists → edit mode
        this.isEditMode = true;

        this.formData = {
          id: data.id, // capture id for updates
          patientName: data.name || '',
          age: data.age || '',
          gender: data.gender || '',
          uhid: data.uhId || '',
          consultant: data.consultant || '',
          department: data.department || '',
          date: data.date || '',
          assessmentTime: this.convertTo24Hour(data.assessmentTime) || '',
          height: data.height || '',
          weight: data.weight || '',

          hr: data.hr || '',
          rr: data.rr || '',
          pulse: data.pulse || '',
          bp: data.bp || '',
          temp: data.temp || '',
          spo2: data.spo2 || '',

          dietType: data.oralDiet || '',
          enteralFeed: data.enteralFeed || '',
          npo: data.npo || false,
          allergies: data.allergies || '',
          knownDrugAllergy: typeof data.knownDrugAllergy === 'boolean' ? data.knownDrugAllergy : null,
          drugAllergyDetails: data.drugAllergyDetails || '',

          painScore: data.painScore || '',
          otherScreening: data.screeningReq || false,
          counsellingImplants: data.implantCounsel || false,

          history: data.history || '',
          examination: data.examination || '',
          diagnosis: data.diagnosis || '',
          investigation: data.investigation || '',
          treatmentPlan: data.treatmentPlan || '',

          staffName: data.staffName || '',
          staffEmpId: data.staffEmpId || '',

          doctorName: data.doctorName || '',
          kmcNo: data.kmcNo || '',

          followUp: data.followUp || '',
        };
        this.setFollowUpChoice(data.followUp);
        this.vaccinations = parseVaccinations(data.vaccinations);

        // Adopt any templated path saved on this assessment so the picker
        // pre-selects + the renderer pre-fills.
        this.adoptTemplatedFromAssessment(data);

        // Load active templates for this department for the picker dropdown.
        if (data.department) this.loadTemplatesFor(data.department);

        console.log(this.formData)

      } else {
        // ❗ No assessment exists → new mode
        this.isEditMode = false;
        this.resetForm();
        this.loadAppointmentDetails(appointmentId);
      }
    },
    error: (err) => {
      console.error('Error loading OPD assessment', err);

      // fallback → load appointment
      this.resetForm();
      this.loadAppointmentDetails(appointmentId);
    }
  });
}

  // ─── Template integration helpers ──────────────────────────────────
  private loadTemplatesFor(department: string): void {
    if (!department) return;
    this.loadingTemplates = true;
    this.noteTemplateService
      .getForDoctor(department, 'opd-handwritten')
      .subscribe({
        next: (rows) => {
          this.availableTemplates = rows ?? [];
          this.loadingTemplates = false;
          // Auto-pick default if doctor hasn't already selected (or had a saved choice).
          if (!this.selectedTemplateId && this.availableTemplates.length > 0) {
            const def = this.availableTemplates.find((t) => t.isDefault);
            if (def) this.applyTemplateSelection(def.id);
          }
        },
        error: () => { this.loadingTemplates = false; },
      });
  }

  /** Pull templatedValues snapshot from a loaded assessment, if present. */
  private adoptTemplatedFromAssessment(data: { noteTemplateId?: string; templatedValues?: string }): void {
    if (data?.noteTemplateId) this.selectedTemplateId = data.noteTemplateId;
    if (typeof data?.templatedValues === 'string' && data.templatedValues.length > 0) {
      try {
        const parsed = JSON.parse(data.templatedValues) as { _schema?: FieldDef[]; _values?: Record<string, unknown> };
        if (parsed?._values) this.templateValues = parsed._values;
        if (Array.isArray(parsed?._schema) && parsed._schema.length > 0) {
          this.activeTemplateFields = parsed._schema;
        }
      } catch { /* fall through */ }
    }
  }

  /** Picker change handler. */
  onTemplateSelected(templateId: string): void {
    this.applyTemplateSelection(templateId);
  }

  private applyTemplateSelection(templateId: string): void {
    this.selectedTemplateId = templateId;
    if (!templateId) { this.activeTemplateFields = []; return; }
    const tpl = this.availableTemplates.find((t) => t.id === templateId);
    if (tpl) {
      this.activeTemplateFields = tpl.fields ?? [];
      const seeded: Record<string, unknown> = { ...this.templateValues };
      for (const f of this.activeTemplateFields) {
        if (!(f.key in seeded)) {
          seeded[f.key] = f.type === 'multiselect' ? [] : f.type === 'checkbox' ? false : '';
        }
      }
      this.templateValues = seeded;
    }
  }

  onTemplateValuesChange(values: Record<string, unknown>): void {
    this.templateValues = values;
  }

  get isTemplated(): boolean {
    return !!this.selectedTemplateId && this.activeTemplateFields.length > 0;
  }

  /**
   * Merge voice/AI values into the template form without losing what the
   * doctor already entered: empty answers are skipped, and table fields
   * (e.g. ENT ear R/L grid) are merged cell by cell.
   */
  private mergeAiValues(current: Record<string, any>, incoming?: Record<string, unknown> | null): Record<string, any> {
    const next: Record<string, any> = { ...current };
    for (const [key, value] of Object.entries(incoming ?? {})) {
      if (value === null || value === undefined) continue;
      if (typeof value === 'string' && !value.trim()) continue;
      if (typeof value === 'object' && !Array.isArray(value)) {
        const prev = current[key] && typeof current[key] === 'object' ? current[key] : {};
        const table: Record<string, any> = { ...prev };
        for (const [row, cells] of Object.entries(value as Record<string, any>)) {
          table[row] = { ...(prev[row] ?? {}), ...(cells ?? {}) };
        }
        next[key] = table;
        continue;
      }
      next[key] = value;
    }
    return next;
  }

  /**
   * Phase 9.21 — send the doctor's dictation to OpenAI, which structures it
   * into the selected template's fields. The result only PRE-FILLS the form;
   * the doctor reviews/edits before saving (never auto-saved).
   */
  autoFillFromAi(): void {
    this.aiError = '';
    if (!this.selectedTemplateId) { this.aiError = 'Pick a template first.'; return; }
    if (!this.aiDictation.trim()) { this.aiError = 'Enter or dictate some notes to structure.'; return; }
    this.aiDrafting = true;
    this.opdService.aiDraft({
      noteTemplateId: this.selectedTemplateId,
      dictation: this.aiDictation.trim(),
      header: {
        name: this.formData.patientName ?? null,
        age: this.formData.age ?? null,
        gender: this.formData.gender ?? null,
        vitals: [
          this.formData.bp ? 'BP ' + this.formData.bp : '',
          this.formData.pulse ? 'P ' + this.formData.pulse : '',
          this.formData.spo2 ? 'SpO2 ' + this.formData.spo2 : '',
          this.formData.temp ? 'T ' + this.formData.temp : '',
        ].filter(Boolean).join(', ') || null,
      },
    }).subscribe({
      next: (r) => {
        this.aiDrafting = false;
        // Merge AI values over the current ones (only known keys come back).
        this.templateValues = this.mergeAiValues(this.templateValues, r.templatedValueMap);
        this.messageService.add({ severity: 'success', summary: 'AI draft ready', detail: 'Review and edit before saving.', life: 4000 });
      },
      error: (e) => {
        this.aiDrafting = false;
        this.aiError = e?.error?.error || 'AI draft failed';
      },
    });
  }

  /**
   * Build pdfMake content blocks for the templated fields. Hand-written
   * canvas fields are rendered as images (base64 data URLs); other types
   * become labelled key/value lines, grouped by `group` if present.
   */
  buildTemplatedPdfContent(): unknown[] {
    if (!this.isTemplated) return [];
    const content: unknown[] = [{ text: 'Department-specific fields:', style: 'sectionHeader' }];

    // Sort + group via the renderer's own helper, so print can't drift from screen.
    for (const { group, fields } of groupAndSort(this.activeTemplateFields)) {
      if (group) {
        content.push({ text: group, style: 'subheader', margin: [0, 8, 0, 4] });
      }
      for (const f of fields) {
        const raw = this.templateValues[f.key];
        if (f.type === 'handwritten' && typeof raw === 'string' && raw.startsWith('data:image')) {
          content.push({ text: `${f.label}:`, bold: true, margin: [0, 4, 0, 2] });
          content.push({ image: raw, width: 380, margin: [0, 0, 0, 10] });
        } else if (f.type === 'table') {
          content.push({ text: `${f.label}:`, bold: true, margin: [0, 4, 0, 2] });
          content.push(this.buildTemplatedTablePdfBlock(f, raw));
        } else {
          const formatted = this.formatTemplatedFieldForPrint(f.type, raw);
          content.push({ text: `${f.label}: ${formatted}`, margin: [0, 0, 0, 4] });
        }
      }
    }
    content.push({ text: '', margin: [0, 0, 0, 10] }); // trailing spacer
    return content;
  }

  /** Renders a `type: table` field's rows x columns grid as a pdfMake table. */
  private buildTemplatedTablePdfBlock(f: FieldDef, raw: unknown): unknown {
    const rows = f.rows ?? [];
    const columns = f.columns ?? [];
    const data = (raw ?? {}) as Record<string, Record<string, unknown>>;
    return {
      table: {
        widths: ['*', ...columns.map(() => 'auto')],
        body: [
          [{ text: '', bold: true }, ...columns.map((c) => ({ text: c, bold: true }))],
          ...rows.map((r) => [
            { text: r, bold: true },
            ...columns.map((c) => {
              const cell = data[r]?.[c];
              return { text: cell == null || cell === '' ? '—' : String(cell) };
            }),
          ]),
        ],
      },
      margin: [0, 0, 0, 10],
    };
  }

  private formatTemplatedFieldForPrint(type: string, raw: unknown): string {
    if (raw === null || raw === undefined || raw === '') return '—';
    switch (type) {
      case 'multiselect':
        return Array.isArray(raw) ? (raw as string[]).join(', ') : String(raw);
      case 'checkbox':
        return raw ? 'Yes' : 'No';
      case 'date':
        try { return new Date(String(raw)).toLocaleDateString(); }
        catch { return String(raw); }
      case 'datetime':
        try { return new Date(String(raw)).toLocaleString(); }
        catch { return String(raw); }
      default:
        return String(raw);
    }
  }


  submitForm() {
    if (this.formData.knownDrugAllergy === true && !String(this.formData.drugAllergyDetails || '').trim()) {
      this.messageService.add({ severity: 'warn', summary: 'Drug allergy', detail: 'Enter the drug allergy details (drug and reaction).' });
      return;
    }
    if (this.formData.knownDrugAllergy !== true) this.formData.drugAllergyDetails = '';
    this.isSubmitting = true;
    this.formData.age = this.formData.age.toString()
    this.formData.appointmentId = this.appointmentId;
    this.formData.followUp = this.followUpValue || null;
    this.formData.vaccinations = this.vaccinationsForSave();
    // Templated path — bake the picker selection + value map into the payload.
    // Backend snapshots the field defs into templatedValues at save-time.
    if (this.selectedTemplateId) {
      this.formData.noteTemplateId = this.selectedTemplateId;
      this.formData.templatedValueMap = this.templateValues;
    }
    if (this.isEditMode && this.formData.id) {
      this.opdService.updateAssessment(this.formData.id, this.formData).subscribe({
        next: (res) => {
          this.isSubmitting = false;
          this.messageService.add({ severity: 'success', summary: 'Updated', detail: 'Assessment updated successfully' });
          this.saved.emit(res);  // 🟢 Emit updated data
          // Stay open so Print / WhatsApp work straight away; the Close button leaves.
          this.dispatchInvestigationOrder(() => {});
        },
        error: (err) => {
          this.isSubmitting = false;
          this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to update assessment' });
        }
      });
    } else {
      this.opdService.saveAssessment(this.formData).subscribe({
        next: (res: any) => {
          this.isSubmitting = false;
          // Sprint 3f — capture id so the Admit-to-IPD button can enable without a reload.
          const createdId = res?.id ?? res?.data?.id;
          if (createdId != null) {
            this.formData.id = createdId;
            this.isEditMode = true;
          }
          this.messageService.add({ severity: 'success', summary: 'Created', detail: 'Assessment saved successfully' });
          this.saved.emit(res);  // 🟢 Emit new record
          // Stay open so Print / WhatsApp work straight away; the Close button leaves.
          this.dispatchInvestigationOrder(() => {});
        },
        error: (err) => {
          this.isSubmitting = false;
          this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to save assessment' });
        }
      });
    }
  }

  /**
   * Dispatch the embedded lab/radiology selections as a real investigation
   * order, then run `done`. No selection → just runs `done`. An order failure
   * is surfaced but never blocks closing the note (the assessment is already
   * persisted at this point).
   */
  private dispatchInvestigationOrder(done: () => void): void {
    const payload = this.investigationOrderComp?.buildPayload();
    if (!payload) {
      done();
      return;
    }
    this.appointmentService.createOrder(payload).subscribe({
      next: () => {
        this.messageService.add({ severity: 'success', summary: 'Investigation', detail: 'Investigation order placed' });
        // The form stays open after Submit — clear the ticks so a second
        // Submit doesn't order the same tests again.
        this.investigationOrderComp?.clearSelection();
        done();
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Investigation', detail: 'Note saved, but the investigation order failed' });
        done();
      },
    });
  }

  /**
   * pdfMake nodes for the lab/radiology tests selected in the embedded grid —
   * labs as a category→tests table, radiology with its safety-screening line.
   * Returns [] when nothing is selected (or the grid isn't mounted).
   */
  /**
   * Render a note field for the PDF. Handwritten canvas values are base64
   * data-URLs → image; anything else (typed text) → plain text. Avoids pdfMake
   * treating typed text as an image filename and throwing "Invalid image".
   */
  /**
   * Heading + value for one free-text / hand-written section, or [] when the
   * doctor left it blank.
   *
   * A doctor using their own template fills the template's fields instead of
   * these fixed sections, so the fixed ones stay empty — they used to print as
   * a run of headings each followed by a dash. An empty section says nothing
   * and is omitted from the printout entirely.
   */
  private noteSection(label: string, value: any): any[] {
    const blank = value === null || value === undefined || String(value).trim() === '';
    if (blank) return [];
    return [
      { text: label, style: 'sectionHeader' },
      this.renderNoteField(value),
    ];
  }

  private renderNoteField(value: any): any {
    if (value === null || value === undefined || value === '') {
      return { text: '-', margin: [0, 5, 0, 15] };
    }
    if (typeof value === 'string' && value.startsWith('data:image')) {
      return { image: value, width: 400, margin: [0, 5, 0, 15] };
    }
    return { text: String(value), margin: [0, 5, 0, 15] };
  }

  /** Shared pdfMake table layout: shaded header row, light grid, padding. */
  private get pdfGridLayout(): any {
    return {
      fillColor: (rowIndex: number) => (rowIndex === 0 ? '#eef3fa' : null),
      hLineColor: () => '#d6dce5',
      vLineColor: () => '#d6dce5',
      hLineWidth: () => 0.7,
      vLineWidth: () => 0.7,
      paddingTop: () => 4,
      paddingBottom: () => 4,
      paddingLeft: () => 6,
      paddingRight: () => 6,
    };
  }

  private buildInvestigationOrdersPdf(): any[] {
    const comp = this.investigationOrderComp;
    if (!comp) return [];
    // Unified source: live selection merged with saved prior orders, so the
    // section prints whether or not the order was already saved this session.
    // Rendering is shared with the patient module's visit summary.
    return buildInvestigationBlocks(comp.getPrintableInvestigations() as any);
  }

  /**
   * pdfMake nodes for the on-screen prescription (drug rows). Returns [] when
   * the prescription grid isn't mounted or has no filled rows.
   */
  private buildPrescriptionPdf(rx: { prescribedDate: string; tablets: any[]; remarks?: string } | null): any[] {
    // Shared with the patient module's visit summary so both print the same table.
    return buildPrescriptionBlocks(rx?.tablets ?? [], rx?.remarks);
  }


  // Sprint 3f — Admit-to-IPD handlers.
  openAdmitToIpd(): void {
    if (!this.admitEligible) return;
    this.admitContext = {
      sourceId: this.appointmentId as number,
      prn: this.formData?.uhid ?? null,
      patientName: this.formData?.patientName ?? null,
      referringDoctor: this.formData?.doctorName || this.formData?.consultant || null,
      summary: [this.formData?.treatmentPlan, this.formData?.investigation]
        .filter((s: string | undefined) => !!s)
        .join('\n\n') || null,
      suggestedAdmissionType: 'elective',
    };
    this.admitModalVisible = true;
  }

  onAdmittedToIpd(_event: AdmittedEvent): void {
    this.admitModalVisible = false;
    // Parent (TodayConsultations) receives the underlying `close` event via
    // the existing saved→close emission pattern when appropriate. Here we
    // simply close the admit modal; the OPD modal's own lifecycle continues.
  }

  // Phase 3 (WF-2) — Refer for Admission handlers.
  openReferModal(): void {
    if (!this.admitEligible) return;
    this.referErrorMessage = '';
    this.referSuccessMessage = '';
    // Seed diagnosis from treatment plan if it's plain text (not a data URL).
    const tp: string = this.formData?.treatmentPlan || '';
    this.referForm = {
      diagnosis: tp && !tp.startsWith('data:') ? tp.split('\n')[0].slice(0, 200) : '',
      urgency: 'routine',
      preferredBedType: 'general',
      admissionType: 'elective',
    };
    this.referModalVisible = true;
  }

  closeReferModal(): void {
    this.referModalVisible = false;
  }

  submitReferForAdmission(): void {
    if (!this.appointmentId) {
      this.referErrorMessage = 'Missing appointment id.';
      return;
    }
    if (!this.referForm.diagnosis || this.referForm.diagnosis.trim().length < 3) {
      this.referErrorMessage = 'Diagnosis is required (min 3 chars).';
      return;
    }
    const doctorName = this.formData?.doctorName || this.formData?.consultant;
    if (!doctorName || doctorName.trim().length < 2) {
      this.referErrorMessage = 'Admitting doctor name is required (set Doctor Name above).';
      return;
    }
    this.referSubmitting = true;
    this.referErrorMessage = '';
    this.opdService
      .referForAdmission({
        appointmentId: this.appointmentId as number,
        diagnosis: this.referForm.diagnosis.trim(),
        urgency: this.referForm.urgency,
        preferredBedType: this.referForm.preferredBedType,
        admittingDoctorName: doctorName.trim(),
        admissionType: this.referForm.admissionType,
      })
      .subscribe({
        next: (res) => {
          this.referSubmitting = false;
          const admissionNo = res?.data?.admission?.admissionNo || '';
          this.referSuccessMessage = `Bed request raised${admissionNo ? ' for ' + admissionNo : ''}. Nursing station will accept and notify.`;
          this.messageService.add({
            severity: 'success',
            summary: 'Referred for admission',
            detail: this.referSuccessMessage,
            life: 5000,
          });
          setTimeout(() => {
            this.referModalVisible = false;
          }, 1500);
        },
        error: (err) => {
          this.referSubmitting = false;
          this.referErrorMessage =
            err?.error?.error || err?.error?.message || 'Failed to refer for admission.';
        },
      });
  }
  /** Print in progress — spinner on the button + overlay; blocks double clicks. */
  printing = false;

  async printAssessment() {
    if (this.printing) return;
    // Eye-department visits keep the full assessment print: the consultation
    // summary design has no ophthalmology section, so it would drop the eye findings.
    if (this.showOphthalmology) {
      this.printing = true;
      try { await this.printAssessmentLegacy(); } finally { this.printing = false; }
      return;
    }

    // Everyone else prints the consultation summary — the same PDF the patient
    // gets on WhatsApp and the doctor mobile app sends — built on the server
    // from the SAVED note.
    if (!this.appointmentId || !this.formData?.id) {
      this.messageService.add({ severity: 'warn', summary: 'Save first', detail: 'Save the OPD note before printing.' });
      return;
    }
    if (!(await this.downloadOtp.verify('OPD assessment PDF'))) return;
    this.printing = true;
    this.appointmentService.getVisitSummaryPdf(this.appointmentId).subscribe({
      next: async (blob: Blob) => {
        try { await openServerPdf(blob, `VisitSummary_${this.formData?.date || this.appointmentId}.pdf`); }
        finally { this.printing = false; }
      },
      error: async (err: any) => {
        this.printing = false;
        const detail = await serverPdfErrorMessage(err, 'Could not load the visit summary.');
        this.messageService.add({ severity: 'error', summary: 'Error', detail });
      },
    });
  }

  /** The full "OPD Initial Assessment" print, built in the browser from the form. */
  private async printAssessmentLegacy() {
    if (!(await this.downloadOtp.verify('OPD assessment PDF'))) return;
    // PDF library is loaded only when a PDF is generated.
    const pdfMake = await loadPdfMake();
    const d = this.formData;
    // Live values from the form's own controls (formData gets them on Submit).
    d.followUp = this.followUpValue;
    d.vaccinations = this.vaccinationsForSave();
    const now = new Date();
    const logoUrl = "/rash-logo.png";
    d.doctorSign = '';
    if (d.doctorSign && d.doctorSign.startsWith('http')) {
      d.doctorSign = await this.getBase64ImageFromURL(d.doctorSign);
    }

    // Prescription for the PDF — on-screen rows, else the latest saved Rx.
    const rxPrint = this.prescriptionComp
      ? await this.prescriptionComp.getPrescriptionForPrintAsync()
      : null;

    // JMRH letterhead background (shared helper) — provides the hospital header
    // band + footer; content starts below it via brand.pageMargins.
    const brand = await getJmrhPdfBranding();

    this.getBase64ImageFromURL(logoUrl).then((logoBase64) => {
      // Body comes from the shared builder so this print and the patient
      // module's "Print Full OPD Summary" can never drift apart.
      const docDefinition: any = {
        pageSize: "A4",
        pageMargins: brand.pageMargins,
        background: brand.background,
        images: brand.images,
        footer: brand.footer,
        content: buildOpdAssessmentContent({
          d,
          templatedBlocks: this.isTemplated ? this.buildTemplatedPdfContent() : [],
          eyeBlocks: this.showOphthalmology && this.eyeComp
            ? this.eyeComp.buildEyeSectionsForOpdNote()
            : [],
          investigationBlocks: this.buildInvestigationOrdersPdf(),
          prescriptionBlocks: this.buildPrescriptionPdf(rxPrint),
          noteSection: (label, value) => this.noteSection(label, value),
        }),
        styles: OPD_ASSESSMENT_PDF_STYLES,
        pageBreakBefore: keepHeadingsWithContent,
      };

      pdfMake.createPdf(docDefinition).open();
    });
  }
  // printAssessment() {
  //   const d = this.formData;
  //   const now = new Date();
  //   const logoUrl = "/rash-logo.png";

  //   // ✅ Prepare promises for both images
  //   const logoPromise = this.getBase64ImageFromURL(logoUrl);
  //   const doctorSignPromise = d.doctorSign
  //     ? this.getBase64ImageFromURL(d.doctorSign)
  //     : Promise.resolve(null);

  //   // ✅ Wait for both images
  //   Promise.all([logoPromise, doctorSignPromise])
  //     .then(([logoBase64, doctorSignBase64]) => {
  //       const docDefinition: any = {
  //         pageSize: "A4",
  //         pageMargins: [40, 40, 40, 40],
  //         footer: function (currentPage: number, pageCount: number) {
  //           return {
  //             columns: [
  //               {
  //                 text: `Jayadev Memorial Rashtrrothana Hospital & Research Centre \nPrinted: ${now.toLocaleDateString()} ${now.toLocaleTimeString()}`,
  //                 alignment: "left",
  //                 fontSize: 9,
  //               },
  //               {
  //                 text: `Page ${currentPage} of ${pageCount}`,
  //                 alignment: "right",
  //                 fontSize: 9,
  //               },
  //             ],
  //             margin: [40, 0],
  //           };
  //         },
  //         content: [
  //           // ✅ Logo + Header
  //           { image: logoBase64, width: 130, alignment: "center" },
  //           {
  //             text: "Jayadev Memorial Rashtrrothana Hospital & Research Centre",
  //             style: "header",
  //             alignment: "center",
  //             margin: [0, 30, 0, 0],
  //           },
  //           {
  //             text: "OPD INITIAL ASSESSMENT",
  //             style: "subheader",
  //             alignment: "center",
  //             margin: [0, 10, 0, 20],
  //           },

  //           // ✅ Patient Info
  //           {
  //             table: {
  //               widths: ["*", "*", "*"],
  //               body: [
  //                 [
  //                   { text: `Name: ${d.patientName || "-"}` },
  //                   { text: `Age/Sex: ${d.age || "-"} / ${d.gender || "-"}` },
  //                   { text: `UHID: ${d.uhid || "-"}` },
  //                 ],
  //                 [
  //                   { text: `Ht: ${d.height || "-"}` },
  //                   { text: `Wt: ${d.weight || "-"}` },
  //                   { text: `Date: ${d.date || "-"}` },
  //                 ],
  //                 [
  //                   { text: `Consultant: ${d.consultant || "-"}` },
  //                   { text: `Department: ${d.department || "-"}` },
  //                   { text: `Assessment Time: ${d.assessmentTime || "-"}` },
  //                 ],
  //               ],
  //             },
  //             margin: [0, 0, 0, 20],
  //           },

  //           // ✅ Vitals
  //           { text: "Vitals:", style: "sectionHeader" },
  //           {
  //             columns: [
  //               { text: `HR: ${d.hr || "-"}` },
  //               { text: `RR: ${d.rr || "-"}` },
  //               { text: `Pulse: ${d.pulse || "-"}` },
  //               { text: `BP: ${d.bp || "-"}` },
  //               { text: `Temp: ${d.temp || "-"}` },
  //               { text: `SPO2: ${d.spo2 || "-"}` },
  //             ],
  //             margin: [0, 0, 0, 20],
  //           },

  //           // ✅ Nutrition
  //           { text: "Nutritional Assessment:", style: "sectionHeader" },
  //           {
  //             table: {
  //               widths: ["*", "*", "*", "*"],
  //               body: [
  //                 [
  //                   { text: `Oral: ${d.dietType || "-"}` },
  //                   { text: `Enteral: ${d.enteralFeed || "-"}` },
  //                   { text: `NPO: ${d.npo ? "Yes" : "No"}` },
  //                   { text: `Allergies: ${d.allergies || "None"}` },
  //                 ],
  //               ],
  //             },
  //             margin: [0, 0, 0, 20],
  //           },

  //           // ✅ Pain Score
  //           { text: "Pain Score:", style: "sectionHeader" },
  //           {
  //             table: {
  //               widths: ["auto", "*"],
  //               body: [
  //                 ["0", d.painScore === "0" ? "No hurt - Selected" : "No hurt"],
  //                 ["1-3", d.painScore === "1-3" ? "Mild - Selected" : "Mild"],
  //                 ["4-7", d.painScore === "4-7" ? "Moderate - Selected" : "Moderate"],
  //                 ["8-10", d.painScore === "8-10" ? "Severe - Selected" : "Severe"],
  //               ],
  //             },
  //             margin: [0, 0, 0, 20],
  //           },

  //           // ✅ Screening
  //           { text: "Screening:", style: "sectionHeader" },
  //           {
  //             table: {
  //               widths: ["*", "*"],
  //               body: [
  //                 [
  //                   { text: `Requirement for any other screening: ${d.otherScreening ? "Yes" : "No"}` },
  //                   { text: `Counselling on implants: ${d.counsellingImplants ? "Yes" : "No"}` },
  //                 ],
  //               ],
  //             },
  //             margin: [0, 0, 0, 20],
  //           },

  //           // ✅ Handwritten sections
  //           { text: "History:", style: "sectionHeader" },
  //           d.history ? { image: d.history, width: 400, margin: [0, 5, 0, 15] } : { text: "-" },

  //           { text: "Examination:", style: "sectionHeader" },
  //           d.examination ? { image: d.examination, width: 400, margin: [0, 5, 0, 15] } : { text: "-" },

  //           { text: "Investigation:", style: "sectionHeader" },
  //           d.investigation ? { image: d.investigation, width: 400, margin: [0, 5, 0, 15] } : { text: "-" },

  //           { text: "Treatment Plan:", style: "sectionHeader" },
  //           d.treatmentPlan ? { image: d.treatmentPlan, width: 400, margin: [0, 5, 0, 15] } : { text: "-" },

  //           // ✅ Staff
  //           { text: "Staff:", style: "sectionHeader" },
  //           {
  //             text: `Name: ${d.staffName || "-"}, Emp ID: ${d.staffEmpId || "-"}`,
  //             margin: [0, 0, 0, 20],
  //           },

  //           // ✅ Doctor Signature Section
  //           { text: "Doctor:", style: "sectionHeader" },
  //           {
  //             table: {
  //               widths: ["auto", "*"],
  //               body: [
  //                 [
  //                   doctorSignBase64
  //                     ? { image: doctorSignBase64, width: 120, margin: [0, 5, 0, 5] }
  //                     : { text: "Signature: Not Available" },
  //                   {
  //                     stack: [
  //                       { text: `Name: ${d.doctorName || "-"}` },
  //                       { text: `Department: ${d.department || "-"}` },
  //                       { text: `KMC No: ${d.kmcNo || "-"}` },
  //                     ],
  //                     margin: [10, 5, 0, 0],
  //                   },
  //                 ],
  //               ],
  //             },
  //             layout: "noBorders",
  //             margin: [0, 10, 0, 0],
  //           },
  //         ],
  //         styles: {
  //           header: { fontSize: 16, bold: true },
  //           subheader: { fontSize: 14, bold: true },
  //           sectionHeader: { fontSize: 12, bold: true, margin: [0, 10, 0, 5] },
  //         },
  //       };

  //       pdfMake.createPdf(docDefinition).open();
  //     })
  //     .catch((err) => {
  //       console.error("❌ Error generating PDF:", err);
  //     });
  // }
  private getBase64ImageFromURL(url: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "Anonymous";  // important for cross-domain images
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        ctx?.drawImage(img, 0, 0);
        const dataURL = canvas.toDataURL("image/png");
        resolve(dataURL);
      };
      img.onerror = (err) => {
        reject(err);
      };
      img.src = url;
    });
  }
  // Load appointment details
  loadAppointmentDetails(appointmentId: number) {
    this.appointmentService.getAppointmentById(appointmentId).subscribe({
      next: (appt) => {
        if (!appt) return;

        const user = appt.user || {};

        // 🧠 Extract clean staff name from username (e.g. "keerthu_superadmin@rashtrotthana" → "Keerthu")
        let staffName = '';
        if (user.username) {
          const raw = user.username.split('@')[0]; // remove domain
          const base = raw.split('_')[0];          // remove role suffix
          staffName = base.charAt(0).toUpperCase() + base.slice(1); // capitalize first letter
        }

        this.formData = {
          ...this.formData,   // keep handwritten sections, etc.

          // Patient Info
          patientName: appt.patientName || '',
          age: appt.age || '',
          gender: appt.gender || '',
          uhid: appt.prnNumber?.toString() || '',
          consultant: appt.doctorName || '',
          department: appt.department || '',
          date: appt.date || '',
          assessmentTime: this.convertTo24Hour(appt.time) || '',

          // Vitals (from appointment table itself)
          bp: appt.BPs && appt.BPd ? `${appt.BPs}/${appt.BPd}` : '',
          hr: appt.pulse || '',
          rr: appt.RR || '',
          temp: appt.temp || '',
          spo2: appt.spo2 || '',
          height: appt.height || '',
          weight: appt.weight || '',

          // Doctor details
          doctorName: appt.doctorName || '',
          kmcNo: appt.doctor?.kmcNumber || '', // if relation loaded
          staffName: staffName,
          staffEmpId: appt.user?.employeeId?.toString() || '',
          doctorSign: appt.doctor?.signUrl || ''
        };

        // Load department-scoped templates for the picker.
        if (appt.department) this.loadTemplatesFor(appt.department);
      },
      error: (err) => {
        console.error("Error loading appointment", err);
      }
    });
  }
  setActivePad(activeKey: string): void {
    const pads = {
      history: this.historyComp,
      examination: this.examinationComp,
      investigation: this.investigationComp,
      treatmentPlan: this.treatmentPlanComp,
    };

    Object.keys(pads).forEach(key => {
      pads[key as keyof typeof pads]?.setReadOnly(!!activeKey && key !== activeKey);
    });
  }

  // uploadVoice(file: File) {
  //   const formData = new FormData();
  //   formData.append('audio', file);
  //   this.voiceOPDService.uploadVoice(file).subscribe({
  //     next: (res) => {
  //       console.log('Voice response:', res);

  //       // Fill text data
  //       this.formData.history = res.history || '';
  //       this.formData.examination = res.examination || '';
  //       this.formData.investigation = res.investigation || '';
  //       this.formData.treatmentPlan = res.treatmentPlan || '';

  //       // Update handwriting pads
  //       // this.updateHandwrittenSections();
  //     },
  //     error: (err) => {
  //       console.error('Voice upload failed', err);
  //     }
  //   });
  // }
  uploadVoice(file: File) {
  this.voiceProcessing = true;
  // Phase 9.21 — when a template is selected, the backend structures the
  // transcript into THAT template's dynamic fields; otherwise it returns the
  // fixed history/examination/investigation/treatmentPlan sections.
  this.voiceOPDService.uploadVoice(file, this.selectedTemplateId || undefined).subscribe({
    next: (res) => {
      console.log('Voice response:', res);
      this.voiceProcessing = false;

      if (this.isTemplated && res.templatedValueMap) {
        // Merge structured speech into the dynamic template fields.
        this.templateValues = this.mergeAiValues(this.templateValues, res.templatedValueMap);
      } else {
        // Legacy fixed sections.
        this.updateSection('history', res.history);
        this.updateSection('examination', res.examination);
        this.updateSection('diagnosis', (res as any).diagnosis);
        this.updateSection('investigation', res.investigation);
        this.updateSection('treatmentPlan', res.treatmentPlan);
      }
    },
    error: (err) => {
      console.error('Voice upload failed', err);
      this.voiceProcessing = false;
    }
  });
}
updateSection(key: string, newText?: string) {
  if (!newText) return;

  const existingText = this.formData[key];

  // If empty → fill
  if (!existingText || existingText.trim() === '') {
    this.formData[key] = newText;
  } 
  // If already exists → append with line break
  else {
    this.formData[key] = existingText + '\n' + newText;
  }
}

  async startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      this.mediaRecorder = new MediaRecorder(stream, {
        mimeType: 'audio/webm'
      });

      this.audioChunks = [];

      this.mediaRecorder.ondataavailable = (event) => {
        this.audioChunks.push(event.data);
      };

      this.mediaRecorder.start();
      this.isRecording = true;

      console.log('Recording started...');
    } catch (err) {
      console.error('Microphone access denied', err);
    }
  }
  stopRecording() {
    if (!this.mediaRecorder) return;

    this.mediaRecorder.stop();
    this.isRecording = false;

    this.mediaRecorder.onstop = () => {
      // const audioBlob = new Blob(this.audioChunks, { type: 'audio/wav' });
      // const audioFile = new File([audioBlob], 'voice.wav', { type: 'audio/wav' });
      const audioBlob = new Blob(this.audioChunks, { type: 'audio/webm' });
      const audioFile = new File([audioBlob], 'voice.webm', { type: 'audio/webm' });

      this.uploadVoice(audioFile);
    };

    console.log('Recording stopped...');
  }

convertTo24Hour(time: string): string {
  if (!time) return '';

  const [timePart, modifier] = time.split(' ');
  let [hours, minutes] = timePart.split(':');

  let h = parseInt(hours, 10);

  if (modifier === 'PM' && h < 12) {
    h += 12;
  }
  if (modifier === 'AM' && h === 12) {
    h = 0;
  }

  return `${h.toString().padStart(2, '0')}:${minutes}`;
}

}
