"""Render a Groundwork scene with Blender Cycles, using only files in the render job."""
import json
import math
from pathlib import Path
import random
import sys

import bpy
from mathutils import Vector


def material(name, rgba, roughness):
    result = bpy.data.materials.new(name)
    result.use_nodes = True
    shader = result.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = rgba
    shader.inputs["Roughness"].default_value = roughness
    return result


def make_world(scene, settings):
    world = bpy.data.worlds.new("Groundwork sky")
    scene.world = world
    world.use_nodes = True
    nodes = world.node_tree.nodes
    links = world.node_tree.links
    background = nodes.get("Background")
    night = settings["night"]
    overcast = settings["sky"] == "overcast"
    if night > 0.55 or overcast:
        background.inputs["Color"].default_value = (0.19, 0.27, 0.48, 1) if night > 0.55 else (0.72, 0.78, 0.86, 1)
        background.inputs["Strength"].default_value = 0.13 if night > 0.55 else 0.65
    else:
        sky = nodes.new("ShaderNodeTexSky")
        available = {item.identifier for item in sky.bl_rna.properties["sky_type"].enum_items}
        for mode in ("MULTIPLE_SCATTERING", "NISHITA", "HOSEK_WILKIE"):
            if mode in available:
                sky.sky_type = mode
                break
        direction = Vector(settings["sun"])
        if sky.sky_type in ("MULTIPLE_SCATTERING", "NISHITA"):
            sky.sun_disc = False
            sky.sun_elevation = max(-0.04, math.asin(direction.z))
            sky.sun_rotation = math.atan2(direction.y, direction.x)
            sky.air_density = 1.12
            if hasattr(sky, "dust_density"):
                sky.dust_density = 0.6
            elif hasattr(sky, "aerosol_density"):
                sky.aerosol_density = 0.6
        else:
            sky.sun_direction = direction
        background.inputs["Strength"].default_value = 0.28
        links.new(sky.outputs["Color"], background.inputs["Color"])

    if not overcast and night <= 0.55:
        light = bpy.data.lights.new("Sun", type="SUN")
        light.energy = 2.2 * (1 - 0.7 * night)
        light.angle = math.radians(3.5)
        light.color = settings["sunColor"]
        sun = bpy.data.objects.new("Sun", light)
        scene.collection.objects.link(sun)
        sun.rotation_euler = Vector(settings["sun"]).to_track_quat("Z", "Y").to_euler()

    for fixture in settings["fixtures"]:
        light = bpy.data.lights.new("Landscape light", type="POINT")
        light.energy = fixture["power"]
        light.color = fixture["color"]
        light.shadow_soft_size = 0.1
        object_ = bpy.data.objects.new("Landscape light", light)
        scene.collection.objects.link(object_)
        object_.location = fixture["position"]


def add_grass_detail(scene, settings):
    # Add close-range blade silhouettes only where the scene ray actually touches terrain.
    # Patios, planting beds, paths and buildings naturally mask out the distribution.
    if not settings["grassDetail"]:
        return
    rng = random.Random(4917)
    eye = Vector(settings["eye"])
    forward = Vector(settings["target"]) - eye
    heading = math.atan2(forward.y, forward.x)
    dep = bpy.context.evaluated_depsgraph_get()
    vertices = []
    faces = []
    for _ in range(46_000):
        radius = 15 * math.sqrt(rng.random())
        theta = rng.uniform(-math.pi, math.pi) if settings["panorama"] else heading + rng.uniform(-1.28, 1.28)
        x = eye.x + math.cos(theta) * radius
        y = eye.y + math.sin(theta) * radius
        hit, point, normal, _, surface, _ = scene.ray_cast(dep, Vector((x, y, eye.z + 45)), Vector((0, 0, -1)), distance=110)
        if not hit or not surface.name.startswith("Groundwork terrain") or normal.z < 0.68:
            continue
        for _ in range(2):
            center = point + Vector((rng.uniform(-0.045, 0.045), rng.uniform(-0.045, 0.045), 0.002))
            h = rng.uniform(0.035, 0.088)
            blade = rng.uniform(0.004, 0.010)
            angle = rng.random() * math.tau
            dx, dy = math.cos(angle), math.sin(angle)
            index = len(vertices)
            vertices.extend((center + Vector((-blade * dx, -blade * dy, 0)),
                             center + Vector((blade * dx, blade * dy, 0)),
                             center + Vector((-0.25 * h * dy, 0.25 * h * dx, h))))
            faces.append((index, index + 1, index + 2))
    if not faces:
        return
    mesh = bpy.data.meshes.new("Close grass blades")
    mesh.from_pydata(vertices, [], faces)
    turf = bpy.data.objects.new("Close grass blades", mesh)
    scene.collection.objects.link(turf)
    color = settings["groundColor"]
    for mul in (0.80, 1.08, 1.34):
        mesh.materials.append(material("Grass blade", (color[0] * mul, color[1] * mul, color[2] * mul, 1), 0.83))
    for face in mesh.polygons:
        face.material_index = rng.randrange(3)


def stage(settings, folder):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # Blender applies glTF's Y-up transform when importing.
    bpy.ops.import_scene.gltf(filepath=str(folder / "scene.glb"))
    scene = bpy.context.scene
    make_world(scene, settings)
    add_grass_detail(scene, settings)

    bpy.ops.mesh.primitive_plane_add(size=2400, location=(0, 0, settings["ground"]))
    apron = bpy.context.object
    apron.name = "Distant ground"
    mat = material("Distant ground", (*settings["groundColor"], 1), 0.98)
    apron.data.materials.append(mat)

    data = bpy.data.cameras.new("Groundwork camera")
    camera = bpy.data.objects.new("Groundwork camera", data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.location = settings["eye"]
    camera.rotation_euler = (Vector(settings["target"]) - camera.location).to_track_quat("-Z", "Y").to_euler()
    data.clip_end = 2200
    if settings["panorama"]:
        data.type = "PANO"
        data.panorama_type = "EQUIRECTANGULAR"
        heading = Vector(settings["target"]) - camera.location
        heading.z = 0
        if heading.length < 1e-6:
            heading = Vector((0, 1, 0))
        camera.rotation_euler = heading.to_track_quat("-Z", "Y").to_euler()
    else:
        data.sensor_fit = "VERTICAL"
        data.lens_unit = "FOV"
        data.angle_y = math.radians(settings["fov"])

    scene.render.engine = "CYCLES"
    scene.cycles.samples = settings["samples"]
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 8
    scene.cycles.transparent_max_bounces = 12
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = settings["exposure"]
    scene.render.resolution_x = settings["width"]
    scene.render.resolution_y = settings["height"]
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(folder / "render.png")
    print("Groundwork: rendering", flush=True)
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    job = Path(sys.argv[sys.argv.index("--") + 1])
    with job.open(encoding="utf-8") as handler:
        stage(json.load(handler), job.parent)
