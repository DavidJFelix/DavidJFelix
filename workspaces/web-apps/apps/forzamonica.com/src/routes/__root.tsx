import {ogSite, ogTags} from '@davidjfelix/og'
import {
  createThemeBootstrapScript,
  type ThemeBootstrapOptions,
  type ThemeColorPair,
} from '@davidjfelix/theme/bootstrap'
import {ThemeProvider} from '@davidjfelix/theme/react'
import {TanStackDevtools} from '@tanstack/react-devtools'
import {
  createRootRoute,
  HeadContent,
  Link,
  Outlet,
  ScriptOnce,
  Scripts,
  useRouterState,
} from '@tanstack/react-router'
import {TanStackRouterDevtoolsPanel} from '@tanstack/react-router-devtools'
import {css} from 'styled-system/css'
import {button} from 'styled-system/recipes'
import {SiteFooter} from '@/components/SiteFooter.tsx'
import {SiteHeader} from '@/components/SiteHeader.tsx'
import {fetchCartQuantity} from '@/lib/shopify/cart.ts'
import {site} from '@/site.ts'

import appCss from '../styles.css?url'

// Navbar tint (iOS Safari's <meta name="theme-color">) for each resolved
// color scheme; matches the paper token's base/_dark values in
// panda.config.ts.
const THEME_COLORS: ThemeColorPair = {light: '#f7f9fa', dark: '#141a21'}

const THEME_OPTIONS: ThemeBootstrapOptions = {storageKey: 'theme', themeColors: THEME_COLORS}

const themeBootstrapScript = createThemeBootstrapScript(THEME_OPTIONS)

export const Route = createRootRoute({
  // The leaf match carries the requested path, so og:url and the canonical
  // link name the page being shared rather than the site root.
  head: ({matches}) => {
    const social = ogSite({...site, path: matches.at(-1)?.pathname ?? '/'})
    return {
      meta: [
        {charSet: 'utf-8'},
        {name: 'viewport', content: 'width=device-width, initial-scale=1'},
        {title: site.title},
        {name: 'description', content: site.description},
        ...ogTags(social),
      ],
      // Fonts are self-hosted (see src/styles.css), so appCss is the only
      // stylesheet and no visitor request leaves the site's origin for type.
      links: [
        {rel: 'canonical', href: String(social.url)},
        // Declared on the root route so every page inherits the mark; child
        // routes override title and description but never the icon.
        {rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg'},
        {rel: 'stylesheet', href: appCss},
      ],
    }
  },
  // Re-runs on every navigation, keeping the header badge in sync with cart
  // mutations (which all end in router.invalidate()).
  loader: () => fetchCartQuantity(),
  component: RootLayout,
  notFoundComponent: NotFound,
  shellComponent: RootDocument,
})

function RootLayout() {
  const cartQuantity = Route.useLoaderData()
  const pathname = useRouterState({select: (state) => state.location.pathname})
  // The root path is the pre-launch coming-soon landing: no shop chrome. The
  // storefront (and its header/footer) lives under /monica and the other
  // routes until launch.
  const isLanding = pathname === '/'
  // Pages bring their own width containers (the gallery, cart, and commission
  // layouts each set different maximums), so <main> only fills the column.
  return (
    <>
      {isLanding ? null : <SiteHeader cartQuantity={cartQuantity} />}
      <main className={css({width: 'full', flex: '1'})}>
        <Outlet />
      </main>
      {isLanding ? null : <SiteFooter />}
    </>
  )
}

function NotFound() {
  return (
    <section
      className={css({
        maxWidth: 'page',
        mx: 'auto',
        px: '6',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: '4',
        py: '20',
      })}
    >
      <p className={css({textStyle: 'overline', color: 'ink.muted'})}>404</p>
      <h1 className={css({textStyle: 'displayLg', color: 'ink'})}>This page took a wrong turn</h1>
      <p className={css({color: 'ink.muted', maxWidth: 'prose'})}>
        The page you are looking for does not exist or has moved.
      </p>
      <Link to="/monica" className={button()}>
        Back to the gallery
      </Link>
    </section>
  )
}

function RootDocument({children}: {children: React.ReactNode}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body
        className={css({
          bg: 'paper',
          color: 'ink',
          fontFamily: 'sans',
          display: 'flex',
          flexDirection: 'column',
          minHeight: '[100vh]',
        })}
      >
        {/* Resolves the persisted (or OS) color scheme before first paint so
            the page never flashes the wrong scheme. */}
        <ScriptOnce>{themeBootstrapScript}</ScriptOnce>
        <ThemeProvider {...THEME_OPTIONS}>{children}</ThemeProvider>
        <TanStackDevtools
          config={{position: 'bottom-right'}}
          plugins={[
            {
              name: 'Tanstack Router',
              render: <TanStackRouterDevtoolsPanel />,
            },
          ]}
        />
        <Scripts />
      </body>
    </html>
  )
}
