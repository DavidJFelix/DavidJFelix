import {type FlagEnvironment, saveFlagOverride} from '@davidjfelix/flags'
import {cookieOverrideStore} from '@davidjfelix/flags/cookie'
import {useCallback, useState} from 'react'

import {css} from 'styled-system/css'

import {SiteMark} from '@/components/site-mark'
import {Switch} from '@/diffs/components/ui/switch'
import {FLAG_NAMES, FLAGS, type FlagName} from './flags'
import {useIsFlagOn} from './flags-context'
import {readFlagEnvironment} from './resolve-flags'

const pageClass = css({display: 'flex', minH: 'svh', flexDirection: 'column', alignItems: 'center'})

const mainClass = css({w: '2xl', maxW: 'screen', px: '6', py: '8'})

const headingClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '1.5',
  mb: '2',
  fontSize: '2xl',
  lineHeight: '[2rem]',
  fontWeight: 'semibold',
  letterSpacing: 'tight',
})

const introClass = css({
  mb: '6',
  color: 'diffs.muted.foreground',
  fontSize: 'sm',
  lineHeight: '[1.25rem]',
  textWrap: '[pretty]',
})

const listClass = css({
  bg: 'diffs.background',
  rounded: 'diffs.lg',
  borderWidth: '1px',
  '& > li + li': {borderTopWidth: '1px', borderColor: 'diffs.border/70'},
})

const rowClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  px: '4',
  py: '3',
  fontSize: 'sm',
  lineHeight: '[1.25rem]',
})

const switchClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '4',
})

const saveErrorClass = css({
  mb: '4',
  color: 'diffs.destructive',
  fontSize: 'sm',
  lineHeight: '[1.25rem]',
  textWrap: '[pretty]',
})

const nameClass = css({fontFamily: 'diffs.mono', fontWeight: 'medium'})

const detailClass = css({color: 'diffs.muted.foreground', textWrap: '[pretty]'})

const ENVIRONMENT_PHRASES: Readonly<Record<FlagEnvironment, string>> = {
  local: 'locally',
  preview: 'in previews',
  production: 'in production',
}

const FLAG_OVERRIDE_STORE = cookieOverrideStore()

export interface FlagChange {
  name: FlagName
  isOn: boolean
}

export function FlagsPage() {
  const environment = readFlagEnvironment()
  const [hasSaveFailed, setHasSaveFailed] = useState(false)
  const changeFlag = useCallback(
    ({name, isOn}: FlagChange) => {
      const saveAndReload = async () => {
        try {
          await saveFlagOverride({
            definitions: FLAGS,
            environment,
            store: FLAG_OVERRIDE_STORE,
            name,
            isOn,
          })
        } catch {
          setHasSaveFailed(true)
          return
        }
        window.location.reload()
      }
      void saveAndReload()
    },
    [environment],
  )
  return (
    <FlagsView environment={environment} hasSaveFailed={hasSaveFailed} onFlagChange={changeFlag} />
  )
}

interface FlagsViewProps {
  environment: FlagEnvironment
  hasSaveFailed: boolean
  onFlagChange: (change: FlagChange) => void
}

export function FlagsView({environment, hasSaveFailed, onFlagChange}: FlagsViewProps) {
  return (
    <div className={pageClass}>
      <main className={mainClass}>
        <h1 className={headingClass}>
          <SiteMark />
          Flags
        </h1>
        <p className={introClass}>
          A flag turns an unfinished feature on or off. A change here is for this browser only, and
          the page reloads to apply it.
        </p>
        {hasSaveFailed && (
          <p role="alert" className={saveErrorClass}>
            Couldn’t save the flag in this browser. Allow cookies for this site, then try again.
          </p>
        )}
        <ul className={listClass}>
          {FLAG_NAMES.map((name) => (
            <FlagRow key={name} name={name} environment={environment} onFlagChange={onFlagChange} />
          ))}
        </ul>
      </main>
    </div>
  )
}

interface FlagRowProps {
  name: FlagName
  environment: FlagEnvironment
  onFlagChange: (change: FlagChange) => void
}

function FlagRow({name, environment, onFlagChange}: FlagRowProps) {
  const isOn = useIsFlagOn(name)
  const isOnByDefault = FLAGS[name].defaults[environment]
  const changeFlag = useCallback(
    (checked: boolean) => {
      onFlagChange({name, isOn: checked})
    },
    [name, onFlagChange],
  )
  return (
    <li className={rowClass}>
      <Switch checked={isOn} onCheckedChange={changeFlag} className={switchClass}>
        <code className={nameClass}>{name}</code>
      </Switch>
      <p className={detailClass}>{FLAGS[name].description}</p>
      <p className={detailClass}>{formatDefault({isOn, isOnByDefault, environment})}</p>
    </li>
  )
}

interface FormatDefaultParams {
  isOn: boolean
  isOnByDefault: boolean
  environment: FlagEnvironment
}

function formatDefault({isOn, isOnByDefault, environment}: FormatDefaultParams): string {
  const byDefault = `${isOnByDefault ? 'On' : 'Off'} by default ${ENVIRONMENT_PHRASES[environment]}.`
  if (isOn === isOnByDefault) {
    return byDefault
  }
  return `${byDefault} Turned ${isOn ? 'on' : 'off'} in this browser.`
}
