/** Every string inside a value (a text, a list, an object), flattened. */
export const strings = v => (v == null ? [] : Array.isArray(v) ? v.flatMap(strings) : typeof v === 'object' ? Object.values(v).flatMap(strings) : [String(v)])
