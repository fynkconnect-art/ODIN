import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

let currentCleanup = null;

function geometryBounds(features) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const visit = (coordinate) => {
    if (typeof coordinate[0] === "number") {
      minX = Math.min(minX, coordinate[0]);
      minY = Math.min(minY, coordinate[1]);
      maxX = Math.max(maxX, coordinate[0]);
      maxY = Math.max(maxY, coordinate[1]);
      return;
    }
    coordinate.forEach(visit);
  };
  features.forEach((feature) => feature.geometry && visit(feature.geometry.coordinates));
  return { minX, minY, maxX, maxY };
}

function ringToPoints(ring, bounds) {
  const width = (bounds.maxX - bounds.minX) || 1;
  const height = (bounds.maxY - bounds.minY) || 1;
  return ring.map(([longitude, latitude]) => new THREE.Vector2(
    ((longitude - bounds.minX) / width - 0.5) * 120,
    ((latitude - bounds.minY) / height - 0.5) * 120
  ));
}

function addPolygon(scene, polygon, bounds, index) {
  if (!polygon.length) return;
  const shape = new THREE.Shape(ringToPoints(polygon[0], bounds));
  polygon.slice(1).forEach((holeRing) => {
    shape.holes.push(new THREE.Path(ringToPoints(holeRing, bounds)));
  });
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 1.1,
    bevelEnabled: false,
    curveSegments: 1
  });
  const material = new THREE.MeshStandardMaterial({
    color: index % 2 ? 0x71a57f : 0x88b795,
    roughness: 0.78,
    metalness: 0.04,
    transparent: true,
    opacity: 0.94
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.z = 0.15 + (index % 7) * 0.012;
  mesh.userData.featureIndex = index;
  scene.add(mesh);
}

export function disposeGeography3d() {
  if (currentCleanup) {
    currentCleanup();
    currentCleanup = null;
  }
}

export function mountGeography3d(container, geojson, onFeatureSelect) {
  disposeGeography3d();
  if (!container || !geojson?.features?.length) return;

  const features = geojson.features.slice(0, 400);
  const bounds = geometryBounds(features);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.replaceChildren(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf4f7f3);
  scene.fog = new THREE.Fog(0xf4f7f3, 150, 260);

  const camera = new THREE.PerspectiveCamera(38, container.clientWidth / container.clientHeight, 0.1, 500);
  camera.position.set(85, -105, 105);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.minDistance = 70;
  controls.maxDistance = 230;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.target.set(0, 0, 0);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x78917d, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 2.8);
  sun.position.set(-70, -50, 120);
  sun.castShadow = true;
  scene.add(sun);

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(95, 64),
    new THREE.MeshStandardMaterial({ color: 0xe9eee9, roughness: 1 })
  );
  ground.position.z = -1.1;
  ground.receiveShadow = true;
  scene.add(ground);

  features.forEach((feature, index) => {
    if (!feature.geometry) return;
    if (feature.geometry.type === "Polygon") addPolygon(scene, feature.geometry.coordinates, bounds, index);
    if (feature.geometry.type === "MultiPolygon") {
      feature.geometry.coordinates.forEach((polygon) => addPolygon(scene, polygon, bounds, index));
    }
  });

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const handleClick = (event) => {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(scene.children, false).find((item) => item.object.userData.featureIndex !== undefined);
    if (hit) onFeatureSelect?.(hit.object.userData.featureIndex);
  };
  renderer.domElement.addEventListener("click", handleClick);

  const resize = () => {
    if (!container.clientWidth || !container.clientHeight) return;
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);

  let animationFrame = 0;
  const animate = () => {
    controls.update();
    renderer.render(scene, camera);
    animationFrame = requestAnimationFrame(animate);
  };
  animate();

  currentCleanup = () => {
    cancelAnimationFrame(animationFrame);
    resizeObserver.disconnect();
    renderer.domElement.removeEventListener("click", handleClick);
    controls.dispose();
    scene.traverse((object) => {
      if (object.geometry) object.geometry.dispose();
      if (object.material) {
        if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
        else object.material.dispose();
      }
    });
    renderer.dispose();
  };
}
