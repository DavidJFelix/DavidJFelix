// trunk calls these hooks while it downloads and starts the wasm module:
// https://trunk-rs.github.io/trunk/advanced/initializer.html
const megabytes = (bytes) => (bytes / 1_000_000).toFixed(1)

export default function loader() {
  const screen = document.getElementById('loading')
  const label = document.getElementById('loading-label')
  const bar = document.getElementById('loading-progress')
  return {
    onProgress({current, total}) {
      bar.value = total > 0 ? current / total : 0
      label.textContent = `Loading ${megabytes(current)} of ${megabytes(total)} MB`
    },
    onSuccess() {
      screen.remove()
    },
    onFailure(error) {
      console.error(error)
      bar.remove()
      label.textContent = 'The game did not load. Reload the page to try again.'
    },
  }
}
