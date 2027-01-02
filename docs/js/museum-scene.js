// The Museum: a stone corridor hung with works, walked by scrolling. museum.js loads this file when the page first opens.
// The section is as tall as the walk is long and its canvas stays in view; how far it is scrolled sets the visitor's place.
import {
  ACESFilmicToneMapping, AdditiveBlending, AmbientLight, BackSide, BoxGeometry, BufferAttribute, BufferGeometry,
  CanvasTexture, Color, CylinderGeometry, DoubleSide, ExtrudeGeometry, Fog, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, PMREMGenerator, PointLight, Points, Raycaster, RepeatWrapping,
  Scene, ShaderMaterial, Shape, SRGBColorSpace, Texture, Vector2, Vector3, VideoTexture, WebGLRenderer,
} from "../vendor/three.js?v=20261226-02";

const START = 5; // where the walk begins; it goes towards negative z
const HALF = 3, SPRING = 3.5, GAP = 4.5, EYE = 2.05; // half width, wall height, spacing between works, eye height
const VIEW_FROM = 4.2; // how far before a side work the visitor stands to see it, so that hardly a turn of the gaze takes it in
const LOOK = {
  dark: { fog: "#0c0a07", rug: "#23805f", ambient: "#d8bda4", stone: "#f3e2cd" },
  light: { fog: "#120a07", rug: "#c42a30", ambient: "#d8bda4", stone: "#f3e2cd" },
};
const SIGHT = 42; // works further than this are lost in the fog, so they aren't drawn
const KEEP = 70; // pictures further than this are let go, and load again on the way back
const CANDLE_ROOM = 44; // the candles fill this length of corridor and move along with the visitor
const LINGER = 0.1; // the share of a work's scroll spent in front of it, on arriving and again before leaving
const CHASE = 11.4; // how fast the walk follows the scroll, per second; less than half that when it is a work or more behind
const FINALE_FROM = 5.1; // and where the walk ends, before the last work
const GLANCE = 0.12; // how far the gaze turns to a work by itself, in radians
const AROUND = 0.375, AROUND_PACE = 1.6; // how far the mouse turns the gaze, in radians, and how fast it follows, per second
const DRAG = 0.5, DRAG_PACE = 14; // and the same for a finger
const TURN = 0.45; // seconds to turn a held work to another page
const REACH = 2, LIFT = 0.65; // a work in the hand is at most this far from the eye, in metres, and takes this long to get there, in seconds

function paint(w, h, draw, repeat) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}
// A shadow that fades out from one edge, and one that fades out all round.
const edgeShade = () => paint(4, 128, (g) => {
  const l = g.createLinearGradient(0, 0, 0, 128);
  l.addColorStop(0, "rgb(0 0 0 / 0%)");
  l.addColorStop(0.6, "rgb(0 0 0 / 22%)");
  l.addColorStop(1, "rgb(0 0 0 / 78%)");
  g.fillStyle = l;
  g.fillRect(0, 0, 4, 128);
});
const softShade = () => paint(256, 256, (g) => {
  g.filter = "blur(18px)";
  g.fillStyle = "rgb(0 0 0 / 85%)";
  g.fillRect(44, 44, 168, 168);
});

// A scanned material of museum-room/ (see its README): color, relief, and shading, roughness and metal in one picture.
async function scan(name, maxSize, onLoad) {
  const [map, normalMap, arm] = await Promise.all(["color", "normal", "arm"].map(async (part) => {
    const img = new Image();
    img.src = `museum-room/${name}-${part}.webp`;
    await img.decode();
    onLoad();
    let source = img;
    if (img.naturalWidth > maxSize) {
      source = document.createElement("canvas");
      source.width = source.height = maxSize;
      source.getContext("2d").drawImage(img, 0, 0, maxSize, maxSize);
    }
    const t = new Texture(source);
    t.wrapS = t.wrapT = RepeatWrapping;
    if (part === "color") t.colorSpace = SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  }));
  return { map, normalMap, aoMap: arm, roughnessMap: arm };
}

// A picture frame: a moulding's profile (distance out from the picture, height off the wall) run round it with mitred corners.
const PROFILE = [[-0.004, 0.02], [0, 0.056], [0.012, 0.06], [0.022, 0.048], [0.036, 0.05], [0.058, 0.08], [0.08, 0.102], [0.1, 0.098],
  [0.115, 0.078], [0.13, 0.08], [0.145, 0.066], [0.15, 0]];
function frameGeometry(w, h, scale) {
  const pos = [], normal = [], uv = [], index = [];
  const slopes = PROFILE.map((_, i) => {
    const [a, b] = [PROFILE[Math.max(0, i - 1)], PROFILE[Math.min(PROFILE.length - 1, i + 1)]];
    const out = a[1] - b[1], up = b[0] - a[0], len = Math.hypot(out, up);
    return [out / len, up / len];
  });
  for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    const from = pos.length / 3;
    PROFILE.forEach(([o, z], i) => {
      const x = w / 2 + o * scale, y = h / 2 + o * scale;
      for (const end of [-1, 1]) {
        const px = dx ? dx * x : -dy * end * x, py = dy ? dy * y : dx * end * y;
        pos.push(px, py, z * scale);
        normal.push(dx * slopes[i][0], dy * slopes[i][0], slopes[i][1]);
        uv.push(dx ? py : px, o * scale);
      }
      if (i) {
        const k = from + i * 2;
        index.push(k - 2, k, k - 1, k - 1, k, k + 1);
      }
    });
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  return g;
}

// The size a picture hangs at, and the width of its frame; the last work is the largest.
function fit({ w, h }, last) {
  const k = Math.min((last ? 2.7 : 1.55) / h, (last ? 3 : 2.5) / w), grow = last ? 1.5 : 1;
  return { w: w * k, h: h * k, grow, b: 0.15 * grow };
}

// A shape run along z, its texture measured in metres.
const run = (points, depth, bevel = 0) => {
  const s = new Shape(points.map(([x, y]) => new Vector2(x, y)));
  return new ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 2 });
};

// Decoded off the main thread: an <img> would be decoded again as it goes to the graphics card, which holds up the walk.
async function picture(urls) {
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const bitmap = await createImageBitmap(await res.blob(), { imageOrientation: "flipY" }); // WebGL can't flip a bitmap itself
      const t = new Texture(bitmap);
      t.flipY = false;
      t.userData.url = url;
      t.addEventListener("dispose", () => bitmap.close());
      t.colorSpace = SRGBColorSpace;
      t.anisotropy = 8;
      t.needsUpdate = true;
      return t;
    } catch {
      // Missing: try the next one.
    }
  }
  return null;
}

