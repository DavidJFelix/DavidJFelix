import {getCollection} from 'astro:content'
import {createOgRenderer} from '@davidjfelix/og/image'
import {nodeRuntime} from '@davidjfelix/og/runtime/node'
import type {APIRoute, InferGetStaticPropsType} from 'astro'

export const getStaticPaths = async () => {
  const posts = await getCollection('blog')
  return [
    {
      params: {slug: 'default'},
      props: {
        title: 'David J Felix',
        description: 'Thoughts on software, running, and life',
        date: undefined as Date | undefined,
      },
    },
    ...posts.map((post) => ({
      params: {slug: `blog/${post.id}`},
      props: {
        title: post.data.title,
        description: post.data.description,
        date: post.data.date,
      },
    })),
  ]
}

type Props = InferGetStaticPropsType<typeof getStaticPaths>

// Astro prerenders these cards at build, in Node, so the route uses the Node
// runtime.
const render = createOgRenderer(await nodeRuntime())

export const renderCard = async (props: Props): Promise<Response> => {
  const png = await render({...props, siteName: 'djf.io', author: 'David J Felix'})
  return new Response(png, {
    headers: {'Content-Type': 'image/png'},
  })
}

export const GET: APIRoute<Props> = ({props}) => renderCard(props)
