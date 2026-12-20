import React from 'react'
import {range} from '../../utils'

const NO_STATUS = []

function Guess({guess = '', guessStatus = NO_STATUS}) {
  const letterSlots = range(5)

  return (
    <p className="guess">
      {letterSlots.map((letterSlot) => {
        const status = guessStatus[letterSlot]?.status ?? ''
        return (
          <span key={letterSlot} className={`cell ${status}`}>
            {guess[letterSlot]}
          </span>
        )
      })}
    </p>
  )
}

export default Guess
