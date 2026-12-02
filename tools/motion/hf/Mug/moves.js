// The Mug's moves. Each: { seconds(a), parts, problems?(a), apply(pose, u, a, t) } with u from 0 to 1 over the move
// and t the seconds since it started. poseAt applies them in start order; a finished move leaves its last pose.
// Plain ES module, bundled into the page.
export const MOVES = {}
