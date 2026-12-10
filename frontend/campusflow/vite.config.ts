import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { loadEnv, type Plugin } from 'vite'

function vkBotUrl(mode: string) {
  const keys = ['VITE_VK_BOT_URL', 'VK_GROUP_ID']
  const project = loadEnv(mode, resolve('../..'), keys)
  const frontend = loadEnv(mode, process.cwd(), keys)
  const explicitUrl = frontend.VITE_VK_BOT_URL?.trim() || project.VITE_VK_BOT_URL?.trim()
  if (explicitUrl) return explicitUrl
  const groupId = frontend.VK_GROUP_ID?.trim() || project.VK_GROUP_ID?.trim() || ''
  return /^[1-9]\d*$/.test(groupId) ? `https://vk.me/club${groupId}` : ''
}

function preloadDemoResources(): Plugin {
  return {
    name: 'campusflow-demo-preload',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (_, context) => {
        const files = Object.values(context.bundle ?? {})
        const transport = files.find((item) => item.type === 'chunk' && item.name === 'browser')
        const small = files.find((item) => /\/cinema-640-[\w-]+\.webp$/.test(item.fileName))
        const large = files.find((item) => /\/cinema-1280-[\w-]+\.webp$/.test(item.fileName))
        if (!small || !large || !transport) return []

        return [
          { tag: 'link', attrs: { rel: 'modulepreload', href: `/${transport.fileName}` }, injectTo: 'head' },
          {
            tag: 'script',
            injectTo: 'head',
            children: `{const pathname=location.pathname.replace(/\\/$/,'')||'/';
const board=!location.search&&(pathname==='/afisha'||(pathname==='/'&&location.hash==='#afisha-filters'));
if(board||location.pathname==='/events/cinema'){
  const image=document.createElement('link');
  image.rel='preload';image.as='image';image.fetchPriority='high';
  const small=${JSON.stringify(`/${small.fileName}`)},large=${JSON.stringify(`/${large.fileName}`)};
  if(matchMedia('(max-width: 760px)').matches){image.href=small;}
  else{image.imageSrcset=small+' 640w, '+large+' 1280w';
  image.imageSizes=board?'(min-width: 3000px) 34vw, (max-width: 1400px) 59vw, 855px':'(max-width: 1400px) 63vw, 880px';}
  document.head.append(image);
}}`,
          },
        ]
      },
    },
  }
}

export default defineConfig(({ mode }) => ({
  define: { 'import.meta.env.VITE_VK_BOT_URL': JSON.stringify(vkBotUrl(mode)) },
  plugins: [
    react(),
    mode === 'demo' && preloadDemoResources(),
    {
      name: 'campusflow-robots',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'robots.txt', source: readFileSync('public/robots.txt') })
      },
    },
  ],
  publicDir: mode === 'development' ? 'public' : false,
  build: { outDir: mode === 'integration' ? 'dist-integration' : 'dist' },
  server: { port: 5173, strictPort: true, proxy: { '/api': { target: 'http://127.0.0.1:8080', changeOrigin: false } } },
  preview: { port: 4173, strictPort: true },
  test: { include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'] },
}))
