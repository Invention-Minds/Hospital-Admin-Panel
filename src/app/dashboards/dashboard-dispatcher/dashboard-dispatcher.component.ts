import { Component, Inject, OnInit, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

type DashboardView =
  | 'doctor'
  | 'management'
  | 'frontdesk'
  | 'nurse'
  | 'nursing-superintendent'
  | 'legacy';

/**
 * Single entry point for /dashboard. Picks the designation-tuned view based
 * on role/admin/subAdmin keys set at login. Falls through to the legacy
 * `DashboardOverviewComponent` for unrecognized roles so existing users
 * see no behavior change.
 *
 * Detection rules (most specific first):
 *  - role=doctor → doctor dashboard
 *  - role=admin + adminType Management / Medical Superintendent / Medical
 *    Director / CEO → management (the API only serves those and super admins;
 *    super admins open /dashboard/management)
 *  - role=admin (other, incl. IP Billing Manager) → legacy
 *  - role=sub_admin + subAdminType=Nursing Superintendent → nursing superintendent
 *  - role=sub_admin + subAdminType=Nurse (or legacy nurse subtypes) → bedside nurse
 *  - role=sub_admin + subAdminType in (Front Desk, Tele Caller) OR isReceptionist=true → front desk
 *  - everyone else → legacy
 */
@Component({
  selector: 'app-dashboard-dispatcher',
  template: `
    <app-doctor-dashboard *ngIf="targetView === 'doctor'"></app-doctor-dashboard>
    <app-management-dashboard *ngIf="targetView === 'management'"></app-management-dashboard>
    <app-frontdesk-dashboard *ngIf="targetView === 'frontdesk'"></app-frontdesk-dashboard>
    <app-nurse-dashboard *ngIf="targetView === 'nurse'"></app-nurse-dashboard>
    <app-nursing-super-dashboard *ngIf="targetView === 'nursing-superintendent'"></app-nursing-super-dashboard>
    <app-dashboard-overview *ngIf="targetView === 'legacy'"></app-dashboard-overview>
  `,
})
export class DashboardDispatcherComponent implements OnInit {
  targetView: DashboardView = 'legacy';

  private readonly isBrowser: boolean;

  constructor(@Inject(PLATFORM_ID) platformId: object) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  ngOnInit(): void {
    if (!this.isBrowser) return;

    const role = (localStorage.getItem('role') || '').toLowerCase();
    const adminType = (localStorage.getItem('adminType') || '').toLowerCase();
    const subAdminType = (localStorage.getItem('subAdminType') || '').toLowerCase();
    const isReceptionist = localStorage.getItem('isReceptionist') === 'true';

    if (role === 'doctor') {
      this.targetView = 'doctor';
      return;
    }

    if (role === 'admin') {
      // The management dashboard is for Management and the Medical
      // Superintendent / Director / CEO (the API refuses other admins); everyone
      // else keeps the general overview.
      const managementView = ['management', 'medical superintendent', 'medical director', 'ceo'];
      this.targetView = managementView.includes(adminType) ? 'management' : 'legacy';
      return;
    }

    if (role === 'sub_admin') {
      // NS — superintendent is now an explicit subAdminType (no more B<N> hack).
      if (subAdminType === 'nursing superintendent') {
        this.targetView = 'nursing-superintendent';
        return;
      }
      // Canonical 'nurse' + legacy nurse subtypes → bedside nurse dashboard.
      if (['nurse', 'nursing', 'ipd nurse', 'icu nurse', 'ward coordinator'].includes(subAdminType)) {
        this.targetView = 'nurse';
        return;
      }
      if (
        subAdminType === 'front desk' ||
        subAdminType === 'tele caller' ||
        isReceptionist
      ) {
        this.targetView = 'frontdesk';
        return;
      }
    }

    this.targetView = 'legacy';
  }
}
