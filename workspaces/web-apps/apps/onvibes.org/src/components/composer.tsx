import {ArrowUp, Square} from 'lucide-react'
import {
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useId,
  useRef,
  useState,
} from 'react'
import {css} from 'styled-system/css'
import {IconButton} from '@/components/icon-button'

const MAX_HEIGHT_PX = 240

// Outer 2xl radius with 2 (8px) padding keeps the inner lg send button
// concentric.
const frameClass = css({
  display: 'flex',
  alignItems: 'flex-end',
  gap: '2',
  p: '2',
  ps: '4',
  rounded: '2xl',
  borderWidth: '1px',
  borderColor: 'border',
  bg: 'bg.canvas',
  cursor: 'text',
  transition: 'colors',
  _focusWithin: {borderColor: 'focus.ring'},
})

const textareaClass = css({
  flex: '1',
  minH: '9',
  py: '1.5',
  fontSize: 'md',
  lineHeight: 'normal',
  color: 'text',
  bg: 'transparent',
  resize: 'none',
  outline: 'none',
  _placeholder: {color: 'text.muted'},
})

export interface ComposerProps {
  onSend: (text: string) => void
  // While a reply is on its way the one button stops it instead of sending,
  // and Enter waits: the draft stays put until the reply lands or is stopped.
  busy?: boolean
  onStop?: () => void
}

function fitToContent(el: HTMLTextAreaElement) {
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`
}

export function Composer({onSend, busy = false, onStop}: ComposerProps) {
  const [draft, setDraft] = useState('')
  const labelId = useId()
  const text = draft.trim()

  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const handleChange = useCallback((event: ChangeEvent<HTMLTextAreaElement>) => {
    setDraft(event.target.value)
    fitToContent(event.target)
  }, [])

  const submit = useCallback(() => {
    if (busy || text.length === 0) {
      return
    }
    onSend(text)
    setDraft('')
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
    }
  }, [busy, text, onSend])

  const handleSubmit = useCallback(
    (event: FormEvent) => {
      event.preventDefault()
      submit()
    },
    [submit],
  )

  // Enter sends, Shift+Enter breaks the line -- the chat convention.
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
        event.preventDefault()
        submit()
      }
    },
    [submit],
  )

  return (
    <form onSubmit={handleSubmit} className={frameClass}>
      <label htmlFor={labelId} className={css({srOnly: true})}>
        Message
      </label>
      <textarea
        id={labelId}
        ref={textareaRef}
        rows={1}
        value={draft}
        placeholder="Describe the app you want to build"
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        className={textareaClass}
      />
      {busy ? (
        <IconButton label="Stop generating" variant="primary" onClick={onStop}>
          <Square size={14} fill="currentColor" />
        </IconButton>
      ) : (
        <IconButton
          label="Send message"
          type="submit"
          variant="primary"
          disabled={text.length === 0}
        >
          <ArrowUp size={18} />
        </IconButton>
      )}
    </form>
  )
}
