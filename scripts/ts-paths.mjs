// Lets plain node scripts import app code: '@/x' and extensionless './x' resolve to .ts files.
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const root = new URL('../', import.meta.url)
registerHooks({
  resolve(specifier, context, next) {
    if (/^(@\/|\.)/.test(specifier) && !/\.\w+$/.test(specifier)) {
      const url = new URL(specifier.replace(/^@\//, '') + '.ts', specifier.startsWith('@/') ? root : context.parentURL)
      if (existsSync(fileURLToPath(url))) return next(url.href, context)
    }
    return next(specifier, context)
  },
})
