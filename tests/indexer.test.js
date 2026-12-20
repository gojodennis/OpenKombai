const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { buildContextGraph } = require('../build/main/indexer.js');

test('buildContextGraph finds components and relative import edges', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'okb-idx-'));
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ dependencies: { react: '^19.0.0', vite: '^7.0.0' } }),
  );
  fs.writeFileSync(
    path.join(root, 'src', 'App.tsx'),
    `import { Header } from './Header';\nexport function App() {\n  return <Header />;\n}\n`,
  );
  fs.writeFileSync(
    path.join(root, 'src', 'Header.tsx'),
    `export const Header = () => <header>hi</header>;\n`,
  );
  const graph = buildContextGraph(root);
  const names = graph.components.map((c) => c.name);
  assert.ok(names.includes('App'), `expected App in ${names}`);
  assert.ok(names.includes('Header'), `expected Header in ${names}`);
  const edge = graph.edges.find((e) => e.from === 'src/App.tsx');
  assert.ok(edge, 'expected import edge from src/App.tsx');
  assert.equal(edge.to, 'src/Header.tsx');
  assert.ok(graph.techStack.includes('React'));
  assert.ok(graph.techStack.includes('Vite'));
  assert.ok(graph.filesScanned >= 2);
  assert.ok(graph.generatedAt > 0);
});
