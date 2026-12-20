import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const map = document.querySelector("#map");
const loading = document.querySelector("#loading");
const tip = document.querySelector("#tip");
const seat = document.querySelector("#seat");
const seats = document.querySelector("#seats");
const search = document.querySelector("#search");

const response = await fetch("/static/ap-community-175.geojson");
if (!response.ok) throw new Error(`Could not load constituency GeoJSON (${response.status})`);
const geojson = await response.json();

const masterResponse = await fetch("/static/ap-2024-ac-master.csv");
if (!masterResponse.ok) throw new Error(`Could not load 2024 seat master (${masterResponse.status})`);
const masterText = await masterResponse.text();

const parseCsvRow = (line) => {
  const values = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"') {
      quoted = !quoted;
    } else if (character === "," && !quoted) {
      values.push(value);
      value = "";
    } else {
      value += character;
    }
  }
  values.push(value);
  return values;
};

const masterLines = masterText.trim().split(/\r?\n/);
const masterHeaders = parseCsvRow(masterLines.shift() || "");
const seatMaster = new Map(
  masterLines.map((line) => {
    const values = parseCsvRow(line);
    const row = Object.fromEntries(masterHeaders.map((header, index) => [header, values[index] || ""]));
    return [String(Number(row.ac_no)), row];
  })
);

const features = geojson.features
  .filter((feature) => feature.geometry)
  .map((feature) => {
    const seatNumber = String(feature.properties.AC_NO ?? feature.properties.ac_no ?? "");
    const master = seatMaster.get(seatNumber);
    if (!master) return feature;
    feature.properties = {
      ...feature.properties,
      ac_name_eci: master.ac_name_eci,
      reservation_2024: master.reservation,
      winner_party_2024: master.winner_party_2024,
      seat_master_status: "UNVERIFIED pending manual approval"
    };
    return feature;
  });
loading?.remove();

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.outputColorSpace = THREE.SRGBColorSpace;
map.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 1000);
camera.position.set(0, -150, 125);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 55;
controls.maxDistance = 280;
controls.target.set(0, 0, 0);

scene.add(new THREE.HemisphereLight(0xffffff, 0x78917d, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.5);
sun.position.set(-70, -50, 140);
sun.castShadow = true;
scene.add(sun);

let minLon = Infinity;
let maxLon = -Infinity;
let minLat = Infinity;
let maxLat = -Infinity;
const visit = (coordinate) => {
  if (typeof coordinate[0] === "number") {
    minLon = Math.min(minLon, coordinate[0]);
    maxLon = Math.max(maxLon, coordinate[0]);
    minLat = Math.min(minLat, coordinate[1]);
    maxLat = Math.max(maxLat, coordinate[1]);
    return;
  }
  coordinate.forEach(visit);
};
features.forEach((feature) => visit(feature.geometry.coordinates));
const width = (maxLon - minLon) || 1;
const height = (maxLat - minLat) || 1;
const scale = 150 / Math.max(width, height);

const toPoint = ([lon, lat]) =>
  new THREE.Vector2(
    ((lon - (minLon + maxLon) / 2) * scale),
    ((lat - (minLat + maxLat) / 2) * scale)
  );

const polygonMeshes = [];
const materials = [];
const baseColors = [0x68a9c4, 0xd8ae56, 0xc87764, 0x76a68b, 0x8795c7];

const addPolygon = (polygon, feature, index) => {
  if (!polygon?.[0]?.length) return;
  const shape = new THREE.Shape(polygon[0].map(toPoint));
  polygon.slice(1).forEach((hole) => shape.holes.push(new THREE.Path(hole.map(toPoint))));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 1.2, bevelEnabled: false, curveSegments: 1 });
  const material = new THREE.MeshStandardMaterial({
    color: baseColors[index % baseColors.length],
    roughness: 0.78,
    metalness: 0.02,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.feature = feature;
  mesh.userData.baseColor = material.color.clone();
  mesh.position.z = 0.15;
  scene.add(mesh);
  polygonMeshes.push(mesh);
  materials.push(material);
};

features.forEach((feature, index) => {
  if (feature.geometry.type === "Polygon") addPolygon(feature.geometry.coordinates, feature, index);
  if (feature.geometry.type === "MultiPolygon") {
    feature.geometry.coordinates.forEach((polygon) => addPolygon(polygon, feature, index));
  }
});

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(105, 64),
  new THREE.MeshStandardMaterial({ color: 0xe5ebe6, roughness: 1 })
);
ground.position.z = -0.5;
ground.receiveShadow = true;
scene.add(ground);

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

const featureName = (feature) =>
  feature.properties.AC_NAME || feature.properties.ac_name || feature.properties.name || "Unnamed constituency";
const featureNumber = (feature) =>
  feature.properties.AC_NO ?? feature.properties.ac_no ?? "—";
const featureDistrict = (feature) =>
  feature.properties.DIST_NAME || feature.properties.district || "District unavailable";

const selectFeature = (feature) => {
  if (!feature) return;
  polygonMeshes.forEach((mesh) => {
    mesh.material.color.copy(mesh.userData.baseColor);
  });
  polygonMeshes
    .filter((mesh) => mesh.userData.feature === feature)
    .forEach((mesh) => mesh.material.color.set(0xf4f1a8));
  const reservation = feature.properties.reservation_2024;
  const winnerParty = feature.properties.winner_party_2024;
  const masterStatus = feature.properties.seat_master_status;
  seat.innerHTML = `
    <strong>${featureName(feature)}</strong>
    <span>AC ${featureNumber(feature)} · ${featureDistrict(feature)}</span>
    ${reservation ? `<span> · ${reservation}${winnerParty ? ` · 2024 winner: ${winnerParty}` : ""}</span>` : ""}
    ${masterStatus ? `<span> · Seat master: ${masterStatus}</span>` : ""}
  `;
};

const pick = (event) => {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObjects(polygonMeshes, false)[0];
  if (hit) selectFeature(hit.object.userData.feature);
};

renderer.domElement.addEventListener("click", pick);

const renderSeats = () => {
  const query = search.value.trim().toLowerCase();
  const visible = features
    .filter((feature) => featureName(feature).toLowerCase().includes(query))
    .sort((a, b) => String(featureName(a)).localeCompare(String(featureName(b))));
  seats.replaceChildren();
  visible.forEach((feature) => {
    const button = document.createElement("button");
    button.className = "seat-row";
    const reservation = feature.properties.reservation_2024;
    button.innerHTML = `${featureName(feature)}${reservation ? `<small>${reservation}</small>` : ""}<span>${featureNumber(feature)}</span>`;
    button.onclick = () => selectFeature(feature);
    seats.append(button);
  });
};
search.addEventListener("input", renderSeats);
renderSeats();

const resize = () => {
  const rect = map.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  camera.aspect = rect.width / rect.height;
  camera.updateProjectionMatrix();
  renderer.setSize(rect.width, rect.height, false);
};
const resizeObserver = new ResizeObserver(resize);
resizeObserver.observe(map);
resize();

renderer.domElement.addEventListener("pointermove", (event) => {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObjects(polygonMeshes, false)[0];
  if (!hit) {
    tip.style.display = "none";
    return;
  }
  tip.textContent = `${featureName(hit.object.userData.feature)} · AC ${featureNumber(hit.object.userData.feature)}`;
  tip.style.display = "block";
  tip.style.left = `${event.clientX - rect.left + 12}px`;
  tip.style.top = `${event.clientY - rect.top + 12}px`;
});

renderer.domElement.addEventListener("pointerleave", () => {
  tip.style.display = "none";
});

const animate = () => {
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
};
animate();
