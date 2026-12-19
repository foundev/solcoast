"""
Sol Coast — High-Detail Blender Stackable Architectural Building Kit Generator (20 Socioeconomic Archetypes)

Generates 20 bespoke, sculpted, beveled, vertex-AO-baked GLB architectural kits in
`public/assets/buildings/` covering every real Miami socioeconomic stratum:

  Art Deco Historic District (Ocean Drive):
    1. kit_artdeco_ziggurat.glb       — Stepped 1930s Art Deco boutique hotel w/ fluted piers & striped awnings
    2. kit_artdeco_streamline.glb     — Curved Streamline Moderne rounded-corner hotel w/ eyebrows & portholes
    3. kit_artdeco_tripartite.glb     — Classic 3-bay Art Deco apartment hotel w/ pediment & Juliet balconies
  Financial Skyline (Downtown Biscayne / Brickell):
    4. kit_skyscraper_stepped.glb     — Curtain-wall glass tower w/ 3D mullions, setback terrace & cooling towers
    5. kit_skyscraper_slanted.glb     — Chamfered diagonal-crown tower w/ sun louvers & granite arcade
    6. kit_skyscraper_cantilever.glb  — Cantilevered corporate tower w/ recessed sky-gardens & V-columns
  Oceanfront Luxury Condos (North Beach / Sunny Isles):
    7. kit_resort_wave.glb            — Sculpted sinusoidal curved wave-balcony resort tower
    8. kit_resort_terrace.glb         — Cascading stepped terrace oceanfront condo w/ travertine podium
  Historic Mediterranean & Middle-Class Suburbs (Coral Heights / Coconut Grove / North Highlands):
    9. kit_med_courtyard.glb          — Spanish Revival arched arcade, louvered shutters, rafter tails & barrel tile
   10. kit_med_belvedere.glb          — Coral Gables corner belvedere tower w/ arched belfry & clay hip roof
   11. kit_suburb_bungalow.glb        — 1960s Miami CBS stucco suburban home/duplex w/ hip shingle roof & porch
   12. kit_suburb_ranch.glb           — Florida middle-class split-level ranch house w/ garage, shutters & eaves
  Ultra-Wealthy Modernist Mansions (Sunset Hills / Key Sol / Starlight Key / Emerald Cay):
   13. kit_villa_modern.glb           — Star Island cantilevered limestone & teak mansion w/ brise-soleil louvers
   14. kit_villa_terrace.glb          — Contemporary tiered luxury estate w/ rooftop plunge pool & cedar soffits
  Midtown Nightlife (Neon Strip):
   15. kit_club_lounge.glb            — Honed basalt & brushed-bronze architectural lounge w/ rooftop pergola
  Gritty Industrial & Street-Art District (Wynwood Arts):
   16. kit_wynwood_gallery.glb        — Weathered brick warehouse w/ roll-up bays, ductwork & sawtooth skylights
   17. kit_wynwood_loft.glb           — Adaptive-reuse brick/concrete loft w/ steel fire escape & roof water tank
  Working-Class Barrios & Distressed Urban Slums (Everglade Edge / West Palmetto / Port Sol Edge):
   18. kit_slum_tenement.glb          — 3-story weathered CBS walk-up w/ exterior walkways, window ACs & bars
   19. kit_slum_bodega.glb            — Gritty corner bodega / tire shop w/ security shutters & corrugated awning
   20. kit_slum_projects.glb          — Low-income concrete breeze-block apartments w/ shadow-block stair screen

STACKABLE LAYOUT: kits are no longer one fixed-height shell stretched to every lot (which
distorted windows and storeys 0.5x-3x). Each GLB holds three footprint variants (24x24 standard,
13x22 narrow, 48x48 large block), and each variant is split into stacking segments:
ground (foundation + street level), floor0 / floor1 (two alternating typical storeys), crown
(roofline + rooftop package) and an optional low cap. The root extras carry
nativeWidth/Height/Depth plus groundHeight / storyHeight / crownHeight / capHeight / maxFloors;
cityBuilder picks the nearest variant and stacks ground + N storeys + crown to each building's
real height. The ground segment keeps deep hillside foundations (minY <= -4.5m) and y in
[-0.2, 3.3] within halfExtent + 0.30m. Metric triplanar UVs; per-vertex AO + grime in COLOR_0.

Run:   blender --background --python scripts/generate-blender-building-kit.py [-- --only kit_a,kit_b]
Then:  node scripts/compress-building-kits.mjs   (meshopt + quantization, ~70% smaller)

Run:
  blender --background --python scripts/generate-blender-building-kit.py
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "buildings"))
os.makedirs(OUT_DIR, exist_ok=True)


# ─── Semantic Material Presets ────────────────────────────────────────────────
MATERIAL_DEFS = {
    "PBR_Plaster_Wall":     dict(color=(0.88, 0.85, 0.80), metallic=0.02, roughness=0.84),
    "PBR_Plaster_Trim":     dict(color=(0.93, 0.91, 0.86), metallic=0.02, roughness=0.76),
    "PBR_Accent_Trim":      dict(color=(0.74, 0.56, 0.52), metallic=0.05, roughness=0.68),
    "PBR_Concrete_Base":    dict(color=(0.56, 0.57, 0.59), metallic=0.04, roughness=0.88),
    "PBR_Concrete_Dark":    dict(color=(0.18, 0.20, 0.24), metallic=0.14, roughness=0.74),
    "PBR_Brick_Wall":       dict(color=(0.58, 0.34, 0.26), metallic=0.03, roughness=0.88),
    "PBR_Terracotta_Roof":  dict(color=(0.68, 0.32, 0.19), metallic=0.03, roughness=0.80),
    "PBR_Marble_Trim":      dict(color=(0.90, 0.88, 0.82), metallic=0.05, roughness=0.46),
    "PBR_Wood_Cedar":       dict(color=(0.48, 0.30, 0.17), metallic=0.03, roughness=0.74),
    "Roof_Membrane":        dict(color=(0.30, 0.31, 0.33), metallic=0.04, roughness=0.92),
    "Metal_Dark":           dict(color=(0.12, 0.14, 0.17), metallic=0.72, roughness=0.36),
    "Metal_Hvac":           dict(color=(0.48, 0.51, 0.55), metallic=0.45, roughness=0.62),
    "Glass_Window_Dark":    dict(color=(0.10, 0.18, 0.26), metallic=0.35, roughness=0.06),
    "Glass_Window_Lit":     dict(color=(0.28, 0.36, 0.44), metallic=0.22, roughness=0.08, emissive=(1.0, 0.82, 0.55)),
    "Glass_Window_CoolLit": dict(color=(0.26, 0.38, 0.48), metallic=0.24, roughness=0.08, emissive=(0.74, 0.90, 1.0)),
    "Glass_Storefront":     dict(color=(0.16, 0.23, 0.30), metallic=0.28, roughness=0.06, emissive=(0.96, 0.80, 0.54)),
    "Glass_Balcony":        dict(color=(0.28, 0.48, 0.58), metallic=0.18, roughness=0.08, alpha=0.52),
    "Pool_Water":           dict(color=(0.10, 0.68, 0.78), metallic=0.04, roughness=0.07, emissive=(0.04, 0.34, 0.42)),
    "Neon_Accent":          dict(color=(0.92, 0.46, 0.62), metallic=0.10, roughness=0.22, emissive=(0.92, 0.46, 0.62)),
    # New socioeconomic & weathered architectural materials
    "PBR_Weathered_Stucco": dict(color=(0.68, 0.64, 0.56), metallic=0.02, roughness=0.92),
    "PBR_Corrugated_Metal": dict(color=(0.44, 0.46, 0.48), metallic=0.62, roughness=0.58),
    "PBR_Awning_Fabric":    dict(color=(0.18, 0.36, 0.34), metallic=0.02, roughness=0.86),
    "PBR_Rust_Metal":       dict(color=(0.36, 0.20, 0.14), metallic=0.52, roughness=0.78),
    "PBR_Shingle_Roof":     dict(color=(0.26, 0.25, 0.24), metallic=0.03, roughness=0.90),
    "Glass_Window_Barred":  dict(color=(0.14, 0.17, 0.20), metallic=0.24, roughness=0.18, emissive=(0.88, 0.72, 0.44)),
}


def hash2(a, b):
    n = math.sin(a * 127.1 + b * 311.7) * 43758.5453123
    return n - math.floor(n)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_blender_mat(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    d = MATERIAL_DEFS[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*d["color"], 1.0)
    bsdf.inputs["Metallic"].default_value = d["metallic"]
    bsdf.inputs["Roughness"].default_value = d["roughness"]
    if "emissive" in d and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*d["emissive"], 1.0)
        bsdf.inputs["Emission Strength"].default_value = 0.25
    if "alpha" in d:
        bsdf.inputs["Alpha"].default_value = d["alpha"]
        try:
            mat.blend_method = "BLEND"
        except AttributeError:
            pass  # Blender 5.x: alpha comes from the Principled BSDF alone
    return mat


class KitBuilder:
    """
    Constructs a multi-material architectural building in Three.js-friendly coordinates
    (passed as X=right, Y=up, Z=front; converted automatically to Blender Z-up before export
    so glTF export_yup=True lands back at exact Three.js X, Y, Z!).
    """

    def __init__(self, name, w, h, d, grit=0.15):
        self.name = name
        self.w = float(w)
        self.h = float(h)
        self.d = float(d)
        # Socioeconomic weathering factor: 0.08 = pristine luxury, 0.20 = urban/suburb, 0.55 = distressed slum
        self.grit = float(grit)
        # Geometry is collected per (footprint variant, stacking segment, material) so the game can
        # stack one ground floor + N repeated storeys + a crown at each building's real size.
        self.bms = {}  # (variant, segment, matName) -> bmesh
        self.overhangs = {}  # variant -> list of (y_bottom, minX, maxX, minZ, maxZ) for baked AO
        self.cur_v = 0
        self.cur_seg = "ground"
        self.variants = {}  # variant -> (w, d)
        self.segments = {}  # (variant, segment) -> y0 (reference height the segment is authored at)
        self.stack = {}  # groundH / storyH / crownH / capH metadata written to the root node

    def begin(self, variant, segment, y0, w, d):
        self.cur_v = variant
        self.cur_seg = segment
        self.variants[variant] = (float(w), float(d))
        self.segments[(variant, segment)] = float(y0)

    def _bm(self, mat_name):
        if mat_name not in MATERIAL_DEFS:
            raise KeyError(f"Unknown material {mat_name}")
        key = (self.cur_v, self.cur_seg, mat_name)
        bm = self.bms.get(key)
        if bm is None:
            bm = bmesh.new()
            self.bms[key] = bm
        return bm

    @staticmethod
    def _to_bl(x, y, z):
        # Three.js (x, y_up, z_fwd) -> Blender (x, -z, y_up)
        # When glTF exporter runs with export_yup=True, Blender (bx, by, bz) -> glTF (bx, bz, -by) = (x, y, z)!
        return Vector((x, -z, y))

    def record_overhang(self, y_bottom, cx, cz, w, d):
        self.overhangs.setdefault(self.cur_v, []).append(
            (y_bottom, cx - w * 0.5, cx + w * 0.5, cz - d * 0.5, cz + d * 0.5)
        )

    def pier_run(self, mat_name, w, d, x, z, y0, y1):
        """A vertical pier/pylon slice limited to the current segment's height range."""
        if y1 - y0 > 0.01:
            self.box(mat_name, w, y1 - y0, d, x, (y0 + y1) * 0.5, z)

    def box(self, mat_name, w, h, d, x, y, z, rx=0.0, ry=0.0, rz=0.0, bevel=0.0, uv_tile=4.0):
        if w <= 0.004 or h <= 0.004 or d <= 0.004:
            return
        tmp = bmesh.new()
        bmesh.ops.create_cube(tmp, size=1.0)
        bmesh.ops.scale(tmp, vec=(w, d, h), verts=tmp.verts)
        # Skip sub-pixel edge bevels on architectural building kits so vertex buffers stay light for mobile Safari!
        _ = bevel
        # Apply rotations in Three.js convention -> Blender
        rot_mat = Matrix.Identity(4)
        if ry:
            rot_mat = Matrix.Rotation(ry, 4, "Z") @ rot_mat
        if rx:
            rot_mat = Matrix.Rotation(rx, 4, "X") @ rot_mat
        if rz:
            rot_mat = Matrix.Rotation(-rz, 4, "Y") @ rot_mat
        pos_bl = self._to_bl(x, y, z)
        xform = Matrix.Translation(pos_bl) @ rot_mat
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
        self._merge_tmp(mat_name, tmp, uv_tile=uv_tile)
        tmp.free()

    def cyl(self, mat_name, r_top, r_bot, h, segs, x, y, z, rx=0.0, ry=0.0, rz=0.0, uv_tile=3.0):
        if h <= 0.004 or (r_top <= 0.001 and r_bot <= 0.001):
            return
        tmp = bmesh.new()
        bmesh.ops.create_cone(
            tmp,
            cap_ends=True,
            cap_tris=False,
            segments=segs,
            radius1=r_bot,
            radius2=r_top,
            depth=h,
        )
        rot_mat = Matrix.Identity(4)
        if ry:
            rot_mat = Matrix.Rotation(ry, 4, "Z") @ rot_mat
        if rx:
            rot_mat = Matrix.Rotation(rx, 4, "X") @ rot_mat
        if rz:
            rot_mat = Matrix.Rotation(-rz, 4, "Y") @ rot_mat
        xform = Matrix.Translation(self._to_bl(x, y, z)) @ rot_mat
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
        self._merge_tmp(mat_name, tmp, uv_tile=uv_tile)
        tmp.free()

    def quad(self, mat_name, sw, sh, axis, sign, x, y, z, uv_tile=2.0):
        """Outward-facing single quad with clean 0..sw/tile, 0..sh/tile UVs (ideal for window parallax!)."""
        if sw <= 0.004 or sh <= 0.004:
            return
        bm = self._bm(mat_name)
        uv_layer = bm.loops.layers.uv.verify()
        hw, hh = sw * 0.5, sh * 0.5
        if axis == "z":
            if sign > 0:
                pts = [(x - hw, y - hh, z), (x + hw, y - hh, z), (x + hw, y + hh, z), (x - hw, y + hh, z)]
            else:
                pts = [(x + hw, y - hh, z), (x - hw, y - hh, z), (x - hw, y + hh, z), (x + hw, y + hh, z)]
        else:
            if sign > 0:
                pts = [(x, y - hh, z + hw), (x, y - hh, z - hw), (x, y + hh, z - hw), (x, y + hh, z + hw)]
            else:
                pts = [(x, y - hh, z - hw), (x, y - hh, z + hw), (x, y + hh, z + hw), (x, y + hh, z - hw)]
        verts = [bm.verts.new(self._to_bl(*p)) for p in pts]
        face = bm.faces.new(verts)
        # Store clean per-window 0..1 UVs on glass materials so the Interior Parallax Shader maps 1 room per window!
        is_glass = mat_name.startswith("Glass_")
        su = 1.0 if is_glass else sw / uv_tile
        sv = 1.0 if is_glass else sh / uv_tile
        uvs = [(0.0, 0.0), (su, 0.0), (su, sv), (0.0, sv)]
        for loop, uv in zip(face.loops, uvs):
            loop[uv_layer].uv = uv

    def extruded_poly(self, mat_name, pts_xz, y_bot, height, uv_tile=4.0, smooth=False):
        """Extrudes a 2D (x, z) polygon vertically from y_bot to y_bot + height."""
        if len(pts_xz) < 3 or height <= 0.004:
            return
        tmp = bmesh.new()
        verts = [tmp.verts.new(self._to_bl(px, y_bot, pz)) for (px, pz) in pts_xz]
        try:
            face = tmp.faces.new(verts)
        except ValueError:
            tmp.free()
            return
        res = bmesh.ops.extrude_face_region(tmp, geom=[face])
        ext_verts = [g for g in res["geom"] if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.translate(tmp, verts=ext_verts, vec=(0.0, 0.0, height))
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        self._merge_tmp(mat_name, tmp, uv_tile=uv_tile, smooth=smooth)
        tmp.free()

    def rounded_slab(self, mat_name, w, d, h, y_center, radius, segs=6, ox=0.0, oz=0.0, uv_tile=4.0):
        """Streamline Moderne rounded-corner slab."""
        r = min(radius, w * 0.45, d * 0.45)
        hw = w * 0.5 - r
        hd = d * 0.5 - r
        pts = []
        corners = [
            (ox + hw, oz + hd, 0.0),
            (ox - hw, oz + hd, math.pi * 0.5),
            (ox - hw, oz - hd, math.pi),
            (ox + hw, oz - hd, math.pi * 1.5),
        ]
        for cx, cz, a0 in corners:
            for i in range(segs + 1):
                a = a0 + (i / segs) * (math.pi * 0.5)
                pts.append((cx + math.cos(a) * r, cz + math.sin(a) * r))
        self.extruded_poly(mat_name, pts, y_center - h * 0.5, h, uv_tile=uv_tile, smooth=True)

    def wave_slab(self, mat_name, w, d, h, y_center, amp, phase, segs_per_side=12, ox=0.0, oz=0.0):
        """Sculpted sinusoidal Miami oceanfront wave-balcony slab!"""
        pts = []
        hw, hd = w * 0.5, d * 0.5
        # +Z edge (left -> right)
        for i in range(segs_per_side):
            t = i / segs_per_side
            x = ox - hw + t * w
            z = oz + hd + math.sin(t * math.pi * 2.0 + phase) * amp
            pts.append((x, z))
        # +X edge (front -> back)
        for i in range(segs_per_side):
            t = i / segs_per_side
            z = oz + hd - t * d
            x = ox + hw + math.sin(t * math.pi * 2.0 + phase + 1.1) * amp
            pts.append((x, z))
        # -Z edge (right -> left)
        for i in range(segs_per_side):
            t = i / segs_per_side
            x = ox + hw - t * w
            z = oz - hd - math.sin(t * math.pi * 2.0 + phase + 0.5) * amp
            pts.append((x, z))
        # -X edge (back -> front)
        for i in range(segs_per_side):
            t = i / segs_per_side
            z = oz - hd + t * d
            x = ox - hw - math.sin(t * math.pi * 2.0 + phase + 1.6) * amp
            pts.append((x, z))
        self.extruded_poly(mat_name, pts, y_center - h * 0.5, h, uv_tile=4.0, smooth=True)
        return pts

    def wave_railing(self, mat_name, pts_xz, y_bot, height, thick=0.07):
        """Thin perimeter ribbon railing following a curved wave slab contour."""
        n = len(pts_xz)
        for i in range(n):
            p0 = pts_xz[i]
            p1 = pts_xz[(i + 1) % n]
            dx, dz = p1[0] - p0[0], p1[1] - p0[1]
            seg_len = math.hypot(dx, dz)
            if seg_len < 0.05:
                continue
            mx, mz = (p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5
            # Pull slightly inward toward (0,0)
            in_len = math.hypot(mx, mz) or 1.0
            mx -= (mx / in_len) * 0.12
            mz -= (mz / in_len) * 0.12
            ang = math.atan2(-dz, dx)
            self.box(mat_name, seg_len + 0.04, height, thick, mx, y_bot + height * 0.5, mz, ry=ang)

    def hollow_perimeter(self, mat_name, w, d, h, thick, y_center, ox=0.0, oz=0.0, bevel=0.0):
        hw, hd = w * 0.5, d * 0.5
        inner_d = max(0.05, d - thick * 2.0)
        self.box(mat_name, w, h, thick, ox, y_center, oz + hd - thick * 0.5, bevel=bevel)
        self.box(mat_name, w, h, thick, ox, y_center, oz - hd + thick * 0.5, bevel=bevel)
        self.box(mat_name, thick, h, inner_d, ox + hw - thick * 0.5, y_center, oz, bevel=bevel)
        self.box(mat_name, thick, h, inner_d, ox - hw + thick * 0.5, y_center, oz, bevel=bevel)

    def foundation(self, w, d, depth=4.8, mat_name="PBR_Concrete_Base"):
        self.box(mat_name, w + 0.04, depth, d + 0.04, 0.0, -depth * 0.5 + 0.04, 0.0, uv_tile=4.5)

    def hipped_roof(self, mat_name, w, d, y_base, roof_h, overhang=0.85, ox=0.0, oz=0.0, rafter_mat=None):
        """4-slope hipped roof with overhanging eaves, dark shaded soffit, ridge cap & optional cedar rafter tails!"""
        ew = w + overhang * 2.0
        ed = d + overhang * 2.0
        hw, hd = ew * 0.5, ed * 0.5
        ridge_x = ew >= ed
        half_r = max(0.3, abs(ew - ed) * 0.42)
        if ridge_x:
            rA = self._to_bl(ox - half_r, y_base + roof_h, oz)
            rB = self._to_bl(ox + half_r, y_base + roof_h, oz)
        else:
            rA = self._to_bl(ox, y_base + roof_h, oz - half_r)
            rB = self._to_bl(ox, y_base + roof_h, oz + half_r)
        fl = self._to_bl(ox - hw, y_base, oz + hd)
        fr = self._to_bl(ox + hw, y_base, oz + hd)
        br = self._to_bl(ox + hw, y_base, oz - hd)
        bl = self._to_bl(ox - hw, y_base, oz - hd)

        tmp = bmesh.new()
        v_fl = tmp.verts.new(fl)
        v_fr = tmp.verts.new(fr)
        v_br = tmp.verts.new(br)
        v_bl = tmp.verts.new(bl)
        v_rA = tmp.verts.new(rA)
        v_rB = tmp.verts.new(rB)
        if ridge_x:
            tmp.faces.new((v_fl, v_fr, v_rB, v_rA))
            tmp.faces.new((v_br, v_bl, v_rA, v_rB))
            tmp.faces.new((v_fr, v_br, v_rB))
            tmp.faces.new((v_bl, v_fl, v_rA))
        else:
            tmp.faces.new((v_fr, v_br, v_rA, v_rB))
            tmp.faces.new((v_bl, v_fl, v_rB, v_rA))
            tmp.faces.new((v_fl, v_fr, v_rB))
            tmp.faces.new((v_br, v_bl, v_rA))
        tmp.faces.new((v_fl, v_bl, v_br, v_fr))
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        self._merge_tmp(mat_name, tmp, uv_tile=3.6)
        tmp.free()

        self.record_overhang(y_base, ox, oz, ew, ed)

        # Ridge cap beam + fascia edge trim
        if ridge_x:
            self.box(mat_name, half_r * 2.0 + 0.35, 0.24, 0.32, ox, y_base + roof_h + 0.06, oz, bevel=0.05)
        else:
            self.box(mat_name, 0.32, 0.24, half_r * 2.0 + 0.35, ox, y_base + roof_h + 0.06, oz, bevel=0.05)
        if rafter_mat:
            # Exposed Mediterranean/Florida rafter tails peeking under eaves!
            step = 1.15
            nx = max(3, int(w / step))
            for i in range(nx + 1):
                rx = ox - w * 0.46 + (w * 0.92) * (i / nx)
                for sz in (-1, 1):
                    self.box(rafter_mat, 0.11, 0.16, overhang + 0.15, rx, y_base - 0.10, oz + sz * (d * 0.5 + overhang * 0.45))
            nz = max(3, int(d / step))
            for i in range(nz + 1):
                rz = oz - d * 0.46 + (d * 0.92) * (i / nz)
                for sx in (-1, 1):
                    self.box(rafter_mat, overhang + 0.15, 0.16, 0.11, ox + sx * (w * 0.5 + overhang * 0.45), y_base - 0.10, rz)

    def sloped_awning(self, mat_name, span, depth, y_top, axis, sign, x, z, frame_mat="Metal_Dark"):
        """Sloped architectural café / storefront canvas or corrugated awning (strictly y >= 3.40m headroom!)."""
        tilt = 0.34
        drop = depth * math.sin(tilt)
        y_top = max(y_top, 3.42 + drop + 0.20)
        y_mid = y_top - drop * 0.5
        if axis == "z":
            self.box(mat_name, span, 0.07, depth, x, y_mid, z + sign * depth * 0.48, rx=sign * tilt, bevel=0.01)
            # Front valance skirt
            self.box(mat_name, span, 0.18, 0.05, x, y_top - drop - 0.08, z + sign * depth * 0.92)
            # Support brackets
            for u in (-span * 0.42, span * 0.42):
                self.box(frame_mat, 0.05, 0.05, depth * 0.85, x + u, y_top - drop * 0.72, z + sign * depth * 0.44)
        else:
            self.box(mat_name, depth, 0.07, span, x + sign * depth * 0.48, y_mid, z, rz=-sign * tilt, bevel=0.01)
            self.box(mat_name, 0.05, 0.18, span, x + sign * depth * 0.92, y_top - drop - 0.08, z)
            for u in (-span * 0.42, span * 0.42):
                self.box(frame_mat, depth * 0.85, 0.05, 0.05, x + sign * depth * 0.44, y_top - drop * 0.72, z + u)

    def window_ac_unit(self, axis, sign, x, y, z):
        """Gritty Miami window-mounted AC unit jutting out with louvered vent grille & rust bracket!"""
        if axis == "z":
            self.box("Metal_Hvac", 0.66, 0.44, 0.48, x, y, z + sign * 0.18, bevel=0.02)
            self.box("Metal_Dark", 0.54, 0.30, 0.06, x, y, z + sign * 0.42)
            self.box("PBR_Rust_Metal", 0.62, 0.05, 0.44, x, y - 0.24, z + sign * 0.16)
        else:
            self.box("Metal_Hvac", 0.48, 0.44, 0.66, x + sign * 0.18, y, z, bevel=0.02)
            self.box("Metal_Dark", 0.06, 0.30, 0.54, x + sign * 0.42, y, z)
            self.box("PBR_Rust_Metal", 0.44, 0.05, 0.62, x + sign * 0.16, y - 0.24, z)

    def ground_storefront(self, w, d, lobby_h, opts=None):
        """Grounded street-level podium with deep recessed glass, piers, kickplates, entry doors & cornice."""
        o = opts or {}
        pier_mat = o.get("pier_mat", "PBR_Plaster_Trim")
        base_mat = o.get("base_mat", "PBR_Concrete_Base")
        frame_mat = o.get("frame_mat", "Metal_Dark")
        glass_mat = o.get("glass_mat", "Glass_Storefront")
        bay_span = o.get("bay_span", 4.2)
        recess = o.get("recess", 0.42)
        arched = o.get("arched", False)
        awnings = o.get("awnings", False)
        awning_mat = o.get("awning_mat", "PBR_Awning_Fabric")
        barred = o.get("barred", False)
        sconces = o.get("sconces", False)
        hw, hd = w * 0.5, d * 0.5

        # Solid interior core behind storefront glass
        self.box("PBR_Concrete_Dark", max(0.5, w - recess * 2 - 0.12), lobby_h - 0.04, max(0.5, d - recess * 2 - 0.12), 0, lobby_h * 0.5, 0)
        # Ground-to-upper architectural entablature cornice belt (y >= 3.45m so ground check stays tight!)
        self.box(pier_mat, w + 0.42, 0.36, d + 0.42, 0, lobby_h - 0.10, 0, bevel=0.04)
        self.box(frame_mat, w + 0.46, 0.08, d + 0.46, 0, lobby_h + 0.10, 0)
        self.record_overhang(lobby_h - 0.28, 0, 0, w + 0.44, d + 0.44)

        def build_side(axis, sign, span_len, half_n):
            bays = max(2, round(span_len / bay_span))
            bw = span_len / bays
            pier_w = min(0.76, bw * 0.22)
            open_w = bw - pier_w
            kick_h = 0.52
            head_h = 0.72
            open_h = max(1.4, lobby_h - kick_h - head_h)
            glass_n = half_n - recess
            outer_n = half_n - recess * 0.5

            # Stone/concrete ground kickplate + upper header frieze
            if axis == "z":
                self.box(base_mat, span_len, kick_h, recess, 0, kick_h * 0.5, sign * outer_n)
                self.box(pier_mat, span_len, head_h, recess, 0, lobby_h - head_h * 0.5, sign * outer_n)
            else:
                self.box(base_mat, recess, kick_h, span_len, sign * outer_n, kick_h * 0.5, 0)
                self.box(pier_mat, recess, head_h, span_len, sign * outer_n, lobby_h - head_h * 0.5, 0)

            for i in range(bays + 1):
                u = -span_len * 0.5 + i * bw
                pw = pier_w * 0.92 if (i == 0 or i == bays) else pier_w
                u_pier = (u + pw * 0.38) if i == 0 else ((u - pw * 0.38) if i == bays else u)
                # Deep hillside-anchored pier from y=-4.5 up to lobby_h!
                ph = lobby_h + 4.5
                py = (lobby_h - 4.5) * 0.5
                if axis == "z":
                    self.box(pier_mat, pw, ph, recess + 0.10, u_pier, py, sign * (outer_n + 0.04), bevel=0.03)
                    # Decorative plinth base & capital collar
                    self.box(base_mat, pw + 0.08, 0.45, recess + 0.14, u_pier, 0.22, sign * (outer_n + 0.05))
                    if sconces and 0 < i < bays:
                        self.box(frame_mat, 0.14, 0.34, 0.14, u_pier, 2.55, sign * (half_n + 0.09))
                        self.box("Glass_Window_Lit", 0.10, 0.22, 0.10, u_pier, 2.55, sign * (half_n + 0.14))
                else:
                    self.box(pier_mat, recess + 0.10, ph, pw, sign * (outer_n + 0.04), py, u_pier, bevel=0.03)
                    self.box(base_mat, recess + 0.14, 0.45, pw + 0.08, sign * (outer_n + 0.05), 0.22, u_pier)
                    if sconces and 0 < i < bays:
                        self.box(frame_mat, 0.14, 0.34, 0.14, sign * (half_n + 0.09), 2.55, u_pier)
                        self.box("Glass_Window_Lit", 0.10, 0.22, 0.10, sign * (half_n + 0.14), 2.55, u_pier)

                if i < bays:
                    uc = u + bw * 0.5
                    cy = kick_h + open_h * 0.5
                    is_entry = i == bays // 2
                    if axis == "z":
                        self.quad(glass_mat, open_w + 0.04, open_h + 0.04, "z", sign, uc, cy, sign * glass_n)
                        # Transom & mullions (or double-door frame on center entry bay!)
                        self.box(frame_mat, open_w, 0.09, 0.12, uc, kick_h + open_h * 0.72, sign * (glass_n + 0.04))
                        self.box(frame_mat, 0.07, open_h, 0.10, uc, cy, sign * (glass_n + 0.04))
                        if is_entry:
                            # Brass/metal pull handles on center double entry doors
                            self.box("PBR_Marble_Trim", 0.04, 0.48, 0.06, uc - 0.14, 1.25, sign * (glass_n + 0.08))
                            self.box("PBR_Marble_Trim", 0.04, 0.48, 0.06, uc + 0.14, 1.25, sign * (glass_n + 0.08))
                        if barred:
                            for bx in range(-2, 3):
                                self.box("PBR_Rust_Metal", 0.035, open_h, 0.04, uc + bx * (open_w * 0.18), cy, sign * (glass_n + 0.09))
                        if arched:
                            # Curved Spanish arch haunch spandrel steps
                            for k in range(3):
                                frac = (k + 1) / 3.0
                                sh = 0.22 + k * 0.14
                                sw = open_w * (0.28 - k * 0.06)
                                for side in (-1, 1):
                                    self.box(pier_mat, sw, sh, recess, uc + side * (open_w * 0.5 - sw * 0.5), lobby_h - head_h - sh * 0.5, sign * outer_n)
                        if awnings and lobby_h >= 3.65:
                            self.sloped_awning(awning_mat, open_w + 0.12, 1.05, lobby_h - 0.12, "z", sign, uc, sign * half_n)
                    else:
                        self.quad(glass_mat, open_w + 0.04, open_h + 0.04, "x", sign, sign * glass_n, cy, uc)
                        self.box(frame_mat, 0.12, 0.09, open_w, sign * (glass_n + 0.04), kick_h + open_h * 0.72, uc)
                        self.box(frame_mat, 0.10, open_h, 0.07, sign * (glass_n + 0.04), cy, uc)
                        if is_entry:
                            self.box("PBR_Marble_Trim", 0.06, 0.48, 0.04, sign * (glass_n + 0.08), 1.25, uc - 0.14)
                            self.box("PBR_Marble_Trim", 0.06, 0.48, 0.04, sign * (glass_n + 0.08), 1.25, uc + 0.14)
                        if barred:
                            for bz in range(-2, 3):
                                self.box("PBR_Rust_Metal", 0.04, open_h, 0.035, sign * (glass_n + 0.09), cy, uc + bz * (open_w * 0.18))
                        if arched:
                            for k in range(3):
                                sh = 0.22 + k * 0.14
                                sw = open_w * (0.28 - k * 0.06)
                                for side in (-1, 1):
                                    self.box(pier_mat, recess, sh, sw, sign * outer_n, lobby_h - head_h - sh * 0.5, uc + side * (open_w * 0.5 - sw * 0.5))
                        if awnings and lobby_h >= 3.65:
                            self.sloped_awning(awning_mat, open_w + 0.12, 1.05, lobby_h - 0.12, "x", sign, sign * half_n, uc)

        build_side("z", 1, w, hd)
        build_side("z", -1, w, hd)
        build_side("x", 1, d, hw)
        build_side("x", -1, d, hw)

    def window_band(self, w, d, y_base, story_h, opts=None):
        """3D deeply recessed window band with mullions, sills, lintels, optional shutters/eyebrows/bars/AC units!"""
        o = opts or {}
        wall_mat = o.get("wall_mat", "PBR_Plaster_Wall")
        trim_mat = o.get("trim_mat", "PBR_Plaster_Trim")
        frame_mat = o.get("frame_mat", "Metal_Dark")
        bay_span = o.get("bay_span", 3.2)
        win_ratio = o.get("win_ratio", 0.58)
        sill_frac = o.get("sill_frac", 0.24)
        head_frac = o.get("head_frac", 0.16)
        recess = o.get("recess", 0.36)
        mullion_v = o.get("mullion_v", 1)
        mullion_h = o.get("mullion_h", 0)
        lit_chance = o.get("lit_chance", 0.44)
        cool_ratio = o.get("cool_ratio", 0.25)
        sill_out = o.get("sill_out", 0.10)
        eyebrow_out = o.get("eyebrow_out", 0.0)
        juliet = o.get("juliet", False)
        shutters = o.get("shutters", False)
        shutter_mat = o.get("shutter_mat", "PBR_Wood_Cedar")
        barred = o.get("barred", False)
        ac_chance = o.get("ac_chance", 0.0)
        seed = o.get("seed", 1)
        cx = o.get("cx", 0.0)
        cz = o.get("cz", 0.0)

        sill_h = story_h * sill_frac
        head_h = story_h * head_frac
        win_h = max(0.5, story_h - sill_h - head_h)
        hw, hd = w * 0.5, d * 0.5

        self.box("PBR_Concrete_Dark", max(0.5, w - recess * 2 - 0.12), story_h - 0.04, max(0.5, d - recess * 2 - 0.12), cx, y_base + story_h * 0.5, cz)

        def build_side(axis, sign, span_len, half_n):
            bays = max(2, round(span_len / bay_span))
            bw = span_len / bays
            win_w = bw * win_ratio
            pier_w = bw - win_w
            outer_n = half_n - recess * 0.5
            glass_n = half_n - recess
            c_off = cx if axis == "z" else cz
            n_off = cz if axis == "z" else cx

            # Continuous spandrel & lintel bands
            if axis == "z":
                self.box(wall_mat, span_len, sill_h, recess, cx, y_base + sill_h * 0.5, cz + sign * outer_n)
                self.box(wall_mat, span_len, head_h, recess, cx, y_base + story_h - head_h * 0.5, cz + sign * outer_n)
            else:
                self.box(wall_mat, recess, sill_h, span_len, cx + sign * outer_n, y_base + sill_h * 0.5, cz)
                self.box(wall_mat, recess, head_h, span_len, cx + sign * outer_n, y_base + story_h - head_h * 0.5, cz)

            # Vertical piers
            for i in range(bays + 1):
                u = c_off - span_len * 0.5 + i * bw
                pw = pier_w * 0.5 if (i == 0 or i == bays) else pier_w
                u_pos = (u + pw * 0.5) if i == 0 else ((u - pw * 0.5) if i == bays else u)
                cy = y_base + sill_h + win_h * 0.5
                if axis == "z":
                    self.box(wall_mat, pw + 0.02, win_h + 0.02, recess, u_pos, cy, n_off + sign * outer_n)
                else:
                    self.box(wall_mat, recess, win_h + 0.02, pw + 0.02, n_off + sign * outer_n, cy, u_pos)

            # Continuous wall-wide upper & lower window sash rails (2 boxes/wall instead of 2 per window!)
            if axis == "z":
                self.box(frame_mat, span_len - 0.12, 0.07, 0.08, cx, y_base + sill_h + win_h - 0.035, cz + sign * (glass_n + 0.04))
                self.box(frame_mat, span_len - 0.12, 0.07, 0.08, cx, y_base + sill_h + 0.035, cz + sign * (glass_n + 0.04))
            else:
                self.box(frame_mat, 0.08, 0.07, span_len - 0.12, cx + sign * (glass_n + 0.04), y_base + sill_h + win_h - 0.035, cz)
                self.box(frame_mat, 0.08, 0.07, span_len - 0.12, cx + sign * (glass_n + 0.04), y_base + sill_h + 0.035, cz)

            # Recessed windows + architectural trim
            for i in range(bays):
                u = c_off - span_len * 0.5 + (i + 0.5) * bw
                wy = y_base + sill_h + win_h * 0.5
                hval = hash2(seed * 13.7 + i * 3.1, y_base * 0.71 + sign * 5.3 + (11 if axis == "x" else 0))
                if barred:
                    g_mat = "Glass_Window_Barred" if hval < lit_chance else "Glass_Window_Dark"
                elif hval < lit_chance:
                    g_mat = "Glass_Window_CoolLit" if hval < lit_chance * cool_ratio else "Glass_Window_Lit"
                else:
                    g_mat = "Glass_Window_Dark"

                if axis == "z":
                    self.quad(g_mat, win_w + 0.04, win_h + 0.04, "z", sign, u, wy, n_off + sign * glass_n)
                    for m in range(1, mullion_v + 1):
                        mx = u - win_w * 0.5 + (win_w * m) / (mullion_v + 1)
                        self.box(frame_mat, 0.06, win_h, 0.09, mx, wy, n_off + sign * (glass_n + 0.04))
                    for m in range(1, mullion_h + 1):
                        my = y_base + sill_h + (win_h * m) / (mullion_h + 1)
                        self.box(frame_mat, win_w, 0.06, 0.09, u, my, n_off + sign * (glass_n + 0.04))
                    if sill_out > 0:
                        self.box(trim_mat, win_w + 0.22, 0.13, recess + sill_out, u, y_base + sill_h - 0.05, n_off + sign * (outer_n + sill_out * 0.5))
                    if eyebrow_out > 0 and y_base >= 3.3:
                        self.box(trim_mat, win_w + 0.34, 0.14, eyebrow_out + 0.12, u, y_base + sill_h + win_h + 0.08, n_off + sign * (half_n + eyebrow_out * 0.45))
                    if shutters:
                        sh_w = min(0.36, pier_w * 0.42)
                        for s_side in (-1, 1):
                            self.box(shutter_mat, sh_w, win_h, 0.06, u + s_side * (win_w * 0.5 + sh_w * 0.52), wy, n_off + sign * (half_n + 0.03))
                    if juliet and y_base >= 3.3:
                        self.box(frame_mat, win_w + 0.18, 0.06, 0.18, u, y_base + sill_h + 0.72, n_off + sign * (half_n + 0.08))
                        for k in (-1, 0, 1):
                            self.box(frame_mat, 0.035, 0.74, 0.04, u + k * (win_w * 0.28), y_base + sill_h + 0.36, n_off + sign * (half_n + 0.14))
                    if barred:
                        for k in (-1, 0, 1):
                            self.box("PBR_Rust_Metal", 0.03, win_h, 0.03, u + k * (win_w * 0.26), wy, n_off + sign * (glass_n + 0.08))
                        self.box("PBR_Rust_Metal", win_w, 0.03, 0.03, u, wy, n_off + sign * (glass_n + 0.08))
                    if ac_chance > 0 and y_base >= 3.4 and hash2(seed + i * 7.3, y_base * 1.9 + sign) < ac_chance:
                        self.window_ac_unit("z", sign, u + win_w * 0.18, y_base + sill_h + 0.24, n_off + sign * half_n)
                else:
                    self.quad(g_mat, win_w + 0.04, win_h + 0.04, "x", sign, n_off + sign * glass_n, wy, u)
                    for m in range(1, mullion_v + 1):
                        mz = u - win_w * 0.5 + (win_w * m) / (mullion_v + 1)
                        self.box(frame_mat, 0.09, win_h, 0.06, n_off + sign * (glass_n + 0.04), wy, mz)
                    for m in range(1, mullion_h + 1):
                        my = y_base + sill_h + (win_h * m) / (mullion_h + 1)
                        self.box(frame_mat, 0.09, 0.06, win_w, n_off + sign * (glass_n + 0.04), my, u)
                    if sill_out > 0:
                        self.box(trim_mat, recess + sill_out, 0.13, win_w + 0.22, n_off + sign * (outer_n + sill_out * 0.5), y_base + sill_h - 0.05, u)
                    if eyebrow_out > 0 and y_base >= 3.3:
                        self.box(trim_mat, eyebrow_out + 0.12, 0.14, win_w + 0.34, n_off + sign * (half_n + eyebrow_out * 0.45), y_base + sill_h + win_h + 0.08, u)
                    if shutters:
                        sh_w = min(0.36, pier_w * 0.42)
                        for s_side in (-1, 1):
                            self.box(shutter_mat, 0.06, win_h, sh_w, n_off + sign * (half_n + 0.03), wy, u + s_side * (win_w * 0.5 + sh_w * 0.52))
                    if juliet and y_base >= 3.3:
                        self.box(frame_mat, 0.18, 0.06, win_w + 0.18, n_off + sign * (half_n + 0.08), y_base + sill_h + 0.72, u)
                        for k in (-1, 0, 1):
                            self.box(frame_mat, 0.04, 0.74, 0.035, n_off + sign * (half_n + 0.14), y_base + sill_h + 0.36, u + k * (win_w * 0.28))
                    if barred:
                        for k in (-1, 0, 1):
                            self.box("PBR_Rust_Metal", 0.03, win_h, 0.03, n_off + sign * (glass_n + 0.08), wy, u + k * (win_w * 0.26))
                        self.box("PBR_Rust_Metal", 0.03, 0.03, win_w, n_off + sign * (glass_n + 0.08), wy, u)
                    if ac_chance > 0 and y_base >= 3.4 and hash2(seed + i * 7.3, y_base * 1.9 + sign + 3) < ac_chance:
                        self.window_ac_unit("x", sign, n_off + sign * half_n, y_base + sill_h + 0.24, u + win_w * 0.18)

        build_side("z", 1, w, hd)
        build_side("z", -1, w, hd)
        build_side("x", 1, d, hw)
        build_side("x", -1, d, hw)

    def rooftop_package(self, w, d, roof_y, seed, opts=None):
        o = opts or {}
        parapet_h = o.get("parapet_h", 0.95)
        parapet_mat = o.get("parapet_mat", "PBR_Plaster_Trim")
        bulkhead = o.get("bulkhead", True)
        hvac = o.get("hvac", True)
        cooling_tower = o.get("cooling_tower", False)
        water_tank = o.get("water_tank", False)
        dishes = o.get("dishes", False)
        ox = o.get("ox", 0.0)
        oz = o.get("oz", 0.0)

        self.box("Roof_Membrane", w - 0.5, 0.18, d - 0.5, ox, roof_y + 0.04, oz)
        self.hollow_perimeter(parapet_mat, w + 0.16, d + 0.16, parapet_h, 0.44, roof_y + parapet_h * 0.5, ox, oz, bevel=0.03)
        self.hollow_perimeter("Metal_Dark", w + 0.26, d + 0.26, 0.10, 0.52, roof_y + parapet_h + 0.05, ox, oz)

        if bulkhead and w >= 10 and d >= 10:
            bw, bh, bd = min(5.4, w * 0.28), 2.8, min(4.8, d * 0.26)
            bx = ox + (1 if seed % 2 == 0 else -1) * w * 0.14
            bz = oz + (1 if seed % 3 == 0 else -1) * d * 0.14
            self.box(parapet_mat, bw, bh, bd, bx, roof_y + bh * 0.5, bz, bevel=0.04)
            self.box("Metal_Dark", bw + 0.18, 0.14, bd + 0.18, bx, roof_y + bh + 0.06, bz)
            self.box("Metal_Dark", 1.0, 2.1, 0.12, bx, roof_y + 1.05, bz + bd * 0.5 + 0.04)

        if hvac:
            n_units = 2 if w < 18 else 3
            for i in range(n_units):
                ux = ox + (i - (n_units - 1) * 0.5) * 3.4
                uz = oz - d * 0.20
                self.box("Metal_Hvac", 2.2, 1.15, 1.8, ux, roof_y + 0.65, uz, bevel=0.04)
                self.cyl("Metal_Dark", 0.62, 0.66, 0.24, 14, ux, roof_y + 1.28, uz)
                # Galvanized exhaust duct run
                self.box("Metal_Hvac", 0.55, 0.42, 2.2, ux, roof_y + 0.34, uz + 1.5)

        if cooling_tower:
            for side in (-1, 1):
                cx = ox + side * (w * 0.20)
                cz = oz + d * 0.16
                self.box("Metal_Hvac", 3.6, 2.4, 3.2, cx, roof_y + 1.2, cz, bevel=0.05)
                self.cyl("Metal_Dark", 1.15, 1.25, 0.65, 16, cx, roof_y + 2.65, cz)

        if water_tank:
            tx, tz = ox + w * 0.22, oz - d * 0.18
            for sx in (-1.0, 1.0):
                for sz in (-1.0, 1.0):
                    self.box("PBR_Rust_Metal", 0.20, 2.4, 0.20, tx + sx, roof_y + 1.2, tz + sz)
            self.cyl("PBR_Wood_Cedar", 1.55, 1.60, 2.8, 16, tx, roof_y + 3.8, tz)
            self.cyl("Metal_Dark", 0.08, 1.72, 1.05, 16, tx, roof_y + 5.7, tz)

        if dishes:
            for i in range(3):
                dx = ox - w * 0.32 + i * (w * 0.30)
                dz = oz + d * 0.30
                self.cyl("Metal_Dark", 0.05, 0.06, 0.9, 8, dx, roof_y + 0.45, dz)
                self.cyl("Metal_Hvac", 0.52, 0.12, 0.18, 14, dx, roof_y + 0.92, dz, rx=0.65, ry=i * 0.9)

    def fire_escape(self, axis, sign, u_center, half_n, y_floors, draw_last=True, phase=0):
        """Authentic external dark/rusted steel fire-escape landings & angled stairs (above y >= 3.5m).
        draw_last=False skips the top landing (the next stacked storey draws it); phase flips the
        stair direction so stacked storeys zig-zag."""
        mat = "PBR_Rust_Metal"
        for idx, fy in enumerate(y_floors):
            if fy < 3.4:
                continue
            if not draw_last and idx == len(y_floors) - 1:
                continue
            if axis == "z":
                self.box(mat, 3.6, 0.10, 1.05, u_center, fy, sign * (half_n + 0.55))
                self.box(mat, 3.6, 0.06, 0.06, u_center, fy + 0.95, sign * (half_n + 1.04))
                for k in range(-4, 5):
                    self.box(mat, 0.04, 0.95, 0.04, u_center + k * 0.42, fy + 0.48, sign * (half_n + 1.04))
                if idx + 1 < len(y_floors):
                    ny = y_floors[idx + 1]
                    dh = ny - fy
                    slen = math.hypot(2.6, dh)
                    ang = math.atan2(dh, 2.6)
                    self.box(mat, slen, 0.08, 0.55, u_center, fy + dh * 0.5, sign * (half_n + 0.52), rz=ang if (idx + phase) % 2 == 0 else -ang)
            else:
                self.box(mat, 1.05, 0.10, 3.6, sign * (half_n + 0.55), fy, u_center)
                self.box(mat, 0.06, 0.06, 3.6, sign * (half_n + 1.04), fy + 0.95, u_center)
                for k in range(-4, 5):
                    self.box(mat, 0.04, 0.95, 0.04, sign * (half_n + 1.04), fy + 0.48, u_center + k * 0.42)
                if idx + 1 < len(y_floors):
                    ny = y_floors[idx + 1]
                    dh = ny - fy
                    slen = math.hypot(2.6, dh)
                    ang = math.atan2(dh, 2.6)
                    self.box(mat, 0.55, 0.08, slen, sign * (half_n + 0.52), fy + dh * 0.5, u_center, rx=ang if (idx + phase) % 2 == 0 else -ang)

    def _merge_tmp(self, mat_name, tmp, uv_tile=4.0, smooth=False):
        bm = self._bm(mat_name)
        uv_layer = bm.loops.layers.uv.verify()
        inv = 1.0 / max(0.25, uv_tile)
        vmap = [bm.verts.new(v.co) for v in tmp.verts]
        for f in tmp.faces:
            try:
                nf = bm.faces.new([vmap[v.index] for v in f.verts])
            except ValueError:
                continue
            nf.smooth = smooth
            n = f.normal
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for loop in nf.loops:
                co = loop.vert.co
                if az >= ax and az >= ay:
                    u, v = co.x * inv, co.y * inv
                elif ax >= ay:
                    u, v = co.y * inv, co.z * inv
                else:
                    u, v = co.x * inv, co.z * inv
                loop[uv_layer].uv = (u, v)

    def _bake_vertex_ao(self, me, mat_name, overhangs):
        """
        Bakes fast, deterministic architectural ambient occlusion + socioeconomic vertical grime
        directly into compact uint8 BYTE_COLOR vertex colors (COLOR_0)!
        """
        col_attr = me.color_attributes.new(name="Color", type="BYTE_COLOR", domain="POINT")
        is_glass_or_emit = mat_name.startswith("Glass_") or mat_name in ("Neon_Accent", "Pool_Water")
        for idx, v in enumerate(me.vertices):
            if is_glass_or_emit:
                col_attr.data[idx].color = (1.0, 1.0, 1.0, 1.0)
                continue
            co = v.co
            n = v.normal
            tx, ty, tz = co.x, co.z, -co.y  # back to Three.js coords

            if ty < 0.0:
                ground_ao = 0.68
            elif ty < 1.8:
                t = ty / 1.8
                grime_floor = 0.86 - self.grit * 0.42
                ground_ao = grime_floor + t * (1.0 - grime_floor)
            else:
                ground_ao = 1.0

            overhang_ao = 1.0
            for (oy, x0, x1, z0, z1) in overhangs:
                if ty < oy + 0.05 and ty > oy - 1.65 and (x0 - 0.2 <= tx <= x1 + 0.2) and (z0 - 0.2 <= tz <= z1 + 0.2):
                    d_below = max(0.0, oy - ty)
                    strength = max(0.0, 1.0 - d_below / 1.65)
                    overhang_ao = min(overhang_ao, 1.0 - strength * 0.30)

            soffit_ao = 0.74 if n.z < -0.5 else 1.0
            streak = 1.0
            if self.grit > 0.22:
                s_noise = hash2(math.floor(tx * 0.8) + math.floor(tz * 0.8) * 7.0, math.floor(ty * 0.35))
                streak = 1.0 - self.grit * 0.26 * s_noise

            ao = max(0.42, min(1.0, ground_ao * overhang_ao * soffit_ao * streak))
            r = ao
            g = ao * (1.0 - self.grit * 0.04 * (1.0 - ao))
            b = ao * (1.0 - self.grit * 0.10 * (1.0 - ao))
            col_attr.data[idx].color = (r, g, b, 1.0)

    def export(self, filename):
        """
        Writes one GLB holding every footprint variant, each split into stacking segments:

          root (nativeWidth/Height/Depth + groundHeight/storyHeight/crownHeight/capHeight/maxFloors)
            <kit>_v{i}            variantWidth / variantDepth
              <kit>_v{i}_ground   kitSegment, segmentY0   (foundation + street level)
              <kit>_v{i}_floor0   one typical storey, authored at y = groundHeight
              <kit>_v{i}_floor1   alternate storey (different lit windows / accents)
              <kit>_v{i}_crown    roofline + rooftop package
              <kit>_v{i}_cap      optional low roof used when the full crown does not fit

        Each segment is authored at its natural reference height (segmentY0) so the ground
        floor keeps the hillside-foundation / ground-footprint invariants the tests check; the
        game subtracts segmentY0 and stacks floors to every building's real height.
        """
        clear_scene()
        root = bpy.data.objects.new(self.name, None)
        bpy.context.collection.objects.link(root)
        w0, d0 = self.variants[0]
        root["nativeWidth"] = w0
        root["nativeHeight"] = self.h
        root["nativeDepth"] = d0
        for k, v in self.stack.items():
            root[k] = v

        vnodes = {}
        for vi, (vw, vd) in sorted(self.variants.items()):
            vn = bpy.data.objects.new(f"{self.name}_v{vi}", None)
            bpy.context.collection.objects.link(vn)
            vn.parent = root
            vn["kitVariant"] = vi
            vn["variantWidth"] = vw
            vn["variantDepth"] = vd
            vnodes[vi] = vn
        snodes = {}
        for (vi, seg), y0 in self.segments.items():
            sn = bpy.data.objects.new(f"{self.name}_v{vi}_{seg}", None)
            bpy.context.collection.objects.link(sn)
            sn.parent = vnodes[vi]
            sn["kitSegment"] = seg
            sn["segmentY0"] = y0
            snodes[(vi, seg)] = sn

        total_tris = 0
        seg_tris = {}
        for (vi, seg, mat_name), bm in self.bms.items():
            if len(bm.faces) == 0:
                bm.free()
                continue
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            name = f"v{vi}_{seg}_{mat_name}"
            me = bpy.data.meshes.new(name)
            bm.to_mesh(me)
            bm.free()
            self._bake_vertex_ao(me, mat_name, self.overhangs.get(vi, []))
            tris = sum(max(1, len(p.vertices) - 2) for p in me.polygons)
            total_tris += tris
            seg_tris[seg] = seg_tris.get(seg, 0) + tris
            obj = bpy.data.objects.new(name, me)
            obj.data.materials.append(make_blender_mat(mat_name))
            bpy.context.collection.objects.link(obj)
            obj.parent = snodes[(vi, seg)]

        out_path = os.path.join(OUT_DIR, filename)
        # Export UNCOMPRESSED glTF 2.0 GLB so Node unit tests using plain GLTFLoader parse directly!
        bpy.ops.export_scene.gltf(
            filepath=out_path,
            export_format="GLB",
            export_yup=True,
            export_extras=True,
            export_vertex_color="ACTIVE",
            export_normals=True,
            export_texcoords=True,
            export_materials="EXPORT",
            export_draco_mesh_compression_enable=False,
        )
        kb = os.path.getsize(out_path) / 1024.0
        per_seg = " ".join(f"{k}:{v // max(1, len(self.variants))}" for k, v in sorted(seg_tris.items()))
        print(f"[kit-blender] {filename:32s} {kb:7.1f} KB | tris:{total_tris:7d} | avg/variant {per_seg}")


# ═══════════════════════════════════════════════════════════════════════════════
# ARCHETYPE FRAMEWORK
# ═══════════════════════════════════════════════════════════════════════════════

# Footprint variants matched to the real lot distribution (most lots ~24x24, a band of narrow
# 12-18 x 18-24 lots, and a handful of big 48-54m blocks). The game picks the nearest variant,
# so residual horizontal stretch stays small instead of the old 0.5x-3x distortion.
VARIANTS = [(24.0, 24.0), (13.0, 22.0), (48.0, 48.0)]


class Arch:
    name = ""
    G = 4.0  # ground (street-level) segment height
    S = 3.6  # typical storey height
    C = 1.0  # crown height counted toward the building's target height
    CAP = None  # cap height if the archetype has a low alternative crown
    grit = 0.15
    max_floors = 0  # 0 = unlimited
    foundation_mat = "PBR_Concrete_Base"

    def ground(self, b, W, D):
        raise NotImplementedError

    def floor(self, b, W, D, y, k):
        raise NotImplementedError

    def crown(self, b, W, D, y):
        raise NotImplementedError

    cap = None


def generate(arch):
    G, S, C = arch.G, arch.S, arch.C
    b = KitBuilder(arch.name, VARIANTS[0][0], G + 2 * S + C, VARIANTS[0][1], grit=arch.grit)
    b.stack = dict(
        groundHeight=G,
        storyHeight=S,
        crownHeight=C,
        capHeight=arch.CAP if arch.CAP is not None else C,
        maxFloors=arch.max_floors,
    )
    for vi, (W, D) in enumerate(VARIANTS):
        b.begin(vi, "ground", 0.0, W, D)
        b.foundation(W, D, 4.8, arch.foundation_mat)
        arch.ground(b, W, D)
        for k in (0, 1):
            y = G + k * S
            b.begin(vi, f"floor{k}", y, W, D)
            arch.floor(b, W, D, y, k)
        yc = G + 2 * S
        b.begin(vi, "crown", yc, W, D)
        arch.crown(b, W, D, yc)
        if arch.cap is not None:
            b.begin(vi, "cap", yc, W, D)
            arch.cap(b, W, D, yc)
    b.export(arch.name + ".glb")


def corner_piers(b, mat, size, W, D, inset, y0, y1):
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.pier_run(mat, size, size, sx * (W * 0.5 - inset), sz * (D * 0.5 - inset), y0, y1)


# ═══════════════════════════════════════════════════════════════════════════════
# 1-3. OCEAN DRIVE HISTORIC ART DECO HOTELS
# ═══════════════════════════════════════════════════════════════════════════════

class ArtDecoZiggurat(Arch):
    """Stepped 1930s Deco hotel: fluted corner pylons, a central projecting fin that rises into a
    neon spire, deep eyebrow sunshades and a stepped ziggurat parapet."""
    name = "kit_artdeco_ziggurat"
    G, S, C, grit = 4.1, 3.6, 1.15, 0.14

    def _pylons(self, b, W, D, y0, y1):
        corner_piers(b, "PBR_Plaster_Trim", 0.92, W, D, 0.34, y0, y1)
        for sx in (-1, 1):
            for sz in (-1, 1):
                b.pier_run("PBR_Accent_Trim", 0.26, 0.26, sx * (W * 0.5 - 0.14), sz * (D * 0.5 - 0.14), max(y0, 0.5), y1)

    def _fin(self, b, W, D, y0, y1):
        for sz in (-1, 1):
            b.pier_run("PBR_Plaster_Trim", 1.3, 0.5, 0.0, sz * (D * 0.5 + 0.12), y0, y1)
            b.pier_run("PBR_Accent_Trim", 0.62, 0.9, 0.0, sz * (D * 0.5 + 0.32), y0, y1)

    def ground(self, b, W, D):
        b.ground_storefront(W, D, self.G, dict(
            pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Base", bay_span=3.6,
            awnings=True, awning_mat="PBR_Awning_Fabric", sconces=True,
        ))
        self._pylons(b, W, D, -4.4, self.G)

    def floor(self, b, W, D, y, k):
        S = self.S
        b.window_band(W, D, y, S, dict(
            bay_span=3.0, win_ratio=0.58, sill_frac=0.22, head_frac=0.18,
            recess=0.38, mullion_v=1, mullion_h=1, sill_out=0.12,
            eyebrow_out=0.58 if k == 0 else 0.30, seed=101 + k * 17,
        ))
        # Streamline racing rib between floors (+ pastel accent band on alternate floors)
        b.box("PBR_Plaster_Trim", W + 0.56, 0.22, D + 0.56, 0, y + S - 0.08, 0)
        if k == 1:
            b.box("PBR_Accent_Trim", W + 0.62, 0.12, D + 0.62, 0, y + S - 0.26, 0)
        self._pylons(b, W, D, y, y + S)
        self._fin(b, W, D, y, y + S)

    def crown(self, b, W, D, y):
        b.rooftop_package(W, D, y, 11, dict(parapet_h=1.15))
        self._pylons(b, W, D, y, y + 1.9)
        # Stepped ziggurat parapet tiers centred on the street faces
        for sz in (-1, 1):
            for i, (sw, sh) in enumerate(((W * 0.42, 1.9), (W * 0.26, 2.9), (W * 0.12, 3.9))):
                b.box("PBR_Accent_Trim" if i == 1 else "PBR_Plaster_Trim", sw, sh, 0.5, 0, y + sh * 0.5, sz * (D * 0.5 - 0.05))
            self._fin(b, W, D, y, y + 5.2)
            b.box("Neon_Accent", 0.16, 4.6, 0.12, 0, y + 2.6, sz * (D * 0.5 + 0.8))
        b.box("Neon_Accent", W + 0.24, 0.12, D + 0.24, 0, y + 1.12, 0)


class ArtDecoStreamline(Arch):
    """Streamline Moderne: wraparound rounded eyebrows, triple speed-line stripes, porthole
    solarium and a tall vertical sign tower."""
    name = "kit_artdeco_streamline"
    G, S, C, grit = 4.0, 3.6, 1.05, 0.14

    def ground(self, b, W, D):
        b.ground_storefront(W, D, self.G, dict(
            pier_mat="PBR_Plaster_Trim", base_mat="PBR_Marble_Trim", bay_span=4.2,
            awnings=True, awning_mat="PBR_Awning_Fabric", sconces=True,
        ))

    def floor(self, b, W, D, y, k):
        S = self.S
        b.window_band(W, D, y, S, dict(
            bay_span=3.6, win_ratio=0.64, sill_frac=0.22, head_frac=0.18,
            recess=0.38, mullion_v=2, sill_out=0.10, seed=203 + k * 23,
        ))
        # Wraparound rounded eyebrow slab
        b.rounded_slab("PBR_Plaster_Trim", W + 1.25, D + 1.25, 0.28, y + S - 0.12, radius=1.8, segs=6)
        b.record_overhang(y + S - 0.26, 0, 0, W + 1.25, D + 1.25)
        if k == 0:
            b.rounded_slab("PBR_Accent_Trim", W + 1.30, D + 1.30, 0.10, y + S + 0.04, radius=1.82, segs=5)
        # Triple horizontal speed-line stripes in the spandrel below the windows
        for sy in (0.22, 0.40, 0.58):
            b.box("PBR_Accent_Trim", W + 0.08, 0.06, D + 0.08, 0, y + sy, 0)
        # Vertical sign tower slice on the +Z face
        b.pier_run("PBR_Accent_Trim", 0.42, 1.5, W * 0.3, D * 0.5 + 0.75, y, y + S)

    def crown(self, b, W, D, y):
        b.rooftop_package(W, D, y, 22, dict(parapet_h=1.05, bulkhead=False))
        b.rounded_slab("PBR_Plaster_Wall", W * 0.54, D * 0.54, 2.8, y + 1.4, radius=1.6, segs=6)
        b.rounded_slab("PBR_Plaster_Trim", W * 0.60, D * 0.60, 0.28, y + 2.9, radius=1.7, segs=6)
        for px in (-2.2, 0.0, 2.2):
            b.cyl("Metal_Dark", 0.42, 0.42, 0.14, 14, px, y + 1.65, D * 0.27 + 0.04, rx=math.pi * 0.5)
            b.cyl("Glass_Window_Lit", 0.34, 0.34, 0.16, 14, px, y + 1.65, D * 0.27 + 0.05, rx=math.pi * 0.5)
        # Sign tower rises above the roofline with a neon edge
        b.pier_run("PBR_Accent_Trim", 0.42, 1.5, W * 0.3, D * 0.5 + 0.75, y, y + 4.6)
        b.box("Neon_Accent", 0.12, 4.4, 0.12, W * 0.3, y + 2.3, D * 0.5 + 1.52)
        b.box("Neon_Accent", W + 0.22, 0.11, D + 0.22, 0, y + 1.0, 0)


class ArtDecoTripartite(Arch):
    """Classic 3-bay Deco apartment hotel with a projecting central spine and Juliet balconies."""
    name = "kit_artdeco_tripartite"
    G, S, C, grit = 4.1, 3.6, 1.15, 0.15

    def _spine(self, b, W, D, y0, y1, top=0.0):
        for sz in (-1, 1):
            b.pier_run("PBR_Plaster_Trim", 5.2, 0.58, 0, sz * (D * 0.5 + 0.18), y0, y1)
            b.pier_run("PBR_Accent_Trim", 1.1, 0.68, 0, sz * (D * 0.5 + 0.24), y0, y1 + top)

    def ground(self, b, W, D):
        b.ground_storefront(W, D, self.G, dict(
            pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Base", bay_span=3.6,
            awnings=True, awning_mat="PBR_Awning_Fabric", sconces=True,
        ))
        self._spine(b, W, D, 3.75, self.G)

    def floor(self, b, W, D, y, k):
        S = self.S
        b.window_band(W, D, y, S, dict(
            bay_span=3.0, win_ratio=0.54, sill_frac=0.24, head_frac=0.18,
            recess=0.38, mullion_v=1, sill_out=0.12, eyebrow_out=0.32, juliet=(k == 1), seed=311 + k * 19,
        ))
        self._spine(b, W, D, y, y + S)
        # Recessed decorative panel on the spine between floors
        for sz in (-1, 1):
            b.box("PBR_Plaster_Trim", 3.4, 0.5, 0.2, 0, y + 0.35, sz * (D * 0.5 + 0.52))

    def crown(self, b, W, D, y):
        b.rooftop_package(W, D, y, 33, dict(parapet_h=1.15))
        # Spine steps up above the parapet into a stepped Deco crest
        for sz in (-1, 1):
            b.pier_run("PBR_Plaster_Trim", 5.2, 0.58, 0, sz * (D * 0.5 + 0.18), y, y + 1.6)
            b.pier_run("PBR_Plaster_Trim", 3.2, 0.62, 0, sz * (D * 0.5 + 0.20), y, y + 2.6)
            b.pier_run("PBR_Accent_Trim", 1.1, 0.68, 0, sz * (D * 0.5 + 0.24), y, y + 3.6)
        b.box("Neon_Accent", 5.4, 0.14, D + 0.72, 0, y + 1.5, 0)


# ═══════════════════════════════════════════════════════════════════════════════
# 4-6. DOWNTOWN BISCAYNE / BRICKELL SKYSCRAPERS
# ═══════════════════════════════════════════════════════════════════════════════

def _curtain_wall_fins(b, w, d, y0, y1, spacing=2.4, cx=0.0, cz=0.0):
    """Exterior brushed-aluminium vertical curtain-wall mullion fins over [y0, y1]."""
    h = y1 - y0
    if h <= 0.01:
        return
    ym = (y0 + y1) * 0.5
    nx = max(3, int(w / spacing))
    for i in range(nx + 1):
        px = cx - w * 0.5 + (w * i) / nx
        for sz in (-1, 1):
            b.box("Metal_Hvac", 0.13, h, 0.22, px, ym, cz + sz * (d * 0.5 + 0.08))
    nz = max(3, int(d / spacing))
    for i in range(nz + 1):
        pz = cz - d * 0.5 + (d * i) / nz
        for sx in (-1, 1):
            b.box("Metal_Hvac", 0.22, h, 0.13, cx + sx * (w * 0.5 + 0.08), ym, pz)


def _tower_floor(b, W, D, y, S, seed, trim="Metal_Hvac", spacing=3.8):
    b.window_band(W, D, y, S, dict(
        wall_mat="PBR_Concrete_Dark", trim_mat=trim, frame_mat="Metal_Dark",
        bay_span=spacing, win_ratio=0.78, sill_frac=0.18, head_frac=0.12,
        recess=0.28, mullion_v=1, lit_chance=0.46, cool_ratio=0.55, seed=seed,
    ))
    b.box("Metal_Hvac", W + 0.26, 0.16, D + 0.26, 0, y + S - 0.06, 0)
    _curtain_wall_fins(b, W, D, y, y + S, spacing=spacing)


def _tower_cap(b, W, D, y, seed):
    b.rooftop_package(W, D, y, seed, dict(parapet_h=1.2, parapet_mat="PBR_Concrete_Dark", cooling_tower=W >= 16))
    b.box("Neon_Accent", W + 0.20, 0.16, D + 0.20, 0, y + 1.15, 0)


class SkyscraperStepped(Arch):
    name = "kit_skyscraper_stepped"
    G, S, grit = 5.4, 3.4, 0.10
    C = 0.3 + 3 * 3.4
    CAP = 1.2
    foundation_mat = "PBR_Concrete_Dark"

    def ground(self, b, W, D):
        b.ground_storefront(W, D, self.G, dict(
            pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Base", bay_span=4.0, recess=0.52,
        ))

    def floor(self, b, W, D, y, k):
        _tower_floor(b, W, D, y, self.S, 401 + k * 13)

    def crown(self, b, W, D, y):
        # Setback sky-terrace with glass balustrade, then a 3-storey stepped crown tower
        b.box("Roof_Membrane", W - 0.4, 0.24, D - 0.4, 0, y + 0.1, 0)
        b.hollow_perimeter("Glass_Balcony", W - 0.12, D - 0.12, 1.1, 0.08, y + 0.65)
        b.hollow_perimeter("Metal_Hvac", W - 0.08, D - 0.08, 0.07, 0.10, y + 1.22)
        uw, ud = W * 0.72, D * 0.72
        for s in range(3):
            fy = y + 0.3 + s * self.S
            b.window_band(uw, ud, fy, self.S, dict(
                wall_mat="PBR_Concrete_Dark", trim_mat="Metal_Hvac", frame_mat="Metal_Dark",
                bay_span=3.6, win_ratio=0.78, sill_frac=0.16, head_frac=0.12,
                recess=0.26, mullion_v=1, lit_chance=0.54, cool_ratio=0.62, seed=481 + s * 19,
            ))
        top = y + self.C
        _curtain_wall_fins(b, uw, ud, y + 0.3, top, spacing=3.6)
        b.rooftop_package(uw, ud, top, 44, dict(parapet_h=1.2, parapet_mat="PBR_Concrete_Dark", cooling_tower=uw >= 12))
        b.box("Neon_Accent", uw + 0.20, 0.16, ud + 0.20, 0, top + 1.15, 0)
        b.cyl("Metal_Hvac", 0.08, 0.28, 7.5, 10, 0, top + 4.9, 0)

    def cap(self, b, W, D, y):
        _tower_cap(b, W, D, y, 45)


class SkyscraperSlanted(Arch):
    name = "kit_skyscraper_slanted"
    G, S, grit = 5.4, 3.5, 0.10
    C = 8.0
    CAP = 1.2
    foundation_mat = "PBR_Concrete_Dark"

    def ground(self, b, W, D):
        b.ground_storefront(W, D, self.G, dict(
            pier_mat="PBR_Concrete_Base", base_mat="PBR_Concrete_Dark", bay_span=4.0, recess=0.52,
        ))

    def floor(self, b, W, D, y, k):
        _tower_floor(b, W, D, y, self.S, 509 + k * 17, spacing=4.0)

    def crown(self, b, W, D, y):
        crown_h = self.C
        steps = 4
        for i in range(steps):
            frac = i / steps
            sw = W * (1.0 - frac * 0.02)
            sd = D * (1.0 - frac * 0.22)
            sy = y + (crown_h / steps) * i
            cz = -D * frac * 0.11
            b.window_band(sw, sd, sy, crown_h / steps, dict(
                wall_mat="PBR_Concrete_Dark", trim_mat="Metal_Hvac", frame_mat="Metal_Dark",
                bay_span=3.2, win_ratio=0.78, sill_frac=0.12, head_frac=0.12,
                recess=0.22, mullion_v=1, lit_chance=0.52, cool_ratio=0.7, cz=cz, seed=590 + i * 7,
            ))
        slope_len = math.hypot(D, crown_h)
        ang = math.atan2(crown_h, D)
        b.box("Metal_Hvac", W + 0.35, 0.42, slope_len, 0, y + crown_h * 0.5 + 0.2, 0, rx=ang, bevel=0.05)
        b.box("Neon_Accent", W + 0.40, 0.16, 0.22, 0, y + crown_h + 0.15, -D * 0.5 + 0.1)

    def cap(self, b, W, D, y):
        _tower_cap(b, W, D, y, 55)


class SkyscraperCantilever(Arch):
    name = "kit_skyscraper_cantilever"
    G, S, grit = 5.2, 3.5, 0.10
    C = 0.18 + 3.5 + 0.2 + 3 * 3.5
    CAP = 1.2
    foundation_mat = "PBR_Concrete_Dark"

    def ground(self, b, W, D):
        b.ground_storefront(W, D, self.G, dict(
            pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Dark", bay_span=4.0, recess=0.55,
        ))

    def floor(self, b, W, D, y, k):
        b.window_band(W, D, y, self.S, dict(
            wall_mat="PBR_Concrete_Dark", trim_mat="PBR_Plaster_Trim", frame_mat="Metal_Dark",
            bay_span=3.3, win_ratio=0.78, sill_frac=0.15, head_frac=0.12,
            recess=0.28, mullion_v=1, lit_chance=0.46, cool_ratio=0.5, seed=607 + k * 11,
        ))

    def crown(self, b, W, D, y):
        sh = self.S
        b.box("PBR_Plaster_Trim", W + 0.5, 0.35, D + 0.5, 0, y, 0)
        b.hollow_perimeter("Glass_Balcony", W + 0.3, D + 0.3, 1.15, 0.08, y + 0.72)
        b.window_band(W * 0.78, D * 0.78, y + 0.18, sh, dict(
            wall_mat="PBR_Concrete_Dark", trim_mat="Metal_Hvac", bay_span=3.2, win_ratio=0.80,
            recess=0.26, lit_chance=0.65, cool_ratio=0.4, seed=661,
        ))
        up_y = y + sh + 0.18
        b.box("PBR_Plaster_Trim", W + 1.0, 0.42, D + 1.0, 0, up_y, 0, bevel=0.04)
        b.record_overhang(up_y - 0.21, 0, 0, W + 1.0, D + 1.0)
        for s in range(3):
            fy = up_y + 0.2 + s * sh
            b.window_band(W + 0.6, D + 0.6, fy, sh, dict(
                wall_mat="PBR_Concrete_Dark", trim_mat="Metal_Hvac", frame_mat="Metal_Dark",
                bay_span=3.4, win_ratio=0.78, sill_frac=0.15, head_frac=0.12,
                recess=0.28, mullion_v=1, lit_chance=0.48, cool_ratio=0.58, seed=683 + s * 13,
            ))
        top = up_y + 0.2 + 3 * sh
        _curtain_wall_fins(b, W + 0.6, D + 0.6, up_y + 0.2, top, spacing=3.4)
        b.rooftop_package(W + 0.6, D + 0.6, top, 66, dict(parapet_h=1.2, parapet_mat="PBR_Plaster_Trim", cooling_tower=W >= 16))

    def cap(self, b, W, D, y):
        b.rooftop_package(W, D, y, 67, dict(parapet_h=1.2, parapet_mat="PBR_Plaster_Trim", cooling_tower=W >= 16))


# ═══════════════════════════════════════════════════════════════════════════════
# 7-8. NORTH BEACH / SUNNY ISLES OCEANFRONT RESORT TOWERS
# ═══════════════════════════════════════════════════════════════════════════════

class ResortWave(Arch):
    name = "kit_resort_wave"
    G, S, C, grit = 4.6, 3.9, 0.6, 0.08

    def ground(self, b, W, D):
        b.ground_storefront(W, D, self.G, dict(
            pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Base", bay_span=4.0, recess=0.48, sconces=True,
        ))

    def floor(self, b, W, D, y, k):
        cw, cd = W * 0.84, D * 0.84
        amp = min(0.95, W * 0.05)
        b.window_band(cw, cd, y, self.S, dict(
            wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Plaster_Trim", frame_mat="Metal_Dark",
            bay_span=3.4, win_ratio=0.76, sill_frac=0.10, head_frac=0.10,
            recess=0.30, mullion_v=2, lit_chance=0.50, cool_ratio=0.32, seed=701 + k * 19,
        ))
        pts = b.wave_slab("PBR_Plaster_Trim", W + 0.8, D + 0.8, 0.34, y + 0.14, amp=amp, phase=k * 1.44, segs_per_side=12)
        b.record_overhang(y - 0.03, 0, 0, W + 1.6, D + 1.6)
        b.wave_railing("Glass_Balcony", pts, y + 0.31, 1.02, thick=0.07)
        b.wave_railing("Metal_Hvac", pts, y + 1.33, 0.06, thick=0.09)

    def crown(self, b, W, D, y):
        cw, cd = W * 0.84, D * 0.84
        b.wave_slab("PBR_Plaster_Trim", W + 1.0, D + 1.0, 0.42, y + 0.18, amp=min(0.85, W * 0.045), phase=2.9, segs_per_side=12)
        b.rooftop_package(cw, cd, y + 0.38, 77, dict(parapet_h=1.0, bulkhead=True, hvac=True))
        pw, pd = min(7.4, cw * 0.6), min(4.4, cd * 0.4)
        b.hollow_perimeter("PBR_Marble_Trim", pw, pd, 0.38, 0.32, y + 0.62, 0, cd * 0.2)
        b.box("Pool_Water", pw - 0.7, 0.28, pd - 0.7, 0, y + 0.60, cd * 0.2)


class ResortTerrace(Arch):
    name = "kit_resort_terrace"
    G, S, grit = 4.6, 3.6, 0.09
    C = 4 * 3.6
    CAP = 1.0

    def _tier(self, b, tw, td, y, seed):
        b.window_band(tw, td, y, self.S, dict(
            wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Marble_Trim", frame_mat="Metal_Dark",
            bay_span=3.4, win_ratio=0.72, sill_frac=0.12, head_frac=0.12,
            recess=0.34, mullion_v=2, lit_chance=0.48, seed=seed,
        ))
        b.box("PBR_Plaster_Trim", tw + 1.4, 0.30, td + 1.4, 0, y + 0.12, 0, bevel=0.04)
        b.box("PBR_Wood_Cedar", tw + 1.15, 0.08, td + 1.15, 0, y - 0.06, 0)
        b.hollow_perimeter("Glass_Balcony", tw + 1.24, td + 1.24, 1.0, 0.07, y + 0.76)
        b.hollow_perimeter("Metal_Dark", tw + 1.26, td + 1.26, 0.06, 0.09, y + 1.28)
        b.record_overhang(y - 0.1, 0, 0, tw + 1.4, td + 1.4)

    def ground(self, b, W, D):
        b.ground_storefront(W, D, self.G, dict(
            pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Base", bay_span=4.0, arched=True, sconces=True,
        ))

    def floor(self, b, W, D, y, k):
        self._tier(b, W * 0.92, D * 0.92, y, 809 + k * 17)

    def crown(self, b, W, D, y):
        # Cascading setback tiers stepping in toward the top
        seed = 851
        for i, f in enumerate((0.78, 0.78, 0.62, 0.62)):
            self._tier(b, W * f, D * f, y + i * self.S, seed + i * 17)
        b.rooftop_package(W * 0.62, D * 0.62, y + 4 * self.S, 88, dict(parapet_h=1.0))

    def cap(self, b, W, D, y):
        b.rooftop_package(W * 0.92, D * 0.92, y, 89, dict(parapet_h=1.0))


# ═══════════════════════════════════════════════════════════════════════════════
# 9-10. CORAL HEIGHTS HISTORIC MEDITERRANEAN REVIVAL
# ═══════════════════════════════════════════════════════════════════════════════

def _quoins(b, W, D, y0, y1, big=0.88, small=0.72):
    corner_piers(b, "PBR_Marble_Trim", 0.68, W, D, 0.26, y0, y1)
    q = math.ceil(max(y0, 0.0))
    while q + 0.42 <= y1:
        qw = big if int(q) % 2 == 0 else small
        for sx in (-1, 1):
            for sz in (-1, 1):
                b.box("PBR_Marble_Trim", qw, 0.42, qw, sx * (W * 0.5 - 0.30), q + 0.2, sz * (D * 0.5 - 0.30))
        q += 1.0


def _med_floor(b, W, D, y, S, seed, juliet):
    b.window_band(W, D, y, S, dict(
        wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Marble_Trim", frame_mat="PBR_Wood_Cedar",
        bay_span=3.6, win_ratio=0.46, sill_frac=0.22, head_frac=0.18,
        recess=0.38, mullion_v=1, mullion_h=1, sill_out=0.14,
        shutters=True, shutter_mat="PBR_Wood_Cedar", juliet=juliet, seed=seed,
    ))


class MedCourtyard(Arch):
    name = "kit_med_courtyard"
    G, S, C, grit = 4.1, 3.5, 0.4, 0.18

    def ground(self, b, W, D):
        b.ground_storefront(W, D, self.G, dict(
            pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Base", bay_span=4.5,
            arched=True, awnings=True, awning_mat="PBR_Awning_Fabric", sconces=True,
        ))
        corner_piers(b, "PBR_Marble_Trim", 0.68, W, D, 0.26, -4.4, self.G)

    def floor(self, b, W, D, y, k):
        _med_floor(b, W, D, y, self.S, 901 + k * 19, juliet=(k == 1))
        _quoins(b, W, D, y, y + self.S)

    def crown(self, b, W, D, y):
        b.box("PBR_Marble_Trim", W + 0.58, 0.36, D + 0.58, 0, y + 0.18, 0, bevel=0.04)
        b.hipped_roof("PBR_Terracotta_Roof", W, D, y + 0.36, min(3.6, W * 0.2), overhang=0.95, rafter_mat="PBR_Wood_Cedar")
        b.box("PBR_Plaster_Wall", 1.3, 2.4, 1.1, W * 0.25, y + 2.6, -D * 0.18, bevel=0.03)
        b.box("PBR_Terracotta_Roof", 1.55, 0.28, 1.35, W * 0.25, y + 3.85, -D * 0.18, bevel=0.03)


class MedBelvedere(Arch):
    name = "kit_med_belvedere"
    G, S, C, grit = 4.1, 3.6, 0.4, 0.17

    def ground(self, b, W, D):
        b.ground_storefront(W, D, self.G, dict(
            pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Base", bay_span=4.5, arched=True, sconces=True,
        ))
        corner_piers(b, "PBR_Marble_Trim", 0.72, W, D, 0.26, -4.4, self.G)

    def floor(self, b, W, D, y, k):
        _med_floor(b, W, D, y, self.S, 1009 + k * 23, juliet=(k == 0))
        corner_piers(b, "PBR_Marble_Trim", 0.72, W, D, 0.26, y, y + self.S)

    def crown(self, b, W, D, y):
        b.box("PBR_Marble_Trim", W + 0.56, 0.36, D + 0.56, 0, y + 0.18, 0, bevel=0.04)
        b.hipped_roof("PBR_Terracotta_Roof", W, D, y + 0.36, min(3.5, W * 0.2), overhang=0.95, rafter_mat="PBR_Wood_Cedar")
        tw, th = min(5.8, W * 0.42), 4.2
        tx, tz = W * 0.5 - tw * 0.5 - 0.35, D * 0.5 - tw * 0.5 - 0.35
        b.window_band(tw, tw, y + 0.56, th, dict(
            wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Marble_Trim", frame_mat="PBR_Wood_Cedar",
            bay_span=2.8, win_ratio=0.56, recess=0.30, cx=tx, cz=tz, seed=1099,
        ))
        b.hipped_roof("PBR_Terracotta_Roof", tw, tw, y + 0.56 + th, 2.2, overhang=0.62, ox=tx, oz=tz, rafter_mat="PBR_Wood_Cedar")


# ═══════════════════════════════════════════════════════════════════════════════
# 11-12. MIDDLE-CLASS MIAMI SUBURBS
# ═══════════════════════════════════════════════════════════════════════════════

class SuburbBungalow(Arch):
    """1960s Miami CBS stucco 2-storey home; the hipped roof counts toward its target height."""
    name = "kit_suburb_bungalow"
    G, S, grit = 3.7, 3.5, 0.22
    C = 2.7
    max_floors = 1

    def ground(self, b, W, D):
        b.window_band(W, D, 0.0, self.G, dict(
            wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Plaster_Trim", frame_mat="Metal_Hvac",
            bay_span=3.8, win_ratio=0.46, sill_frac=0.32, head_frac=0.20,
            recess=0.32, mullion_v=1, mullion_h=1, sill_out=0.10,
            shutters=True, shutter_mat="PBR_Awning_Fabric", seed=1121,
        ))
        b.box("PBR_Wood_Cedar", 1.35, 2.35, 0.14, 0.0, 1.20, D * 0.5 - 0.22)
        b.box("PBR_Plaster_Trim", 1.65, 2.55, 0.24, 0.0, 1.30, D * 0.5 - 0.26)
        b.box("Glass_Window_Lit", 0.16, 0.26, 0.12, 1.05, 2.15, D * 0.5 + 0.06)
        b.sloped_awning("PBR_Awning_Fabric", min(5.6, W * 0.4), 1.35, 3.65, "z", 1, 0.0, D * 0.5)

    def floor(self, b, W, D, y, k):
        uw, ud = W * 0.88, D * 0.86
        b.box("PBR_Plaster_Trim", W + 0.36, 0.24, D + 0.36, 0, y, 0, bevel=0.03)
        b.window_band(uw, ud, y + 0.12, self.S - 0.12, dict(
            wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Plaster_Trim", frame_mat="Metal_Hvac",
            bay_span=3.6, win_ratio=0.48, sill_frac=0.26, head_frac=0.18,
            recess=0.32, mullion_v=1, mullion_h=1, sill_out=0.10,
            shutters=True, shutter_mat="PBR_Awning_Fabric", eyebrow_out=0.28, seed=1153 + k * 7,
        ))
        b.box("Metal_Hvac", 0.92, 0.84, 0.92, W * 0.5 - 0.65, y + 0.54, -D * 0.22, bevel=0.03)
        b.cyl("Metal_Dark", 0.32, 0.32, 0.08, 12, W * 0.5 - 0.65, y + 0.98, -D * 0.22)

    def crown(self, b, W, D, y):
        uw, ud = W * 0.88, D * 0.86
        b.box("PBR_Plaster_Trim", uw + 1.5, 0.20, ud + 1.5, 0, y + 0.02, 0)
        b.hipped_roof("PBR_Shingle_Roof", uw, ud, y + 0.12, 2.5, overhang=0.90, rafter_mat="PBR_Plaster_Trim")
        b.cyl("Metal_Dark", 0.10, 0.10, 0.55, 8, -W * 0.15, y + 2.0, -1.0)


class SuburbRanch(Arch):
    name = "kit_suburb_ranch"
    G, S, grit = 3.8, 3.2, 0.20
    C = 2.4
    max_floors = 1

    def ground(self, b, W, D):
        b.window_band(W, D, 0.0, self.G, dict(
            wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Marble_Trim", frame_mat="PBR_Wood_Cedar",
            bay_span=4.0, win_ratio=0.44, sill_frac=0.30, head_frac=0.20,
            recess=0.34, mullion_v=1, mullion_h=1, sill_out=0.10,
            shutters=True, shutter_mat="PBR_Wood_Cedar", seed=1201,
        ))
        gx = W * 0.24
        gw = min(5.2, W * 0.34)
        b.box("PBR_Plaster_Trim", gw, 2.65, 0.24, gx, 1.35, D * 0.5 - 0.06)
        b.box("PBR_Plaster_Wall", gw - 0.4, 2.45, 0.16, gx, 1.25, D * 0.5 - 0.16)
        for gy in (0.65, 1.25, 1.85):
            b.box("Metal_Dark", gw - 0.45, 0.04, 0.18, gx, gy, D * 0.5 - 0.14)
        b.sloped_awning("PBR_Terracotta_Roof", min(4.8, W * 0.3), 1.25, 3.72, "z", 1, -W * 0.22, D * 0.5)

    def floor(self, b, W, D, y, k):
        uw, ux = W * 0.64, -W * 0.16
        b.window_band(uw, D * 0.90, y, self.S, dict(
            wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Marble_Trim", frame_mat="PBR_Wood_Cedar",
            bay_span=3.5, win_ratio=0.48, sill_frac=0.25, head_frac=0.18,
            recess=0.32, mullion_v=1, mullion_h=1, sill_out=0.10,
            shutters=True, shutter_mat="PBR_Wood_Cedar", cx=ux, seed=1237 + k * 5,
        ))
        # Lower roof over the single-storey garage wing
        b.hipped_roof("PBR_Terracotta_Roof", W * 0.36, D, y, 1.9, overhang=0.72, ox=W * 0.32, rafter_mat="PBR_Wood_Cedar")

    def crown(self, b, W, D, y):
        uw, ux = W * 0.64, -W * 0.16
        b.hipped_roof("PBR_Terracotta_Roof", uw, D * 0.90, y, 2.4, overhang=0.82, ox=ux, rafter_mat="PBR_Wood_Cedar")


# ═══════════════════════════════════════════════════════════════════════════════
# 13-14. ULTRA-WEALTHY MODERNIST MANSIONS
# ═══════════════════════════════════════════════════════════════════════════════

class VillaModern(Arch):
    name = "kit_villa_modern"
    G, S, C, grit = 4.6, 4.8, 0.7, 0.06

    def ground(self, b, W, D):
        b.ground_storefront(W, D, self.G, dict(
            pier_mat="PBR_Marble_Trim", base_mat="PBR_Marble_Trim", bay_span=4.5, recess=0.44, sconces=True,
        ))
        for sx in (-1, 1):
            for sz in (-1, 1):
                b.pier_run("PBR_Plaster_Wall", 2.4, 1.9, sx * (W * 0.5 - 1.15), sz * (D * 0.5 - 0.90), -4.4, self.G)

    def floor(self, b, W, D, y, k):
        S = self.S
        tw, td = W + 1.6, D + 1.6
        b.box("PBR_Marble_Trim", tw, 0.38, td, 0, y, 0, bevel=0.04)
        b.box("PBR_Wood_Cedar", tw - 0.32, 0.10, td - 0.32, 0, y - 0.22, 0)
        b.record_overhang(y - 0.26, 0, 0, tw, td)
        b.hollow_perimeter("Glass_Balcony", tw - 0.16, td - 0.16, 1.02, 0.08, y + 0.70)
        b.hollow_perimeter("Metal_Dark", tw - 0.14, td - 0.14, 0.06, 0.10, y + 1.24)
        uw, ud = W * 0.80, D * 0.78
        b.window_band(uw, ud, y + 0.20, S - 0.2, dict(
            wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Marble_Trim", frame_mat="Metal_Dark",
            bay_span=3.6, win_ratio=0.78, sill_frac=0.08, head_frac=0.10,
            recess=0.38, mullion_v=2, lit_chance=0.58, seed=1305 + k * 11,
        ))
        # Teak brise-soleil louver screen, alternating sides per floor
        side = 1 if k == 0 else -1
        for i in range(9):
            b.box("PBR_Wood_Cedar", 0.09, S - 0.2, 0.30, side * (uw * 0.08 + i * 0.42), y + 0.20 + (S - 0.2) * 0.5, ud * 0.5 + 0.18)

    def crown(self, b, W, D, y):
        rw, rd = W + 2.0, D + 2.0
        ry = y + 0.38
        b.box("PBR_Marble_Trim", rw, 0.46, rd, 0, ry, 0, bevel=0.04)
        b.box("Roof_Membrane", rw - 0.34, 0.14, rd - 0.34, 0, ry + 0.24, 0)
        b.box("PBR_Wood_Cedar", rw - 0.36, 0.10, rd - 0.36, 0, ry - 0.26, 0)
        b.record_overhang(ry - 0.30, 0, 0, rw, rd)
        b.hollow_perimeter("Metal_Dark", rw, rd, 0.22, 0.20, ry + 0.34)


class VillaTerrace(Arch):
    name = "kit_villa_terrace"
    G, S, C, grit = 4.6, 4.6, 1.2, 0.06

    def ground(self, b, W, D):
        b.ground_storefront(W, D, self.G, dict(
            pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Base", bay_span=4.5, recess=0.44, sconces=True,
        ))
        b.pier_run("PBR_Plaster_Wall", 2.8, D * 0.64, -W * 0.5 + 1.35, 0, -4.4, self.G)

    def floor(self, b, W, D, y, k):
        S = self.S
        b.box("PBR_Marble_Trim", W + 1.4, 0.38, D + 1.4, 0, y, 0, bevel=0.04)
        b.box("PBR_Wood_Cedar", W + 1.05, 0.10, D + 1.05, 0, y - 0.22, 0)
        b.record_overhang(y - 0.26, 0, 0, W + 1.4, D + 1.4)
        b.hollow_perimeter("Glass_Balcony", W + 1.24, D + 1.24, 0.98, 0.08, y + 0.68)
        uw, ud, ox = W * 0.72, D * 0.78, W * 0.08
        b.window_band(uw, ud, y + 0.20, S - 0.2, dict(
            wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Marble_Trim", frame_mat="Metal_Dark",
            bay_span=3.4, win_ratio=0.76, sill_frac=0.08, head_frac=0.10,
            recess=0.36, mullion_v=1, cx=ox, lit_chance=0.55, seed=1411 + k * 13,
        ))
        b.pier_run("PBR_Plaster_Wall", 2.8, D * 0.64, -W * 0.5 + 1.35, 0, y, y + S)

    def crown(self, b, W, D, y):
        uw, ud, ox = W * 0.72, D * 0.78, W * 0.08
        b.box("PBR_Marble_Trim", uw + 1.8, 0.44, ud + 1.8, ox, y + 0.22, 0, bevel=0.04)
        b.box("Roof_Membrane", uw + 1.4, 0.12, ud + 1.4, ox, y + 0.44, 0)
        b.box("PBR_Wood_Cedar", uw + 1.45, 0.10, ud + 1.45, ox, y - 0.04, 0)
        b.hollow_perimeter("Glass_Balcony", uw + 1.56, ud + 1.56, 1.02, 0.08, y + 0.94, ox, 0)
        pw, pd = min(5.6, uw * 0.4), min(3.8, ud * 0.3)
        b.hollow_perimeter("PBR_Marble_Trim", pw, pd, 0.30, 0.32, y + 0.60, ox + uw * 0.1, 0)
        b.box("Pool_Water", pw - 0.6, 0.24, pd - 0.6, ox + uw * 0.1, y + 0.58, 0)
        px = ox - uw * 0.22
        for sx in (-1, 1):
            for sz in (-1, 1):
                b.box("Metal_Dark", 0.14, 2.6, 0.14, px + sx * 1.8, y + 1.72, sz * 2.2)
        for r in range(7):
            b.box("PBR_Wood_Cedar", 4.0, 0.12, 0.12, px, y + 3.02, -2.2 + r * 0.73)


# ═══════════════════════════════════════════════════════════════════════════════
# 15. MIDTOWN NIGHTLIFE (NEON STRIP)
# ═══════════════════════════════════════════════════════════════════════════════

class ClubLounge(Arch):
    name = "kit_club_lounge"
    G, S, C, grit = 4.3, 3.9, 1.0, 0.14
    foundation_mat = "PBR_Concrete_Dark"

    def ground(self, b, W, D):
        b.ground_storefront(W, D, self.G, dict(
            pier_mat="PBR_Concrete_Dark", base_mat="PBR_Concrete_Dark", bay_span=4.5,
            awnings=True, awning_mat="Metal_Dark", sconces=True,
        ))
        corner_piers(b, "Metal_Dark", 0.92, W, D, 0.34, -4.4, self.G)

    def floor(self, b, W, D, y, k):
        S = self.S
        b.window_band(W, D, y, S, dict(
            wall_mat="PBR_Concrete_Dark", trim_mat="Metal_Dark", frame_mat="Metal_Hvac",
            bay_span=4.5, win_ratio=0.72, sill_frac=0.20, head_frac=0.18,
            recess=0.40, mullion_v=2, lit_chance=0.62, cool_ratio=0.48, seed=1507 + k * 17,
        ))
        corner_piers(b, "Metal_Dark", 0.92, W, D, 0.34, y, y + S)
        if k == 0:
            n = max(2, int(W / 2.2) // 2)
            for i in range(-n, n + 1):
                b.box("Metal_Hvac", 0.10, S, 0.24, i * 2.2, y + S * 0.5, D * 0.5 + 0.08)
        else:
            b.box("Neon_Accent", W + 0.16, 0.10, D + 0.16, 0, y + S - 0.10, 0)

    def crown(self, b, W, D, y):
        b.rooftop_package(W, D, y, 15, dict(parapet_h=1.0, parapet_mat="PBR_Concrete_Dark"))
        corner_piers(b, "Metal_Dark", 0.92, W, D, 0.34, y, y + 1.4)
        b.box("Neon_Accent", W + 0.16, 0.10, D + 0.16, 0, y + 0.9, 0)


# ═══════════════════════════════════════════════════════════════════════════════
# 16-17. GRITTY WYNWOOD INDUSTRIAL GALLERIES & LOFTS
# ═══════════════════════════════════════════════════════════════════════════════

class WynwoodGallery(Arch):
    name = "kit_wynwood_gallery"
    G, S, C, grit = 4.4, 3.6, 0.8, 0.34

    def _ducts(self, b, W, D, y0, y1):
        for sx in (-1, 1):
            b.pier_run("Metal_Hvac", 0.46, 0.46, sx * (W * 0.5 + 0.24), -D * 0.32, y0, y1)

    def ground(self, b, W, D):
        G = self.G
        corner_piers(b, "PBR_Concrete_Base", 0.86, W, D, 0.32, -4.4, G)
        b.box("PBR_Brick_Wall", W - 0.12, G, D - 0.12, 0, G * 0.5, 0, uv_tile=3.4)
        b.box("PBR_Concrete_Base", W + 0.22, 0.34, D + 0.22, 0, G - 0.1, 0, bevel=0.03)
        door_w, door_h = min(4.8, W * 0.3), 3.4
        for sz in (-1, 1):
            b.box("Metal_Dark", door_w + 0.36, door_h + 0.24, 0.24, 0, door_h * 0.5, sz * (D * 0.5 - 0.04))
            b.box("PBR_Corrugated_Metal", door_w - 0.06, door_h - 0.06, 0.18, 0, door_h * 0.5, sz * (D * 0.5 - 0.08))
            for ry in range(1, 7):
                b.box("Metal_Dark", door_w - 0.04, 0.05, 0.22, 0, ry * 0.48, sz * (D * 0.5 - 0.02))
            b.sloped_awning("PBR_Corrugated_Metal", door_w + 0.8, 1.15, 3.85, "z", sz, 0, sz * D * 0.5)
        gl = min(5.6, D * 0.3)
        for sx in (-1, 1):
            b.quad("Glass_Storefront", gl, 3.0, "x", sx, sx * (W * 0.5 - 0.04), 1.8, 0)
            b.box("Metal_Dark", 0.14, 0.14, gl + 0.2, sx * (W * 0.5 + 0.02), 3.36, 0)
            for mz in (-gl * 0.32, 0.0, gl * 0.32):
                b.box("Metal_Dark", 0.12, 3.0, 0.08, sx * (W * 0.5 + 0.01), 1.8, mz)
        self._ducts(b, W, D, 3.4, G)

    def floor(self, b, W, D, y, k):
        b.window_band(W, D, y, self.S, dict(
            wall_mat="PBR_Brick_Wall", trim_mat="PBR_Concrete_Base", frame_mat="Metal_Dark",
            bay_span=4.0, win_ratio=0.72, sill_frac=0.14, head_frac=0.16,
            recess=0.34, mullion_v=3, mullion_h=1, lit_chance=0.68, sill_out=0.10, seed=1619 + k * 11,
        ))
        corner_piers(b, "PBR_Concrete_Base", 0.86, W, D, 0.32, y, y + self.S)
        self._ducts(b, W, D, y, y + self.S)

    def crown(self, b, W, D, y):
        b.rooftop_package(W, D, y, 16, dict(parapet_h=0.80, parapet_mat="PBR_Concrete_Base", bulkhead=False, hvac=False))
        ridges = max(2, int(D / 6.0))
        rd = (D - 1.8) / ridges
        for r in range(ridges):
            rz = -(D - 1.8) * 0.5 + (r + 0.5) * rd
            b.box("PBR_Corrugated_Metal", W - 1.4, 0.22, rd * 0.86, 0, y + 1.05, rz, rx=0.34)
            b.quad("Glass_Window_Lit", W - 1.6, 1.25, "z", -1, 0, y + 0.82, rz - rd * 0.39)
            b.box("Metal_Dark", W - 1.3, 0.14, 0.20, 0, y + 1.50, rz - rd * 0.39)


class WynwoodLoft(Arch):
    name = "kit_wynwood_loft"
    G, S, C, grit = 4.0, 3.5, 0.95, 0.38

    def ground(self, b, W, D):
        b.ground_storefront(W, D, self.G, dict(
            pier_mat="PBR_Concrete_Base", base_mat="PBR_Concrete_Dark", bay_span=4.5,
            awnings=True, awning_mat="PBR_Corrugated_Metal",
        ))

    def floor(self, b, W, D, y, k):
        S = self.S
        b.window_band(W, D, y, S, dict(
            wall_mat="PBR_Brick_Wall", trim_mat="PBR_Concrete_Base", frame_mat="Metal_Dark",
            bay_span=3.6, win_ratio=0.62, sill_frac=0.20, head_frac=0.16,
            recess=0.36, mullion_v=2, mullion_h=1, sill_out=0.10, ac_chance=0.18, seed=1711 + k * 23,
        ))
        b.box("PBR_Concrete_Base", W + 0.26, 0.22, D + 0.26, 0, y + S - 0.08, 0)
        b.fire_escape("z", 1, -W * 0.22, D * 0.5, [y + 0.1, y + S + 0.1], draw_last=False, phase=k)

    def crown(self, b, W, D, y):
        b.rooftop_package(W, D, y, 17, dict(parapet_h=0.95, parapet_mat="PBR_Brick_Wall", water_tank=True, hvac=True))


# ═══════════════════════════════════════════════════════════════════════════════
# 18-20. WORKING-CLASS BARRIOS & DISTRESSED SLUMS
# ═══════════════════════════════════════════════════════════════════════════════

def _tenement_band(b, W, D, y, S, seed, ac):
    b.window_band(W, D, y, S, dict(
        wall_mat="PBR_Weathered_Stucco", trim_mat="PBR_Concrete_Base", frame_mat="PBR_Rust_Metal",
        bay_span=3.4, win_ratio=0.46, sill_frac=0.28, head_frac=0.20,
        recess=0.32, mullion_v=1, mullion_h=1, sill_out=0.08,
        barred=True, ac_chance=ac, lit_chance=0.38, seed=seed,
    ))


class SlumTenement(Arch):
    name = "kit_slum_tenement"
    G, S, C, grit = 3.8, 3.8, 0.68, 0.58

    def ground(self, b, W, D):
        _tenement_band(b, W, D, 0.0, self.G, 1801, 0.0)

    def floor(self, b, W, D, y, k):
        S = self.S
        _tenement_band(b, W, D, y, S, 1830 + k * 29, 0.58)
        walk_d = 1.25
        b.box("PBR_Concrete_Base", W + 0.2, 0.22, walk_d, 0, y + 0.08, D * 0.5 + walk_d * 0.5)
        b.record_overhang(y - 0.03, 0, D * 0.5 + walk_d * 0.5, W + 0.2, walk_d)
        b.box("PBR_Rust_Metal", W + 0.16, 0.06, 0.06, 0, y + 1.08, D * 0.5 + walk_d - 0.06)
        b.box("PBR_Rust_Metal", W + 0.16, 0.05, 0.05, 0, y + 0.58, D * 0.5 + walk_d - 0.06)
        n = max(6, int(W / 1.4))
        for i in range(n + 1):
            px = -W * 0.48 + i * (W * 0.96 / n)
            b.box("PBR_Rust_Metal", 0.045, 0.98, 0.045, px, y + 0.58, D * 0.5 + walk_d - 0.06)
        b.box("PBR_Rust_Metal", 0.10, S, 0.10, -W * 0.5 - 0.08, y + S * 0.5, D * 0.28)
        b.box("Metal_Hvac", 0.14, 0.58, 0.42, -W * 0.5 - 0.10, y + 1.5, D * 0.28)
        b.fire_escape("x", 1, 0.0, W * 0.5, [y, y + S], draw_last=False, phase=k)

    def crown(self, b, W, D, y):
        b.sloped_awning("PBR_Corrugated_Metal", W + 0.2, 1.35, y - 0.12, "z", 1, 0, D * 0.5, frame_mat="PBR_Rust_Metal")
        b.rooftop_package(W, D, y, 18, dict(parapet_h=0.68, parapet_mat="PBR_Concrete_Base", bulkhead=False, hvac=True, dishes=True))


class SlumBodega(Arch):
    name = "kit_slum_bodega"
    G, S, C, grit = 5.05, 3.4, 0.72, 0.62

    def ground(self, b, W, D):
        lobby_h = 4.2
        b.ground_storefront(W, D, lobby_h, dict(
            pier_mat="PBR_Weathered_Stucco", base_mat="PBR_Concrete_Base", frame_mat="PBR_Rust_Metal",
            glass_mat="Glass_Window_Barred", bay_span=4.2, recess=0.34,
            awnings=True, awning_mat="PBR_Corrugated_Metal", barred=True,
        ))
        b.box("PBR_Corrugated_Metal", min(3.6, W * 0.25), 3.1, 0.18, -W * 0.24, 1.85, D * 0.5 - 0.18)
        b.box("PBR_Rust_Metal", min(3.8, W * 0.26), 0.34, 0.30, -W * 0.24, 3.50, D * 0.5 + 0.05)
        b.box("PBR_Accent_Trim", W + 0.24, 0.85, D + 0.24, 0, lobby_h + 0.42, 0)

    def floor(self, b, W, D, y, k):
        b.window_band(W * 0.94, D * 0.92, y, self.S, dict(
            wall_mat="PBR_Weathered_Stucco", trim_mat="PBR_Concrete_Base", frame_mat="PBR_Rust_Metal",
            bay_span=3.6, win_ratio=0.44, sill_frac=0.26, head_frac=0.20,
            recess=0.30, mullion_v=1, barred=True, ac_chance=0.65, lit_chance=0.35, seed=1907 + k * 13,
        ))

    def crown(self, b, W, D, y):
        b.rooftop_package(W * 0.94, D * 0.92, y, 19, dict(parapet_h=0.72, parapet_mat="PBR_Weathered_Stucco", bulkhead=False, hvac=True, dishes=True))


class SlumProjects(Arch):
    name = "kit_slum_projects"
    G, S, C, grit = 3.87, 3.87, 0.78, 0.56

    def _band(self, b, W, D, y, seed, ac):
        b.window_band(W, D, y, self.S, dict(
            wall_mat="PBR_Concrete_Base", trim_mat="PBR_Weathered_Stucco", frame_mat="PBR_Rust_Metal",
            bay_span=3.6, win_ratio=0.48, sill_frac=0.26, head_frac=0.18,
            recess=0.38, mullion_v=1, mullion_h=1, barred=True,
            ac_chance=ac, lit_chance=0.40, seed=seed,
        ))

    def _stair_screen(self, b, W, D, y0, y1):
        # Perforated concrete shadow-block stairwell screen on +Z & -Z
        for sz in (-1, 1):
            b.pier_run("PBR_Concrete_Dark", 3.4, 0.42, 0, sz * (D * 0.5 - 0.04), max(y0, 0.2), y1)
            r = math.ceil(max(y0, 1.0))
            while r + 0.5 < y1:
                b.box("PBR_Weathered_Stucco", 3.6, 0.14, 0.22, 0, r + 0.5, sz * (D * 0.5 + 0.14))
                r += 1.0
            for rx in (-1.2, -0.4, 0.4, 1.2):
                b.pier_run("PBR_Weathered_Stucco", 0.14, 0.22, rx, sz * (D * 0.5 + 0.14), max(y0, 0.2), y1)

    def ground(self, b, W, D):
        self._band(b, W, D, 0.0, 2011, 0.0)
        self._stair_screen(b, W, D, 0.0, self.G)

    def floor(self, b, W, D, y, k):
        self._band(b, W, D, y, 2042 + k * 31, 0.52)
        b.box("PBR_Concrete_Base", W + 0.42, 0.24, D + 0.42, 0, y, 0)
        b.record_overhang(y - 0.12, 0, 0, W + 0.42, D + 0.42)
        for sx in (-1, 1):
            bx = sx * (W * 0.34)
            b.box("PBR_Concrete_Base", 4.2, 0.20, 0.95, bx, y + 0.06, D * 0.5 + 0.44)
            b.box("PBR_Rust_Metal", 4.2, 0.06, 0.06, bx, y + 1.02, D * 0.5 + 0.88)
            for i in range(-4, 5):
                b.box("PBR_Rust_Metal", 0.04, 0.94, 0.04, bx + i * 0.48, y + 0.54, D * 0.5 + 0.88)
        self._stair_screen(b, W, D, y, y + self.S)

    def crown(self, b, W, D, y):
        b.rooftop_package(W, D, y, 20, dict(parapet_h=0.78, parapet_mat="PBR_Concrete_Base", bulkhead=True, hvac=True, dishes=True))


ARCHETYPES = [
    ArtDecoZiggurat, ArtDecoStreamline, ArtDecoTripartite,
    SkyscraperStepped, SkyscraperSlanted, SkyscraperCantilever,
    ResortWave, ResortTerrace,
    MedCourtyard, MedBelvedere,
    SuburbBungalow, SuburbRanch,
    VillaModern, VillaTerrace,
    ClubLounge,
    WynwoodGallery, WynwoodLoft,
    SlumTenement, SlumBodega, SlumProjects,
]


if __name__ == "__main__":
    import sys
    only = None
    if "--" in sys.argv:
        args = sys.argv[sys.argv.index("--") + 1:]
        if len(args) >= 2 and args[0] == "--only":
            only = set(args[1].split(","))
    print("[kit-blender] Generating stackable Miami building kits (3 footprint variants each)…")
    for cls in ARCHETYPES:
        arch = cls()
        if only and arch.name not in only:
            continue
        generate(arch)
    print("[kit-blender] Done.")
