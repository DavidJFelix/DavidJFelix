import React from 'react'

import styles from './button.module.css'

function Button({className = '', type, ...delegated}) {
  return (
    <button
      type={type === 'submit' ? 'submit' : 'button'}
      className={`${styles.button} ${className}`}
      {...delegated}
    />
  )
}

export default Button
