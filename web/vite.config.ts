import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/**
 * Writes /version.json with the commit this build came from. Cloudflare Pages sets
 * CF_PAGES_COMMIT_SHA; the deploy pipeline polls this file to know the new site is live.
 */
function versionFile(): Plugin {
  return {
    name: 'version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ commit: process.env.CF_PAGES_COMMIT_SHA || 'local', builtAt: new Date().toISOString() }),
      })
    },
  }
}

/**
 * Search engines and link previews: fills %SITE_URL% in index.html (absolute URLs are required for
 * og:image), adds structured data so Google knows the site is about Daniel (and can show his name,
 * role and profiles), adds the Google Search Console verification tag when VITE_GOOGLE_SITE_VERIFICATION
 * is set, and writes robots.txt and a sitemap that lists every visible project.
 */
function seo(siteUrl: string, googleVerification: string): Plugin {
  return {
    name: 'seo',
    transformIndexHtml: (html) => {
      let profile: { linkedin?: string; github?: string } = {}
      try {
        profile = JSON.parse(readFileSync(new URL('./src/content/fallback.json', import.meta.url), 'utf8')).profile ?? {}
      } catch {
        /* no snapshot: structured data without the profile links */
      }
      const person = {
        '@context': 'https://schema.org',
        '@type': 'Person',
        name: 'Daniel Al Kabbout',
        jobTitle: 'AI Software Engineer and Technical Lead',
        url: `${siteUrl}/`,
        image: `${siteUrl}/og-image.png`,
        worksFor: { '@type': 'Organization', name: 'SoftFlow Group' },
        address: { '@type': 'PostalAddress', addressCountry: 'LB' },
        knowsAbout: ['AI agents', 'WhatsApp bots', 'C#', '.NET', 'React', 'Java', 'Spring Boot', 'SharePoint'],
        sameAs: [profile.linkedin, profile.github].filter((u): u is string => typeof u === 'string' && /^https:\/\//.test(u)),
      }
      // "<" is escaped so nothing in the data can close the script tag.
      const tags = [`<script type="application/ld+json">${JSON.stringify(person).replace(/</g, '\\u003c')}</script>`]
      // Only a plain token is accepted, so the setting can't inject markup.
      if (/^[A-Za-z0-9_-]{10,100}$/.test(googleVerification))
        tags.push(`<meta name="google-site-verification" content="${googleVerification}" />`)
      return html.replaceAll('%SITE_URL%', siteUrl).replace('</head>', `    ${tags.join('\n    ')}\n  </head>`)
    },
    generateBundle() {
      let projects: string[] = []
      try {
        const content = JSON.parse(readFileSync(new URL('./src/content/fallback.json', import.meta.url), 'utf8'))
        projects = content.projects.filter((p: { visible?: boolean }) => p.visible !== false).map((p: { id: string }) => `/projects/${p.id}`)
      } catch {
        /* no snapshot: list the main pages only */
      }
      const today = new Date().toISOString().slice(0, 10)
      const urls = ['/', '/about', '/experience', '/projects', '/services', '/cv', ...projects]
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source:
          '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
          urls.map((u) => `  <url><loc>${siteUrl}${u}</loc><lastmod>${today}</lastmod></url>`).join('\n') +
          '\n</urlset>\n',
      })
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${siteUrl}/sitemap.xml\n`,
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const api = (env.VITE_API_URL || '').replace(/\/$/, '')
  // The site always calls its own /api. Locally Vite forwards it to the API; on Cloudflare a Pages Function does.
  const proxy = api ? { '/api': { target: api, changeOrigin: true } } : undefined
  const siteUrl = (env.VITE_SITE_URL || 'https://danielalkabbout.pages.dev').replace(/\/$/, '')
  return {
    plugins: [react(), versionFile(), seo(siteUrl, (env.VITE_GOOGLE_SITE_VERIFICATION || '').trim())],
    server: { proxy },
    preview: { proxy },
    build: {
      rolldownOptions: {
        output: {
          // Libraries change rarely, so they get their own files: a site update doesn't make
          // returning visitors download React again.
          codeSplitting: {
            groups: [
              { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/, priority: 2 },
              // Only libraries every page needs; the PDF library (jsPDF) stays in its own on-demand chunk.
              { name: 'vendor', test: /node_modules[\\/](@tanstack|zod|clsx)[\\/]/, priority: 1 },
            ],
          },
        },
      },
    },
  }
})
