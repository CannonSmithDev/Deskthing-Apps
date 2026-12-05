
export const getEncodedImage = async (url: string): Promise<string | undefined> => {
    if (process.env.DESKTHING_ENV == 'development') {
        return url
    } else {
        // const encodedUrl = await DeskThing.saveImageReferenceFromURL(url)
        // return encodedUrl || undefined

        // v0.11.0 patch 9 means we can avoid any encoding of images
        return url
    }
}

type SizedImage = { url: string; width?: number | null; height?: number | null };

/**
 * Pick the smallest image that is still at least `target` px wide, falling back
 * to the largest available. Spotify returns 640/300/64 px variants; the Car
 * Thing screen never shows art bigger than ~300 px, so loading (and blurring)
 * the 640 px version just costs decode time on its slow CPU.
 * Images without size info (e.g. playlist mosaics) are kept as a last resort.
 */
export const pickImage = (images: SizedImage[] | null | undefined, target = 300): string | undefined => {
    if (!Array.isArray(images) || images.length === 0) return undefined;
    const sized = images.filter((i) => i?.url && typeof i.width === 'number' && i.width > 0) as (SizedImage & { width: number })[];
    if (sized.length === 0) return images.find((i) => i?.url)?.url;
    const bigEnough = sized.filter((i) => i.width >= target).sort((a, b) => a.width - b.width);
    if (bigEnough.length) return bigEnough[0].url;
    return sized.sort((a, b) => b.width - a.width)[0].url;
}
