// Parametric 3D plant models. One generator per PlantForm (see ./gen/*), all deterministic from
// (def.id, seed). Units are meters, +Y up, origin at the base center. Output is a Group with at most
// a few merged meshes (trunk / foliage / flowers / extra) sharing cached materials.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildPlantOptions, PlantDef, PlantForm } from './types';
import { Ctx } from './gen/context';
import { getPlantMaterial } from './gen/textures';
import { buildBroadleaf, buildColumnar, buildPalm, buildPine, buildPyramidal } from './gen/trees';
import { buildClipped, buildFern, buildFlowerMound, buildGrass, buildGroundcover, buildShrub, buildTallFlower, buildVine } from './gen/small';
import { buildBarrel, buildColumnarCactus, buildPaddle, buildRosette, buildSpiky, buildYucca } from './gen/succulents';
import { buildBamboo, buildBanana } from './gen/special';

type Generator = (ctx: Ctx) => void;

const GENERATORS: Record<PlantForm, Generator> = {
  'round-tree': buildBroadleaf,
  'oval-tree': buildBroadleaf,
  'columnar-tree': buildBroadleaf,
  'weeping-tree': buildBroadleaf,
  'vase-tree': buildBroadleaf,
  'spreading-tree': buildBroadleaf,
  'multi-stem-tree': buildBroadleaf,
  'pyramidal-conifer': buildPyramidal,
  'columnar-conifer': buildColumnar,
  pine: buildPine,
  'fan-palm': buildPalm,
  'feather-palm': buildPalm,
  'mound-shrub': buildShrub,
  'upright-shrub': buildShrub,
  boxwood: buildClipped,
  'hedge-block': buildClipped,
  'grass-clump': (ctx) => buildGrass(ctx),
  spiky: buildSpiky,
  rosette: buildRosette,
  'barrel-cactus': buildBarrel,
  'columnar-cactus': buildColumnarCactus,
  'paddle-cactus': buildPaddle,
  'groundcover-mat': buildGroundcover,
  'flower-mound': buildFlowerMound,
  'tall-flower': buildTallFlower,
  fern: buildFern,
  bamboo: buildBamboo,
  'topiary-ball': buildClipped,
  'topiary-cone': buildClipped,
  'topiary-spiral': buildClipped,
  vine: buildVine,
  yucca: buildYucca,
  banana: buildBanana,
};

const MESH_ORDER = ['trunk', 'foliage', 'foliage2', 'flowers', 'stems', 'fruit'];
const MAX_MESHES = 4;

export function buildPlant(def: PlantDef, opts: BuildPlantOptions): THREE.Group {
  const season = opts.season ?? 'summer';
  const ctx = new Ctx(def, opts, season);
  const gen = GENERATORS[def.form] ?? buildShrub;
  gen(ctx);

  // Each material bucket becomes one merged mesh.
  const group = new THREE.Group();
  group.name = 'plant:' + def.id;
  group.userData.plantId = def.id;
  group.userData.season = season;
  const entries = ctx.entries().filter((e) => e.b.tris > 0);
  entries.sort((a, b) => MESH_ORDER.indexOf(a.name) - MESH_ORDER.indexOf(b.name));
  let triangles = 0;
  const addMesh = (geom: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], name: string) => {
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
    const mesh = new THREE.Mesh(geom, material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  // At most 4 meshes: the first 3 buckets get their own mesh; the rest merge into one multi-material mesh.
  const own = entries.length > MAX_MESHES ? entries.slice(0, MAX_MESHES - 1) : entries;
  const rest = entries.length > MAX_MESHES ? entries.slice(MAX_MESHES - 1) : [];
  for (const e of own) {
    addMesh(e.b.geometry(), getPlantMaterial(e.key), e.name);
    triangles += e.b.tris;
  }
  if (rest.length) {
    const merged = mergeGeometries(rest.map((e) => e.b.geometry()), true);
    if (merged) {
      addMesh(merged, rest.map((e) => getPlantMaterial(e.key)), 'extra');
      for (const e of rest) triangles += e.b.tris;
    }
  }
  group.userData.triangles = triangles;
  return group;
}
