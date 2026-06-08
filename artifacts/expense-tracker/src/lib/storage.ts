const STORAGE_PREFIX = `${import.meta.env.BASE_URL}api/storage`.replace(/\/{2,}/g, "/");
export function storageUrl(fileUrl: string) { return `${STORAGE_PREFIX}${fileUrl}`; }
