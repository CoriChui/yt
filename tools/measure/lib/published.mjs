// When a video really went public: YouTube Data API videos.list snippet.publishedAt, read with the channel's own
// login (the same client yt youtube uses; keys come from the Keychain and are never printed). The readings count from
// this time, never from the time the video was linked to the folder. Nothing here guesses: no time, no answer.
import { getVideo } from '../../youtube/lib/reads.mjs';

/** The video's publishedAt as an ISO string, or throws saying why not. client: a youtubeClient. */
export async function publishedAtFromApi(client, id) {
  const v = await getVideo(client, id, 'snippet');
  const at = v.snippet?.publishedAt;
  if (!Number.isFinite(Date.parse(at ?? ''))) throw new Error(`YouTube gave no publish time for ${id}`);
  return new Date(at).toISOString();
}
