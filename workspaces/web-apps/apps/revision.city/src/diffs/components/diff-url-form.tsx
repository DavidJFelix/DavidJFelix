import {IconX} from '@pierre/icons'
import {useNavigate} from '@tanstack/react-router'
import {useSelector, useStore} from '@xstate/store-react'
import {
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
  type SubmitEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from 'react'
import {createPortal} from 'react-dom'
import {css, cx} from 'styled-system/css'
import {Button} from '@/diffs/components/ui/button'
import {isNullish} from '@/diffs/lib/nullish'
import {diffUrlFormLogic} from '@/diffs/state/diff-url-form-store'

interface DiffUrlFormProps {
  className?: string
  // When provided, the input restores to this value on blur or Escape. Also
  // controls the clear-button visibility: with an initialUrl set, the clear
  // button only shows when the input matches the committed URL or has an error
  // (i.e. not while the user is typing). Without an initialUrl the clear
  // button shows whenever the input has content.
  initialUrl?: string
  inputClassName?: string
  // Called whenever the controlled URL value changes, so parent components
  // can react to edits (e.g. to conditionally show/hide related controls).
  onUrlChange?: (url: string) => void
  placeholder?: string
  // Render prop for the submit button area. Receives the transition pending
  // state and current URL value so callers can conditionally render controls.
  children?: (isPending: boolean, url: string) => ReactNode
}

// Shared URL input form used in both the viewer header and the home page.
// Handles URL state, validation via getPatchViewerHref, router navigation,
// the validation error popover (portal-based to escape contain-paint), and
// escape/blur restore behavior.
export function DiffUrlForm({
  className,
  initialUrl = '',
  inputClassName,
  onUrlChange,
  placeholder,
  children,
}: DiffUrlFormProps) {
  const navigate = useNavigate()
  const [isPending, startTransition] = useTransition()
  // The store reads `initialUrl` once. To change it, give the form a new `key`,
  // as the viewer header does.
  const store = useStore(diffUrlFormLogic, {committedUrl: initialUrl})
  const url = useSelector(store, ({context}) => context.url)
  const invalid = useSelector(store, ({context}) => context.status === 'invalid')
  // Tracks the input's viewport position when an error is shown so the portal
  // can be fixed-positioned outside any contain-paint boundary.
  const [errorAnchor, setErrorAnchor] = useState<{
    top: number
    left: number
  } | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    onUrlChange?.(url)
  }, [onUrlChange, url])

  useEffect(() => {
    const subscriptions = [
      store.on('rejected', () => {
        const rect = inputRef.current?.getBoundingClientRect()
        if (!isNullish(rect)) {
          setErrorAnchor({top: rect.bottom, left: rect.left})
        }
      }),
      store.on('accepted', ({domain, splat}) => {
        startTransition(() => {
          void navigate({
            to: '/diffs/$',
            params: {_splat: splat},
            search: isNullish(domain) ? {} : {domain},
          })
        })
      }),
    ]
    return () => {
      for (const subscription of subscriptions) {
        subscription.unsubscribe()
      }
    }
  }, [navigate, store])

  // Keep the portal position in sync with the input whenever it's visible.
  // Resize (including DevTools opening) and scroll both change the input's
  // viewport position, so we re-measure on those events.
  useEffect(() => {
    if (errorAnchor === null) {
      return undefined
    }

    const updatePosition = () => {
      const rect = inputRef.current?.getBoundingClientRect()
      if (isNullish(rect)) {
        return
      }
      setErrorAnchor((anchor) =>
        anchor?.top === rect.bottom && anchor.left === rect.left
          ? anchor
          : {top: rect.bottom, left: rect.left},
      )
    }

    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [errorAnchor])

  const handleSubmit = useCallback(
    (event: SubmitEvent<HTMLFormElement>) => {
      event.preventDefault()
      store.trigger.submitted()
    },
    [store],
  )

  const handleChange = useCallback(
    ({currentTarget}: ChangeEvent<HTMLInputElement>) => {
      store.trigger.changed({url: currentTarget.value})
    },
    [store],
  )

  const handleBlur = useCallback(() => {
    store.trigger.blurred()
  }, [store])

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Escape') {
        store.trigger.escaped()
        inputRef.current?.blur()
      } else if (e.key === 'Enter') {
        store.trigger.enterPressed()
      }
    },
    [store],
  )

  const handleClear = useCallback(() => {
    store.trigger.cleared()
    inputRef.current?.focus()
  }, [store])

  const handleErrorTransitionEnd = useCallback(() => {
    if (!invalid) {
      setErrorAnchor(null)
    }
  }, [invalid])

  const errorStyle = useMemo(
    () => (errorAnchor === null ? undefined : {top: errorAnchor.top + 8, left: errorAnchor.left}),
    [errorAnchor],
  )

  // Show the clear button when the input has content. When an initialUrl is
  // set (viewer header), hide it while the user is actively editing so it
  // doesn't distract — restore it once committed or on error.
  const showClear = url.length > 0 && (initialUrl === '' || url === initialUrl || invalid)

  return (
    <form
      className={cx(
        'group',
        css({
          display: 'flex',
          minW: '0',
          alignItems: 'center',
          gap: '1',
          w: 'full',
          overflow: 'hidden',
        }),
        className,
      )}
      noValidate
      onSubmit={handleSubmit}
    >
      <input
        ref={inputRef}
        aria-label="Diff URL"
        className={cx(
          css({
            _focus: {color: 'diffs.primary'},
            display: 'block',
            fieldSizing: 'content',
            h: '9',
            minW: '[24ch]',
            rounded: 'diffs.md',
            fontSize: {base: 'md', md: 'sm'},
            lineHeight: '[1.25rem]',
            _focusVisible: {outline: 'none'},
          }),
          inputClassName,
        )}
        enterKeyHint="go"
        value={url}
        type="url"
        onChange={handleChange}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
      />
      {showClear && (
        <Button
          type="button"
          variant="ghost"
          size="icon-md"
          aria-label="Clear"
          // Hidden until the form is hovered/focused (half opacity), full
          // affordance on direct hover. Direct hover always coincides with
          // group hover, so it needs strictly higher specificity than the
          // group rules to win deterministically — the compound
          // `.group ... &:hover` selector provides that.
          className={css({
            opacity: '0',
            transition: '[opacity 200ms cubic-bezier(0.4, 0, 0.2, 1)]',
            willChange: 'auto',
            _groupFocusWithin: {opacity: '0.5'},
            _groupHover: {opacity: '0.5'},
            '&:hover:is(.group:is(:hover, [data-hover]) *, .group:focus-within *)': {
              opacity: '0.75',
            },
          })}
          onClick={handleClear}
        >
          <IconX className={css({w: '4', h: '4'})} />
        </Button>
      )}
      {children?.(isPending, url)}
      {/* Hidden submit ensures Enter triggers form submission in all browsers */}
      <button type="submit" hidden aria-label="Fetch diff" />
      {errorAnchor !== null &&
        createPortal(
          <div
            aria-live="polite"
            style={errorStyle}
            className={cx(
              css({
                bg: 'diffs.foreground',
                color: 'diffs.background',
                pointerEvents: 'none',
                position: 'fixed',
                zIndex: '50',
                rounded: 'diffs.md',
                px: '3',
                py: '1.5',
                fontSize: 'xs',
                lineHeight: '[1rem]',
                transition: '[opacity 150ms cubic-bezier(0.4, 0, 0.2, 1)]',
              }),
              invalid ? css({opacity: '1'}) : css({opacity: '0'}),
            )}
            onTransitionEnd={handleErrorTransitionEnd}
          >
            <div
              className={css({
                bg: 'diffs.foreground',
                position: 'absolute',
                top: '-1',
                left: '3',
                w: '2.5',
                h: '2.5',
                transform: 'rotate(45deg)',
                rounded: '[2px]',
              })}
            />
            Please enter a valid URL
          </div>,
          document.body,
        )}
    </form>
  )
}
