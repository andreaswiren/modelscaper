/** @type {import('next').NextConfig} */
const isDevServer = process.argv.includes('--dev') || process.env.NEXT_CUSTOM_DEV === '1';

const nextConfig = {
  ...(isDevServer ? {} : { output: 'export', distDir: 'dist' }),
  images: {
    unoptimized: true
  },
  transpilePackages: [
    '@modelscaper/schema',
    '@modelscaper/core',
    '@modelscaper/motion',
    '@modelscaper/providers',
    '@modelscaper/export',
    '@modelscaper/assistant',
    'threejs-tree-gen'
  ],
  typescript: {
    ignoreBuildErrors: false
  }
};

export default nextConfig;
