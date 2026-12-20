// Lightweight tech-stack detection shared by the store and the codebase indexer.
// Dependency names are mapped to short human labels (order = display priority).

const DEP_LABELS: [RegExp, string][] = [
  [/^next$/, 'Next.js'],
  [/^react$/, 'React'],
  [/^react-native$/, 'React Native'],
  [/^vue$/, 'Vue'],
  [/^nuxt$/, 'Nuxt'],
  [/^svelte$/, 'Svelte'],
  [/^@sveltejs\/kit$/, 'SvelteKit'],
  [/^solid-js$/, 'Solid'],
  [/^angular|^@angular\/core$/, 'Angular'],
  [/^astro$/, 'Astro'],
  [/^electron$/, 'Electron'],
  [/^vite$/, 'Vite'],
  [/^tailwindcss$/, 'Tailwind CSS'],
  [/^@tailwindcss\/vite$/, 'Tailwind CSS'],
  [/^typescript$/, 'TypeScript'],
  [/^@mui\/material$/, 'MUI'],
  [/^antd$/, 'Ant Design'],
  [/^@chakra-ui\/react$/, 'Chakra UI'],
  [/^@mantine\/core$/, 'Mantine'],
  [/^styled-components$/, 'styled-components'],
  [/^@emotion\/react$/, 'Emotion'],
  [/^framer-motion$|^motion$/, 'Motion'],
  [/^excalidraw$|^@excalidraw\/excalidraw$/, 'Excalidraw'],
  [/^storybook$|^@storybook\/react$/, 'Storybook'],
  [/^express$/, 'Express'],
  [/^fastify$/, 'Fastify'],
  [/^hono$/, 'Hono'],
  [/^prisma$|^@prisma\/client$/, 'Prisma'],
  [/^drizzle-orm$/, 'Drizzle'],
  [/^redux$|^@reduxjs\/toolkit$/, 'Redux'],
  [/^zustand$/, 'Zustand'],
  [/^vitest$/, 'Vitest'],
  [/^jest$/, 'Jest'],
  [/^playwright$|^@playwright\/test$/, 'Playwright'],
  [/^convex$/, 'Convex'],
  [/^supabase$|^@supabase\/supabase-js$/, 'Supabase'],
  [/^firebase$/, 'Firebase'],
];

export function detectTechStack(deps: Record<string, string> | undefined, devDeps?: Record<string, string>): string[] {
  const all = new Set<string>([...Object.keys(deps ?? {}), ...Object.keys(devDeps ?? {})]);
  const labels: string[] = [];
  for (const [re, label] of DEP_LABELS) {
    for (const name of all) {
      if (re.test(name) && !labels.includes(label)) {
        labels.push(label);
        break;
      }
    }
  }
  return labels;
}
