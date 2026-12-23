import type {Context} from '@oxlint/plugins'

// The type-aware oxlint rules do not run on the scripts of these files.
export function isTemplateFile({filename}: Context) {
  return /\.(?:astro|svelte|vue)$/u.test(filename)
}
