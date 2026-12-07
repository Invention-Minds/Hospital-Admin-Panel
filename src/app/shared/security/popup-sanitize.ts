/**
 * Backstop for print popups (`window.open('')` + `document.write(html)`).
 *
 * Every popup builder escapes its data with `escapeHtml`; this catches any
 * builder that forgets. Installed from the global window.open wrapper in
 * download-stamp.ts, it sanitises whatever is written into a blank popup:
 *   • drops <script>, <iframe>, <object>, <embed>, <base>, <meta http-equiv>
 *   • drops on* event attributes — except the auto-print handler some popups
 *     put on <body> (exactly `window.print()` and optionally `window.close()`)
 *   • drops javascript:/vbscript:/data: URLs (data:image/* allowed on <img src>)
 * Parsing with DOMParser / <template> is inert — nothing runs while sanitising.
 */

const DROP = 'script,iframe,object,embed,base,meta[http-equiv],link[rel="import"],frame,frameset';
const URL_ATTRS = ['href', 'src', 'action', 'formaction', 'xlink:href', 'srcdoc', 'background', 'poster'];
const SAFE_BODY_ONLOAD = /^\s*window\.print\(\)\s*;?\s*(window\.close\(\)\s*;?\s*)?$/;

function cleanTree(root: ParentNode): void {
  root.querySelectorAll(DROP).forEach((el) => el.remove());
  root.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) {
        const keep = el.tagName === 'BODY' && name === 'onload' && SAFE_BODY_ONLOAD.test(attr.value);
        if (!keep) el.removeAttribute(attr.name);
        continue;
      }
      if (URL_ATTRS.includes(name)) {
        const v = attr.value.replace(/[\u0000- ]+/g, '').toLowerCase();
        const dataImageOk = el.tagName === 'IMG' && name === 'src' && v.startsWith('data:image/');
        if (name === 'srcdoc' || v.startsWith('javascript:') || v.startsWith('vbscript:') || (v.startsWith('data:') && !dataImageOk)) {
          el.removeAttribute(attr.name);
        }
      }
    }
  });
}

/** Sanitised copy of an HTML string (a whole document or a fragment). */
export function sanitizePopupHtml(html: string): string {
  if (typeof DOMParser === 'undefined') return html; // SSR — popups don't exist there
  if (/<html[\s>]/i.test(html)) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    cleanTree(doc);
    return '<!DOCTYPE html>' + doc.documentElement.outerHTML;
  }
  const tpl = document.createElement('template');
  tpl.innerHTML = html; // inert: template content does not run scripts
  cleanTree(tpl.content);
  return tpl.innerHTML;
}

/** Route a popup's document.write / writeln through the sanitiser. */
export function guardPopupDocument(win: Window): void {
  try {
    const doc = win.document;
    const write = doc.write.bind(doc);
    const writeln = doc.writeln.bind(doc);
    doc.write = (...parts: string[]) => write(sanitizePopupHtml(parts.join('')));
    doc.writeln = (...parts: string[]) => writeln(sanitizePopupHtml(parts.join('')));
  } catch {
    /* cross-origin popup — not ours to write into */
  }
}
