import { sanitizePopupHtml } from './popup-sanitize';
import { escapeHtml } from './html-escape';
import { clearSessionData } from './clear-session';
import { isTrustableReportUrl } from '../../lab-radiology/report-viewer/report-viewer.component';

describe('print popup hardening', () => {
  it('escapeHtml neutralises markup and quotes', () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">')).toBe('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(42)).toBe('42');
  });

  it('strips scripts, handlers and javascript: URLs from a full document', () => {
    const out = sanitizePopupHtml(
      '<html><head><title>T</title><style>td{color:red}</style><script>bad()</script></head>' +
      '<body><table><tr><td><img src=x onerror="steal()">Ravi</td></tr></table>' +
      '<a href="javascript:steal()">x</a><iframe src="https://evil"></iframe></body></html>');
    expect(out).not.toContain('<script');
    expect(out).not.toContain('onerror');
    expect(out).not.toContain('javascript:');
    expect(out).not.toContain('<iframe');
    expect(out).toContain('<style>td{color:red}</style>');
    expect(out).toContain('Ravi');
  });

  it('keeps the auto-print body onload, drops any other body handler', () => {
    expect(sanitizePopupHtml('<html><body onload="window.print()">x</body></html>')).toContain('onload="window.print()"');
    expect(sanitizePopupHtml('<html><body onload="window.print();window.close()">x</body></html>')).toContain('onload=');
    expect(sanitizePopupHtml('<html><body onload="fetch(\'//e/\'+localStorage.token)">x</body></html>')).not.toContain('onload');
  });

  it('sanitises fragments too and keeps data:image on img', () => {
    const out = sanitizePopupHtml('<p onclick="x()">a</p><img src="data:image/png;base64,AAAA"><a href="data:text/html,<script>">b</a>');
    expect(out).toBe('<p>a</p><img src="data:image/png;base64,AAAA"><a>b</a>');
  });

  it('report viewer trusts only https or same-site paths', () => {
    expect(isTrustableReportUrl('https://storage.googleapis.com/b/r.pdf')).toBeTrue();
    expect(isTrustableReportUrl('/files/x.pdf')).toBeTrue();
    expect(isTrustableReportUrl('javascript:alert(1)')).toBeFalse();
    expect(isTrustableReportUrl(' JavaScript:alert(1)')).toBeFalse();
    expect(isTrustableReportUrl('//evil.example/x')).toBeFalse();
    expect(isTrustableReportUrl('data:text/html,<script>')).toBeFalse();
    expect(isTrustableReportUrl('http://plain.example/x.pdf')).toBeFalse();
  });

  it('clearSessionData wipes user data but keeps device settings', () => {
    localStorage.setItem('token', 't');
    localStorage.setItem('appointments', '[{"patientName":"X"}]');
    localStorage.setItem('tv-mute-3', '1');
    localStorage.setItem('dm-public-menu-diet', 'soft');
    sessionStorage.setItem('dl-grant', 'g');
    clearSessionData();
    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('appointments')).toBeNull();
    expect(localStorage.getItem('tv-mute-3')).toBe('1');
    expect(localStorage.getItem('dm-public-menu-diet')).toBe('soft');
    expect(sessionStorage.getItem('dl-grant')).toBeNull();
    localStorage.removeItem('tv-mute-3');
    localStorage.removeItem('dm-public-menu-diet');
  });
});
