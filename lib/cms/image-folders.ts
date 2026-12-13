/** Cloudinary sub-folders written by the CMS and case-study upload routes (see app/api/dashboard/{settings,case-studies}/upload-image). Only these are ever purged. */
export const PURGEABLE_FOLDERS: ReadonlySet<string> = new Set(["cms", "case-studies"]);
