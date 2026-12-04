declare const __APP_VERSION__: string

/** Versión de la PC (de package.json; se sube en cada PR). Ej.: «v1.1.0». */
export const APP_VERSION = `v${typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'}`
