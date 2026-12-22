import '@testing-library/jest-dom/vitest'
import {render, screen} from '@testing-library/react'
import {expect, test} from 'vitest'
import type {GitHubSession} from '@/diffs/components/hooks/use-github-session'
import {SettingsView} from './settings-page'

const SIGNED_IN: GitHubSession = {status: 'authenticated', login: 'test-user'}
const SIGNED_OUT: GitHubSession = {status: 'anonymous'}
const LOADING: GitHubSession = {status: 'loading'}

const RETURN_TO_SETTINGS = new URLSearchParams({returnTo: '/settings'}).toString()

test('SettingsView shows the login and a sign-out-everywhere form that returns to settings', () => {
  render(<SettingsView session={SIGNED_IN} />)

  expect(screen.getByText('test-user')).toBeInTheDocument()
  const form = screen.getByRole('form', {name: 'Sign out everywhere'})
  expect(form).toHaveAttribute('method', 'post')
  expect(form).toHaveAttribute('action', `/api/auth/github/logout-everywhere?${RETURN_TO_SETTINGS}`)
  expect(screen.getByRole('button', {name: 'Sign out everywhere'})).toHaveAttribute(
    'type',
    'submit',
  )
})

test('SettingsView offers a sign-in that returns to settings when signed out', () => {
  render(<SettingsView session={SIGNED_OUT} />)

  expect(screen.getByRole('link', {name: 'Sign in with GitHub'})).toHaveAttribute(
    'href',
    `/api/auth/github/login?${RETURN_TO_SETTINGS}`,
  )
  expect(screen.queryByRole('button', {name: 'Sign out everywhere'})).not.toBeInTheDocument()
})

test('SettingsView shows no account controls while the session loads', () => {
  render(<SettingsView session={LOADING} />)

  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
})
