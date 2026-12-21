import {type ClassValue, clsx} from 'clsx'
import {extendTailwindMerge} from 'tailwind-merge'

// The theme tokens from styles.css. Without them, tailwind-merge reads `text-code` as a
// color and drops it next to `text-primary`.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['code', 'button-sm'],
      radius: ['button-xs', 'button-sm'],
      animate: [
        'spinner-fade',
        'thin-pulse',
        'pulse-dot',
        'bounce-dots',
        'typing',
        'wave',
        'wave-bars',
        'blink',
        'text-blink',
        'shimmer',
        'loading-dots',
      ],
    },
    classGroups: {
      'bg-image': [{bg: ['shimmer']}],
      'translate-y': [{'translate-y': ['tooltip-arrow']}],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
