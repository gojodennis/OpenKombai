const test = require('node:test');
const assert = require('node:assert/strict');
const { figmaInternals } = require('../build/main/figma.js');

test('extractFileKey reads keys from Figma URLs and raw keys', () => {
  const { extractFileKey } = figmaInternals;
  assert.equal(extractFileKey('https://www.figma.com/design/AbCdEf123456/My-File?node-id=1-2'), 'AbCdEf123456');
  assert.equal(extractFileKey('https://www.figma.com/file/XyZ987654321/Other'), 'XyZ987654321');
  assert.equal(extractFileKey('AbCdEf123456'), 'AbCdEf123456');
  assert.throws(() => extractFileKey('https://example.com/nope'), /Could not read a file key/);
  assert.throws(() => extractFileKey(''), /Enter a Figma file URL or file key/);
});

test('colorHex converts 0..1 rgb channels to hex', () => {
  const { colorHex } = figmaInternals;
  assert.equal(colorHex({ r: 1, g: 1, b: 1 }), '#ffffff');
  assert.equal(colorHex({ r: 0, g: 0, b: 0 }), '#000000');
  assert.equal(colorHex({ r: 0.5, g: 0.25, b: 0 }), '#804000');
});

test('outlineNode renders a bounded tree outline', () => {
  const { outlineNode } = figmaInternals;
  const tree = {
    type: 'FRAME',
    name: 'Pricing',
    absoluteBoundingBox: { width: 1440, height: 900 },
    children: [
      { type: 'TEXT', name: 'Title', characters: 'Pricing' },
      { type: 'RECTANGLE', name: 'Card', fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 } }] },
    ],
  };
  const lines = [];
  outlineNode(tree, 0, 3, lines, { n: 0 });
  assert.ok(lines.length === 3);
  assert.match(lines[0], /FRAME "Pricing" 1440x900/);
  assert.match(lines[1], /TEXT "Title"/);
  assert.match(lines[2], /RECTANGLE "Card"/);
});
