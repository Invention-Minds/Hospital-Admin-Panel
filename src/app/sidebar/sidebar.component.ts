import { Component , OnInit, Output, EventEmitter, HostListener} from '@angular/core';
import { Router, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs/operators';
import { SettingsComponent } from "../settings/settings/settings.component";
import { AppointmentConfirmService } from '../services/appointment-confirm.service';
import { ResearchCaseService } from '../services/research-case.service';
import { NurseOrderService } from '../services/nurse-order.service';
import { QualityUnitService } from '../services/quality-unit.service';
import { isQualityViewer, isQualityEditor, isInfectionControlEditor, canOpenFeedback, isFeedbackViewer, isManagementLevel, DEPARTMENT_HEAD } from '../quality/quality-access';

@Component({
  selector: 'app-sidebar',
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.css',
  
})
export class SidebarComponent implements OnInit {
  role: string = '';
  subAdminType: string = '';
  adminType: string = '';
  departmentName: string = '';
  type: string[] = [];
  // openSetting: boolean = false;
  /** Research case studies link — research doctors, committee members, admins. */
  showCaseStudies = false;
  /** Doctors: medicines nurses entered for them, waiting for approval. */
  approvalsPending = 0;
  /** HOD / deputy / executive of an active unit — gets the Audits link whatever the login type. */
  sitsOnUnit = false;
  constructor(private appointmentService: AppointmentConfirmService, private router: Router, private researchCases: ResearchCaseService, private nurseOrders: NurseOrderService, private qualityUnits: QualityUnitService) {}

  // ── Accordion state ───────────────────────────────────────────────────
  // Only one section is expanded at a time (strict accordion). expandedGroup
  // is the key of the open section; activeGroup is the section that owns the
  // current route (drives the header highlight + auto-open on load/navigation).
  expandedGroup: string | null = null;
  activeGroup: string | null = null;

  // Route-prefix → section key. Matching is longest-prefix (see groupForUrl),
  // so more specific admin routes (e.g. /surgery-ot/setup) win over the broad
  // OT prefix (/surgery-ot). Mirror the template: adding a link means adding
  // its route here, or its section won't auto-open/highlight for that route.
  private readonly groupRoutes: { prefix: string; group: string }[] = [
    // OPD / Front Desk
    { prefix: '/appointments', group: 'opd' },
    { prefix: '/nursing', group: 'opd' },              // /nursing/<blockId>
    { prefix: '/doctor-appointments', group: 'opd' },
    { prefix: '/whatsapp-queries', group: 'opd' },
    { prefix: '/doorstep-requests', group: 'opd' },
    { prefix: '/patient', group: 'opd' },              // + /patient/timeline
    { prefix: '/doctor', group: 'opd' },
    { prefix: '/doctor-updates', group: 'opd' },
    { prefix: '/health-checkup', group: 'opd' },
    { prefix: '/optometry', group: 'opd' },
    // Investigations
    { prefix: '/services', group: 'investigations' },
    { prefix: '/radiology-services', group: 'investigations' },
    { prefix: '/lab', group: 'investigations' },
    { prefix: '/therapy', group: 'investigations' },   // /therapy + /therapy-list
    // Emergency & MLC
    { prefix: '/emergency', group: 'emergency' },      // + /emergency/*
    { prefix: '/mlc', group: 'emergency' },
    { prefix: '/incidents', group: 'emergency' },
    { prefix: '/feedback', group: 'emergency' },
    { prefix: '/complaints', group: 'emergency' },
    { prefix: '/quality', group: 'emergency' },
    // IPD
    { prefix: '/ipd', group: 'ipd' },
    { prefix: '/ward-census', group: 'ipd' },
    { prefix: '/icu-transfer-queue', group: 'ipd' },
    { prefix: '/staff-handover', group: 'ipd' },
    { prefix: '/daycare', group: 'ipd' },
    // OT MGMT
    { prefix: '/surgery-ot', group: 'ot' },            // workbench/requisitions/reports/board
    { prefix: '/discharge/queue', group: 'ot' },
    { prefix: '/discharge/mt-queue', group: 'ot' },
    { prefix: '/pharmacy/queue', group: 'ot' },
    { prefix: '/nurse/medication-inbox', group: 'ot' },
    { prefix: '/op-procedures', group: 'ot' },
    { prefix: '/surgery', group: 'ot' },               // legacy /surgery
    // Dietetics
    { prefix: '/dietetics/queue', group: 'dietetics' },
    { prefix: '/dietetics/canteen', group: 'dietetics' },
    { prefix: '/dietetics/sheet', group: 'dietetics' },
    { prefix: '/dietetics/census', group: 'dietetics' },
    { prefix: '/dietetics/labels', group: 'dietetics' },
    { prefix: '/dietetics/rounds', group: 'dietetics' },
    { prefix: '/dietetics/nutrition', group: 'dietetics' },
    // Discharge & Finance
    { prefix: '/estimation', group: 'discharge' },
    { prefix: '/lama-dama', group: 'discharge' },
    // Reporting
    { prefix: '/report', group: 'reporting' },
    { prefix: '/tv-control', group: 'reporting' },
    // Admin & Compliance
    { prefix: '/masters', group: 'admin' },
    { prefix: '/surgery-ot/setup', group: 'admin' },
    { prefix: '/surgery-ot/templates', group: 'admin' },
    { prefix: '/treatment-dashboard', group: 'admin' },
    { prefix: '/lab-radiology', group: 'admin' },
    { prefix: '/staff/nurses', group: 'admin' },
    { prefix: '/nursing-stations', group: 'admin' },
    { prefix: '/scheduling/roster', group: 'admin' },
    { prefix: '/duty-signin', group: 'admin' },
    { prefix: '/note-templates', group: 'admin' },
    { prefix: '/my-opd-templates', group: 'admin' },
    { prefix: '/dietetics/setup', group: 'admin' },
    { prefix: '/hmis-sync', group: 'admin' },
    { prefix: '/nabh-audit', group: 'admin' },
  ];

  /** Longest-prefix match of the current URL to a section key (null = an
   *  ungrouped top-level link like Dashboard, so nothing auto-expands). */
  groupForUrl(url: string): string | null {
    const path = (url || '').split('?')[0].split('#')[0];
    let best: { prefix: string; group: string } | null = null;
    for (const r of this.groupRoutes) {
      if (path === r.prefix || path.startsWith(r.prefix + '/')) {
        if (!best || r.prefix.length > best.prefix.length) best = r;
      }
    }
    return best ? best.group : null;
  }

  /** Recompute the active section from the URL; keep it expanded so the user
   *  always lands with their current section open. */
  private syncActiveGroup(url: string): void {
    this.activeGroup = this.groupForUrl(url);
    if (this.activeGroup) this.expandedGroup = this.activeGroup;
  }

  /** Strict accordion: clicking a header opens it and closes any other. */
  toggleGroup(key: string): void {
    this.expandedGroup = this.expandedGroup === key ? null : key;
  }
  isDesktopView: boolean = true;
  username: string = ''; // Initialize username
  deptId: number = 0; // Initialize deptId
  /** Block number parsed from the nurse's employeeId at login (e.g. "B2" → "2").
   *  Persisted to localStorage so the sidebar's "Appointments" link for the
   *  Nursing sub-admin can target /nursing/<blockId>; falls back to "0". */
  blockId: string = '0';
  /** NS — nurse capability flags (set from localStorage at login).
   *  isOpdNurse → in an OPD station (sees OPD Appointments).
   *  isIpdNurse → ward/IPD-scoped (sees clinical menus). A pure OPD nurse has
   *  only isOpdNurse, so they see just Appointments + Incidents. */
  isOpdNurse: boolean = false;
  isIpdNurse: boolean = false;

  

  @HostListener('window:resize', ['$event'])
  onResize() {
    this.checkScreenSize();
  }

  checkScreenSize() {
    this.isDesktopView = window.innerWidth > 500; // Use table if screen width > 768px
  }
  ngOnInit(): void {
    this.checkScreenSize()
    if (typeof window !== 'undefined' && window.localStorage) {
      // Fetch role from localStorage or the authentication service
      this.role = localStorage.getItem('role') || '';
      this.subAdminType = localStorage.getItem('subAdminType') || '';
      this.adminType = localStorage.getItem('adminType') || '';
      this.departmentName = localStorage.getItem('departmentName') || '';
      this.type = [this.adminType].filter(value => value !== '');
      this.username = localStorage.getItem('username') || '';
      this.deptId = Number(localStorage.getItem('deptId')) || 0;
      this.blockId = localStorage.getItem('blockId') || '0';
      this.isOpdNurse = localStorage.getItem('isOpdNurse') === 'true';
      this.isIpdNurse = localStorage.getItem('isIpdNurse') === 'true';
      if (this.role) {
        this.researchCases.me().subscribe((m) => (this.showCaseStudies = m.isResearchDoctor || m.isCommittee || m.isAdmin));
      }
      // Unit seat check only matters for people the Audits link isn't already shown to.
      if (this.role && !this.showAuditsLink) {
        this.qualityUnits.mine().subscribe({ next: (r) => (this.sitsOnUnit = !!r.data?.onUnit), error: () => (this.sitsOnUnit = false) });
      }
      if (this.role === 'doctor') {
        this.nurseOrders.count().subscribe({ next: (c) => (this.approvalsPending = c.pending), error: () => (this.approvalsPending = 0) });
      }

    console.log("User types:", this.type);

      // console.log('User role:', this.role);
    } else {
      console.log('localStorage is not available');
    }

    // Auto-open + highlight the section owning the current route, then keep it
    // in sync as the user navigates.
    this.syncActiveGroup(this.router.url);
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe(e => this.syncActiveGroup(e.urlAfterRedirects || e.url));
  }
  isExpanded: boolean = false;

  toggleSidebar() {
    this.isExpanded = !this.isExpanded;
  }


  openSettings(): void {
    this.appointmentService.openSettingsModal()
    console.log('Settings opened');
  }
  hasEstimationAccess(): boolean {
    const allowedRoles = this.adminType;
    // console.log(this.type.some(t => allowedRoles.includes(t)))
    return this.type.some(t => allowedRoles.includes(t));  // Fix arrow function usage
  }
  isNotEstimator(): boolean {
    return !(this.role === 'sub_admin' && this.subAdminType === 'Estimator');
  }
  isNotMHC(): boolean {
    return !(this.role === 'sub_admin' && this.subAdminType === 'MHC Coordinator');
  }
  isEstimator():boolean {
    return(this.role === 'sub_admin' && this.subAdminType === 'Estimator')
  }
  isIpBillingManager():boolean{
    return(this.role === 'admin' && this.adminType === 'IP Billing Manager')
  }
  isNotIpBillingManager():boolean{
    return !(this.role === 'admin' && this.adminType === 'IP Billing Manager')
  }
  isMHC():boolean{
    return(this.role === 'sub_admin' && this.subAdminType === 'MHC Coordinator')
  }
  isRadiology():boolean{
    return(this.role === 'sub_admin' && this.subAdminType === 'Radiology Coordinator')
  }
  isNotRadiology():boolean{
    return !(this.role === 'sub_admin' && this.subAdminType === 'Radiology Coordinator')
  }
  isLab():boolean{
    return(this.role === 'sub_admin' && this.subAdminType === 'Lab Coordinator')
  }
  isNotLab():boolean{
    return !(this.role === 'sub_admin' && this.subAdminType === 'Lab Coordinator')
  }
  isMukund():boolean{
    return(this.role === 'admin' && this.username === 'Mukund Parathasarthy_admin@rashtrotthana')
  }
  // ── Unified nursing identity (NS — collapse) ──────────────────────────
  // All bedside nurse subAdminTypes collapse to the canonical 'Nurse'. Legacy
  // values stay listed so accounts work during the one-time data migration.
  private readonly nurseTypes = ['Nurse', 'Nursing', 'IPD Nurse', 'ICU Nurse', 'Ward Coordinator'];
  get isNurse(): boolean {
    return this.role === 'sub_admin' && this.nurseTypes.includes(this.subAdminType);
  }
  get isNursingSuper(): boolean {
    return this.role === 'sub_admin' && this.subAdminType === 'Nursing Superintendent';
  }
  // Quality module access — mirrors backend src/api/_shared/quality-roles.ts.
  // Viewers: super_admin + admin of type Quality Manager / Manager / Senior Manager / Management
  // / Medical Superintendent / Medical Director / CEO.
  get isQualityViewer(): boolean {
    return isQualityViewer();
  }
  // Admin of type Manager / Senior Manager / Management / Medical Superintendent / Medical Director / CEO.
  get isManagementLevel(): boolean {
    return isManagementLevel();
  }
  // Units & Escalation settings — Quality Manager / super_admin.
  get isQualityEditor(): boolean {
    return isQualityEditor();
  }
  // Infection Control Nurse gets a standalone link to the one screen they can use.
  get showInfectionControlLink(): boolean {
    return isInfectionControlEditor() && !isQualityViewer();
  }
  // Feedback: NPS viewers + survey collectors (Front Desk / Patient Relations).
  get showFeedbackLink(): boolean {
    return canOpenFeedback();
  }
  get showFeedbackAnalyticsLink(): boolean {
    return isFeedbackViewer();
  }
  // A nurse is ward/clinical-focused, so the broad OPD + Investigations sections
  // stay hidden for them (they get their IPD/clinical menus + block vitals link).
  isNotNursing():boolean{
    return !this.isNurse;
  }
  isNotOT():boolean{
    return !(this.role === 'sub_admin' && this.subAdminType === 'OT Coordinator')
  }
  isAyurveda():boolean{
    return(this.deptId == 2)
  }
  isNotTherapist():boolean{
    return !(this.role === 'sub_admin' && this.subAdminType === 'Therapist')
  }
  isTVController(): boolean {
  return this.role === 'sub_admin' && this.subAdminType === 'TV Coordinator';
}
isNotTVController(): boolean {
  return !(this.role === 'sub_admin' && this.subAdminType === 'TV Coordinator');
}
isNotDischargeCoordinator(): boolean {
  return !(this.role === 'sub_admin' && this.subAdminType === 'Discharge Coordinator');
}
isEmergencyDoctor(): boolean {
  return this.role === 'doctor' && this.departmentName.toLowerCase().includes('emergency');
}
isErNurse(): boolean {
  return this.role === 'sub_admin' && this.subAdminType === 'ER Nurse';
}
isNotErNurse(): boolean {
  return !this.isErNurse();
}
// Department Head (unit HOD / deputy / executive of a non-clinical department,
// e.g. Housekeeping). Quality work only: Incidents, Complaints, Audits — the
// unit seat on Quality → Units decides what they can do there.
get isDepartmentHead(): boolean {
  return this.role === 'sub_admin' && this.subAdminType === DEPARTMENT_HEAD;
}
isNotDepartmentHead(): boolean {
  return !this.isDepartmentHead;
}
/** Audits menu: Quality viewers, Department Heads, and anyone who is HOD / deputy / executive of a unit. */
get showAuditsLink(): boolean {
  return this.isQualityViewer || this.isDepartmentHead || this.sitsOnUnit;
}

/** Doctor Updates menu: booking desks (Tele Caller, Front Desk) and admins. */
canSeeDoctorUpdates(): boolean {
  return this.role === 'super_admin' || this.role === 'admin' ||
    this.subAdminType === 'Tele Caller' || this.subAdminType === 'Front Desk';
}

// ───────────────────────────────────────────────────────────────────────
// Section-header visibility.
//
// Each getter is the OR of the *ngIf conditions of the menu items inside
// that section. A section heading should only render when at least one of
// its items is visible for the current role — otherwise the user sees an
// orphan heading with nothing under it. These mirror the template item
// guards; if you add/remove an item, update the matching getter here.
// ───────────────────────────────────────────────────────────────────────

get showOpdSection(): boolean {
  // Nurses: OPD section only for OPD-station nurses (otherwise the label is an
  // orphan — a ward nurse has no OPD items under it).
  if (this.isNurse) return this.isOpdNurse;
  return ['super_admin', 'admin', 'doctor'].includes(this.role)
    || (this.role === 'sub_admin' && this.isNotEstimator() && this.isNotRadiology()
        && this.isNotLab() && this.isNotOT() && this.isNotTherapist() && this.isNotTVController()
        && this.isNotDischargeCoordinator() && this.isNotErNurse() && this.isNotDepartmentHead());
}

get showInvestigationsSection(): boolean {
  return this.isRadiology()
    || this.isLab()
    || this.subAdminType === 'Therapist'
    || (this.role === 'doctor' && this.isAyurveda())
    || (['super_admin', 'admin', 'sub_admin'].includes(this.role)
        && this.isNotEstimator() && this.isNotIpBillingManager() && this.isNotRadiology()
        && this.isNotMHC() && !this.isMukund() && this.isNotLab() && this.isNotNursing()
        && this.isNotOT() && this.isNotTherapist() && this.isNotTVController()
        && this.isNotDischargeCoordinator() && this.isNotErNurse() && this.isNotDepartmentHead());
}

get showEmergencySection(): boolean {
  // Broadest item (Incidents) is visible to every super_admin/admin/doctor/sub_admin.
  return ['super_admin', 'admin', 'doctor', 'sub_admin'].includes(this.role);
}

get showIpdSection(): boolean {
  return this.role === 'doctor' || this.role === 'super_admin'
    || this.isIpdNurse || this.isNursingSuper
    || this.isEstimator(); // HMIS import only
}

get showOtSection(): boolean {
  return this.role === 'super_admin' || this.role === 'doctor'
    || this.subAdminType === 'OT Coordinator' || this.isIpdNurse;
}

get showDieteticsSection(): boolean {
  return this.role === 'super_admin' || this.role === 'doctor'
    || ['Dietician', 'Canteen Staff', 'Billing Coordinator', 'Nursing Superintendent'].includes(this.subAdminType)
    || this.isIpdNurse;
}

get showDischargeSection(): boolean {
  return this.role === 'super_admin' || this.role === 'doctor'
    || this.subAdminType === 'Discharge Coordinator'
    || ['Manager', 'Management', 'Senior Manager', 'IT Manager','IT Support'].includes(this.adminType)
    || this.isManagementLevel
    || this.isEstimator() || this.isIpBillingManager();
}

get showReportingSection(): boolean {
  return this.role === 'super_admin'
    || this.isTVController()
    || ['Manager', 'Management', 'Senior Manager'].includes(this.adminType)
    || this.isManagementLevel
    || (['super_admin', 'admin'].includes(this.role) && this.isNotIpBillingManager()
        && this.isNotRadiology() && !this.isMukund() && this.isNotLab()
        && this.isNotOT() && this.isNotTherapist());
}

get showAdminSection(): boolean {
  return ['super_admin', 'admin', 'doctor'].includes(this.role)
    || this.isIpdNurse || this.isNursingSuper
    || ['OT Coordinator', 'Therapist', 'Dietician', 'Canteen Staff',
        'Lab Coordinator', 'Radiology Coordinator']
        .includes(this.subAdminType);
}
}
