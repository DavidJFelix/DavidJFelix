import React from 'react'

import Button from '../button'
import {ToastContext} from '../toast-provider'
import ToastShelf from '../toast-shelf'

import styles from './toast-playground.module.css'

const VARIANT_OPTIONS = ['notice', 'warning', 'success', 'error']
const MESSAGE_LABEL_STYLE = {alignSelf: 'baseline'}

function ToastPlayground() {
  const [message, setMessage] = React.useState('')
  const [variant, setVariant] = React.useState('notice')
  const {popToast} = React.useContext(ToastContext)

  const onSubmit = React.useCallback(() => {
    setMessage('')
    setVariant('notice')
    popToast(message, variant)
  }, [popToast, variant, message, setVariant, setMessage])

  const handleSubmit = React.useCallback(
    (event) => {
      event.preventDefault()
      onSubmit()
    },
    [onSubmit],
  )
  const handleMessageChange = React.useCallback((event) => setMessage(event.target.value), [])
  const handleVariantChange = React.useCallback((event) => setVariant(event.target.value), [])

  return (
    <div className={styles.wrapper}>
      <header>
        <img alt="Cute toast mascot" src="/toast.png" />
        <h1>Toast Playground</h1>
      </header>

      <ToastShelf />

      <form className={styles.controlsWrapper} onSubmit={handleSubmit}>
        <div className={styles.row}>
          <label htmlFor="message" className={styles.label} style={MESSAGE_LABEL_STYLE}>
            Message
          </label>
          <div className={styles.inputWrapper}>
            <textarea
              id="message"
              className={styles.messageInput}
              value={message}
              onChange={handleMessageChange}
            />
          </div>
        </div>

        <div className={styles.row}>
          <div className={styles.label}>Variant</div>
          <div className={`${styles.inputWrapper} ${styles.radioWrapper}`}>
            {VARIANT_OPTIONS.map((option) => (
              <label key={option} htmlFor={`variant-${option}`}>
                <input
                  id={`variant-${option}`}
                  type="radio"
                  name="variant"
                  value={option}
                  checked={variant === option}
                  onChange={handleVariantChange}
                />
                {option}
              </label>
            ))}
          </div>
        </div>

        <div className={styles.row}>
          <div className={styles.label} />
          <div className={`${styles.inputWrapper} ${styles.radioWrapper}`}>
            <Button type="submit">Pop Toast!</Button>
          </div>
        </div>
      </form>
    </div>
  )
}

export default ToastPlayground
