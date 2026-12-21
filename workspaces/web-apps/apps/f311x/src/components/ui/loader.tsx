'use client'

import type {CSSProperties} from 'react'
import {cn} from '@/lib/utils'

type LoaderSize = 'sm' | 'md' | 'lg'

interface StaggeredItem {
  key: string
  style: CSSProperties
}

// The decorative loaders below render fixed-length lists that never reorder.
// Each item's key and style depend only on its position, so they are built once here.
const staggeredItems = (
  prefix: string,
  count: number,
  styleAt: (i: number) => CSSProperties,
): StaggeredItem[] =>
  Array.from({length: count}, (_, i) => ({key: `${prefix}-${i}`, style: styleAt(i)}))

const CLASSIC_BAR_SIZES: Record<
  LoaderSize,
  {height: string; width: string; half: string; radius: string}
> = {
  sm: {height: '6px', width: '1.5px', half: '0.75px', radius: '10px'},
  md: {height: '8px', width: '2px', half: '1px', radius: '12px'},
  lg: {height: '10px', width: '2.5px', half: '1.25px', radius: '14px'},
}

const classicBars = (size: LoaderSize): StaggeredItem[] => {
  const {height, width, half, radius} = CLASSIC_BAR_SIZES[size]
  return staggeredItems('classic-bar', 12, (i) => ({
    top: '0',
    left: '50%',
    marginLeft: `-${half}`,
    transformOrigin: `${half} ${radius}`,
    transform: `rotate(${i * 30}deg)`,
    opacity: 0,
    animationDelay: `${i * 0.1}s`,
    height,
    width,
  }))
}

const CLASSIC_BARS: Record<LoaderSize, StaggeredItem[]> = {
  sm: classicBars('sm'),
  md: classicBars('md'),
  lg: classicBars('lg'),
}

const DOTS_DOTS = staggeredItems('dots-dot', 3, (i) => ({animationDelay: `${i * 160}ms`}))
const TYPING_DOTS = staggeredItems('typing-dot', 3, (i) => ({animationDelay: `${i * 250}ms`}))

const WAVE_BAR_HEIGHTS: Record<LoaderSize, string[]> = {
  sm: ['6px', '9px', '12px', '9px', '6px'],
  md: ['8px', '12px', '16px', '12px', '8px'],
  lg: ['10px', '15px', '20px', '15px', '10px'],
}

const waveBars = (size: LoaderSize): StaggeredItem[] =>
  staggeredItems('wave-bar', 5, (i) => ({
    animationDelay: `${i * 100}ms`,
    height: WAVE_BAR_HEIGHTS[size][i],
  }))

const WAVE_BARS: Record<LoaderSize, StaggeredItem[]> = {
  sm: waveBars('sm'),
  md: waveBars('md'),
  lg: waveBars('lg'),
}

const BARS_BARS = staggeredItems('bars-bar', 3, (i) => ({animationDelay: `${i * 0.2}s`}))

export interface LoaderProps {
  variant?:
    | 'circular'
    | 'classic'
    | 'pulse'
    | 'pulse-dot'
    | 'dots'
    | 'typing'
    | 'wave'
    | 'bars'
    | 'terminal'
    | 'text-blink'
    | 'text-shimmer'
    | 'loading-dots'
  size?: 'sm' | 'md' | 'lg'
  text?: string
  className?: string
}

