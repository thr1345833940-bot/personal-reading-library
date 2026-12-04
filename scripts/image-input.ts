import sharp from 'sharp'

export const libraryImagePixels = 36_000_000
export const imageInput = (source: string | Buffer) => sharp(source, { limitInputPixels: libraryImagePixels }).autoOrient()
