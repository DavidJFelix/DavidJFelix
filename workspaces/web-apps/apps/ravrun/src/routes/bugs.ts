import {sentryRelayServer} from '@davidjfelix/observability-tanstack-start'
import {createFileRoute} from '@tanstack/react-router'

export const Route = createFileRoute('/bugs')({server: sentryRelayServer})
