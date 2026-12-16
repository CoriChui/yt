// YouTube's own "sort by view count, type video" search filters for an upload-date window (the sp value is the
// base64 of the filter message). The finder's window searches and the scout's searches both use these.
export const WINDOWS = Object.freeze({
  today: Object.freeze({ days: 1, sp: 'CAMSBAgCEAE%3D' }),
  week: Object.freeze({ days: 7, sp: 'CAMSBAgDEAE%3D' }),
  month: Object.freeze({ days: 30, sp: 'CAMSBAgEEAE%3D' }),
})
