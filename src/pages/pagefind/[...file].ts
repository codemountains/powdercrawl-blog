import type { APIRoute } from 'astro';
import * as pagefind from 'pagefind';
import { searchRecord } from '../../lib/article';
import { getPosts, postPath } from '../../lib/posts';

// Use the same article snapshot and Pagefind bundle in astro dev and astro build.
export async function getStaticPaths() {
  const posts = await getPosts();
  if (!posts.length) return [];

  const { index, errors } = await pagefind.createIndex();
  if (!index) throw new Error(errors.join('\n'));

  try {
    for (const post of posts) {
      const record = await index.addCustomRecord(searchRecord(post, postPath(post)));
      if (record.errors.length) throw new Error(record.errors.join('\n'));
    }

    const bundle = await index.getFiles();
    if (bundle.errors.length) throw new Error(bundle.errors.join('\n'));
    return bundle.files.map(({ path, content }) => ({
      params: { file: path },
      props: { content },
    }));
  } finally {
    await index.deleteIndex();
  }
}

export const GET: APIRoute = ({ params, props }) => {
  const path = params.file!;
  const type = path.endsWith('.js') ? 'text/javascript'
    : path.endsWith('.json') ? 'application/json'
    : path.endsWith('.css') ? 'text/css'
    : 'application/octet-stream';
  return new Response(props.content, { headers: { 'Content-Type': type } });
};
