import type { NextConfig } from 'next';

const fontRuntime = ['./.fonts/regular-*.ttf', './node_modules/**/harfbuzz-subset.wasm'];
const config: NextConfig = {
  env: { NEXT_PUBLIC_ZINE_HOSTED: process.env.VERCEL === '1' ? '1' : '0' },
  serverExternalPackages: ['subset-font'],
  outputFileTracingIncludes: {
    '/api/project-pdf': fontRuntime,
    '/api/pdf': ['./.fonts/print-*.ttf'],
  },
};

export default config;
