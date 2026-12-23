import { Component, OnInit } from '@angular/core';
import { AuthServiceService } from '../../services/auth/auth-service.service'; // Import your AuthService
import { Router } from '@angular/router'; // Import Router for navigation
import { MessageService } from 'primeng/api';

interface LoginChallenge {
  token: string;
  step: 'mfa_setup' | 'mfa' | 'email' | 'password';
  mfaSetup?: { qrDataUrl: string; manualKey: string };
  pendingEmail?: string;
  passwordMaxAgeDays: number;
  passwordNeverSet?: boolean;
}

@Component({
  selector: 'app-login',
  templateUrl: './login.component.html',
  styleUrl: './login.component.css',
  providers: [MessageService]
})
export class LoginComponent implements OnInit {
  username: string = '';
  password: string = '';
  isPasswordVisible: boolean = false; // Track visibility of password
  isLoading: boolean = false; // Track loading state of the login form
  role: string = ''; // Track the user role
  subAdminType: string = ''
  adminType: string = ''

  // ── Sign-in copy ─────────────────────────────────────────────────────
  currentYear = new Date().getFullYear();

  /** "Good morning" / "Good afternoon" / "Good evening" — local clock. */
  greeting = (() => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  })();

  constructor(private authService: AuthServiceService, private router: Router,private messageService: MessageService) {}
  ngOnInit(): void {
    // Check if the user is already logged in by checking the token in localStorage or sessionStorage
    const token = localStorage.getItem('token');
    if (typeof window !== 'undefined' && window.localStorage) {
      // Fetch role from localStorage or the authentication service
      this.role = localStorage.getItem('role') || '';
      this.subAdminType = localStorage.getItem('subAdminType') || ''
      this.adminType = localStorage.getItem('adminType') || ''
      console.log(this.adminType)
      // console.log('User role:', this.role);
    } else {
      console.log('localStorage is not available');
    }
    if (token) {
      console.log(this.adminType)
      // If a token exists, redirect to the dashboard
      // this.router.navigate(['/dashboard']);
      if (this.adminType === 'IP Billing Manager'){
        console.log(this.subAdminType)
        this.router.navigate(['/estimation'])
      }
      else if(this.role === 'admin'){
        console.log('role', this.role)
        this.router.navigate(['/analytics']);
      }else if (this.subAdminType === 'Estimator'){
        console.log(this.subAdminType)
        this.router.navigate(['/estimation'])
      }
      else if(this.subAdminType === 'MHC Coordinator'){
        this.router.navigate(['/health-checkup'])
      }
      else if(this.subAdminType === 'Therapist'){
        this.router.navigate(['/therapy-list'])
      }
      else if(this.role === 'sub_admin'){
        this.router.navigate(['/dashboard'])
      }
      else{
        console.log('doctor',this.role)
        this.router.navigate(['/doctor-appointments']);
      }
    }
    
    const logoutReason = localStorage.getItem('logoutReason');
    if (logoutReason === 'inactivity') {
      console.log('Logged out due to inactivity');
      this.messageService.add({
        severity: 'info',
        summary: 'Logged Out',
        detail: 'You were logged out due to inactivity.',
        // life: 5000 // Display for 5 seconds
      });

      // Remove the reason after displaying it
      localStorage.removeItem('logoutReason');
    }
  }
  onSubmit() {
    this.isLoading = true;
    this.authService.login(this.username, this.password).subscribe(
      (response) => this.handleAuthResponse(response),
      (error) => {
        console.error('Login failed:', error);
        this.isLoading = false;
        const detail = error.status === 403
          ? (error.error?.error || 'Your account is inactive. Please contact the administrator.')
          : 'Invalid username and password';
        this.messageService.add({ severity: 'error', summary: 'Error', detail });
      }
    );
  }

  // ── Security steps (authenticator / email / expired password) ────────
  challenge: LoginChallenge | null = null;
  mfaCode = '';
  email = '';
  emailOtp = '';
  emailSentTo = '';
  newPassword = '';
  confirmPassword = '';

  private handleAuthResponse(response: any) {
    this.isLoading = false;
    if (response?.challenge) {
      this.challenge = response.challenge;
      this.mfaCode = '';
      this.emailOtp = '';
      this.emailSentTo = '';
      this.newPassword = '';
      this.confirmPassword = '';
      this.email = response.challenge.pendingEmail || '';
      return;
    }
    this.challenge = null;
    this.onLoginSuccess(response);
  }

  private stepError(error: any) {
    this.isLoading = false;
    // Expired/invalid challenge → back to the password form.
    if (error.status === 401 && /session/i.test(error.error?.error || '')) this.cancelChallenge();
    this.messageService.add({ severity: 'error', summary: 'Error', detail: error.error?.error || 'Something went wrong. Please try again.' });
  }

  submitMfa() {
    if (!this.challenge) return;
    this.isLoading = true;
    this.authService.challengeMfa(this.challenge.token, this.mfaCode.trim())
      .subscribe({ next: (r) => this.handleAuthResponse(r), error: (e) => this.stepError(e) });
  }

  sendEmailOtp() {
    if (!this.challenge) return;
    this.isLoading = true;
    this.emailOtp = ''; // a new code replaces the old one — clear what was typed
    this.authService.challengeEmailSend(this.challenge.token, this.email.trim()).subscribe({
      next: (r) => {
        this.isLoading = false;
        this.emailSentTo = r.sentTo;
        this.messageService.add({ severity: 'success', summary: 'OTP sent', detail: `Code sent to ${r.sentTo}` });
      },
      error: (e) => this.stepError(e),
    });
  }

  verifyEmailOtp() {
    if (!this.challenge) return;
    this.isLoading = true;
    this.authService.challengeEmailVerify(this.challenge.token, this.emailOtp.trim())
      .subscribe({ next: (r) => this.handleAuthResponse(r), error: (e) => this.stepError(e) });
  }

  get passwordMismatch(): boolean {
    return !!this.confirmPassword && this.newPassword !== this.confirmPassword;
  }

  submitNewPassword() {
    if (!this.challenge || this.passwordMismatch) return;
    this.isLoading = true;
    this.authService.challengePassword(this.challenge.token, this.newPassword)
      .subscribe({ next: (r) => this.handleAuthResponse(r), error: (e) => this.stepError(e) });
  }

  cancelChallenge() {
    this.challenge = null;
    this.password = '';
    this.isLoading = false;
  }

  private onLoginSuccess(response: any) {
        // response = response;
        // Navigate to the desired route upon successful login
        if (response.user.employeeId) {
          const blockId = response.user.employeeId.match(/B(\d+)/i); // Split by "C" and take the first part
          const match = response.user.employeeId.match(/C(\d+)/i); // Case-insensitive match for "C" followed by a number
          if (match && match[1]) {
            const channelNumber = match[1]; // Extract the number part
            console.log(`🔀 Redirecting to /channel/${channelNumber}`);
            
            this.router.navigate([`/channel/${channelNumber}`]); // Navigate to the appropriate channel
          }
          else if (blockId && blockId[1]) {
            const blockNumber = blockId[1]; // Extract the number part
            // Stash for the sidebar so its Appointments link can target the
            // nurse's own block (/nursing/<blockId>) — without this, the link
            // routes nowhere because the route requires a :blockId param.
            localStorage.setItem('blockId', blockNumber);
            console.log(`🔀 Redirecting to /nursing/${blockNumber}`);
            this.router.navigate([`/nursing/${blockNumber}`]); // Navigate to the appropriate channel
          }
          else if(response.user.subAdminType === 'TV Coordinator'){
            this.router.navigate(['/tv-control']);
          }
          else if(response.user.subAdminType === 'OT Channel'){
            this.router.navigate(['/ot-channel']);
          }
          else if( response.user.subAdminType === 'OT Coordinator'){
            this.router.navigate(['/surgery']);
          }
          else if (response.user.subAdminType === 'Estimator'){
            console.log(this.subAdminType)
            this.router.navigate(['/estimation'])
          }else if(response.user.subAdminType === 'MHC Coordinator'){
            this.router.navigate(['/health-checkup'])
          }
          else if(response.user.subAdminType === 'Radiology Coordinator'){
            this.router.navigate(['/radiology-services'])
          }
          else if(response.user.subAdminType === 'Lab Coordinator'){
            this.router.navigate(['/lab'])
          }
          else if(response.user.subAdminType === 'Therapist'){
            this.router.navigate(['/therapy-list'])
          }
          else if(response.user.subAdminType === 'Therapy Channel'){
            this.router.navigate(['/therapy-channel'])
          }
          else if(response.user.subAdminType === 'ER Nurse'){
            this.router.navigate(['/emergency'])
          }
          else if(response.user.subAdminType === 'Canteen Staff'){
            this.router.navigate(['/dietetics/canteen'])
          }
          else if(response.user.subAdminType === 'Dietician'){
            this.router.navigate(['/dietetics/queue'])
          }
          else if(response.user.subAdminType === 'Infection Control Nurse'){
            this.router.navigate(['/quality/infection-control'])
          }
          else if(response.user.subAdminType === 'Patient Relations'){
            this.router.navigate(['/complaints'])
          }
          else if(response.user.subAdminType === 'Department Head'){
            // Quality-only login (Incidents / Complaints / Audits).
            this.router.navigate(['/incidents'])
          }
          else if(response.user.subAdminType === 'Research Committee'){
            this.router.navigate(['/case-studies'])
          }
          else if(response.user.subAdminType === 'Nursing Superintendent'){
            // Hospital-wide oversight dashboard (dispatcher renders the
            // nursing-superintendent view for this subAdminType).
            this.router.navigate(['/dashboard'])
          }
          // Canonical 'Nurse' (+ legacy nurse subtypes during migration) land on IPD.
          else if(['Nurse', 'Nursing', 'IPD Nurse', 'ICU Nurse', 'Ward Coordinator'].includes(response.user.subAdminType)){
            this.router.navigate(['/ipd'])
          }
          else if(response.user.adminType === 'IP Billing Manager'){
            this.router.navigate(['/estimation'])
          }
          else if(response.user.role === 'admin' && response.user.adminType === 'Quality Manager'){
            this.router.navigate(['/quality'])
          }
            else if(response.user.role === 'admin'){
            this.router.navigate(['/analytics']);
          }
          else if(response.user.role!== 'doctor'){
            console.log('role', response.user.role)
            this.router.navigate(['/dashboard']);
          }
          else if(response.user.role === 'doctor'){
            console.log('doctor',response.user.role)
            this.router.navigate(['/doctor-appointments']);
          }
          else if(response.user.role === ''){
            this.router.navigate(['/login']);
          }
          else{
            this.router.navigate(['/login']);
          }
        }
       
        this.messageService.add({ severity: 'success', summary: 'Success', detail: 'Welcome!' });
  }
  togglePasswordVisibility() {
    this.isPasswordVisible = !this.isPasswordVisible;
  }

  
}
