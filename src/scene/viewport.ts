import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { DesignObject, PathPoint, Project } from '../model/types';

/**
 * Starter Three.js viewport matching Groundwork's coordinate convention:
 * plan (x east, y north) -> 3D (x, height, -y).
 */
export class GroundworkViewport {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly projectGroup = new THREE.Group();
  private siteBounds = new THREE.Box3(new THREE.Vector3(-15, 0, -15), new THREE.Vector3(15, 4, 15));
  private rafId = 0;

  constructor(container: HTMLElement) {
    this.container = container;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9ec5e6);

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 2000);
    this.camera.position.set(20, 18, 24);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.49;

    const hemi = new THREE.HemisphereLight(0xdff1ff, 0x5c6b4d, 0.9);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff6e5, 1.4);
    sun.position.set(25, 40, 20);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    this.scene.add(sun);

    this.scene.add(this.projectGroup);

    const resizeObserver = new ResizeObserver(() => this.resize());
    resizeObserver.observe(container);

    this.animate();
  }

  public loadProject(project: Project): void {
    this.clearProjectGroup();

    const { site } = project;
    const cx = site.x + site.width / 2;
    const cz = -(site.y + site.depth / 2);

    // Ground plane
    const groundGeo = new THREE.PlaneGeometry(site.width, site.depth);
    const groundMat = new THREE.MeshStandardMaterial({ color: 0x6f9454, roughness: 0.92 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(cx, 0, cz);
    ground.receiveShadow = true;
    this.projectGroup.add(ground);

    // Subtle site grid
    const gridSize = Math.max(site.width, site.depth);
    const grid = new THREE.GridHelper(gridSize, Math.max(10, Math.round(gridSize / 2)), 0x3b4d33, 0x4f6644);
    grid.position.set(cx, 0.01, cz);
    this.projectGroup.add(grid);

    for (const obj of project.objects) {
      if (obj.hidden) continue;
      const mesh = this.buildPlaceholderMesh(obj);
      if (mesh) this.projectGroup.add(mesh);
    }

    this.siteBounds = new THREE.Box3(
      new THREE.Vector3(site.x, 0, -(site.y + site.depth)),
      new THREE.Vector3(site.x + site.width, 6, -site.y)
    );
    this.frameSite();
  }

  public frameSite(): void {
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    this.siteBounds.getCenter(center);
    this.siteBounds.getSize(size);

    const maxDim = Math.max(size.x, size.z, 12);
    this.controls.target.copy(center);
    this.camera.position.set(center.x + maxDim * 0.75, maxDim * 0.65, center.z + maxDim * 0.85);
    this.controls.update();
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.controls.dispose();
    this.renderer.dispose();
  }

  private buildPlaceholderMesh(obj: DesignObject): THREE.Object3D | null {
    switch (obj.type) {
      case 'house': {
        const house = obj as Extract<DesignObject, { type: 'house' }>;
        return this.extrudePolygon(house.points, house.wallHeight || 3.2, house.floorHeight || 0, 0xd9d2c5);
      }
      case 'hardscape': {
        const hs = obj as Extract<DesignObject, { type: 'hardscape' }>;
        const colorByKind: Record<string, number> = {
          patio: 0xb7afa3,
          walkway: 0xc2bbb0,
          driveway: 0x8f9296,
          lawn: 0x5c8b43,
          bed: 0x5d4634,
          gravel: 0xa7a196,
        };
        return this.extrudePolygon(
          hs.points,
          Math.max(hs.thickness || 0.08, 0.04),
          hs.height || 0.02,
          colorByKind[hs.kind] ?? 0xa9a39b
        );
      }
      case 'deck': {
        const deck = obj as Extract<DesignObject, { type: 'deck' }>;
        return this.extrudePolygon(deck.points, 0.2, deck.height || 0.45, 0x9b6b43);
      }
      case 'planter': {
        const planter = obj as Extract<DesignObject, { type: 'planter' }>;
        return this.extrudePolygon(planter.points, planter.height || 0.5, 0, 0x877b6f);
      }
      case 'custom': {
        const custom = obj as Extract<DesignObject, { type: 'custom' }>;
        return this.extrudePolygon(custom.points, custom.height || 0.4, custom.elevation || 0, 0x9fa8b3);
      }
      case 'plant': {
        const plant = obj as Extract<DesignObject, { type: 'plant' }>;
        const radius = Math.max(0.35, 0.7 * (plant.scale || 1));
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(radius, 12, 10),
          new THREE.MeshStandardMaterial({ color: 0x3b7a3e, roughness: 0.85 })
        );
        mesh.position.set(plant.x, (plant.elevation || 0) + radius * 0.9, -plant.y);
        mesh.castShadow = true;
        return mesh;
      }
      case 'item': {
        const item = obj as Extract<DesignObject, { type: 'item' }>;
        const s = Math.max(0.35, 0.65 * (item.scale || 1));
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(s, s, s),
          new THREE.MeshStandardMaterial({ color: 0xc47f47, roughness: 0.7 })
        );
        mesh.position.set(item.x, (item.elevation || 0) + s / 2, -item.y);
        mesh.rotation.y = item.rotation || 0;
        mesh.castShadow = true;
        return mesh;
      }
      case 'wall': {
        const wall = obj as Extract<DesignObject, { type: 'wall' }>;
        return this.buildWallPreview(wall.points, wall.closed, wall.height || 1.5, wall.thickness || 0.2);
      }
      default:
        return null;
    }
  }

  private extrudePolygon(points: PathPoint[], height: number, baseY: number, color: number): THREE.Mesh | null {
    if (!points || points.length < 3) return null;
    const shape = new THREE.Shape();
    shape.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) {
      shape.lineTo(points[i].x, points[i].y);
    }
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    // ExtrudeGeometry builds in XY with +Z depth; rotate -90° about X so plan (x, y) maps to (x, 0, -y) and +Z maps to +Y.
    geo.rotateX(-Math.PI / 2);

    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.85 }));
    mesh.position.y = baseY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildWallPreview(points: PathPoint[], closed: boolean, height: number, thickness: number): THREE.Group | null {
    if (!points || points.length < 2) return null;
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x8f8272, roughness: 0.85 });
    const segCount = closed ? points.length : points.length - 1;

    for (let i = 0; i < segCount; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-4) continue;

      const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, height, Math.max(thickness, 0.12)), mat);
      mesh.position.set((a.x + b.x) / 2, height / 2, -((a.y + b.y) / 2));
      mesh.rotation.y = Math.atan2(dy, dx);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }

  private clearProjectGroup(): void {
    while (this.projectGroup.children.length > 0) {
      this.projectGroup.remove(this.projectGroup.children[0]);
    }
  }

  private resize(): void {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private animate = (): void => {
    this.rafId = requestAnimationFrame(this.animate);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };
}
