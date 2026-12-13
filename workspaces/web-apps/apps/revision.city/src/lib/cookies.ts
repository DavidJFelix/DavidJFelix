export function parseCookies(header: string | null): Map<string, string> {
  const cookies = new Map<string, string>()
  if (header === null) {
    return cookies
  }

  for (const pair of header.split(';')) {
    const separatorIndex = pair.indexOf('=')
    if (separatorIndex <= 0) {
      continue
    }
    cookies.set(pair.slice(0, separatorIndex).trim(), pair.slice(separatorIndex + 1).trim())
  }
  return cookies
}
