import { cms } from './cms.ts';

/** Products' own titles from their Product stories, by product uid (only those that set one). */
export async function storyTitles(): Promise<Map<string, string>> {
  return new Map([...(await cms.productStories()).values()].flatMap((s) => (s.title?.trim() ? [[s.storefrontUid, s.title.trim()] as [string, string]] : [])));
}
