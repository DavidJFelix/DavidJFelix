import {postHogRelayServer} from '@davidjfelix/observability-tanstack-start'
import {createFileRoute} from '@tanstack/react-router'

export const Route = createFileRoute('/diag/$')({server: postHogRelayServer})
