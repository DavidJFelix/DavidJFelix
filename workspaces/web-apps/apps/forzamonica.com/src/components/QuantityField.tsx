import {NumberInput, type NumberInputValueChangeDetails} from '@ark-ui/react/number-input'
import {useCallback} from 'react'

import {quantityField} from 'styled-system/recipes'

import {MAX_LINE_QUANTITY} from '@/lib/shopify/limits.ts'

interface QuantityFieldProps {
  label?: string
  value: number
  min?: number
  disabled?: boolean
  onValueChange: (value: number) => void
}

export function QuantityField({
  label,
  value,
  min = 0,
  disabled,
  onValueChange,
}: QuantityFieldProps) {
  const classes = quantityField()
  const handleValueChange = useCallback(
    (details: NumberInputValueChangeDetails) => {
      if (!Number.isNaN(details.valueAsNumber)) {
        onValueChange(Math.min(details.valueAsNumber, MAX_LINE_QUANTITY))
      }
    },
    [onValueChange],
  )
  return (
    <NumberInput.Root
      className={classes.root}
      value={String(value)}
      min={min}
      max={MAX_LINE_QUANTITY}
      disabled={disabled}
      onValueChange={handleValueChange}
    >
      {label ? <NumberInput.Label className={classes.label}>{label}</NumberInput.Label> : null}
      <NumberInput.Control className={classes.control}>
        <NumberInput.DecrementTrigger className={classes.decrementTrigger}>
          &minus;
        </NumberInput.DecrementTrigger>
        <NumberInput.Input className={classes.input} />
        <NumberInput.IncrementTrigger className={classes.incrementTrigger}>
          +
        </NumberInput.IncrementTrigger>
      </NumberInput.Control>
    </NumberInput.Root>
  )
}