export function CircularLoader({
  className,
  size = 'md',
}: {
  className?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const sizeClasses = {
    sm: 'size-4',
    md: 'size-5',
    lg: 'size-6',
  }

  return (
    <div
      className={cn(
        'border-primary animate-spin rounded-full border-2 border-t-transparent',
        sizeClasses[size],
        className,
      )}
    >
      <span className="sr-only">Loading</span>
    </div>
  )
}

export function ClassicLoader({
  className,
  size = 'md',
}: {
  className?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const sizeClasses = {
    sm: 'size-4',
    md: 'size-5',
    lg: 'size-6',
  }

  return (
    <div className={cn('relative', sizeClasses[size], className)}>
      <div className="absolute h-full w-full">
        {CLASSIC_BARS[size].map(({key, style}) => (
          <div
            key={key}
            className="bg-primary absolute animate-[spinner-fade_1.2s_linear_infinite] rounded-full"
            style={style}
          />
        ))}
      </div>
      <span className="sr-only">Loading</span>
    </div>
  )
}

export function PulseLoader({
  className,
  size = 'md',
}: {
  className?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const sizeClasses = {
    sm: 'size-4',
    md: 'size-5',
    lg: 'size-6',
  }

  return (
    <div className={cn('relative', sizeClasses[size], className)}>
      <div className="border-primary absolute inset-0 animate-[thin-pulse_1.5s_ease-in-out_infinite] rounded-full border-2" />
      <span className="sr-only">Loading</span>
    </div>
  )
}

export function PulseDotLoader({
  className,
  size = 'md',
}: {
  className?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const sizeClasses = {
    sm: 'size-1',
    md: 'size-2',
    lg: 'size-3',
  }

  return (
    <div
      className={cn(
        'bg-primary animate-[pulse-dot_1.2s_ease-in-out_infinite] rounded-full',
        sizeClasses[size],
        className,
      )}
    >
      <span className="sr-only">Loading</span>
    </div>
  )
}

export function DotsLoader({
  className,
  size = 'md',
}: {
  className?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const dotSizes = {
    sm: 'h-1.5 w-1.5',
    md: 'h-2 w-2',
    lg: 'h-2.5 w-2.5',
  }

  const containerSizes = {
    sm: 'h-4',
    md: 'h-5',
    lg: 'h-6',
  }

  return (
    <div className={cn('flex items-center space-x-1', containerSizes[size], className)}>
      {DOTS_DOTS.map(({key, style}) => (
        <div
          key={key}
          className={cn(
            'bg-primary animate-[bounce-dots_1.4s_ease-in-out_infinite] rounded-full',
            dotSizes[size],
          )}
          style={style}
        />
      ))}
      <span className="sr-only">Loading</span>
    </div>
  )
}

export function TypingLoader({
  className,
  size = 'md',
}: {
  className?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const dotSizes = {
    sm: 'h-1 w-1',
    md: 'h-1.5 w-1.5',
    lg: 'h-2 w-2',
  }

  const containerSizes = {
    sm: 'h-4',
    md: 'h-5',
    lg: 'h-6',
  }

  return (
    <div className={cn('flex items-center space-x-1', containerSizes[size], className)}>
      {TYPING_DOTS.map(({key, style}) => (
        <div
          key={key}
          className={cn('bg-primary animate-[typing_1s_infinite] rounded-full', dotSizes[size])}
          style={style}
        />
      ))}
      <span className="sr-only">Loading</span>
    </div>
  )
}

export function WaveLoader({
  className,
  size = 'md',
}: {
  className?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const barWidths = {
    sm: 'w-0.5',
    md: 'w-0.5',
    lg: 'w-1',
  }

  const containerSizes = {
    sm: 'h-4',
    md: 'h-5',
    lg: 'h-6',
  }

  return (
    <div className={cn('flex items-center gap-0.5', containerSizes[size], className)}>
      {WAVE_BARS[size].map(({key, style}) => (
        <div
          key={key}
          className={cn(
            'bg-primary animate-[wave_1s_ease-in-out_infinite] rounded-full',
            barWidths[size],
          )}
          style={style}
        />
      ))}
      <span className="sr-only">Loading</span>
    </div>
  )
}

export function BarsLoader({
  className,
  size = 'md',
}: {
  className?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const barWidths = {
    sm: 'w-1',
    md: 'w-1.5',
    lg: 'w-2',
  }

  const containerSizes = {
    sm: 'h-4 gap-1',
    md: 'h-5 gap-1.5',
    lg: 'h-6 gap-2',
  }

  return (
    <div className={cn('flex', containerSizes[size], className)}>
      {BARS_BARS.map(({key, style}) => (
        <div
          key={key}
          className={cn(
            'bg-primary h-full animate-[wave-bars_1.2s_ease-in-out_infinite]',
            barWidths[size],
          )}
          style={style}
        />
      ))}
      <span className="sr-only">Loading</span>
    </div>
  )
}

export function TerminalLoader({
  className,
  size = 'md',
}: {
  className?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const cursorSizes = {
    sm: 'h-3 w-1.5',
    md: 'h-4 w-2',
    lg: 'h-5 w-2.5',
  }

  const textSizes = {
    sm: 'text-xs',
    md: 'text-sm',
    lg: 'text-base',
  }

  const containerSizes = {
    sm: 'h-4',
    md: 'h-5',
    lg: 'h-6',
  }

  return (
    <div className={cn('flex items-center space-x-1', containerSizes[size], className)}>
      <span className={cn('text-primary font-mono', textSizes[size])}>{'>'}</span>
      <div className={cn('bg-primary animate-[blink_1s_step-end_infinite]', cursorSizes[size])} />
      <span className="sr-only">Loading</span>
    </div>
  )
}

export function TextBlinkLoader({
  text = 'Thinking',
  className,
  size = 'md',
}: {
  text?: string
  className?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const textSizes = {
    sm: 'text-xs',
    md: 'text-sm',
    lg: 'text-base',
  }

  return (
    <div
      className={cn(
        'animate-[text-blink_2s_ease-in-out_infinite] font-medium',
        textSizes[size],
        className,
      )}
    >
      {text}
    </div>
  )
}

export function TextShimmerLoader({
  text = 'Thinking',
  className,
  size = 'md',
}: {
  text?: string
  className?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const textSizes = {
    sm: 'text-xs',
    md: 'text-sm',
    lg: 'text-base',
  }

  return (
    <div
      className={cn(
        'bg-[linear-gradient(to_right,var(--muted-foreground)_40%,var(--foreground)_60%,var(--muted-foreground)_80%)]',
        'bg-size-[200%_auto] bg-clip-text font-medium text-transparent',
        'animate-[shimmer_4s_infinite_linear]',
        textSizes[size],
        className,
      )}
    >
      {text}
    </div>
  )
}

export function TextDotsLoader({
  className,
  text = 'Thinking',
  size = 'md',
}: {
  className?: string
  text?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const textSizes = {
    sm: 'text-xs',
    md: 'text-sm',
    lg: 'text-base',
  }

  return (
    <div className={cn('inline-flex items-center', className)}>
      <span className={cn('text-primary font-medium', textSizes[size])}>{text}</span>
      <span className="inline-flex">
        <span className="text-primary animate-[loading-dots_1.4s_infinite_0.2s]">.</span>
        <span className="text-primary animate-[loading-dots_1.4s_infinite_0.4s]">.</span>
        <span className="text-primary animate-[loading-dots_1.4s_infinite_0.6s]">.</span>
      </span>
    </div>
  )
}

function Loader({variant = 'circular', size = 'md', text, className}: LoaderProps) {
  switch (variant) {
    case 'circular':
      return <CircularLoader size={size} className={className} />
    case 'classic':
      return <ClassicLoader size={size} className={className} />
    case 'pulse':
      return <PulseLoader size={size} className={className} />
    case 'pulse-dot':
      return <PulseDotLoader size={size} className={className} />
    case 'dots':
      return <DotsLoader size={size} className={className} />
    case 'typing':
      return <TypingLoader size={size} className={className} />
    case 'wave':
      return <WaveLoader size={size} className={className} />
    case 'bars':
      return <BarsLoader size={size} className={className} />
    case 'terminal':
      return <TerminalLoader size={size} className={className} />
    case 'text-blink':
      return <TextBlinkLoader text={text} size={size} className={className} />
    case 'text-shimmer':
      return <TextShimmerLoader text={text} size={size} className={className} />
    case 'loading-dots':
      return <TextDotsLoader text={text} size={size} className={className} />
    default:
      return <CircularLoader size={size} className={className} />
  }
}

export {Loader}
