/** Public files sit under the Pages base path in production. */
export function publicAsset(path: string): string {
  const prefix = process.env.NODE_ENV === 'production' ? '/HotHandAnalytics.io' : ''
  return `${prefix}${path.startsWith('/') ? path : `/${path}`}`
}

export const HOT_HAND_INSIGNIA_PATH = '/hot-hand-insignia.png'
