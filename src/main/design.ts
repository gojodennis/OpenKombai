// Design mode: turns prompts, screenshots or Figma frame outlines into
// self-contained HTML screens saved on the project canvas.
import type { CanvasState, DesignScreen, DesignSystem } from '../shared/types';
import { newId, type Store } from './store';
import { resolveModel } from './modelResolve';
import { completeOnce, type LlmImage } from './providers';

export interface DesignGenerateParams {
  projectPath: string;
  prompt: string;
  mode: 'ui' | 'wireframe' | 'figma';
  designSystemId?: string;
  screenshotDataUrl?: string;
  figmaFrame?: { name: string; outline: string; width?: number; height?: number };
  screenId?: string;
  modelKey?: string;
}

export interface DesignDeps {
  store: Store;
  getPrefs: () => import('../shared/types').AppPrefs;
}

const DESIGN_SYSTEM_PROMPT = [
  'You are a senior product designer and front-end engineer.',
  'Output a single self-contained HTML document (starting with <!DOCTYPE html>) that renders the requested screen.',
  'Rules:',
  '- Use inline <style> only. No external network resources (no CDN scripts, no @import fonts, no remote images). System font stacks only.',
  '- Do not include <script> tags or JavaScript. Build interactions with CSS only (:hover, :focus, details/summary) when useful.',
  '- Use semantic HTML and accessible markup: lang attribute, single h1, alt text on images, labels on inputs, aria-label on icon-only buttons.',
  '- Match the design system tokens exactly (colors, fonts, radius).',
  '- Fill the viewport at 1440px wide desktop; content should be realistic (real copy, not lorem ipsum where possible).',
  '- Return ONLY the HTML document. No markdown fences, no commentary.',
].join('\n');

function stripCodeFences(raw: string): string {
  let text = raw.trim();
  const fenced = /^```[a-zA-Z0-9]*\s*\n([\s\S]*?)\n?```\s*$/.exec(text);
  if (fenced) text = fenced[1].trim();
  const firstDoctype = text.search(/<!DOCTYPE html|<html\b/i);
  if (firstDoctype > 0) text = text.slice(firstDoctype);
  const lastHtml = text.toLowerCase().lastIndexOf('</html>');
  if (lastHtml !== -1) text = text.slice(0, lastHtml + '</html>'.length);
  return text.trim();
}

function parseDataUrl(dataUrl: string): LlmImage | null {
  const m = /^data:([^;]+);base64,(.*)$/.exec(dataUrl);
  if (!m) return null;
  return { mime: m[1], data: m[2] };
}

function describeSystem(sys: DesignSystem): string {
  return [
    `Design system name: ${sys.name}`,
    `Colors: ${sys.colors.join(', ')}`,
    `Fonts: ${sys.fonts.join(', ')}`,
    `Corner radius: ${sys.radius}px`,
    sys.notes ? `Notes: ${sys.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function generateDesignScreen(
  deps: DesignDeps,
  params: DesignGenerateParams,
): Promise<{ screen: DesignScreen; canvas: CanvasState }> {
  const prefs = deps.getPrefs();
  const modelKey = params.modelKey || prefs.designModel || prefs.defaultModel;
  if (!modelKey) throw new Error('No design model selected. Pick a design model in the Design view or Settings → Models.');
  const runtime = resolveModel(prefs, modelKey);
  if (!runtime) throw new Error(`Model "${modelKey}" is not available. Refresh the model catalog.`);
  if (runtime.kind === 'cli') {
    throw new Error('Design generation requires an HTTP model (Ollama or an API provider). CLI agents cannot render the canvas.');
  }
  const prompt = (params.prompt || '').trim();
  if (!prompt && !params.figmaFrame && !params.screenshotDataUrl) {
    throw new Error('Describe the screen to generate (or attach a screenshot / Figma frame).');
  }

  const systems = deps.store.getDesignSystems();
  const system = systems.find((s) => s.id === params.designSystemId) || systems[0];
  const canvas = deps.store.getCanvas(params.projectPath);
  const existing = params.screenId ? canvas.screens.find((s) => s.id === params.screenId) : undefined;

  const parts: string[] = [];
  parts.push(`## Design system\n${describeSystem(system)}`);
  if (params.mode === 'wireframe') {
    parts.push('## Mode: wireframe\nProduce a clean low-fidelity grayscale wireframe. Use neutral grays, visible placeholder blocks, and clear layout structure. Avoid decorative color.');
  } else if (params.mode === 'figma') {
    parts.push('## Mode: Figma frame recreation\nRecreate the following Figma frame faithfully (layout, spacing, typography hierarchy, colors, copy):');
  } else {
    parts.push('## Mode: high-fidelity UI\nProduce a polished, production-quality UI screen.');
  }
  if (params.figmaFrame) {
    parts.push(`### Frame "${params.figmaFrame.name}" (${params.figmaFrame.width ?? '?'}x${params.figmaFrame.height ?? '?'})\n${params.figmaFrame.outline.slice(0, 12_000)}`);
  }
  if (params.screenshotDataUrl) {
    parts.push('A screenshot is attached. Recreate its layout and visual design as closely as possible.');
  }
  if (existing) {
    parts.push(`## Existing screen HTML (apply the requested change and return the full updated document)\n${existing.html.slice(0, 24_000)}`);
  }
  parts.push(`## Request\n${prompt || 'Recreate the attached reference as a clean HTML screen.'}`);

  const images: LlmImage[] = [];
  if (params.screenshotDataUrl) {
    const img = parseDataUrl(params.screenshotDataUrl);
    if (img) images.push(img);
  }

  const raw = await completeOnce(runtime, {
    system: DESIGN_SYSTEM_PROMPT,
    messages: [{ role: 'user', content: parts.join('\n\n'), images: images.length ? images : undefined }],
  });
  const html = stripCodeFences(raw);
  if (!html || !/<[a-z][\s\S]*>/i.test(html)) {
    throw new Error('The model did not return usable HTML. Try again or pick a different model.');
  }

  let screen: DesignScreen;
  let nextCanvas: CanvasState;
  if (existing) {
    screen = {
      ...existing,
      mode: params.mode,
      prompt: prompt || existing.prompt,
      html,
      designSystemId: system.id,
      figma: params.figmaFrame,
      createdAt: existing.createdAt,
    };
    nextCanvas = { ...canvas, screens: canvas.screens.map((s) => (s.id === existing.id ? screen : s)), activeScreenId: existing.id };
  } else {
    const name =
      params.figmaFrame?.name ||
      (prompt ? prompt.replace(/\s+/g, ' ').slice(0, 48) : 'Untitled screen');
    screen = {
      id: newId('scr'),
      name,
      mode: params.mode,
      prompt: prompt || (params.figmaFrame ? `Recreate Figma frame ${params.figmaFrame.name}` : 'From screenshot'),
      html,
      createdAt: Date.now(),
      designSystemId: system.id,
      figma: params.figmaFrame,
    };
    nextCanvas = { ...canvas, screens: [screen, ...canvas.screens], activeScreenId: screen.id };
  }
  deps.store.saveCanvas(params.projectPath, nextCanvas);
  return { screen, canvas: nextCanvas };
}
