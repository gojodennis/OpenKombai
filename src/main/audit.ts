// Lightweight static audit of an HTML document (accessibility / SEO / performance).
// Mirrors the web-runtime audit tooling present in the commercial app.
import type { AuditIssue, AuditResult } from '../shared/types';

function countMatches(html: string, re: RegExp): number {
  const m = html.match(re);
  return m ? m.length : 0;
}

export function auditHtml(html: string): AuditResult {
  const issues: AuditIssue[] = [];
  const add = (severity: AuditIssue['severity'], category: AuditIssue['category'], rule: string, message: string) => {
    issues.push({ severity, category, rule, message });
  };

  const lower = html.toLowerCase();

  // ---------- accessibility ----------
  if (lower.includes('<html') && !/<html[^>]*\slang\s*=/i.test(html)) {
    add('warn', 'accessibility', 'html-lang', '<html> is missing a lang attribute.');
  }

  const imgTags = html.match(/<img\b[^>]*>/gi) || [];
  const imgsNoAlt = imgTags.filter((t) => !/\balt\s*=/i.test(t));
  if (imgsNoAlt.length) {
    add('warn', 'accessibility', 'img-alt', `${imgsNoAlt.length} <img> tag(s) are missing an alt attribute.`);
  }

  const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)];
  const emptyButtons = buttons.filter((m) => {
    const attrs = m[1] || '';
    const inner = (m[2] || '').replace(/<[^>]+>/g, '').trim();
    return !inner && !/aria-label\s*=|aria-labelledby\s*=|title\s*=/i.test(attrs);
  });
  if (emptyButtons.length) {
    add('error', 'accessibility', 'button-name', `${emptyButtons.length} <button> element(s) have no visible or accessible text.`);
  }

  const anchors = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
  const emptyAnchors = anchors.filter((m) => {
    const attrs = m[1] || '';
    const inner = (m[2] || '').replace(/<[^>]+>/g, '').trim();
    const hasImgWithAlt = /<img\b[^>]*\balt\s*=\s*["'][^"']+["']/i.test(m[2] || '');
    return !inner && !hasImgWithAlt && !/aria-label\s*=|title\s*=/i.test(attrs);
  });
  if (emptyAnchors.length) {
    add('error', 'accessibility', 'link-name', `${emptyAnchors.length} <a> element(s) have no accessible name.`);
  }

  const inputs = [...html.matchAll(/<input\b([^>]*)>/gi)];
  const unlabeledInputs = inputs.filter((m) => {
    const attrs = m[1] || '';
    if (/type\s*=\s*["']?(hidden|submit|button|checkbox|radio)["']?/i.test(attrs)) return false;
    if (/aria-label\s*=|aria-labelledby\s*=|placeholder\s*=/i.test(attrs)) return false;
    const id = /\bid\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
    if (id && new RegExp(`<label[^>]*\\bfor\\s*=\\s*["']${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`, 'i').test(html)) return false;
    if (/<label\b[^>]*>[\s\S]*?<input\b[^>]*>/i.test(html)) return false;
    return true;
  });
  if (unlabeledInputs.length) {
    add('warn', 'accessibility', 'input-label', `${unlabeledInputs.length} <input> element(s) have no label, aria-label or placeholder.`);
  }

  if (!/<h1\b/i.test(html)) {
    add('warn', 'accessibility', 'heading-h1', 'Page has no <h1> heading.');
  }

  // ---------- seo ----------
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? titleMatch[1].trim() : '';
  if (!title) {
    add('error', 'seo', 'title', 'Document has no <title>.');
  } else if (title.length < 10 || title.length > 65) {
    add('warn', 'seo', 'title-length', `Title is ${title.length} characters (aim for 10–65).`);
  }

  const descMatch = /<meta[^>]*name\s*=\s*["']description["'][^>]*content\s*=\s*["']([^"']*)["']/i.exec(html)
    || /<meta[^>]*content\s*=\s*["']([^"']*)["'][^>]*name\s*=\s*["']description["']/i.exec(html);
  const desc = descMatch ? descMatch[1].trim() : '';
  if (!desc) {
    add('warn', 'seo', 'meta-description', 'Missing meta description.');
  } else if (desc.length < 50 || desc.length > 160) {
    add('info', 'seo', 'meta-description-length', `Meta description is ${desc.length} characters (aim for 50–160).`);
  }

  const h1Count = countMatches(html, /<h1\b/gi);
  if (h1Count > 1) add('warn', 'seo', 'h1-count', `Page has ${h1Count} <h1> headings; prefer exactly one.`);

  if (!/rel\s*=\s*["']canonical["']/i.test(html)) {
    add('info', 'seo', 'canonical', 'No canonical link element.');
  }
  if (!/property\s*=\s*["']og:title["']/i.test(html)) {
    add('info', 'seo', 'og-tags', 'Missing Open Graph tags (og:title / og:description).');
  }

  // ---------- performance ----------
  const scriptCount = countMatches(html, /<script\b/gi);
  if (scriptCount > 10) {
    add('warn', 'performance', 'script-count', `${scriptCount} <script> tags on one page.`);
  } else if (scriptCount > 5) {
    add('info', 'performance', 'script-count', `${scriptCount} <script> tags on one page.`);
  }

  const blocking = [...html.matchAll(/<script\b([^>]*)\bsrc\s*=\s*[^>]*>/gi)].filter(
    (m) => !/\b(async|defer|type\s*=\s*["']module["'])/i.test(m[1] || ''),
  );
  if (blocking.length) {
    add('warn', 'performance', 'render-blocking', `${blocking.length} external script(s) without async, defer or module.`);
  }

  const imgsNotLazy = imgTags.filter((t) => !/\bloading\s*=\s*["']?lazy/i.test(t));
  if (imgsNotLazy.length > 2) {
    add('info', 'performance', 'img-lazy', `${imgsNotLazy.length} <img> tags are not lazy-loaded.`);
  }

  const tagCount = countMatches(html, /<[a-z][a-z0-9-]*\b/gi);
  if (tagCount > 1200) {
    add('warn', 'performance', 'dom-size', `Large document: ~${tagCount} elements.`);
  }

  const counts = { error: 0, warn: 0, info: 0 };
  const categories = { accessibility: 0, seo: 0, performance: 0 };
  for (const issue of issues) {
    counts[issue.severity]++;
    categories[issue.category]++;
  }
  const score = Math.max(0, Math.min(100, 100 - counts.error * 15 - counts.warn * 7 - counts.info * 2));
  return { score, issues, counts, categories, title: title || undefined };
}
