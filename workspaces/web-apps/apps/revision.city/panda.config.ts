import {defineConfig} from '@pandacss/dev'

export default defineConfig({
  preflight: true,
  strictTokens: true,
  presets: ['@pandacss/preset-base', '@pandacss/preset-panda'],
  include: ['./src/**/*.{ts,tsx}'],
  exclude: [],
  jsxFramework: 'react',
  outdir: 'styled-system',
  conditions: {
    extend: {
      // Match the diffs viewer's class-based color scheme exactly: `.dark` on
      // <html> (set pre-paint by the theme bootstrap script) or on a portal
      // container element itself.
      dark: '&:is(.dark *, .dark)',
      light: '&:is(.light *)',
    },
  },
  theme: {
    extend: {
      tokens: {
        colors: {
          // The diff colors of Pierre's diffshub app. `strong` is the darker
          // shade for text on a light background.
          diffs: {
            added: {DEFAULT: {value: '#07c480'}, strong: {value: '#18a46c'}},
            deleted: {DEFAULT: {value: '#ff6762'}, strong: {value: '#ff2e3f'}},
            modified: {value: '#009fff'},
          },
        },
      },
      // Enter/exit motion for popover surfaces (dropdown menus). The slide
      // offset arrives via --menu-slide-x/y so one keyframe pair covers all
      // four sides.
      keyframes: {
        menuIn: {
          from: {
            opacity: '0',
            transform: 'translate(var(--menu-slide-x, 0), var(--menu-slide-y, 0)) scale(0.95)',
          },
          to: {opacity: '1', transform: 'translate(0, 0) scale(1)'},
        },
        menuOut: {
          from: {opacity: '1', transform: 'translate(0, 0) scale(1)'},
          to: {
            opacity: '0',
            transform: 'translate(var(--menu-slide-x, 0), var(--menu-slide-y, 0)) scale(0.95)',
          },
        },
      },
      semanticTokens: {
        // The diffs feature's theme contract: tokens resolve to the CSS
        // variables defined in src/diffs/diffs.css (light/dark blocks), which
        // loads only on the routes that adopt the theme (the home page and
        // /diffs). Namespaced under `diffs` so pages outside the theme keep
        // the plain Panda palette.
        colors: {
          diffs: {
            // Each badge sets its own value through --colors-diffs-badge-tint.
            badgeTint: {value: '{colors.diffs.muted.foreground}'},
            background: {value: 'var(--background)'},
            foreground: {value: 'var(--foreground)'},
            popover: {
              DEFAULT: {value: 'var(--popover)'},
              foreground: {value: 'var(--popover-foreground)'},
            },
            primary: {
              DEFAULT: {value: 'var(--primary)'},
              foreground: {value: 'var(--primary-foreground)'},
            },
            secondary: {
              DEFAULT: {value: 'var(--secondary)'},
              foreground: {value: 'var(--secondary-foreground)'},
            },
            muted: {
              DEFAULT: {value: 'var(--muted)'},
              foreground: {value: 'var(--muted-foreground)'},
            },
            accent: {
              DEFAULT: {value: 'var(--accent)'},
              foreground: {value: 'var(--accent-foreground)'},
            },
            destructive: {value: 'var(--destructive)'},
            border: {
              DEFAULT: {value: 'var(--border)'},
              opaque: {value: 'var(--border-opaque)'},
            },
            input: {value: 'var(--input)'},
            ring: {value: 'var(--ring)'},
            sidebar: {value: 'var(--diffs-sidebar-bg)'},
          },
        },
        radii: {
          diffs: {
            sm: {value: 'calc(var(--radius) - 4px)'},
            md: {value: 'calc(var(--radius) - 2px)'},
            lg: {value: 'var(--radius)'},
            xl: {value: 'calc(var(--radius) + 4px)'},
          },
        },
        fonts: {
          diffs: {
            sans: {value: 'var(--font-geist-sans)'},
            mono: {value: 'var(--font-jetbrains-mono)'},
          },
        },
      },
    },
  },
})
