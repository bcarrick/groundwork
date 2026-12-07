// What Groundwork Native (Mac) runs of this app's code, through JavaScriptCore: converting projects between the
// app's own shape (as stored in the cloud) and the shared .gwnative file shape, and summarizing a project for its
// cloud record. Bundled by scripts/export-native-interop.mjs.
export { toSharedFile, fromSharedFile } from '../src/app/interop';
export { metaFromProject } from '../src/app/projectMeta';
