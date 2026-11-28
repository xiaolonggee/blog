import type { PublishedImage } from '@hyoban/data-spec'
import assetConfig from './data/asset-config.json' with { type: 'json' }

/**
 * `1` when the image origin resizes with `/cdn-cgi/image` and `/cdn-cgi/media`.
 * `0` when a build probed the origin and it does not. Unset keeps the resized URLs,
 * which is what the unit tests and a zone with Images transformations expect.
 */
export const IMAGE_TRANSFORMS_VARIABLE = 'HYOBAN_IMAGE_TRANSFORMS'

export function imageTransformsEnabled() {
  return process.env[IMAGE_TRANSFORMS_VARIABLE] !== '0'
}

/**
 * Whether `origin` runs Cloudflare image resizing. A resizer answers a missing object
 * with `cf-resized` or a redirect (`onerror=redirect`); a zone without the product
 * returns an ordinary 404 page. A failed request is treated as off so the build can
 * still use the objects that are there.
 */
export async function probeImageTransforms(origin = assetConfig.origin) {
  const url = `${origin}/cdn-cgi/image/width=1,format=auto,onerror=redirect/__hyoban_transform_probe__`
  let response: Response | undefined

  try {
    response = await fetch(url, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    response = undefined
  }

  const enabled = Boolean(
    response &&
    (response.headers.has('cf-resized') || (response.status >= 300 && response.status < 400)),
  )
  process.env[IMAGE_TRANSFORMS_VARIABLE] = enabled ? '1' : '0'
  return enabled
}

export function getAssetUrl(key: string) {
  const encodedKey = key
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')

  return `${assetConfig.origin}/${encodedKey}`
}

/** The widths a kept original is resized to: what the pipeline gives its variants and still. */
const RESIZED_WIDTHS = [480, 960, 1920]

/**
 * An original the API kept as uploaded, resized by Cloudflare Images to each width up to
 * its own, in the best format the browser takes. Past the free plan's monthly limit a new
 * size falls back to the original instead of failing.
 */
export function getResizedSources(image: PublishedImage) {
  return getTransformedSources(
    image.key,
    image.width,
    (width) => `image/width=${width},format=auto,onerror=redirect`,
  )
}

/**
 * The first frame of a video the API kept as uploaded, as a JPEG from Cloudflare's Media
 * Transformations at each width up to the video's own: its poster.
 */
export function getFrameSources(key: string, width: number) {
  return getTransformedSources(
    key,
    width,
    (frameWidth) => `media/mode=frame,time=0s,width=${frameWidth},format=jpg`,
    true,
  )
}

/**
 * A small copy of an image the site serves, `width` wide, for a tile too small for its
 * smallest variant: resized by Cloudflare Images, or by Media Transformations for a frame.
 */
export function getThumbnailUrl(src: string, width: number) {
  if (!imageTransformsEnabled()) return src
  if (src.includes('/cdn-cgi/')) {
    return src.replace(/width=\d+/, `width=${width}`)
  }
  const { origin, pathname } = new URL(src)
  return `${origin}/cdn-cgi/image/width=${width},format=auto,onerror=redirect${pathname}`
}

/**
 * A thumbnail `width` wide for a tile that covers a box `aspect` times as tall as it is
 * wide: an image taller than the box comes cropped to it around its middle, as the tile
 * would cut it, so none of what's cut off is fetched; a wider one is as getThumbnailUrl
 * gives it.
 */
export function getCoverThumbnailUrl(
  image: { src: string; width: number; height: number; sources?: { src: string }[] },
  width: number,
  aspect: number,
) {
  const src = image.sources?.[0]?.src ?? image.src
  if (image.height / image.width <= aspect || src.includes('/cdn-cgi/media/')) {
    return getThumbnailUrl(src, width)
  }
  return getThumbnailUrl(src, width).replace(
    `width=${width},`,
    `width=${width},height=${Math.round(width * aspect)},fit=cover,`,
  )
}

function getTransformedSources(
  key: string,
  ownWidth: number,
  options: (width: number) => string,
  frame = false,
) {
  // No resizer: a kept original is the file itself. A video frame has no still to point at.
  if (!imageTransformsEnabled()) {
    return frame ? [] : [{ src: getAssetUrl(key), width: ownWidth }]
  }

  const { origin, pathname } = new URL(getAssetUrl(key))
  const widths = new Set([
    ...RESIZED_WIDTHS.filter((width) => width < ownWidth),
    Math.min(ownWidth, 1920),
  ])

  return [...widths].map((width) => ({
    src: `${origin}/cdn-cgi/${options(width)}${pathname}`,
    width,
  }))
}
