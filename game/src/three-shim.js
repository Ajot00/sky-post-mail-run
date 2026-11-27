// The vendored three.js r160 UMD build sets window.THREE from a classic <script> tag.
// This tiny shim re-exports that global so the ES modules can `import THREE from ...`
// without an import map, a bundler, or any network request.
const THREE = window.THREE;
export default THREE;
