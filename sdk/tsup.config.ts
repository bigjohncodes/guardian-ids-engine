import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['cjs', 'esm'],
  dts: true,
  minify: true,
  clean: false,
  noExternal: [
    '@emotion/is-prop-valid',
    'framer-motion',
    'lucide-react',
    'clsx',
    'tailwind-merge',
  ],
  external: ['react', 'react-dom'],
});
