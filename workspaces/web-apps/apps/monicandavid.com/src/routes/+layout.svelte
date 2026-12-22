<script lang="ts">
  import {startBrowserObservability} from '@davidjfelix/observability-sveltekit/browser'
  import {ModeWatcher} from 'mode-watcher'
  import {onMount} from 'svelte'
  import '../app.css'

  let {children} = $props()

  // onMount runs in the browser only, so the SDKs never load during SSR/prerender.
  onMount(() => {
    startBrowserObservability()
  })
</script>

<!-- Shared theme-switcher contract (docs/projects/theme-switcher-unification/plan.md):
     localStorage key "theme", light/dark/system class on <html>, no themeColors
     (verified bug in system mode). -->
<ModeWatcher
  modeStorageKey="theme"
  defaultMode="system"
  darkClassNames={['dark']}
  lightClassNames={['light']}
/>

{@render children()}
