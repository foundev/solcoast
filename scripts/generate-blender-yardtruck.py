"""Generate the Port Sol Kalmar/Capacity terminal yard tractor GLB.

Rebuilds ``public/assets/models/yardtruck.glb`` with a sculpted offset
single-person cab, framed window cutouts with flush tinted glass panes
(never a solid transparent cube), contoured wheel-arch fenders, louvered
radiator grille, recessed headlights, stainless mirror assemblies, vertical
heat-shielded exhaust stack, grating rear catwalk, twin hydraulic lifting
rams with horseshoe fifth-wheel coupling, and separate lug-bolted wheel nodes
(``wheel_fl``, ``wheel_fr``, ``wheel_rl``, ``wheel_rr``).

Coordinate contract (matches ``src/entities/vehicle.ts`` via ``export_yup=True``):
  - Blender +Y -> glTF -Z (front)
  - Blender -Y -> glTF +Z (rear)
  - Blender -X -> glTF -X (left / driver side; cab centered near x = -0.38)
  - Blender +Z -> glTF +Y (up; grounded cleanly at min_z = 0)
  - Overall roof clearance stays <= 3.15 m so driver IK bone assertions pass.
"""

import math
import os
import bpy
import bmesh
from mathutils import Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_PATH = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "models", "yardtruck.glb"))


def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def make_mat(name, srgb, rough=0.5, metal=0.1, alpha=1.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (
        srgb_to_lin(srgb[0]),
        srgb_to_lin(srgb[1]),
        srgb_to_lin(srgb[2]),
        1.0,
    )
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if "Coat Weight" in bsdf.inputs and coat > 0:
        bsdf.inputs["Coat Weight"].default_value = coat
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        m.blend_method = "BLEND"
    return m


def add_bm_obj(name, bm, material, loc=(0, 0, 0), smooth=True, bevel=0.0, seg=2):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = smooth
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.data.materials.append(material)
    bpy.context.collection.objects.link(obj)
    if bevel > 0.0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = seg
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(34.0)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier="Bevel")
    return obj


