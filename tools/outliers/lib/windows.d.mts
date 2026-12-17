export interface Window {
  readonly days: number
  readonly sp: string
}
export const WINDOWS: {
  readonly today: { readonly days: 1; readonly sp: 'CAMSBAgCEAE%3D' }
  readonly week: { readonly days: 7; readonly sp: 'CAMSBAgDEAE%3D' }
  readonly month: { readonly days: 30; readonly sp: 'CAMSBAgEEAE%3D' }
}
