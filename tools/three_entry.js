// The parts of three.js the Museum (docs/js/museum-scene.js) uses. Add a name here when it needs another, then rebuild the bundle
// in an empty folder outside the repo:
//   npm install three@0.188.0 esbuild
//   npx esbuild <repo>/tools/three_entry.js --bundle --minify --format=esm --legal-comments=inline \
//     --alias:three=./node_modules/three --outfile=<repo>/docs/vendor/three.js
export {
  ACESFilmicToneMapping, AdditiveBlending, AmbientLight, BackSide, BoxGeometry, BufferAttribute, BufferGeometry,
  CanvasTexture, Color, CylinderGeometry, DoubleSide, ExtrudeGeometry, Fog, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, PMREMGenerator, PointLight, Points, Raycaster, RepeatWrapping,
  Scene, ShaderMaterial, Shape, SRGBColorSpace, Texture, Vector2, Vector3, VideoTexture, WebGLRenderer,
} from "three";
