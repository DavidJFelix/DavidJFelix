// trunk calls these hooks while it downloads and starts the wasm module:
// https://trunk-rs.github.io/trunk/advanced/initializer.html

/** @param {number} bytes */
const megabytes = (bytes) => (bytes / 1_000_000).toFixed(1)

/**
 * @template {HTMLElement} T
 * @param {string} id
 * @param {new () => T} type
 * @returns {T}
 */
const byId = (id, type) => {
  const element = document.getElementById(id)
  if (!(element instanceof type)) {
    throw new Error(`index.html has no ${type.name} with the id "${id}"`)
  }
  return element
}

export default function loader() {
  const screen = byId('loading', HTMLDivElement)
  const label = byId('loading-label', HTMLParagraphElement)
  const bar = byId('loading-progress', HTMLProgressElement)
  return {
    /** @param {{current: number, total: number}} progress */
    onProgress({current, total}) {
      bar.value = total > 0 ? current / total : 0
      label.textContent = `Loading ${megabytes(current)} of ${megabytes(total)} MB`
    },
    onSuccess() {
      screen.remove()
    },
    /** @param {unknown} error */
    onFailure(error) {
      console.error(error)
      bar.remove()
      label.textContent = 'The game did not load. Reload the page to try again.'
    },
  }
}
