import {cleanup, render} from '@testing-library/react'
import {expect, onTestFinished, test} from 'vitest'
import type {GitHubSession} from '@/diffs/components/hooks/use-github-session'
import {SettingsView} from './settings-page'

const RETURN_TO_SETTINGS = new URLSearchParams({returnTo: '/settings'}).toString()

function renderView(session: GitHubSession) {
  onTestFinished(cleanup)
  return render(<SettingsView session={session} />)
}

test('SettingsView shows the login and a sign-out-everywhere form that returns to settings', () => {
  const view = renderView({status: 'authenticated', login: 'test-user'})

  expect(view.getByText('test-user')).toBeDefined()
  const button = view.getByRole('button', {name: 'Sign out everywhere'})
  const form = button.closest('form')
  expect(form?.getAttribute('method')).toBe('post')
  expect(form?.getAttribute('action')).toBe(
    `/api/auth/github/logout-everywhere?${RETURN_TO_SETTINGS}`,
  )
})

test('SettingsView offers a sign-in that returns to settings when signed out', () => {
  const view = renderView({status: 'anonymous'})

  expect(view.getByRole('link', {name: 'Sign in with GitHub'}).getAttribute('href')).toBe(
    `/api/auth/github/login?${RETURN_TO_SETTINGS}`,
  )
  expect(view.queryByRole('button', {name: 'Sign out everywhere'})).toBeNull()
})

test('SettingsView shows no account controls while the session loads', () => {
  const view = renderView({status: 'loading'})

  expect(view.queryByRole('button')).toBeNull()
  expect(view.queryByRole('link')).toBeNull()
})
