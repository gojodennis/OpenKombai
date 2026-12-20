const test = require('node:test');
const assert = require('node:assert/strict');
const { auditHtml } = require('../build/main/audit.js');

test('audit flags missing lang, alt, title and h1', () => {
  const html = '<html><body><img src="a.png"><button></button><a href="/x"></a></body></html>';
  const res = auditHtml(html);
  const rules = res.issues.map((i) => i.rule);
  assert.ok(rules.includes('html-lang'));
  assert.ok(rules.includes('img-alt'));
  assert.ok(rules.includes('button-name'));
  assert.ok(rules.includes('link-name'));
  assert.ok(rules.includes('heading-h1'));
  assert.ok(rules.includes('title'));
  assert.ok(res.score < 80);
});

test('audit gives a clean compliant document a high score', () => {
  const html = `<!doctype html>
<html lang="en">
<head>
  <title>OpenKombai Pricing Page</title>
  <meta name="description" content="Compare OpenKombai plans for local first AI coding assistance across teams of every size.">
  <link rel="canonical" href="https://example.com/pricing">
  <meta property="og:title" content="Pricing">
</head>
<body>
  <h1>Pricing</h1>
  <img src="hero.png" alt="Dashboard preview" loading="lazy">
  <label for="email">Email</label><input id="email" type="email">
  <button aria-label="Close dialog"></button>
  <a href="/docs">Docs</a>
</body>
</html>`;
  const res = auditHtml(html);
  const rules = res.issues.map((i) => i.rule);
  assert.ok(!rules.includes('html-lang'));
  assert.ok(!rules.includes('img-alt'));
  assert.ok(!rules.includes('title'));
  assert.ok(!rules.includes('heading-h1'));
  assert.ok(!rules.includes('button-name'));
  assert.equal(res.issues.filter((i) => i.severity === 'error').length, 0);
  assert.ok(res.score >= 95);
});

test('audit counts categories and parses title', () => {
  const res = auditHtml('<html lang="en"><head><title>Short</title></head><body><h1>Hi</h1></body></html>');
  assert.equal(res.title, 'Short');
  assert.ok(res.issues.some((i) => i.rule === 'title-length'));
  assert.equal(typeof res.categories.accessibility, 'number');
  assert.equal(typeof res.categories.seo, 'number');
  assert.equal(typeof res.categories.performance, 'number');
});
