import { Injectable } from '@angular/core';
import { HttpEvent, HttpInterceptor, HttpHandler, HttpRequest, HttpErrorResponse } from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { Router } from '@angular/router';
import { AuthServiceService } from './services/auth/auth-service.service'; // Your AuthService to handle logout logic
import { currentDownloadGrant, takeDownloadTicket } from './shared/download-otp/download-grant.store';
import { clearSessionData } from './shared/security/clear-session';


@Injectable()
export class AuthInterceptor implements HttpInterceptor {

  constructor(private router: Router) {}
  intercept(
    req: HttpRequest<any>,
    next: HttpHandler
  ): Observable<HttpEvent<any>> {
    // Get the token from localStorage
    const token = localStorage.getItem('token');

    // Clone the request to add the authorization header
    let authReq = req;
    if (token) {
      authReq = req.clone({
        setHeaders: {
          Authorization: `Bearer ${token}`
        }
      });
    }
    // File downloads carry the email-OTP grant and the one-time ticket from
    // captcha + reason (see DownloadOtpService).
    if (req.responseType === 'blob') {
      const grant = currentDownloadGrant();
      const ticket = takeDownloadTicket();
      if (grant) authReq = authReq.clone({ setHeaders: { 'X-Download-Grant': grant } });
      if (ticket) authReq = authReq.clone({ setHeaders: { 'X-Download-Ticket': ticket } });
    }
    // Handle the request and catch any errors
    return next.handle(authReq).pipe(
      catchError((error: HttpErrorResponse) => {
        if (error.status === 503) {
          console.warn('⚠️ System is under maintenance. Redirecting...');
          
          // Clear storage to ensure new session after maintenance
          clearSessionData();

          // Redirect to the maintenance page
          this.router.navigate(['/maintenance']);
        }
        // The API sends a bare 403 ("Forbidden") when the session is gone, and a
        // 403 with a JSON { message | error } when the user is signed in but not
        // allowed this action. Only the first means "log out"; the second is
        // passed to the page so it can show the reason.
        if (error.status === 403 && !this.isPermissionDenial(error)) {
          console.warn('403 error encountered. Redirecting to login page...');
          
          // Redirect to the login page
          this.router.navigate(['/login']);

          // Session is gone (expired, revoked, account deactivated or password
          // changed) — clear everything the user left in this browser.
          clearSessionData();
        }

        // Pass the error to the caller of the function
        return throwError(() => error);
      })
    );

    // // Pass the cloned request instead of the original request to the next handle
    // return next.handle(authReq);
  }

  /** A signed-in user refused one action: the body explains why. */
  private isPermissionDenial(error: HttpErrorResponse): boolean {
    const body = error.error;
    if (!body || typeof body !== 'object' || body instanceof Blob) return false;
    return typeof body.message === 'string' || typeof body.error === 'string';
  }
}