// What draws the hall: "processor" without a graphics card, which then works out every pixel, "modest" for the graphics
// built into Intel's processors, else "card". Browsers don't always admit to the first when asked, but then the renderer's
// name tells.
function drawnBy() {
  const gl = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
  if (!gl) return "processor";
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  if (/swiftshader|llvmpipe|basic render/i.test(name)) return "processor";
  return /intel/i.test(name) && !/\barc\b/i.test(name) ? "modest" : "card";
}

// inSight: an element over the part of the canvas that a phone's address bar leaves in sight.
// works: [{ w, h, label, urls, loop, wallLoop, inHand, spoiler, pages }] in walking order, the last one closing the corridor; urls are tried in order,
// and loop is a clip that plays over and over in place of the picture, if any; wallLoop takes its turn while the work hangs.
// onProgress(share) follows the loading of the room and the pictures in sight, 0 to 1; all are in place on return.
// calm: the reduced-motion media query. isPaused: whether something covers the page. onHold(held) tells
// when a work is taken off the wall and put back; the page must not scroll in between. onNumber(number) tells which work the visitor is at, counting down to 1 for the last. onEnd(ended) tells when the visitor
// reaches the last work and leaves it. pages are the other pictures of the same post, [{ w, h, urls, loop }], which a visitor
// holding the work turns to; onPage(page, count) tells which one shows, from 1.
export async function startMuseum({ canvas, inSight, section, works, calm, dark, isPaused, onHold, onPage, onNumber, onEnd, onProgress }) {
  // The processor draws the hall small and plain, and only when something changes: no candle flicker, sway or clips.
  const power = drawnBy(), frugal = power === "processor", modest = power === "modest";
  if (frugal) calm = { matches: true };
  const renderer = new WebGLRenderer({ canvas, antialias: !frugal, powerPreference: "high-performance" });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const scene = new Scene();
  scene.fog = new Fog("#000", 7, 34);
  scene.background = new Color();
  // The end wall stands where the walk to the last work is as long as between any two, so it keeps the same pace.
  const END = -((works.length - 0.5) * GAP - VIEW_FROM + FINALE_FROM), LEN = START + 6 - END, MID = (START + 6 + END) / 2;
  const camera = new PerspectiveCamera(58, 1, 0.1, SIGHT);

  // ---- Light over the pictures: every work has a lamp, but a point on the walls is lit by the nearest one on either
  // side and by the last work's, so the shader works out just those and any number of lamps costs the same as three.
  const lastSide = works.length - 2; // the last side work's index
  const pictureLight = (material) => {
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vRoom;")
        .replace("#include <project_vertex>", `#include <project_vertex>
          vec4 room = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            room = instanceMatrix * room;
          #endif
          vRoom = (modelMatrix * room).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <lights_physical_pars_fragment>", `#include <lights_physical_pars_fragment>
          varying vec3 vRoom;
          void pictureLamp(vec3 lamp, vec3 aim, float power, vec3 at, vec3 n, vec3 v, vec3 cn, PhysicalMaterial m, inout ReflectedLight lit) {
            vec3 to = lamp - vRoom;
            float d2 = dot(to, to);
            float cone = smoothstep(0.42, 0.86, dot(normalize(aim - lamp), -to / sqrt(d2)));
            if (cone <= 0.0) return;
            IncidentLight ray;
            ray.direction = normalize((viewMatrix * vec4(to, 0.0)).xyz);
            ray.color = vec3(1.0, 0.86, 0.68) * power * cone / (d2 + 0.25);
            ray.visible = true;
            RE_Direct(ray, at, n, v, cn, m, lit);
          }`)
        .replace("#include <lights_fragment_begin>", `#include <lights_fragment_begin>
          for (int k = 0; k < 2; k++) {
            float first = float(k); // even works hang on the left, odd ones on the right
            float i = first + 2.0 * floor((-vRoom.z / ${GAP.toFixed(2)} - 0.5 - first) / 2.0 + 0.5);
            if (i < 0.0 || i > ${lastSide.toFixed(1)}) continue;
            float side = first * 2.0 - 1.0, z = -(i + 0.5) * ${GAP.toFixed(2)};
            pictureLamp(vec3(side * ${(HALF - 0.85).toFixed(2)}, 3.75, z), vec3(side * ${HALF.toFixed(2)}, 2.1, z), 21.0,
              geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
          }
          pictureLamp(vec3(0.0, 5.3, ${(END + 1.5).toFixed(2)}), vec3(0.0, 2.95, ${END.toFixed(2)}), 30.0,
            geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);`);
    };
    return material;
  };

  // ---- Architecture
  const ROOM = 0.7; // the materials' share of the loading
  let scans = 0;
  const scanned = () => onProgress((++scans / 12) * ROOM);
  const detail = frugal || modest || Math.min(screen.width, screen.height) < 600 ? 1024 : 2048;
  const [stone, floor, wood, rug] = await Promise.all(["stone", "floor", "wood", "rug"].map((n) => scan(n, detail, scanned)));
  const anisotropy = frugal ? 1 : modest ? 4 : renderer.capabilities.getMaxAnisotropy();
  // A material laid out with its own repeats; the pictures behind it are shared.
  const lay = (maps, x, y, more = {}, turned = false) => {
    const own = {};
    for (const [slot, t] of Object.entries(maps)) {
      own[slot] = t.clone();
      own[slot].repeat.set(x, y);
      own[slot].anisotropy = anisotropy;
      if (turned) own[slot].rotation = Math.PI / 2;
    }
    return pictureLight(new MeshStandardMaterial({ ...own, ...more }));
  };
  const STONE = 1 / 2.4; // one stretch of the scan covers 2.4 m
  const relief = new Vector2(1.1, 1.1);
  const wallMat = lay(stone, LEN * STONE, SPRING * STONE, { normalScale: relief });
  const vaultMat = lay(stone, LEN * STONE, Math.PI * HALF * STONE, { normalScale: relief, side: BackSide }, true);
  const endMat = lay(stone, HALF * 2 * STONE, (SPRING + HALF) * STONE, { normalScale: relief });
  const trimMat = lay(stone, STONE, STONE, { normalScale: new Vector2(0.8, 0.8) });
  const woodMat = lay(wood, LEN / 2.9, 2 / 6, { color: "#ffd9b8", roughness: 0.75 });
  const floorMat = lay(floor, (HALF * 2) / 5, LEN / 5, { normalScale: relief });
  const rugMat = lay(rug, 2.1 / 1.1, LEN / 1.1, { normalScale: new Vector2(1.6, 1.6) });
  const goldMat = pictureLight(new MeshStandardMaterial({ color: "#d8a441", metalness: 1, roughness: 0.34 }));
  const braidMat = lay(rug, 0.12, LEN / 0.7, { color: "#e0b04c", normalScale: relief });
  const add = (geo, mat, x, y, z, rx = 0, ry = 0) => {
    const m = new Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0);
    scene.add(m);
    return m;
  };
  add(new PlaneGeometry(HALF * 2, LEN), floorMat, 0, 0, MID, -Math.PI / 2);
  add(new BoxGeometry(2.1, LEN, 0.024), rugMat, 0, 0.012, MID, -Math.PI / 2);
  const shade = new MeshBasicMaterial({ map: edgeShade(), transparent: true, depthWrite: false, side: DoubleSide });
  // Mouldings along the walls, drawn as seen on the left one: a skirting, a rail over the panels, and a cornice.
  const MOULDINGS = [
    [[0, 0], [0.13, 0], [0.13, 0.1], [0.1, 0.13], [0, 0.13]],
    [[0, 0.93], [0.09, 0.93], [0.1, 0.96], [0.15, 0.98], [0.16, 1.01], [0.14, 1.04], [0, 1.06]],
    [[0, SPRING - 0.16], [0.06, SPRING - 0.15], [0.09, SPRING - 0.09], [0.17, SPRING - 0.05], [0.2, SPRING], [0.19, SPRING + 0.05], [0, SPRING + 0.06]],
  ];
  const mouldings = MOULDINGS.map((points) => run(points, LEN));
  for (const s of [-1, 1]) {
    const turn = -s * Math.PI / 2;
    add(new PlaneGeometry(0.085, LEN), braidMat, s * 0.93, 0.027, MID, -Math.PI / 2);
    add(new PlaneGeometry(LEN, SPRING), wallMat, s * HALF, SPRING / 2, MID, 0, turn);
    add(new PlaneGeometry(LEN, 0.82), woodMat, s * (HALF - 0.05), 0.53, MID, 0, turn);
    for (const g of mouldings) add(g, trimMat, s * HALF, 0, s < 0 ? END : START + 6, 0, s < 0 ? 0 : Math.PI);
    // Corners gather shadow: the floor by the wall, and the wall under the cornice and over the rail.
    const floorShade = add(new PlaneGeometry(LEN, 0.9), shade, s * (HALF - 0.45), 0.006, MID);
    floorShade.rotation.set(-Math.PI / 2, 0, s * Math.PI / 2);
    const under = add(new PlaneGeometry(LEN, 0.7), shade, s * (HALF - 0.012), SPRING - 0.48, MID, 0, turn);
    under.scale.y = -1;
    add(new PlaneGeometry(LEN, 0.4), shade, s * (HALF - 0.012), 1.24, MID, 0, turn);
  }
  const vault = add(new CylinderGeometry(HALF, HALF, LEN, 64, 1, true, -Math.PI / 2, Math.PI), vaultMat, 0, SPRING, MID);
  vault.rotation.set(-Math.PI / 2, 0, 0);
  add(new PlaneGeometry(HALF * 2, SPRING + HALF), endMat, 0, (SPRING + HALF) / 2, END);
  // The end wall is dressed like the sides, but for the cornice: the tall picture hangs across its place.
  const WIDE = HALF * 2;
  add(new PlaneGeometry(WIDE, 0.82), lay(wood, WIDE / 2.9, 2 / 6, { color: "#ffd9b8", roughness: 0.75 }), 0, 0.53, END + 0.05);
  for (const points of MOULDINGS.slice(0, 2)) add(run(points, WIDE), trimMat, HALF, 0, END, 0, -Math.PI / 2);
  add(new PlaneGeometry(WIDE, 0.9), shade, 0, 0.006, END + 0.45).rotation.set(-Math.PI / 2, 0, Math.PI);
  add(new PlaneGeometry(WIDE, 0.4), shade, 0, 1.24, END + 0.012);
  // Every span stands on a pair of pillars that carry an arch of the same section.
  const spans = Math.ceil(-END / GAP), at = new Matrix4();
  const IN = 0.27, DEEP = 0.44;
  const arc = (r, from, to) => Array.from({ length: 49 }, (_, i) => {
    const a = from + ((to - from) * i) / 48;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
  const ribs = new InstancedMesh(run([...arc(HALF + 0.05, 0, Math.PI), ...arc(HALF - IN, Math.PI, 0)], DEEP - 0.06, 0.03), trimMat, spans);
  // A narrower rib stands out along the underside of each arch, from one pillar's head to the other's.
  const RAISED = 0.08, NARROW = 0.18;
  const raised = new InstancedMesh(run([...arc(HALF - IN + 0.04, 0, Math.PI), ...arc(HALF - IN - RAISED, Math.PI, 0)], NARROW - 0.06, 0.03), trimMat, spans);
  const pillars = new InstancedMesh(run([[0, 0], [IN, 0], [IN, SPRING], [0, SPRING]], DEEP - 0.06, 0.03), trimMat, spans * 2);
  const feet = new InstancedMesh(run([[0, 0], [IN + 0.07, 0], [IN + 0.07, 0.22], [IN + 0.03, 0.27], [0, 0.27]], DEEP + 0.08, 0.015), trimMat, spans * 2);
  const heads = new InstancedMesh(run([[0, -0.2], [IN, -0.2], [IN + 0.03, -0.14], [IN + 0.09, -0.06], [IN + 0.09, 0.05], [0, 0.05]], DEEP + 0.08, 0.015), trimMat, spans * 2);
  const half = new Matrix4().makeRotationY(Math.PI);
  for (let i = 0; i < spans; i++) {
    ribs.setMatrixAt(i, at.makeTranslation(0, SPRING, -i * GAP - DEEP / 2 + 0.03));
    raised.setMatrixAt(i, at.makeTranslation(0, SPRING, -i * GAP - NARROW / 2 + 0.03));
    [-1, 1].forEach((s, k) => {
      const stand = (mesh, y, depth) => {
        at.makeTranslation(s * HALF, y, -i * GAP + s * depth / 2);
        if (s > 0) at.multiply(half);
        mesh.setMatrixAt(i * 2 + k, at);
      };
      stand(pillars, 0, DEEP - 0.06);
      stand(feet, 0, DEEP + 0.08);
      stand(heads, SPRING, DEEP + 0.08);
    });
  }
  for (const m of [ribs, raised, pillars, feet, heads]) {
    m.frustumCulled = false;
    scene.add(m);
  }

  // What the gold and the worn floor reflect: a dark hall with candle light above.
  const around = new Scene();
  around.background = new Color("#0d0a07");
  const panel = (color, power, w, h, x, y, z) => {
    const m = new Mesh(new BoxGeometry(w, h, 0.1), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    around.add(m);
  };
  for (let i = 0; i < 7; i++) panel("#ffc890", 14, 0.5, 0.9, Math.sin(i * 2.4) * 3, 3 + (i % 3) * 0.7, Math.cos(i * 2.4) * 5);
  panel("#6b4a2c", 1, 9, 2.5, 0, -3, 0);
  for (const s of [-1, 1]) panel("#5a4632", 1.2, 12, 5, s * 6, 1, 0);
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(around, 0.03).texture;
  scene.environmentIntensity = 0.4;
  pmrem.dispose();

  // ---- Works
  const BARE = "#1a1712", LIT = "#e6ddd0"; // a frame before its picture loads, and after
  const cast = new MeshBasicMaterial({ map: softShade(), transparent: true, depthWrite: false });
  const lampShade = new CylinderGeometry(0.034, 0.034, 0.62, 16).rotateZ(Math.PI / 2);
  const lampArm = new CylinderGeometry(0.009, 0.009, 0.2, 8).rotateX(Math.PI / 2 - 0.5);
  // The last work, seen from straight ahead all the way, comes out of the fog blurred and sharpens as the visitor nears it.
  const blurFar = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", `#ifdef USE_MAP
      diffuseColor *= texture2D(map, vMapUv, 5.0 * smoothstep(9.0, 24.0, vFogDepth));
    #endif`);
  };
  // A spoiler hangs blurred: soft enough to guess at, and clear once in the hand. haze: 1 blurred, 0 clear.
  const veil = (material, haze) => {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.haze = haze;
      shader.fragmentShader = "uniform float haze;\n" + shader.fragmentShader.replace("#include <map_fragment>", `#ifdef USE_MAP
        vec4 seen = texture2D(map, vMapUv);
        if (haze > 0.001) {
          vec2 size = vec2(textureSize(map, 0));
          float apart = 0.014 * haze; // between two samples, as a share of the picture's width
          float lod = max(0.0, log2(size.x * apart));
          vec4 sum = vec4(0.0);
          float all = 0.0;
          for (int x = -3; x <= 3; x++) for (int y = -3; y <= 3; y++) {
            float part = exp(-float(x * x + y * y) / 4.5);
            sum += part * textureLod(map, vMapUv + vec2(x, y) * apart * vec2(1.0, size.x / size.y), lod);
            all += part;
          }
          seen = sum / all;
        }
        diffuseColor *= seen;
      #endif`);
    };
  };
  const hung = works.map((it, i) => {
    const last = i === works.length - 1, side = i % 2 ? 1 : -1;
    // The post's pictures, each with a frame of its own shape; the first one hangs.
    const sheets = [it, ...it.pages].map((p) => {
      const { w, h, grow, b } = fit(p, last);
      return { w, h, urls: p.urls, loop: p.loop, map: null, film: null, art: new PlaneGeometry(w, h), frame: frameGeometry(w, h, grow), wide: w + b * 2, high: h + b * 2 };
    });
    const { w, h, b } = fit(it, last);
    const g = new Group();
    const art = new Mesh(sheets[0].art, new MeshBasicMaterial({ color: BARE, toneMapped: false }));
    const haze = it.spoiler ? { value: 1 } : null;
    if (haze) veil(art.material, haze);
    else if (last) art.material.onBeforeCompile = blurFar;
    art.position.z = 0.03;
    const frame = new Mesh(sheets[0].frame, goldMat.clone());
    frame.material.onBeforeCompile = goldMat.onBeforeCompile;
    const shadow = new Mesh(new PlaneGeometry((w + b * 2) * 1.52, (h + b * 2) * 1.52), cast.clone());
    shadow.position.set(0, -0.09, 0.012);
    const piece = new Group(); // what comes off the wall
    piece.add(frame, art);
    const lamp = new Mesh(lampShade, goldMat), arm = new Mesh(lampArm, goldMat);
    lamp.position.set(0, h / 2 + b + 0.08, 0.2);
    arm.position.set(0, h / 2 + b + 0.03, 0.1);
    const name = () => paint(1320, 204, (c) => {
      c.scale(2, 2);
      c.fillStyle = "#c39a45"; c.fillRect(0, 0, 660, 102);
      c.strokeStyle = "#6b4c12"; c.lineWidth = 5; c.strokeRect(8, 8, 644, 86);
      c.fillStyle = "#241703"; c.font = "600 50px -apple-system, 'Segoe UI', sans-serif";
      c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(it.label, 330, 54, 610);
    });
    const label = new Mesh(new PlaneGeometry(1.1, 0.17), new MeshBasicMaterial({ color: "#cfc4b4", toneMapped: false }));
    label.position.set(0, -h / 2 - b - (last ? 0.2 : 0.15), 0.04);
    g.add(shadow, piece, label, lamp, arm);
    if (last) g.position.set(0, 3, END + 0.02);
    else {
      g.position.set(side * (HALF - 0.02), 2.34, -i * GAP - GAP / 2);
      g.rotation.y = -side * Math.PI / 2;
    }
    scene.add(g);
    const work = { index: i, z: g.position.z, side: last ? 0 : side, last, urls: it.urls, wallLoop: it.wallLoop, inHand: it.inHand, still: null, video: null, clip: "", group: g, label, name, haze, piece, shadow, art, frame, lift: 0, loading: false,
      sheets, page: 0, wanted: 0, turn: 0, next: 0, way: 1, toward: 1 }; // turn: how far along the turn from page to next, 0 when still; toward: which way the next one goes
    art.userData.work = work;
    return work;
  });
  const sideWorks = hung.filter((k) => !k.last);

  // Pictures load as the visitor comes near and are let go once well behind or ahead, so the walk's length costs no memory.
  async function load(work) {
    work.loading = true;
    work.label.material.map ||= work.name();
    work.label.material.needsUpdate = true;
    const map = await picture(work.urls);
    if (map) {
      renderer.initTexture(map);
      work.still = map;
      work.art.material.map = map;
      work.art.material.color.set(LIT);
      work.art.material.needsUpdate = true;
      dirty = true;
    } else work.urls = []; // nothing to show: the frame stays bare
    work.loading = false;
  }
  const release = (video) => {
    video.removeAttribute("src");
    video.load();
  };
  const film = (clip) => {
    const video = document.createElement("video");
    video.muted = video.loop = video.playsInline = true;
    video.preload = "auto";
    video.src = clip;
    return video;
  };
  const resting = (work) => (work.page ? work.sheets[work.page].map : work.still); // what its frame shows without a clip
  // The clip takes the place of the picture, or of the clip before it, once it plays; where the browser won't play it, they stay.
  function play(work, clip) {
    if (work.clip === clip) return void work.video.play().catch(() => { });
    const before = work.video;
    if (before && work.art.material.map.image !== before) release(before); // it never came to show
    const video = work.video = work.sheets[work.page].film ?? film(clip);
    work.clip = clip;
    video.onplaying = () => {
      video.onplaying = null;
      if (work.video !== video) return; // let go meanwhile
      const map = new VideoTexture(video);
      map.colorSpace = SRGBColorSpace;
      map.anisotropy = anisotropy;
      map.needsUpdate = true; // the frame it has now; the next one may be long in coming, and it would show black till then
      const shown = work.art.material.map;
      work.art.material.map = map;
      work.art.material.needsUpdate = true;
      if (shown.isVideoTexture) {
        shown.dispose();
        release(shown.image);
      }
    };
    video.play().catch(() => { });
  }
  // Back to the picture, so the clip starts over next time.
  function stop(work) {
    if (!work.video) return;
    const shown = work.art.material.map, kept = work.sheets[work.page].film; // a page's clip stays ready while the work is in the hand
    work.art.material.map = resting(work);
    if (shown.isVideoTexture) {
      shown.dispose();
      if (shown.image !== kept) release(shown.image);
    }
    if (work.video === kept) {
      kept.pause();
      kept.currentTime = 0;
    } else release(work.video);
    work.video = null;
    work.clip = "";
  }
  // The other pages and their clips load once the work is in the hand.
  async function loadPages(work) {
    for (const sheet of work.sheets.slice(1)) if (sheet.loop && !calm.matches) sheet.film ??= film(sheet.loop);
    await Promise.all(work.sheets.slice(1).map(async (sheet) => {
      if (sheet.map || sheet.loading) return;
      sheet.loading = true;
      const map = await picture(sheet.urls);
      sheet.loading = false;
      if (!map) return;
      if (!work.still) return void map.dispose(); // let go meanwhile
      renderer.initTexture(map);
      sheet.map = map;
      dirty = true;
    }));
  }
  function show(work, page) {
    if (page !== work.page) stop(work);
    work.page = page;
    const sheet = work.sheets[page];
    work.art.geometry = sheet.art;
    work.frame.geometry = sheet.frame;
    if (work.sheets.length > 1) work.art.material.map = resting(work);
  }
  function dropFilms(work) {
    for (const sheet of work.sheets) {
      if (sheet.film) release(sheet.film);
      sheet.film = null;
    }
  }
  function unload(work) {
    stop(work);
    for (const sheet of work.sheets) {
      sheet.map?.dispose();
      sheet.map = null;
    }
    work.label.material.map.dispose();
    work.label.material.map = null;
    work.still.dispose();
    work.still = null;
    work.art.material.map = null;
    work.art.material.color.set(BARE);
    work.art.material.needsUpdate = true;
  }
  let held = null; // the work in the visitor's hand
  const tend = () => {
    for (const work of hung) {
      const ahead = z - work.z;
      work.group.visible = ahead > -4 && ahead < SIGHT;
      const loaded = work.still;
      const { loop } = work.sheets[work.page];
      if (loop && loaded && !calm.matches) {
        const near = visible && awake && (work.page || work.inHand ? work === held : work.group.visible && ahead < 16);
        const clip = work !== held && work.wallLoop || loop;
        if (near && (work.clip !== clip || work.video.paused)) play(work, clip);
        else if (!near && work.video && !work.video.paused) work.video.pause();
      }
      if (!loaded && !work.loading && work.urls.length && ahead > -12 && ahead < SIGHT + 6) work.arrival = load(work);
      else if (loaded && Math.abs(ahead) > KEEP) unload(work);
    }
  };

  // ---- Floating candles
  const N = 90, m4 = new Matrix4();
  const spots = Array.from({ length: N }, () => ({
    x: (Math.random() - 0.5) * 4.2, y: 3.75 + Math.random() * 1.4, z: Math.random() * CANDLE_ROOM, p: Math.random() * 7,
  }));
  const wax = new InstancedMesh(new CylinderGeometry(0.03, 0.034, 0.3, 14), new MeshStandardMaterial({ color: "#efe0bd", roughness: 0.6, emissive: "#8a5a26", emissiveIntensity: 0.55 }), N);
  wax.frustumCulled = false;
  const flamePos = new BufferAttribute(new Float32Array(N * 3), 3);
  const flameGeo = new BufferGeometry();
  flameGeo.setAttribute("position", flamePos);
  flameGeo.setAttribute("phase", new BufferAttribute(new Float32Array(spots.map((s) => s.p)), 1));
  const flameMat = new ShaderMaterial({
    uniforms: { time: { value: 0 }, scale: { value: 1 } },
    vertexShader: `attribute float phase; uniform float time, scale; varying float glow;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        glow = (0.82 + 0.18 * sin(time * 9.0 + phase * 5.0) * sin(time * 3.7 + phase)) * smoothstep(40.0, 8.0, -mv.z);
        gl_PointSize = scale * 0.62 / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying float glow;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float halo = pow(max(0.0, 1.0 - length(p) * 2.0), 2.6);
        float core = smoothstep(0.13, 0.02, length(vec2(p.x * 2.3, p.y * 0.95)));
        gl_FragColor = vec4(vec3(1.0, 0.56, 0.2) * halo * 0.55 + vec3(1.0, 0.86, 0.55) * core, 1.0) * glow;
      }`,
    transparent: true, blending: AdditiveBlending, depthWrite: false,
  });
  const flames = new Points(flameGeo, flameMat);
  flames.frustumCulled = false;
  scene.add(wax, flames);
  const bob = (t) => {
    spots.forEach((s, i) => {
      const cz = s.z + CANDLE_ROOM * Math.floor((z + 3 - s.z) / CANDLE_ROOM); // its nearest place ahead of the visitor
      const y = cz < END + 6 ? -9 : s.y + Math.sin(t * 0.8 + s.p) * 0.07; // none hangs before the last work
      wax.setMatrixAt(i, m4.makeTranslation(s.x, y, cz));
      flamePos.setXYZ(i, s.x, y + 0.2, cz);
    });
    wax.instanceMatrix.needsUpdate = flamePos.needsUpdate = true;
  };

  // ---- Light: a few lamps walk with the visitor, so any corridor length costs the same
  const ambient = new AmbientLight("#fff", 0.6);
  scene.add(ambient);
  const lamps = [3, -4, -11, -19].map((dz) => {
    const l = new PointLight("#ffd3a6", 15, 16, 1.7);
    l.userData.dz = dz;
    scene.add(l);
    return l;
  });

  const setTheme = (isDark) => {
    const c = LOOK[isDark ? "dark" : "light"];
    scene.background.set(c.fog);
    scene.fog.color.set(c.fog);
    ambient.color.set(c.ambient);
    rugMat.color.set(c.rug);
    [wallMat, vaultMat, endMat, trimMat].forEach((m) => m.color.set(c.stone));
    dirty = true;
  };

  // ---- Walk
  let ease = 1, slow = 0; // the sharpness gives way when frames keep coming late; slow: for how many seconds they have
  // The browser may itself allow fewer drawings, as an iPhone does in Low Power Mode (30 a second), and a smaller picture
  // wouldn't bring more. So before the sharpness first gives way, a few refreshes pass undrawn to time the browser's own pace.
  const TIMED = 3;
  let beat = 0, timing = 0, called = 0; // beat: that pace, in ms, 0 until known; timing: refreshes left to time; called: when the last one came
  let quiet = 0, fine = false; // fine: standing still for a moment, so drawn as sharp as the screen shows
  let aimed = false; // the pointer moved since the last look at what is under it
  let dirty = true, visible = false, awake = true, z = null; // awake: the window has the visitor's focus
  let lead = null; // follows the scroll, and z follows it in turn, so the walk's speed never jumps
  let rush = 0; // 0 at a stroll, when the gaze swings to each work, to 1 when hurrying past, when it stays on the way ahead
  const mouse = new Vector2(9, 9), sway = new Vector2(), ray = new Raycaster();
  let phone = null; // where a phone's tilt looks, -1 to 1 each way like the pointer; null without one
  const gaze = () => phone ?? (mouse.x < 2 ? mouse : null);
  // The mouse looks around: little near the middle and more towards the sides. A finger drags the view sideways instead, and
  // it stays there until the visitor walks on. Both rest while a work is held.
  let glance = 0, byMouse = false; // the turn so far, in radians to the right; whether the pointer is a mouse
  let drag = null, dragged = 0; // the finger dragging the view: { id, x, from }; and the turn it asks for
  const glanceTo = () => (held ? glance : byMouse ? (mouse.x < 2 ? AROUND * mouse.x * Math.abs(mouse.x) : 0) : dragged);
  ray.far = 24; // a work must be near enough to make out
  let hot = null;
  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return; // the page is hidden
    // Drawn finer than plain screens show, for smooth edges, within what the graphics card is likely to manage.
    const full = modest ? Math.min(devicePixelRatio, Math.sqrt(2.1e6 / (w * h)))
      : Math.min(3, Math.max(1.5, devicePixelRatio), Math.sqrt(5e6 / (w * h)));
    const least = Math.min(1.5, devicePixelRatio, full) * (modest ? 0.7 : 1);
    renderer.setPixelRatio(frugal ? Math.min(devicePixelRatio, Math.sqrt((fine ? 2e6 : 4e5) / (w * h)))
      : Math.max(least, (fine ? full : Math.min(2, full)) * ease));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < h ? 68 : 56;
    camera.updateProjectionMatrix();
    flameMat.uniforms.scale.value = renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360));
    dirty = true;
  };
  const walkEnd = END + FINALE_FROM;
  // Every work gets the same length of scroll, and the walk slows almost to a halt in front of each.
  const stops = [START, ...hung.map((work) => (work.last ? walkEnd : work.z + VIEW_FROM))];
  const goal = () => {
    const r = section.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, -r.top / (r.height - canvas.clientHeight)));
    const leg = Math.min(hung.length - 1, Math.floor(p * hung.length)), f = p * hung.length - leg;
    const g = Math.min(1, Math.max(0, (f - LINGER) / (1 - 2 * LINGER))); // the walk between two stays in front of a work
    const pace = leg ? 0.06 * f + 0.94 * g * g * g * (g * (6 * g - 15) + 10) : f * (2 - f);
    return stops[leg] + (stops[leg + 1] - stops[leg]) * pace;
  };
  const place = (t) => {
    // At a stroll the gaze turns a little to each work as it comes up, while the feet stay on the middle of the rug. Wide
    // swings make visitors sick, so the rest of the turning is left to them.
    let lean = 0;
    for (const work of sideWorks) lean += work.side * Math.exp(-(((z - work.z - VIEW_FROM) / 1.35) ** 2));
    lean *= 1 - rush;
    const turned = camera.aspect < 1 ? 0.35 : GLANCE; // a narrow view needs more to reach the walls
    const still = calm.matches ? 0 : 1;
    camera.position.set(0, EYE, z);
    const end = Math.max(0, 1 - (z - walkEnd) / 5);
    camera.rotation.set(0.03 + end * 0.03 + sway.y * 0.035, -lean * turned - glance - sway.x * 0.07, 0, "YXZ");
    lamps.forEach((l, i) => {
      l.position.set(Math.sin(i * 2) * 0.8, 3.9, Math.max(END + 2, z + l.userData.dz));
      l.intensity = 15 + still * Math.sin(t * 7 + i * 2) * Math.sin(t * 3.1 + i) * 2.5;
    });
  };
  let ended = false, number = 0;
  const arrive = () => {
    const ahead = stops.slice(2).filter((stop) => z > stop + GAP / 2).length; // the next work takes over halfway to it
    if (ahead + 1 !== number) onNumber(number = ahead + 1);
    if (ended === z - walkEnd < 0.1) return;
    ended = !ended;
    onEnd(ended);
  };
  const pick = () => {
    ray.setFromCamera(mouse, camera);
    return ray.intersectObjects(hung.filter((k) => k.group.visible).map((k) => k.art))[0]?.object.userData.work ?? null;
  };

  // ---- A work in the hand: a click takes it off the wall, up to the eye, and the next one beside it puts it back.
  const lifted = new Set(); // the works off the wall, on their way or held
  const hold = (work) => {
    if (work === held) return;
    held = work;
    if (work) {
      lifted.add(work);
      work.wanted = 0;
      loadPages(work);
      onPage(1, work.sheets.length);
    }
    dirty = true;
    onHold(Boolean(work));
  };
  const drop = () => { // at once
    hold(null);
    for (const work of lifted) {
      work.lift = work.turn = work.wanted = 0;
      show(work, 0);
    }
    carry(0);
  };
  const turnable = (work) => !work.turn && work.wanted !== work.page && work.still && (!work.wanted || work.sheets[work.wanted].map);
  const reaching = () => [...lifted].some((work) => work.lift !== Number(work === held) || work.turn || turnable(work));
  // Turns the held work a page on (1) or back (-1), round from the last to the first.
  const turn = (by) => {
    const count = held.sheets.length;
    if (count < 2) return;
    held.wanted = (held.wanted + by + count) % count;
    held.toward = by;
    dirty = true;
    onPage(held.wanted + 1, held.sheets.length);
  };
  // The frame swings edge-on, where one page takes the other's place, and on round to the front. Returns its angle.
  const swing = (work, dt) => {
    if (turnable(work)) {
      work.next = work.wanted;
      work.way = work.toward;
      work.turn = 1e-6;
    }
    if (!work.turn) return 0;
    work.turn = calm.matches ? 1 : Math.min(1, work.turn + dt / TURN);
    if (work.turn >= 0.5 && work.page !== work.next) show(work, work.next);
    if (work.turn === 1) work.turn = 0;
    const t = work.turn, e = t * t * (3 - 2 * t);
    return work.way * Math.PI * (e < 0.5 ? -e : (1 - e) * Number(t > 0));
  };
  const hand = new Group(), tilt = new Group(), spin = new Group();
  const carry = (dt) => {
    for (const work of lifted) {
      const { piece, group, shadow, frame } = work, up = work === held;
      if (!up && work.wanted) { // the first page goes back on the wall
        work.wanted = 0;
        work.toward = -1;
      }
      spin.rotation.y = swing(work, dt);
      const sheet = work.sheets[work.page];
      work.lift = calm.matches ? Number(up) : Math.min(1, Math.max(0, work.lift + (up ? dt : -dt) / LIFT));
      const k = work.lift ** 3 * (work.lift * (6 * work.lift - 15) + 10);
      // Far enough to see all of it; where that is out of reach, as on a phone, it is made smaller instead.
      const view = 2 * Math.tan((camera.fov * Math.PI) / 360);
      const shown = Math.min(1, inSight.clientHeight / canvas.clientHeight) || 1;
      const far = Math.max(sheet.high / (0.88 * view * shown), sheet.wide / (0.9 * view * camera.aspect)), near = Math.min(far, REACH);
      tilt.rotation.set(-sway.y * 0.13, sway.x * 0.2, 0); // it turns to the pointer
      hand.position.set(sway.x * 0.04, sway.y * 0.03 + ((1 - shown) / 2) * view * near, -near - Math.abs(Math.sin(spin.rotation.y)) * sheet.wide * 0.25).applyQuaternion(camera.quaternion).add(camera.position);
      hand.quaternion.copy(group.quaternion).invert().multiply(camera.quaternion).multiply(tilt.quaternion);
      piece.position.copy(group.worldToLocal(hand.position)).multiplyScalar(k);
      piece.quaternion.identity().slerp(hand.quaternion, k).multiply(spin.quaternion);
      piece.scale.setScalar(1 + (near / far - 1) * k);
      shadow.material.opacity = Math.max(0, 1 - k * 4);
      if (work.haze) work.haze.value = 1 - k;
      frame.material.color.copy(goldMat.color).multiplyScalar(1 + 0.9 * k); // the gold keeps its shine away from the lamp
      if (!up && !work.lift && !work.turn && !work.page) {
        lifted.delete(work);
        if (work.inHand) stop(work);
        dropFilms(work);
      }
    }
  };
  // Where the pointer is on the held work: -1 on its left half, 1 on its right, 0 beside it.
  const onHeld = () => {
    ray.setFromCamera(mouse, camera);
    if (held.turn) { // edge-on, it still counts as filling its place
      const { wide, high } = held.sheets[held.page], reach = hand.position.distanceTo(camera.position) * Math.tan((camera.fov * Math.PI) / 360);
      const across = held.piece.scale.x / (2 * reach);
      return Math.abs(mouse.y) < high * across && Math.abs(mouse.x) < (wide * across) / camera.aspect ? Math.sign(mouse.x) || 1 : 0;
    }
    const hit = ray.intersectObject(held.piece)[0];
    return hit ? (held.piece.worldToLocal(hit.point).x < 0 ? -1 : 1) : 0;
  };

  // The least time between drawings, in ms, each a little under a whole number of refreshes at 60, 120 and 144 Hz so
  // the pace stays even: about 60 a second on the move, and 30 for the candles and clips when standing still.
  // The processor gets time to rest between its drawings.
  const WALKING = frugal ? 80 : 13, STANDING = 30;
  const rest = () => { for (const work of hung) work.video?.pause(); };
  let loop = 0, last = 0, pace = 0; // pace: the least time the last drawing had to wait
  // Lights up the work under the pointer and tells by the cursor what a click does.
  const hover = () => {
    aimed = false;
    const next = held ? null : pick();
    if (next !== hot) {
      hot?.frame.material.emissive.set("#000");
      next?.frame.material.emissive.set("#4a300a");
      hot = next;
      dirty = true;
    }
    const half = held && onHeld();
    canvas.style.cursor = hot ? "zoom-in" : !held ? "" : !half ? "zoom-out" : held.sheets.length > 1 ? "pointer" : "";
  };
  const frame = (now) => {
    loop = visible ? requestAnimationFrame(frame) : 0;
    const since = now - called;
    called = now;
    if (!visible || isPaused() || !canvas.clientWidth) return; // a page just left has no size to walk by
    if (timing) {
      if (timing < TIMED) beat = Math.min(beat || since, since); // the first one still waits for the last drawing
      timing--;
      return;
    }
    if (awake !== document.hasFocus()) {
      awake = !awake;
      if (!awake) rest();
    }
    if (aimed) hover();
    const to = goal(), moving = Math.max(Math.abs(to - z), Math.abs(to - lead)) > 0.001 || rush > 0.01;
    const settled = !moving && !reaching();
    if (moving && !drag) dragged = 0;
    const looking = (gaze() && sway.distanceTo(gaze()) > 0.01) || Math.abs(glanceTo() - glance) > 0.003;
    const lively = !settled || !fine || dirty || (!calm.matches && looking);
    if (!lively && (calm.matches || !awake)) return; // nothing changes, or nobody is watching the candles
    const wait = lively ? WALKING : STANDING, gap = now - last;
    if (gap < wait) return;
    const dt = Math.min(0.05, gap / 1000);
    last = now;
    // Late: a refresh or more after its time. One in three already shows as stutter, so a late one counts double. A long
    // gap is mostly a pause, so it counts for little.
    if (wait === pace) slow = Math.max(0, slow + (gap > Math.max(wait, beat) + 15 ? 2 : -1) * Math.min(0.1, gap / 1000));
    pace = wait;
    quiet = settled ? quiet + dt : 0;
    const late = slow > 1 && ease > 0.5 && beat > 0;
    if (slow > 1 && !beat) {
      timing = TIMED;
      slow = 0;
    }
    if (late) {
      ease *= 0.8;
      slow = 0;
    }
    if (late || fine !== quiet > 0.15) {
      fine = quiet > 0.15;
      resize();
    }
    const t = calm.matches ? 0 : now / 1000;
    if (calm.matches) {
      z = lead = to;
      rush = 0;
    } else {
      // Far behind, it follows more loosely, which evens out the slowing in front of each work into a steady walk.
      const step = 1 - Math.exp((-CHASE * dt) / (1 + 1.3 * Math.min(1, Math.abs(to - z) / GAP))); // the same pace at any refresh rate
      lead += (to - lead) * step;
      z += (lead - z) * step;
      const hurry = Math.min(1, Math.max(0, (Math.abs(lead - z) - 0.7) / 1.3)); // how far z trails tells its speed
      rush += (hurry - rush) * (1 - Math.exp(-4 * dt));
    }
    dirty = false;
    if (!calm.matches && gaze()) sway.lerp(gaze(), 1 - Math.exp(-7 * dt));
    if (!calm.matches) glance += (glanceTo() - glance) * (1 - Math.exp(-(drag ? DRAG_PACE : AROUND_PACE) * dt));
    flameMat.uniforms.time.value = t;
    tend();
    bob(t);
    place(t);
    arrive();
    carry(dt);
    hover();
    renderer.render(scene, camera);
  };
  const aim = (e) => {
    const r = canvas.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    byMouse = e.pointerType === "mouse";
    aimed = true;
  };
  canvas.addEventListener("pointermove", aim);
  canvas.addEventListener("pointerleave", () => { mouse.set(9, 9); aimed = true; });
  canvas.addEventListener("click", (e) => {
    if (swiped) return;
    aim(e);
    if (!held) return hold(pick());
    const half = onHeld();
    if (half) turn(half);
    else hold(null);
  });
  // On a phone the view follows its tilt, as through a window. Gravity tells the angles, so they hold in any position,
  // and the way the phone is usually held counts as level.
  const usual = new Vector2();
  let felt = 0; // when the phone last told its tilt
  window.addEventListener("deviceorientation", (e) => {
    if (e.beta === null || e.gamma === null || !visible || calm.matches) return;
    const rad = Math.PI / 180, b = e.beta * rad, g = e.gamma * rad, turned = (screen.orientation?.angle ?? 0) * rad;
    const x = Math.cos(b) * Math.sin(g), y = -Math.sin(b), away = Math.cos(b) * Math.cos(g);
    const right = x * Math.cos(turned) - y * Math.sin(turned), up = x * Math.sin(turned) + y * Math.cos(turned);
    const now = new Vector2(-Math.asin(Math.min(1, Math.max(-1, right))), Math.atan2(-up, away));
    const since = (e.timeStamp - felt) / 1000;
    if (!phone || since > 1 || Math.abs(now.y - usual.y) > 1.5) usual.copy(now); // just picked up, or turned over
    else usual.lerp(now, 1 - Math.exp(-since / 4));
    felt = e.timeStamp;
    phone ||= new Vector2();
    phone.subVectors(now, usual).divideScalar(18 * rad).clampScalar(-1, 1);
  });
  // An iPhone asks its owner first, and only after a tap.
  canvas.addEventListener("click", () => {
    if (!calm.matches) window.DeviceOrientationEvent?.requestPermission?.().catch(() => { });
  }, { once: true });

  // A finger dragged sideways takes the wall along with it; up and down it scrolls, and the browser cancels the pointer.
  canvas.addEventListener("pointerdown", (e) => {
    drag = e.isPrimary && e.pointerType !== "mouse" && !held && !calm.matches ? { id: e.pointerId, x: e.clientX, from: glance } : null;
  });
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerId !== drag?.id) return;
    const across = 2 * Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect); // the angle the canvas shows
    dragged = Math.min(DRAG, Math.max(-DRAG, drag.from + ((drag.x - e.clientX) / canvas.clientWidth) * across));
    if (Math.abs(e.clientX - drag.x) > 10) swiped = true; // no click
  });
  for (const end of ["pointerup", "pointercancel"]) canvas.addEventListener(end, (e) => { if (e.pointerId === drag?.id) drag = null; });

  // A swipe turns the held work's pages too.
  let from = null, swiped = false;
  canvas.addEventListener("pointerdown", (e) => {
    from = e.isPrimary ? [e.clientX, e.clientY] : null; // two fingers zoom
    swiped = false;
  });
  canvas.addEventListener("pointerup", (e) => {
    if (!from || !held || held.sheets.length < 2) return;
    const dx = e.clientX - from[0], dy = e.clientY - from[1];
    swiped = Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy);
    if (swiped) turn(dx < 0 ? 1 : -1);
  });
  window.addEventListener("keydown", (e) => {
    if (!held || isPaused()) return;
    if (e.key === "Escape") hold(null);
    if (e.key === "ArrowRight") turn(1);
    if (e.key === "ArrowLeft") turn(-1);
  });

  const draw = () => {
    tend();
    bob(0);
    place(0);
    arrive();
    carry(0);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
  };
  setTheme(dark);
  resize();
  z = lead = goal();
  draw();
  new ResizeObserver(() => { dirty = true; }).observe(inSight);
  new ResizeObserver(() => {
    resize();
    if (canvas.clientWidth) draw(); // a resized canvas is blank until drawn
  }).observe(canvas);
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    beat = timing = 0; // the phone's power mode may have changed since the last visit
    if (!visible) {
      drop(); // the visitor left the page
      rest();
    }
    if (visible && !loop) loop = requestAnimationFrame(frame);
  }).observe(canvas);

  const first = hung.filter((work) => work.loading);
  let arrived = 0;
  await Promise.all(first.map((work) => work.arrival.then(() => onProgress(ROOM + (++arrived / first.length) * (1 - ROOM)))));
  if (canvas.clientWidth) draw();

  return {
    setTheme,
    // Takes the visitor to a work, at once; -1 is the start of the walk.
    goTo(index) {
      drop();
      const p = (index + 1) / hung.length;
      const r = section.getBoundingClientRect();
      window.scrollTo({ top: window.scrollY + r.top + p * (r.height - canvas.clientHeight), behavior: "instant" });
      z = lead = goal();
      rush = 0;
      draw();
    },
    // Takes a work off the wall, or puts it back.
    toggle: (index) => hold(held === hung[index] ? null : hung[index]),
    // A work's picture and the box it fills on the page.
    spot(index) {
      const { art } = hung[index];
      const r = canvas.getBoundingClientRect(), pos = art.geometry.attributes.position, v = new Vector3(), xs = [], ys = [];
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(art.matrixWorld).project(camera);
        xs.push(r.left + ((v.x + 1) / 2) * r.width);
        ys.push(r.top + ((1 - v.y) / 2) * r.height);
      }
      const left = Math.min(...xs), top = Math.min(...ys);
      const url = hung[index].still?.userData.url;
      return { img: url ? Object.assign(new Image(), { src: url }) : null, left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
    },
  };
}