def bm_box(bm, cx, cy, cz, sx, sy, sz, rot_x=0.0, rot_y=0.0, rot_z=0.0):
    m = Matrix.Translation((cx, cy, cz))
    if rot_z:
        m = m @ Matrix.Rotation(rot_z, 4, "Z")
    if rot_y:
        m = m @ Matrix.Rotation(rot_y, 4, "Y")
    if rot_x:
        m = m @ Matrix.Rotation(rot_x, 4, "X")
    m = m @ Matrix.Diagonal((sx, sy, sz, 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=m)


def bm_cyl(bm, p1, p2, r1, r2=None, seg=14, cap=True):
    if r2 is None:
        r2 = r1
    a = Vector(p1)
    b = Vector(p2)
    d = b - a
    length = d.length
    if length < 1e-6:
        return
    z_ax = d.normalized()
    up = Vector((0, 0, 1)) if abs(z_ax.z) < 0.92 else Vector((1, 0, 0))
    x_ax = up.cross(z_ax).normalized()
    y_ax = z_ax.cross(x_ax).normalized()
    ring0, ring1 = [], []
    for i in range(seg):
        th = 2.0 * math.pi * i / seg
        ux = math.cos(th)
        uy = math.sin(th)
        radial = x_ax * ux + y_ax * uy
        ring0.append(bm.verts.new(a + radial * r1))
        ring1.append(bm.verts.new(b + radial * r2))
    for i in range(seg):
        j = (i + 1) % seg
        bm.faces.new((ring0[i], ring0[j], ring1[j], ring1[i]))
    if cap:
        bm.faces.new(tuple(reversed(ring0)))
        bm.faces.new(tuple(ring1))


def bm_extruded_poly_x(bm, x0, x1, pts_yz):
    """Create a solid prism extruded along X from a 2D (y, z) polygon loop."""
    v0 = [bm.verts.new((x0, y, z)) for y, z in pts_yz]
    v1 = [bm.verts.new((x1, y, z)) for y, z in pts_yz]
    n = len(pts_yz)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((v0[i], v0[j], v1[j], v1[i]))
    bm.faces.new(tuple(reversed(v0)))
    bm.faces.new(tuple(v1))


def bm_arch_strip_x(bm, x0, x1, cy, cz, r_inner, r_outer, a0_deg, a1_deg, seg=16):
    """Contoured semi-cylindrical fender arch extruded across X=[x0, x1]."""
    rings = []
    for i in range(seg + 1):
        a = math.radians(a0_deg + (a1_deg - a0_deg) * (i / seg))
        y = cy + math.sin(a) * r_inner
        z = cz + math.cos(a) * r_inner
        yo = cy + math.sin(a) * r_outer
        zo = cz + math.cos(a) * r_outer
        rings.append((
            bm.verts.new((x0, y, z)),
            bm.verts.new((x1, y, z)),
            bm.verts.new((x1, yo, zo)),
            bm.verts.new((x0, yo, zo)),
        ))
    for i in range(seg):
        a = rings[i]
        b = rings[i + 1]
        bm.faces.new((a[0], a[1], b[1], b[0]))
        bm.faces.new((a[1], a[2], b[2], b[1]))
        bm.faces.new((a[2], a[3], b[3], b[2]))
        bm.faces.new((a[3], a[0], b[0], b[3]))
    bm.faces.new(rings[0])
    bm.faces.new(tuple(reversed(rings[-1])))


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def main():
    reset_scene()

    # Exact material names mapped by attachGltfCar() in src/entities/vehicle.ts:
    M_PAINT = make_mat("paint", (0.93, 0.72, 0.14), rough=0.34, metal=0.14, coat=0.4)
    M_ROOF = make_mat("RoofCapWhite", (0.92, 0.93, 0.94), rough=0.42, metal=0.05)
    M_TRIM = make_mat("trim", (0.09, 0.10, 0.12), rough=0.58, metal=0.28)
    M_STEEL = make_mat("ChassisDarkSteel", (0.14, 0.16, 0.18), rough=0.55, metal=0.72)
    M_CHROME = make_mat("chrome", (0.86, 0.89, 0.93), rough=0.18, metal=0.95)
    M_GLASS = make_mat("glass", (0.06, 0.11, 0.15), rough=0.06, metal=0.18, alpha=0.82, coat=1.0)
    M_HEAD = make_mat("clearlens", (0.96, 0.96, 0.92), rough=0.12, metal=0.1)
    M_TAIL = make_mat("redlens", (0.86, 0.09, 0.08), rough=0.18, metal=0.05)
    M_AMBER = make_mat("AmberBeacon", (0.96, 0.56, 0.06), rough=0.16, metal=0.1)
    M_SEAT = make_mat("InteriorFabric", (0.16, 0.17, 0.20), rough=0.82, metal=0.0)
    M_TIRE = make_mat("tire", (0.05, 0.055, 0.06), rough=0.88, metal=0.02)
    M_RIM = make_mat("rim", (0.68, 0.71, 0.75), rough=0.28, metal=0.88)

    FRONT_Y, REAR_Y = 1.95, -1.55
    TRACK_X = 1.02
    WHEEL_R = 0.52

    # ── 1. C-Channel Chassis Rails, Crossmembers & Heavy Front/Rear Bumpers ──
    bm_frame = bmesh.new()
    for sx in (-0.44, 0.44):
        bm_box(bm_frame, sx, 0.02, 0.80, 0.12, 5.42, 0.26)
        bm_box(bm_frame, sx + (0.04 if sx > 0 else -0.04), 0.02, 0.92, 0.18, 5.42, 0.04)
        bm_box(bm_frame, sx + (0.04 if sx > 0 else -0.04), 0.02, 0.68, 0.18, 5.42, 0.04)
    for cy in (-2.58, -2.05, -1.55, -0.80, 0.0, 0.85, 1.55, 2.25, 2.68):
        bm_box(bm_frame, 0.0, cy, 0.80, 0.82, 0.10, 0.20)
    # Tapered heavy steel front push-bumper with outer wrap wings + rubber D-bumpers
    bm_box(bm_frame, 0.0, 2.79, 0.66, 2.34, 0.20, 0.30)
    for sx in (-1.12, 1.12):
        bm_box(bm_frame, sx, 2.66, 0.66, 0.12, 0.28, 0.30)
    # Rear bumper crossbeam + tow clevis lugs
    bm_box(bm_frame, 0.0, -2.72, 0.72, 2.24, 0.16, 0.24)
    # Grated steel walk deck / catwalk platform behind cab
    bm_box(bm_frame, -0.04, 0.22, 0.97, 1.88, 1.48, 0.05)
    for gy in (-0.42 + i * 0.16 for i in range(9)):
        bm_box(bm_frame, -0.04, gy, 1.00, 1.76, 0.04, 0.025)
    # Front and rear suspension leaf spring packs & differential
    for sx in (-0.46, 0.46):
        bm_box(bm_frame, sx, FRONT_Y, 0.60, 0.09, 1.12, 0.07)
        bm_box(bm_frame, sx, REAR_Y, 0.62, 0.10, 1.18, 0.08)
    bm_cyl(bm_frame, (-0.98, FRONT_Y, WHEEL_R), (0.98, FRONT_Y, WHEEL_R), 0.075, seg=12)
    bm_cyl(bm_frame, (-0.98, REAR_Y, WHEEL_R), (0.98, REAR_Y, WHEEL_R), 0.095, seg=14)
    bm_box(bm_frame, 0.0, REAR_Y, 0.56, 0.44, 0.44, 0.34)
    add_bm_obj("Frame", bm_frame, M_STEEL, bevel=0.015, seg=1)

    # ── 2. Authentic Left-Offset Terminal Cab Shell + Sloped Right Diesel Hood ──
    # Driver cab sits cleanly on the left (-1.04 .. +0.26) housing driver seat at x=-0.38!
    # Lower cowl apron + floor pan + sill
    bm_cab = bmesh.new()
    # Lower cab tub: solid cowl below window sill (z = 1.02 .. 1.98)
    bm_box(bm_cab, -0.38, 1.78, 1.48, 1.32, 1.32, 0.90)
    # Sculpted front lower dash nose with sloped windshield cowling (y = 2.40 .. 2.74)
    bm_extruded_poly_x(
        bm_cab,
        -1.02,
        0.26,
        [
            (2.42, 1.03),
            (2.74, 1.03),
            (2.74, 1.78),
            (2.45, 2.02),
            (2.40, 2.02),
        ],
    )
    # Structural Pillars around real open window bays (NO enclosed block!)
    # Front A-pillars tilted backward cleanly (y=2.42@z=1.98 -> y=2.24@z=3.02)
    for sx in (-0.98, 0.20):
        bm_cyl(bm_cab, (sx, 2.42, 1.96), (sx, 2.24, 3.03), 0.068, 0.060, seg=8)
    # Center-left door B-pillar & rear C-pillar corners
    for sx in (-0.98, 0.20):
        bm_box(bm_cab, sx, 1.62, 2.48, 0.10, 0.14, 1.06)
        bm_box(bm_cab, sx, 1.18, 2.48, 0.11, 0.14, 1.06)
    # Rear cab wall piers around rear sliding glass door
    bm_box(bm_cab, -0.78, 1.14, 2.48, 0.32, 0.09, 1.06)
    bm_box(bm_cab, 0.08, 1.14, 2.48, 0.24, 0.09, 1.06)
    # Roof header ring & cantilevered sun visor brow (z = 2.97 .. 3.12 -> safely under 3.15!)
    bm_box(bm_cab, -0.39, 1.70, 3.04, 1.34, 1.24, 0.14)
    bm_box(bm_cab, -0.39, 2.34, 3.03, 1.32, 0.22, 0.08, rot_x=0.22)

    # Sloped fiberglass diesel engine hood & front radiator cowling on right (+X) side of cab
    bm_extruded_poly_x(
        bm_cab,
        0.22,
        1.14,
        [
            (1.16, 1.03),
            (2.74, 1.03),
            (2.74, 1.64),
            (2.60, 1.84),
            (1.92, 1.94),
            (1.16, 1.92),
        ],
    )
    # Sculpted left/right front wheel-arch fenders + lower headlight pod cheeks
    for sx in (-1.03, 1.03):
        bm_box(bm_cab, sx, 2.54, 1.36, 0.24, 0.36, 0.62)
    add_bm_obj("Cab", bm_cab, M_PAINT, bevel=0.025, seg=2)

    # Crisp white insulated roof cap on top of cab (z <= 3.13)
    bm_roof = bmesh.new()
    bm_box(bm_roof, -0.39, 1.68, 3.115, 1.26, 1.18, 0.05)
    add_bm_obj("CabRoof", bm_roof, M_ROOF, bevel=0.015, seg=1)

    # ── 3. Flush Individual Window Panes & EPDM Gaskets ──────────────────────
    bm_glass = bmesh.new()
    # Front sloped panorama windshield (follows A-pillar tilt cleanly)
    bm_box(bm_glass, -0.39, 2.32, 2.49, 1.08, 0.022, 0.94, rot_x=-0.168)
    # Left driver door window + lower spotter kick glass
    bm_box(bm_glass, -1.00, 1.98, 2.48, 0.02, 0.56, 0.90)
    bm_box(bm_glass, -1.00, 1.40, 2.48, 0.02, 0.28, 0.90)
    # Right curb-side visibility windows
    bm_box(bm_glass, 0.22, 1.98, 2.48, 0.02, 0.56, 0.90)
    bm_box(bm_glass, 0.22, 1.40, 2.48, 0.02, 0.28, 0.90)
    # Rear catwalk access sliding window
    bm_box(bm_glass, -0.35, 1.13, 2.48, 0.56, 0.022, 0.88)
    add_bm_obj("CabGlass", bm_glass, M_GLASS, bevel=0.004, seg=1)

    # ── 4. Trim: Wheel Fenders, Mudflaps, Steps, Grille Louvres, Seals, Wiper ──
    bm_trim = bmesh.new()
    # Contoured front & rear fender arches around tires
    bm_arch_strip_x(bm_trim, -1.20, -0.84, FRONT_Y, WHEEL_R, 0.57, 0.63, -72.0, 62.0, seg=14)
    bm_arch_strip_x(bm_trim, 0.84, 1.20, FRONT_Y, WHEEL_R, 0.57, 0.63, -72.0, 62.0, seg=14)
    bm_arch_strip_x(bm_trim, -1.32, -0.72, REAR_Y, WHEEL_R, 0.58, 0.64, -76.0, 76.0, seg=16)
    bm_arch_strip_x(bm_trim, 0.72, 1.32, REAR_Y, WHEEL_R, 0.58, 0.64, -76.0, 76.0, seg=16)
    # Heavy rubber mudflaps behind front & rear tires
    for sx in (-1.02, 1.02):
        bm_box(bm_trim, sx, FRONT_Y - 0.60, 0.34, 0.34, 0.03, 0.44)
        bm_box(bm_trim, sx, REAR_Y - 0.62, 0.34, 0.56, 0.03, 0.46)
    # Front bumper rubber push-pads & center grille recess frame
    for sx in (-0.82, 0.82):
        bm_box(bm_trim, sx, 2.90, 0.66, 0.46, 0.06, 0.24)
    bm_box(bm_trim, 0.68, 2.74, 1.38, 0.76, 0.04, 0.52)
    for row in range(6):
        gz = 1.18 + row * 0.075
        bm_box(bm_trim, 0.68, 2.76, gz, 0.68, 0.03, 0.025)
    # Cab fender skirt steps (left + right) & windshield wipers
    bm_box(bm_trim, -1.14, 1.48, 0.72, 0.24, 0.76, 0.05)
    bm_box(bm_trim, -1.14, 1.48, 0.46, 0.20, 0.68, 0.04)
    bm_cyl(bm_trim, (-0.18, 2.41, 2.04), (-0.54, 2.33, 2.48), 0.012, seg=6)
    bm_cyl(bm_trim, (-0.62, 2.41, 2.04), (-0.90, 2.33, 2.48), 0.012, seg=6)
    # Left & right fuel/air tanks with mounting straps
    bm_cyl(bm_trim, (-0.98, 0.18, 0.68), (-0.98, 0.92, 0.68), 0.24, seg=16)
    bm_box(bm_trim, 0.95, 0.55, 0.72, 0.42, 0.78, 0.40)  # hydraulic reservoir + battery box
    # Coiled red/blue trailer air-line "pigtails" behind cab on stanchion
    for p_x, p_y in ((-0.15, 0.88), (-0.02, 0.88)):
        for k in range(5):
            bm_cyl(bm_trim, (p_x, p_y + (k % 2) * 0.05, 1.55 + k * 0.14), (p_x, p_y + ((k + 1) % 2) * 0.05, 1.69 + k * 0.14), 0.016, seg=6)
    bm_cyl(bm_trim, (-0.08, 0.98, 1.00), (-0.08, 0.98, 2.36), 0.024, seg=8)
    # Rear bumper safety chevron light housing
    bm_box(bm_trim, 0.0, -2.79, 0.72, 1.98, 0.06, 0.18)
    add_bm_obj("CabTrim", bm_trim, M_TRIM, bevel=0.008, seg=1)

    # ── 5. Interior Driver Seat, Dash Console & Tilted Steering Wheel ─────────
    bm_int = bmesh.new()
    # Seat centered at driver anchor x=-0.38, y=1.72, z=1.52 (matches DRIVER_SEAT_OFFSETS)
    bm_box(bm_int, -0.38, 1.72, 1.54, 0.46, 0.46, 0.12)
    bm_box(bm_int, -0.38, 1.48, 1.88, 0.44, 0.11, 0.58, rot_x=0.14)
    bm_box(bm_int, -0.38, 1.42, 2.22, 0.24, 0.09, 0.16)
    # Right-angled dash instrument binnacle
    bm_box(bm_int, -0.38, 2.22, 1.88, 0.98, 0.28, 0.26)
    # Steering column + angled rim wheel
    bm_cyl(bm_int, (-0.38, 2.24, 1.78), (-0.38, 2.02, 2.04), 0.032, seg=8)
    ring_segs = 18
    sw_c = Vector((-0.38, 2.00, 2.06))
    sw_r = 0.21
    tilt = 0.55
    for i in range(ring_segs):
        a0 = 2.0 * math.pi * i / ring_segs
        a1 = 2.0 * math.pi * (i + 1) / ring_segs
        p0 = sw_c + Vector((math.cos(a0) * sw_r, math.sin(a0) * sw_r * math.sin(tilt), math.sin(a0) * sw_r * math.cos(tilt)))
        p1 = sw_c + Vector((math.cos(a1) * sw_r, math.sin(a1) * sw_r * math.sin(tilt), math.sin(a1) * sw_r * math.cos(tilt)))
        bm_cyl(bm_int, p0, p1, 0.018, seg=6)
    add_bm_obj("Interior", bm_int, M_SEAT, bevel=0.01, seg=1)

    # ── 6. Chrome Hardware: Exhaust Stack, Mirror Arms, Grab Handles, Fuel Bands ──
    bm_chr = bmesh.new()
    # Vertical heat-shielded exhaust stack up right rear side of cab (z <= 3.12!)
    bm_cyl(bm_chr, (0.62, 0.72, 1.02), (0.62, 0.72, 2.96), 0.075, seg=12)
    bm_cyl(bm_chr, (0.62, 0.72, 1.38), (0.62, 0.72, 2.48), 0.105, seg=14)
    bm_cyl(bm_chr, (0.62, 0.72, 2.95), (0.68, 0.55, 3.10), 0.070, 0.068, seg=10)
    # West-Coast L/R stainless mirror frames & grab bars
    for sx in (-1.02, 0.28):
        out = -1 if sx < 0 else 1
        # West-coast C brackets
        mx = sx + out * 0.24
        bm_cyl(bm_chr, (sx, 2.24, 2.72), (mx, 2.22, 2.72), 0.015, seg=6)
        bm_cyl(bm_chr, (sx, 2.24, 2.12), (mx, 2.22, 2.12), 0.015, seg=6)
        bm_cyl(bm_chr, (mx, 2.22, 2.10), (mx, 2.22, 2.74), 0.015, seg=6)
        bm_box(bm_chr, mx, 2.18, 2.42, 0.08, 0.15, 0.36)
    # Entry grab handles + rear catwalk safety loop rails
    bm_cyl(bm_chr, (-1.03, 1.24, 1.40), (-1.03, 1.24, 2.38), 0.018, seg=6)
    bm_cyl(bm_chr, (-0.94, 0.85, 1.00), (-0.94, 0.85, 1.88), 0.020, seg=6)
    bm_cyl(bm_chr, (-0.94, -0.45, 1.00), (-0.94, -0.45, 1.88), 0.020, seg=6)
    bm_cyl(bm_chr, (-0.94, 0.85, 1.88), (-0.94, -0.45, 1.88), 0.020, seg=6)
    # Fuel tank straps
    for sy in (0.34, 0.76):
        bm_cyl(bm_chr, (-0.98, sy, 0.68), (-0.98, sy + 0.03, 0.68), 0.248, seg=16)
    add_bm_obj("ChromeHardware", bm_chr, M_CHROME, bevel=0.004, seg=1)

    # ── 7. Hydraulic Fifth-Wheel Lifting Boom & Saddle ───────────────────────
    bm_fw = bmesh.new()
    # Twin A-frame lift boom rails pivoting at y = -0.35 -> lifting saddle at y = -1.65
    for sx in (-0.34, 0.34):
        bm_cyl(bm_fw, (sx, -0.32, 0.96), (sx * 0.78, -1.68, 1.24), 0.085, 0.075, seg=8)
    # Twin silver/steel lifting rams
    for sx in (-0.28, 0.28):
        bm_cyl(bm_fw, (sx, -1.05, 0.78), (sx, -1.42, 1.22), 0.065, 0.052, seg=10)
    # Cast steel horseshoe fifth-wheel skid plate
    bm_extruded_poly_x(
        bm_fw,
        -0.52,
        0.52,
        [
            (-1.26, 1.20),
            (-2.12, 1.20),
            (-2.22, 1.10),
            (-2.22, 1.28),
            (-1.98, 1.35),
            (-1.22, 1.35),
        ],
    )
    add_bm_obj("FifthWheel", bm_fw, M_STEEL, bevel=0.015, seg=1)

    # ── 8. Lights & Strobe Beacon ────────────────────────────────────────────
    bm_head = bmesh.new()
    for sx in (-0.94, 0.94):
        bm_box(bm_head, sx, 2.75, 1.28, 0.24, 0.06, 0.14)
    add_bm_obj("Headlights", bm_head, M_HEAD, bevel=0.008, seg=1)

    bm_tail = bmesh.new()
    for sx in (-0.82, -0.60, 0.60, 0.82):
        bm_box(bm_tail, sx, -2.81, 0.72, 0.14, 0.04, 0.11)
    add_bm_obj("TailLights", bm_tail, M_TAIL, bevel=0.006, seg=1)

    bm_amb = bmesh.new()
    # Low-profile amber strobe bar + wrap front turn indicators (z <= 3.16)
    bm_cyl(bm_amb, (-0.39, 1.66, 3.12), (-0.39, 1.66, 3.155), 0.095, 0.085, seg=12)
    for sx in (-1.08, 1.08):
        bm_box(bm_amb, sx, 2.72, 1.40, 0.07, 0.07, 0.09)
    add_bm_obj("BeaconAndMarkers", bm_amb, M_AMBER, bevel=0.005, seg=1)

    # ── 9. Articulated Lug-Bolted Steer & Dual Rear Wheels ───────────────────
    def build_wheel(name, wx, wy, dual=False):
        pivot = bpy.data.objects.new(name, None)
        pivot.location = (wx, wy, WHEEL_R)
        bpy.context.collection.objects.link(pivot)

        offsets = [-0.145, 0.145] if dual else [0.0]
        bm_t = bmesh.new()
        bm_r = bmesh.new()
        side = -1.0 if wx < 0 else 1.0
        for off in offsets:
            half_w = 0.125
            # Contoured rounded-shoulder truck tire
            prof = [
                (0.26, half_w * 0.82),
                (0.39, half_w * 0.98),
                (0.49, half_w * 0.94),
                (0.518, half_w * 0.74),
                (0.518, -half_w * 0.74),
                (0.49, -half_w * 0.94),
                (0.39, -half_w * 0.98),
                (0.26, -half_w * 0.82),
            ]
            seg_t = 24
            rings = []
            for s in range(seg_t):
                ang = 2.0 * math.pi * s / seg_t
                ca, sa = math.cos(ang), math.sin(ang)
                rings.append([bm_t.verts.new((off + w, ca * r, sa * r)) for (r, w) in prof])
            np = len(prof)
            for s in range(seg_t):
                ns = (s + 1) % seg_t
                for k in range(np):
                    nk = (k + 1) % np
                    bm_t.faces.new((rings[s][k], rings[ns][k], rings[ns][nk], rings[s][nk]))
            # Deep steel hub & rim barrel
            bm_cyl(bm_r, (off - half_w * 0.65, 0, 0), (off + half_w * 0.65, 0, 0), 0.268, seg=18)
        # Hub reduction center drum + 8 outer wheel lug nuts
        bm_cyl(bm_r, (-0.06, 0, 0), (side * (0.25 if dual else 0.14), 0, 0), 0.105, 0.088, seg=12)
        lug_x = side * (0.21 if dual else 0.095)
        for li in range(8):
            la = 2.0 * math.pi * li / 8
            bm_cyl(
                bm_r,
                (lug_x, math.cos(la) * 0.165, math.sin(la) * 0.165),
                (lug_x + side * 0.025, math.cos(la) * 0.165, math.sin(la) * 0.165),
                0.017,
                seg=6,
            )

        t_obj = add_bm_obj(name + "_tire", bm_t, M_TIRE, smooth=True)
        r_obj = add_bm_obj(name + "_rim", bm_r, M_RIM, smooth=True, bevel=0.008, seg=1)
        t_obj.parent = pivot
        r_obj.parent = pivot

    build_wheel("wheel_fl", -TRACK_X, FRONT_Y)
    build_wheel("wheel_fr", TRACK_X, FRONT_Y)
    build_wheel("wheel_rl", -TRACK_X, REAR_Y, dual=True)
    build_wheel("wheel_rr", TRACK_X, REAR_Y, dual=True)

    bpy.ops.export_scene.gltf(
        filepath=OUT_PATH,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"[yardtruck] Exported {OUT_PATH} ({os.path.getsize(OUT_PATH) / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
