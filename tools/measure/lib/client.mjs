// The Data API client for a channel's measure run. It passes the channel's own Keychain items (itemsFor), the same way
// tools/youtube does, so a channel that names its own OAuth client or token item works here too. extra: test fakes.
import { accountFor, itemsFor, youtubeClient } from '../../youtube/lib/client.mjs'

export function measureClient(config, extra = {}) {
  return youtubeClient({ account: accountFor(config), items: itemsFor(config), ...extra })
}
