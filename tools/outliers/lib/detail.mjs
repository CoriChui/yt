// What we keep from one video's yt-dlp record: the upload date, likes, comments and the start of the
// description. The idea score reads likes and comments per 1,000 views. Chapters are not kept: nothing
// reads them, and the YouTube API has no field for them, so both data paths give the same shape.
export function videoDetail(v) {
  if (!v) return null
  return {
    upload_date: v.upload_date,
    like_count: v.like_count,
    comment_count: v.comment_count,
    description: (v.description ?? '').slice(0, 300),
  }
}
