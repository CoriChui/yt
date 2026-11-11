// What we keep from one video's yt-dlp record: the upload date, likes, comments, chapter count and the start
// of the description. The idea score reads likes and comments per 1,000 views.
export function videoDetail(v) {
  if (!v) return null
  return {
    upload_date: v.upload_date,
    like_count: v.like_count,
    comment_count: v.comment_count,
    chapters: (v.chapters ?? []).length,
    description: (v.description ?? '').slice(0, 300),
  }
}
