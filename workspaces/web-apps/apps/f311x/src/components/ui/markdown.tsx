import {marked} from 'marked'
import {memo, useId, useMemo} from 'react'
import ReactMarkdown, {type Components} from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import {cn} from '@/lib/utils'
import {CodeBlock, CodeBlockCode} from './code-block'

export interface MarkdownProps {
  children: string
  id?: string
  className?: string
  components?: Partial<Components>
}

interface MarkdownBlock {
  content: string
  key: string
}

function parseMarkdownIntoBlocks(markdown: string): MarkdownBlock[] {
  const tokens = marked.lexer(markdown)
  let cursor = 0

  return tokens.map((token) => {
    const start = markdown.indexOf(token.raw, cursor)
    const offset = start === -1 ? cursor : start
    cursor = offset + token.raw.length

    return {content: token.raw, key: `offset-${offset}`}
  })
}

function extractLanguage(className?: string): string {
  if (!className) {
    return 'plaintext'
  }
  const match = className.match(/language-(\w+)/)
  return match ? match[1] : 'plaintext'
}

const INITIAL_COMPONENTS: Partial<Components> = {
  code: function CodeComponent({className, children, ...props}) {
    const isInline =
      !props.node?.position?.start.line ||
      props.node?.position?.start.line === props.node?.position?.end.line

    if (isInline) {
      return (
        <span
          className={cn('bg-primary-foreground rounded-sm px-1 font-mono text-sm', className)}
          {...props}
        >
          {children}
        </span>
      )
    }

    const language = extractLanguage(className)

    return (
      <CodeBlock className={className}>
        <CodeBlockCode code={typeof children === 'string' ? children : ''} language={language} />
      </CodeBlock>
    )
  },
  pre: function PreComponent({children}) {
    return <>{children}</>
  },
}

const REMARK_PLUGINS = [remarkGfm, remarkBreaks]

const MemoizedMarkdownBlock = memo(
  function MarkdownBlock({
    content,
    components = INITIAL_COMPONENTS,
  }: {
    content: string
    components?: Partial<Components>
  }) {
    return (
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={components}>
        {content}
      </ReactMarkdown>
    )
  },
  function propsAreEqual(prevProps, nextProps) {
    return prevProps.content === nextProps.content
  },
)

MemoizedMarkdownBlock.displayName = 'MemoizedMarkdownBlock'

function MarkdownComponent({
  children,
  id,
  className,
  components = INITIAL_COMPONENTS,
}: MarkdownProps) {
  const generatedId = useId()
  const blockId = id ?? generatedId
  const blocks = useMemo(() => parseMarkdownIntoBlocks(children), [children])

  return (
    <div className={className}>
      {blocks.map(({content, key}) => (
        <MemoizedMarkdownBlock
          key={`${blockId}-${key}`}
          content={content}
          components={components}
        />
      ))}
    </div>
  )
}

const Markdown = memo(MarkdownComponent)
Markdown.displayName = 'Markdown'

export {Markdown}
