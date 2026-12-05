"""
Sol Coast — High-Detail Blender 4.2 Architectural Building Kit Generator (20 Socioeconomic Archetypes)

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

Every GLB writes `nativeWidth`, `nativeHeight`, `nativeDepth` into root node extras,
enforces deep hillside foundations (minY <= -4.5m), keeps y in [-0.2, 3.3] strictly within
halfExtent + 0.30m (zero floating ground patios!), applies metric world-space triplanar UVs,
and bakes per-vertex architectural AO + socioeconomic weathering grime into COLOR_0!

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
        mat.blend_method = "BLEND"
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
        self.bms = {}  # matName -> bmesh
        self.overhangs = []  # list of (y_bottom, minX, maxX, minZ, maxZ) for baked under-overhang AO!

    def _bm(self, mat_name):
        if mat_name not in MATERIAL_DEFS:
            raise KeyError(f"Unknown material {mat_name}")
        bm = self.bms.get(mat_name)
        if bm is None:
            bm = bmesh.new()
            self.bms[mat_name] = bm
        return bm

    @staticmethod
    def _to_bl(x, y, z):
        # Three.js (x, y_up, z_fwd) -> Blender (x, -z, y_up)
        # When glTF exporter runs with export_yup=True, Blender (bx, by, bz) -> glTF (bx, bz, -by) = (x, y, z)!
        return Vector((x, -z, y))

    def record_overhang(self, y_bottom, cx, cz, w, d):
        self.overhangs.append((y_bottom, cx - w * 0.5, cx + w * 0.5, cz - d * 0.5, cz + d * 0.5))

    def box(self, mat_name, w, h, d, x, y, z, rx=0.0, ry=0.0, rz=0.0, bevel=0.0, uv_tile=4.0):
        if w <= 0.004 or h <= 0.004 or d <= 0.004:
            return
        tmp = bmesh.new()
        bmesh.ops.create_cube(tmp, size=1.0)
        bmesh.ops.scale(tmp, vec=(w, d, h), verts=tmp.verts)
        if bevel > 0.0:
            bw = min(bevel, min(w, h, d) * 0.35)
            bmesh.ops.bevel(
                tmp,
                geom=list(tmp.edges),
                offset=bw,
                segments=1,
                affect="EDGES",
                clamp_overlap=True,
            )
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
                    # Outer perimeter sash frame
                    self.box(frame_mat, win_w, 0.07, 0.08, u, y_base + sill_h + win_h - 0.035, n_off + sign * (glass_n + 0.04))
                    self.box(frame_mat, win_w, 0.07, 0.08, u, y_base + sill_h + 0.035, n_off + sign * (glass_n + 0.04))
                    for m in range(1, mullion_v + 1):
                        mx = u - win_w * 0.5 + (win_w * m) / (mullion_v + 1)
                        self.box(frame_mat, 0.06, win_h, 0.09, mx, wy, n_off + sign * (glass_n + 0.04))
                    for m in range(1, mullion_h + 1):
                        my = y_base + sill_h + (win_h * m) / (mullion_h + 1)
                        self.box(frame_mat, win_w, 0.06, 0.09, u, my, n_off + sign * (glass_n + 0.04))
                    if sill_out > 0:
                        self.box(trim_mat, win_w + 0.22, 0.13, recess + sill_out, u, y_base + sill_h - 0.05, n_off + sign * (outer_n + sill_out * 0.5), bevel=0.02)
                    if eyebrow_out > 0 and y_base >= 3.3:
                        self.box(trim_mat, win_w + 0.34, 0.14, eyebrow_out + 0.12, u, y_base + sill_h + win_h + 0.08, n_off + sign * (half_n + eyebrow_out * 0.45), bevel=0.02)
                    if shutters:
                        sh_w = min(0.36, pier_w * 0.42)
                        for s_side in (-1, 1):
                            self.box(shutter_mat, sh_w, win_h, 0.06, u + s_side * (win_w * 0.5 + sh_w * 0.52), wy, n_off + sign * (half_n + 0.03))
                    if juliet and y_base >= 3.3:
                        self.box(frame_mat, win_w + 0.18, 0.06, 0.18, u, y_base + sill_h + 0.72, n_off + sign * (half_n + 0.08))
                        for k in range(-2, 3):
                            self.box(frame_mat, 0.035, 0.74, 0.04, u + k * (win_w * 0.2), y_base + sill_h + 0.36, n_off + sign * (half_n + 0.14))
                    if barred:
                        for k in range(-2, 3):
                            self.box("PBR_Rust_Metal", 0.03, win_h, 0.03, u + k * (win_w * 0.2), wy, n_off + sign * (glass_n + 0.08))
                        self.box("PBR_Rust_Metal", win_w, 0.03, 0.03, u, wy, n_off + sign * (glass_n + 0.08))
                    if ac_chance > 0 and y_base >= 3.4 and hash2(seed + i * 7.3, y_base * 1.9 + sign) < ac_chance:
                        self.window_ac_unit("z", sign, u + win_w * 0.18, y_base + sill_h + 0.24, n_off + sign * half_n)
                else:
                    self.quad(g_mat, win_w + 0.04, win_h + 0.04, "x", sign, n_off + sign * glass_n, wy, u)
                    self.box(frame_mat, 0.08, 0.07, win_w, n_off + sign * (glass_n + 0.04), y_base + sill_h + win_h - 0.035, u)
                    self.box(frame_mat, 0.08, 0.07, win_w, n_off + sign * (glass_n + 0.04), y_base + sill_h + 0.035, u)
                    for m in range(1, mullion_v + 1):
                        mz = u - win_w * 0.5 + (win_w * m) / (mullion_v + 1)
                        self.box(frame_mat, 0.09, win_h, 0.06, n_off + sign * (glass_n + 0.04), wy, mz)
                    for m in range(1, mullion_h + 1):
                        my = y_base + sill_h + (win_h * m) / (mullion_h + 1)
                        self.box(frame_mat, 0.09, 0.06, win_w, n_off + sign * (glass_n + 0.04), my, u)
                    if sill_out > 0:
                        self.box(trim_mat, recess + sill_out, 0.13, win_w + 0.22, n_off + sign * (outer_n + sill_out * 0.5), y_base + sill_h - 0.05, u, bevel=0.02)
                    if eyebrow_out > 0 and y_base >= 3.3:
                        self.box(trim_mat, eyebrow_out + 0.12, 0.14, win_w + 0.34, n_off + sign * (half_n + eyebrow_out * 0.45), y_base + sill_h + win_h + 0.08, u, bevel=0.02)
                    if shutters:
                        sh_w = min(0.36, pier_w * 0.42)
                        for s_side in (-1, 1):
                            self.box(shutter_mat, 0.06, win_h, sh_w, n_off + sign * (half_n + 0.03), wy, u + s_side * (win_w * 0.5 + sh_w * 0.52))
                    if juliet and y_base >= 3.3:
                        self.box(frame_mat, 0.18, 0.06, win_w + 0.18, n_off + sign * (half_n + 0.08), y_base + sill_h + 0.72, u)
                        for k in range(-2, 3):
                            self.box(frame_mat, 0.04, 0.74, 0.035, n_off + sign * (half_n + 0.14), y_base + sill_h + 0.36, u + k * (win_w * 0.2))
                    if barred:
                        for k in range(-2, 3):
                            self.box("PBR_Rust_Metal", 0.03, win_h, 0.03, n_off + sign * (glass_n + 0.08), wy, u + k * (win_w * 0.2))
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

    def fire_escape(self, axis, sign, u_center, half_n, y_floors):
        """Authentic external dark/rusted steel fire-escape landings & angled stairs (above y >= 3.5m)."""
        mat = "PBR_Rust_Metal"
        for idx, fy in enumerate(y_floors):
            if fy < 3.4:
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
                    self.box(mat, slen, 0.08, 0.55, u_center, fy + dh * 0.5, sign * (half_n + 0.52), rz=ang if idx % 2 == 0 else -ang)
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
                    self.box(mat, 0.55, 0.08, slen, sign * (half_n + 0.52), fy + dh * 0.5, u_center, rx=ang if idx % 2 == 0 else -ang)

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

    def _bake_vertex_ao(self, me, mat_name):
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
            for (oy, x0, x1, z0, z1) in self.overhangs:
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
        clear_scene()
        root = bpy.data.objects.new(self.name, None)
        bpy.context.collection.objects.link(root)
        root["nativeWidth"] = self.w
        root["nativeHeight"] = self.h
        root["nativeDepth"] = self.d

        total_tris = 0
        for mat_name, bm in self.bms.items():
            if len(bm.faces) == 0:
                bm.free()
                continue
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            me = bpy.data.meshes.new(mat_name)
            bm.to_mesh(me)
            bm.free()
            self._bake_vertex_ao(me, mat_name)
            total_tris += sum(max(1, len(p.vertices) - 2) for p in me.polygons)
            obj = bpy.data.objects.new(mat_name, me)
            obj.data.materials.append(make_blender_mat(mat_name))
            bpy.context.collection.objects.link(obj)
            obj.parent = root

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
        print(f"[kit-blender] {filename:32s} {kb:6.1f} KB | meshes:{len(self.bms):2d} | tris:{total_tris:6d}")


# ═══════════════════════════════════════════════════════════════════════════════
# 1-3. OCEAN DRIVE HISTORIC ART DECO HOTELS
# ═══════════════════════════════════════════════════════════════════════════════

def build_artdeco_ziggurat():
    W, H, D, lobby_h = 18.0, 17.0, 18.0, 4.1
    b = KitBuilder("kit_artdeco_ziggurat", W, H, D, grit=0.14)
    b.foundation(W, D)
    b.ground_storefront(W, D, lobby_h, dict(
        pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Base", bay_span=3.6,
        awnings=True, awning_mat="PBR_Awning_Fabric", sconces=True,
    ))
    # Fluted Art Deco stepped corner pylons (within ground margin <= 0.25m!)
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box("PBR_Plaster_Trim", 0.92, H + 5.2, 0.92, sx * (W * 0.5 - 0.34), (H + 0.8 - 4.4) * 0.5, sz * (D * 0.5 - 0.34), bevel=0.05)
            b.box("PBR_Accent_Trim", 0.26, H + 0.6, 0.26, sx * (W * 0.5 - 0.14), H * 0.5 + 0.3, sz * (D * 0.5 - 0.14))

    story_h = (H - lobby_h) / 3.0
    for s in range(3):
        y = lobby_h + s * story_h
        b.window_band(W, D, y, story_h, dict(
            bay_span=3.0, win_ratio=0.58, sill_frac=0.22, head_frac=0.18,
            recess=0.38, mullion_v=1, mullion_h=1, sill_out=0.12,
            eyebrow_out=0.58 if s in (0, 2) else 0.24, seed=101 + s * 17,
        ))
        # Streamline horizontal racing ribs between floors
        b.box("PBR_Plaster_Trim", W + 0.56, 0.22, D + 0.56, 0, y + story_h - 0.08, 0, bevel=0.03)
        if s == 1:
            b.box("PBR_Accent_Trim", W + 0.62, 0.12, D + 0.62, 0, y + story_h + 0.06, 0)

    # Stepped Art Deco ziggurat parapet + fluted central spire pediment + subtle crown cove
    b.rooftop_package(W, D, H, 11, dict(parapet_h=1.15))
    b.box("PBR_Plaster_Trim", W * 0.56, 2.2, D * 0.56, 0, H + 1.1, 0, bevel=0.05)
    b.box("PBR_Accent_Trim", W * 0.34, 1.35, D * 0.34, 0, H + 2.75, 0, bevel=0.04)
    b.box("Neon_Accent", W + 0.24, 0.12, D + 0.24, 0, H + 1.12, 0)
    b.export("kit_artdeco_ziggurat.glb")


def build_artdeco_streamline():
    W, H, D, lobby_h = 18.0, 15.5, 18.0, 4.0
    b = KitBuilder("kit_artdeco_streamline", W, H, D, grit=0.14)
    b.foundation(W, D)
    b.ground_storefront(W, D, lobby_h, dict(
        pier_mat="PBR_Plaster_Trim", base_mat="PBR_Marble_Trim", bay_span=4.2,
        awnings=True, awning_mat="PBR_Awning_Fabric", sconces=True,
    ))
    story_h = (H - lobby_h) / 3.0
    for s in range(3):
        y = lobby_h + s * story_h
        b.window_band(W, D, y, story_h, dict(
            bay_span=3.6, win_ratio=0.64, sill_frac=0.22, head_frac=0.18,
            recess=0.38, mullion_v=2, sill_out=0.10, seed=203 + s * 23,
        ))
        # Iconic Streamline Moderne rounded-corner continuous eyebrow slabs!
        b.rounded_slab("PBR_Plaster_Trim", W + 1.25, D + 1.25, 0.28, y + story_h - 0.12, radius=1.8, segs=6)
        b.record_overhang(y + story_h - 0.26, 0, 0, W + 1.25, D + 1.25)
        if s == 0:
            b.rounded_slab("PBR_Accent_Trim", W + 1.30, D + 1.30, 0.10, y + story_h + 0.04, radius=1.82, segs=5)
    # Curved rooftop solarium penthouse with nautical porthole rings
    b.rooftop_package(W, D, H, 22, dict(parapet_h=1.05, bulkhead=False))
    b.rounded_slab("PBR_Plaster_Wall", W * 0.54, D * 0.54, 2.8, H + 1.4, radius=1.6, segs=6)
    b.rounded_slab("PBR_Plaster_Trim", W * 0.60, D * 0.60, 0.28, H + 2.9, radius=1.7, segs=6)
    for px in (-2.2, 0.0, 2.2):
        b.cyl("Metal_Dark", 0.42, 0.42, 0.14, 14, px, H + 1.65, D * 0.27 + 0.04, rx=math.pi * 0.5)
        b.cyl("Glass_Window_Lit", 0.34, 0.34, 0.16, 14, px, H + 1.65, D * 0.27 + 0.05, rx=math.pi * 0.5)
    b.box("Neon_Accent", W + 0.22, 0.11, D + 0.22, 0, H + 1.0, 0)
    b.export("kit_artdeco_streamline.glb")


def build_artdeco_tripartite():
    W, H, D, lobby_h = 18.0, 16.5, 18.0, 4.1
    b = KitBuilder("kit_artdeco_tripartite", W, H, D, grit=0.15)
    b.foundation(W, D)
    b.ground_storefront(W, D, lobby_h, dict(
        pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Base", bay_span=3.6,
        awnings=True, awning_mat="PBR_Awning_Fabric", sconces=True,
    ))
    # Central projecting Art Deco vertical spine on +Z/-Z faces (starts cleanly above lobby cornice at y=3.75m!)
    spine_y0 = 3.75
    spine_h1 = (H + 1.6) - spine_y0
    spine_h2 = (H + 2.1) - spine_y0
    for sz in (-1, 1):
        b.box("PBR_Plaster_Trim", 5.2, spine_h1, 0.58, 0, spine_y0 + spine_h1 * 0.5, sz * (D * 0.5 + 0.18), bevel=0.05)
        b.box("PBR_Accent_Trim", 1.1, spine_h2, 0.68, 0, spine_y0 + spine_h2 * 0.5, sz * (D * 0.5 + 0.24), bevel=0.04)
    story_h = (H - lobby_h) / 3.0
    for s in range(3):
        y = lobby_h + s * story_h
        b.window_band(W, D, y, story_h, dict(
            bay_span=3.0, win_ratio=0.54, sill_frac=0.24, head_frac=0.18,
            recess=0.38, mullion_v=1, sill_out=0.12, eyebrow_out=0.32, juliet=(s == 1), seed=311 + s * 19,
        ))
    b.rooftop_package(W, D, H, 33, dict(parapet_h=1.15))
    b.box("Neon_Accent", 5.4, 0.14, D + 0.72, 0, H + 1.5, 0)
    b.export("kit_artdeco_tripartite.glb")


# ═══════════════════════════════════════════════════════════════════════════════
# 4-6. DOWNTOWN BISCAYNE / BRICKELL SKYSCRAPERS
# ═══════════════════════════════════════════════════════════════════════════════

def _curtain_wall_fins(b, w, d, y0, y1, spacing=2.4):
    """Adds real 3D exterior brushed-aluminum vertical curtain-wall mullion fins!"""
    h = y1 - y0
    ym = (y0 + y1) * 0.5
    nx = max(3, int(w / spacing))
    for i in range(nx + 1):
        px = -w * 0.5 + (w * i) / nx
        for sz in (-1, 1):
            b.box("Metal_Hvac", 0.13, h, 0.22, px, ym, sz * (d * 0.5 + 0.08))
    nz = max(3, int(d / spacing))
    for i in range(nz + 1):
        pz = -d * 0.5 + (d * i) / nz
        for sx in (-1, 1):
            b.box("Metal_Hvac", 0.22, h, 0.13, sx * (w * 0.5 + 0.08), ym, pz)


def build_skyscraper_stepped():
    W, H, D, lobby_h = 20.0, 44.0, 20.0, 5.4
    b = KitBuilder("kit_skyscraper_stepped", W, H, D, grit=0.10)
    b.foundation(W, D, 5.0, "PBR_Concrete_Dark")
    b.ground_storefront(W, D, lobby_h, dict(
        pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Base", bay_span=4.0, recess=0.52,
    ))
    # Main tower shaft (8 floors)
    s1_h = 3.4
    for s in range(8):
        y = lobby_h + s * s1_h
        b.window_band(W, D, y, s1_h, dict(
            wall_mat="PBR_Concrete_Dark", trim_mat="Metal_Hvac", frame_mat="Metal_Dark",
            bay_span=2.85, win_ratio=0.78, sill_frac=0.18, head_frac=0.12,
            recess=0.28, mullion_v=1, lit_chance=0.46, cool_ratio=0.55, seed=401 + s * 13,
        ))
        b.box("Metal_Hvac", W + 0.26, 0.16, D + 0.26, 0, y + s1_h - 0.06, 0)
    mid_y = lobby_h + 8 * s1_h
    _curtain_wall_fins(b, W, D, lobby_h, mid_y, spacing=2.85)

    # Setback sky-terrace with glass balustrade
    b.box("Roof_Membrane", W - 0.4, 0.24, D - 0.4, 0, mid_y + 0.1, 0)
    b.hollow_perimeter("Glass_Balcony", W - 0.12, D - 0.12, 1.1, 0.08, mid_y + 0.65)
    b.hollow_perimeter("Metal_Hvac", W - 0.08, D - 0.08, 0.07, 0.10, mid_y + 1.22)

    # Upper stepped crown tower (3 floors)
    uw, ud = W * 0.72, D * 0.72
    u_h = (H - mid_y) / 3.0
    for s in range(3):
        y = mid_y + s * u_h
        b.window_band(uw, ud, y, u_h, dict(
            wall_mat="PBR_Concrete_Dark", trim_mat="Metal_Hvac", frame_mat="Metal_Dark",
            bay_span=2.8, win_ratio=0.78, sill_frac=0.16, head_frac=0.12,
            recess=0.26, mullion_v=1, lit_chance=0.54, cool_ratio=0.62, seed=481 + s * 19,
        ))
    _curtain_wall_fins(b, uw, ud, mid_y, H, spacing=2.8)
    b.rooftop_package(uw, ud, H, 44, dict(parapet_h=1.2, parapet_mat="PBR_Concrete_Dark", cooling_tower=True))
    b.box("Neon_Accent", uw + 0.20, 0.16, ud + 0.20, 0, H + 1.15, 0)
    b.cyl("Metal_Hvac", 0.08, 0.28, 7.5, 10, 0, H + 4.9, 0)
    b.export("kit_skyscraper_stepped.glb")


def build_skyscraper_slanted():
    W, H, D, lobby_h = 20.0, 46.0, 20.0, 5.4
    b = KitBuilder("kit_skyscraper_slanted", W, H, D, grit=0.10)
    b.foundation(W, D, 5.0, "PBR_Concrete_Dark")
    b.ground_storefront(W, D, lobby_h, dict(
        pier_mat="PBR_Concrete_Base", base_mat="PBR_Concrete_Dark", bay_span=4.0, recess=0.52,
    ))
    shaft_floors = 9
    sh = 3.5
    for s in range(shaft_floors):
        y = lobby_h + s * sh
        is_mech = s == 5
        b.window_band(W, D, y, sh, dict(
            wall_mat="PBR_Concrete_Dark", trim_mat="Metal_Hvac", frame_mat="Metal_Dark",
            bay_span=3.3, win_ratio=0.76 if not is_mech else 0.4,
            sill_frac=0.16, head_frac=0.14, recess=0.30,
            mullion_v=2 if not is_mech else 4, lit_chance=0.44 if not is_mech else 0.0,
            cool_ratio=0.60, seed=509 + s * 17,
        ))
        b.box("Metal_Hvac", W + 0.24, 0.14, D + 0.24, 0, y + sh - 0.06, 0)
    top_y = lobby_h + shaft_floors * sh
    _curtain_wall_fins(b, W, D, lobby_h, top_y, spacing=3.3)

    # Sculpted slanted wedge architectural glass crown!
    crown_h = H - top_y
    steps = 4
    for i in range(steps):
        frac = i / steps
        sw = W * (1.0 - frac * 0.02)
        sd = D * (1.0 - frac * 0.22)
        sy = top_y + (crown_h / steps) * i
        cz = -D * frac * 0.11
        b.window_band(sw, sd, sy, crown_h / steps, dict(
            wall_mat="PBR_Concrete_Dark", trim_mat="Metal_Hvac", frame_mat="Metal_Dark",
            bay_span=3.2, win_ratio=0.78, sill_frac=0.12, head_frac=0.12,
            recess=0.22, mullion_v=1, lit_chance=0.52, cool_ratio=0.7, cz=cz, seed=590 + i * 7,
        ))
    # Diagonal angled roof blade capping the slanted crown
    slope_len = math.hypot(D, crown_h)
    ang = math.atan2(crown_h, D)
    b.box("Metal_Hvac", W + 0.35, 0.42, slope_len, 0, top_y + crown_h * 0.5 + 0.2, 0, rx=ang, bevel=0.05)
    b.box("Neon_Accent", W + 0.40, 0.16, 0.22, 0, H + 0.15, -D * 0.5 + 0.1)
    b.export("kit_skyscraper_slanted.glb")


def build_skyscraper_cantilever():
    W, H, D, lobby_h = 20.0, 44.0, 20.0, 5.2
    b = KitBuilder("kit_skyscraper_cantilever", W, H, D, grit=0.10)
    b.foundation(W, D, 5.0, "PBR_Concrete_Dark")
    b.ground_storefront(W, D, lobby_h, dict(
        pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Dark", bay_span=4.0, recess=0.55,
    ))
    # Lower 4 floors standard, middle recessed sky-garden floor, upper cantilevered 5 floors!
    sh = 3.5
    for s in range(4):
        y = lobby_h + s * sh
        b.window_band(W, D, y, sh, dict(
            wall_mat="PBR_Concrete_Dark", trim_mat="PBR_Plaster_Trim", frame_mat="Metal_Dark",
            bay_span=3.3, win_ratio=0.78, sill_frac=0.15, head_frac=0.12,
            recess=0.28, mullion_v=1, lit_chance=0.46, cool_ratio=0.5, seed=607 + s * 11,
        ))
    # Recessed mid-tower sky-lounge floor with glass perimeter railing
    sky_y = lobby_h + 4 * sh
    b.box("PBR_Plaster_Trim", W + 0.5, 0.35, D + 0.5, 0, sky_y, 0)
    b.hollow_perimeter("Glass_Balcony", W + 0.3, D + 0.3, 1.15, 0.08, sky_y + 0.72)
    b.window_band(W * 0.78, D * 0.78, sky_y + 0.18, sh, dict(
        wall_mat="PBR_Concrete_Dark", trim_mat="Metal_Hvac", bay_span=3.2, win_ratio=0.80,
        recess=0.26, lit_chance=0.65, cool_ratio=0.4, seed=661,
    ))
    # Upper cantilevered tower block (bold architectural projection!)
    up_y = sky_y + sh + 0.18
    rem_h = H - up_y
    up_floors = 5
    uh = rem_h / up_floors
    b.box("PBR_Plaster_Trim", W + 1.0, 0.42, D + 1.0, 0, up_y, 0, bevel=0.04)
    b.record_overhang(up_y - 0.21, 0, 0, W + 1.0, D + 1.0)
    for s in range(up_floors):
        y = up_y + 0.2 + s * uh
        b.window_band(W + 0.6, D + 0.6, y, uh, dict(
            wall_mat="PBR_Concrete_Dark", trim_mat="Metal_Hvac", frame_mat="Metal_Dark",
            bay_span=3.4, win_ratio=0.78, sill_frac=0.15, head_frac=0.12,
            recess=0.28, mullion_v=1, lit_chance=0.48, cool_ratio=0.58, seed=683 + s * 13,
        ))
    _curtain_wall_fins(b, W + 0.6, D + 0.6, up_y + 0.2, H + 0.2, spacing=3.4)
    b.rooftop_package(W + 0.6, D + 0.6, H + 0.2, 66, dict(parapet_h=1.2, parapet_mat="PBR_Plaster_Trim", cooling_tower=True))
    b.export("kit_skyscraper_cantilever.glb")


# ═══════════════════════════════════════════════════════════════════════════════
# 7-8. NORTH BEACH / SUNNY ISLES OCEANFRONT RESORT TOWERS
# ═══════════════════════════════════════════════════════════════════════════════

def build_resort_wave():
    W, H, D, lobby_h = 20.0, 32.0, 20.0, 4.6
    b = KitBuilder("kit_resort_wave", W, H, D, grit=0.08)
    b.foundation(W, D)
    b.ground_storefront(W, D, lobby_h, dict(
        pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Base", bay_span=4.0, recess=0.48, sconces=True,
    ))
    floors = 7
    sh = (H - lobby_h) / floors
    cw, cd = W * 0.84, D * 0.84
    for s in range(floors):
        y = lobby_h + s * sh
        b.window_band(cw, cd, y, sh, dict(
            wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Plaster_Trim", frame_mat="Metal_Dark",
            bay_span=3.4, win_ratio=0.76, sill_frac=0.10, head_frac=0.10,
            recess=0.30, mullion_v=2, lit_chance=0.50, cool_ratio=0.32, seed=701 + s * 19,
        ))
        # Sculpted organic sinusoidal wave-balcony slab wrapping all 4 sides!
        pts = b.wave_slab("PBR_Plaster_Trim", W + 0.8, D + 0.8, 0.34, y + 0.14, amp=0.95, phase=s * 0.72, segs_per_side=10)
        b.record_overhang(y - 0.03, 0, 0, W + 1.6, D + 1.6)
        b.wave_railing("Glass_Balcony", pts, y + 0.31, 1.02, thick=0.07)
        b.wave_railing("Metal_Hvac", pts, y + 1.33, 0.06, thick=0.09)

    b.wave_slab("PBR_Plaster_Trim", W + 1.0, D + 1.0, 0.42, H + 0.18, amp=0.85, phase=floors * 0.72, segs_per_side=10)
    b.rooftop_package(cw, cd, H + 0.38, 77, dict(parapet_h=1.0, bulkhead=True, hvac=True))
    # Rooftop infinity pool deck
    b.hollow_perimeter("PBR_Marble_Trim", 7.4, 4.4, 0.38, 0.32, H + 0.62, 0, 2.5)
    b.box("Pool_Water", 6.7, 0.28, 3.7, 0, H + 0.60, 2.5)
    b.export("kit_resort_wave.glb")


def build_resort_terrace():
    W, H, D, lobby_h = 20.0, 30.0, 20.0, 4.6
    b = KitBuilder("kit_resort_terrace", W, H, D, grit=0.09)
    b.foundation(W, D)
    b.ground_storefront(W, D, lobby_h, dict(
        pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Base", bay_span=4.0, arched=True, sconces=True,
    ))
    tiers = [(W * 0.92, D * 0.92, 3), (W * 0.78, D * 0.78, 2), (W * 0.62, D * 0.62, 2)]
    sh = (H - lobby_h) / 7.0
    cur_y = lobby_h
    seed = 809
    for tw, td, count in tiers:
        for s in range(count):
            b.window_band(tw, td, cur_y, sh, dict(
                wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Marble_Trim", frame_mat="Metal_Dark",
                bay_span=3.4, win_ratio=0.72, sill_frac=0.12, head_frac=0.12,
                recess=0.34, mullion_v=2, lit_chance=0.48, seed=seed,
            ))
            b.box("PBR_Plaster_Trim", tw + 1.4, 0.30, td + 1.4, 0, cur_y + 0.12, 0, bevel=0.04)
            b.box("PBR_Wood_Cedar", tw + 1.15, 0.08, td + 1.15, 0, cur_y - 0.06, 0)
            b.hollow_perimeter("Glass_Balcony", tw + 1.24, td + 1.24, 1.0, 0.07, cur_y + 0.76)
            b.hollow_perimeter("Metal_Dark", tw + 1.26, td + 1.26, 0.06, 0.09, cur_y + 1.28)
            b.record_overhang(cur_y - 0.1, 0, 0, tw + 1.4, td + 1.4)
            cur_y += sh
            seed += 17
    b.rooftop_package(tiers[-1][0], tiers[-1][1], cur_y, 88, dict(parapet_h=1.0))
    b.export("kit_resort_terrace.glb")


# ═══════════════════════════════════════════════════════════════════════════════
# 9-10. CORAL HEIGHTS HISTORIC MEDITERRANEAN REVIVAL
# ═══════════════════════════════════════════════════════════════════════════════

def build_med_courtyard():
    W, H, D, lobby_h = 18.0, 14.5, 18.0, 4.1
    b = KitBuilder("kit_med_courtyard", W, H, D, grit=0.18)
    b.foundation(W, D)
    b.ground_storefront(W, D, lobby_h, dict(
        pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Base", bay_span=4.5,
        arched=True, awnings=True, awning_mat="PBR_Awning_Fabric", sconces=True,
    ))
    # Carved limestone corner quoins (staggered stone blocks up all 4 corners!)
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box("PBR_Marble_Trim", 0.68, H + 4.5, 0.68, sx * (W * 0.5 - 0.26), (H - 4.5) * 0.5, sz * (D * 0.5 - 0.26), bevel=0.03)
            for qy in range(4, int(H), 1):
                qw = 0.88 if qy % 2 == 0 else 0.72
                b.box("PBR_Marble_Trim", qw, 0.42, qw, sx * (W * 0.5 - 0.30), qy + 0.2, sz * (D * 0.5 - 0.30), bevel=0.02)

    story_h = (H - lobby_h) / 3.0
    for s in range(3):
        y = lobby_h + s * story_h
        b.window_band(W, D, y, story_h, dict(
            wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Marble_Trim", frame_mat="PBR_Wood_Cedar",
            bay_span=3.6, win_ratio=0.46, sill_frac=0.22, head_frac=0.18,
            recess=0.38, mullion_v=1, mullion_h=1, sill_out=0.14,
            shutters=True, shutter_mat="PBR_Wood_Cedar", juliet=(s == 1), seed=901 + s * 19,
        ))
    b.box("PBR_Marble_Trim", W + 0.58, 0.36, D + 0.58, 0, H - 0.14, 0, bevel=0.04)
    b.hipped_roof("PBR_Terracotta_Roof", W, D, H, 3.6, overhang=0.95, rafter_mat="PBR_Wood_Cedar")
    # Mediterranean stucco chimney with clay cap
    b.box("PBR_Plaster_Wall", 1.3, 2.4, 1.1, W * 0.25, H + 2.4, -D * 0.18, bevel=0.03)
    b.box("PBR_Terracotta_Roof", 1.55, 0.28, 1.35, W * 0.25, H + 3.65, -D * 0.18, bevel=0.03)
    b.export("kit_med_courtyard.glb")


def build_med_belvedere():
    W, H, D, lobby_h = 18.0, 15.0, 18.0, 4.1
    b = KitBuilder("kit_med_belvedere", W, H, D, grit=0.17)
    b.foundation(W, D)
    b.ground_storefront(W, D, lobby_h, dict(
        pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Base", bay_span=4.5, arched=True, sconces=True,
    ))
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box("PBR_Marble_Trim", 0.72, H + 4.5, 0.72, sx * (W * 0.5 - 0.26), (H - 4.5) * 0.5, sz * (D * 0.5 - 0.26), bevel=0.03)
    story_h = (H - lobby_h) / 3.0
    for s in range(3):
        y = lobby_h + s * story_h
        b.window_band(W, D, y, story_h, dict(
            wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Marble_Trim", frame_mat="PBR_Wood_Cedar",
            bay_span=3.6, win_ratio=0.48, sill_frac=0.22, head_frac=0.18,
            recess=0.38, mullion_v=1, mullion_h=1, sill_out=0.14,
            shutters=True, shutter_mat="PBR_Wood_Cedar", juliet=(s == 2), seed=1009 + s * 23,
        ))
    b.box("PBR_Marble_Trim", W + 0.56, 0.36, D + 0.56, 0, H - 0.14, 0, bevel=0.04)
    b.hipped_roof("PBR_Terracotta_Roof", W, D, H, 3.5, overhang=0.95, rafter_mat="PBR_Wood_Cedar")

    # Iconic Coral Gables corner belvedere tower with arched belfry & clay roof
    tw, th = 5.8, 4.2
    tx, tz = W * 0.5 - tw * 0.5 - 0.35, D * 0.5 - tw * 0.5 - 0.35
    b.window_band(tw, tw, H + 0.2, th, dict(
        wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Marble_Trim", frame_mat="PBR_Wood_Cedar",
        bay_span=2.8, win_ratio=0.56, recess=0.30, cx=tx, cz=tz, seed=1099,
    ))
    b.hipped_roof("PBR_Terracotta_Roof", tw, tw, H + 0.2 + th, 2.2, overhang=0.62, ox=tx, oz=tz, rafter_mat="PBR_Wood_Cedar")
    b.export("kit_med_belvedere.glb")


# ═══════════════════════════════════════════════════════════════════════════════
# 11-12. MIDDLE-CLASS MIAMI SUBURBS (COCONUT GROVE / WESTCHESTER / HIGHLANDS)
# ═══════════════════════════════════════════════════════════════════════════════

def build_suburb_bungalow():
    """Authentic 1960s Miami CBS (Concrete Block Stucco) 2-story suburban duplex/bungalow!"""
    W, H, D = 16.0, 9.6, 15.0
    b = KitBuilder("kit_suburb_bungalow", W, H, D, grit=0.22)
    b.foundation(W, D)
    lower_h = 3.7
    upper_h = 3.5

    # Ground floor: recessed residential porch & garage/windows (stays strictly within footprint at y<=3.3!)
    b.window_band(W, D, 0.0, lower_h, dict(
        wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Plaster_Trim", frame_mat="Metal_Hvac",
        bay_span=3.8, win_ratio=0.46, sill_frac=0.32, head_frac=0.20,
        recess=0.32, mullion_v=1, mullion_h=1, sill_out=0.10,
        shutters=True, shutter_mat="PBR_Awning_Fabric", seed=1121,
    ))
    # Recessed suburban paneled front door + brass porch light on +Z facade
    b.box("PBR_Wood_Cedar", 1.35, 2.35, 0.14, 0.0, 1.20, D * 0.5 - 0.22)
    b.box("PBR_Plaster_Trim", 1.65, 2.55, 0.24, 0.0, 1.30, D * 0.5 - 0.26)
    b.box("Glass_Window_Lit", 0.16, 0.26, 0.12, 1.05, 2.15, D * 0.5 + 0.06)

    # Sloped aluminum/canvas Florida hurricane porch awning overhang at y = 3.65m!
    b.sloped_awning("PBR_Awning_Fabric", 5.6, 1.35, 3.65, "z", 1, 0.0, D * 0.5)
    # 2nd floor slightly stepped suburban upper level
    uw, ud = W * 0.88, D * 0.86
    b.box("PBR_Plaster_Trim", W + 0.36, 0.24, D + 0.36, 0, lower_h, 0, bevel=0.03)
    b.window_band(uw, ud, lower_h + 0.12, upper_h, dict(
        wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Plaster_Trim", frame_mat="Metal_Hvac",
        bay_span=3.6, win_ratio=0.48, sill_frac=0.26, head_frac=0.18,
        recess=0.32, mullion_v=1, mullion_h=1, sill_out=0.10,
        shutters=True, shutter_mat="PBR_Awning_Fabric", eyebrow_out=0.28, seed=1153,
    ))
    # Classic Florida hipped asphalt-shingle roof with deep overhanging eaves, gutters & plumbing vents!
    roof_y = lower_h + 0.12 + upper_h
    b.box("PBR_Plaster_Trim", uw + 1.5, 0.20, ud + 1.5, 0, roof_y - 0.08, 0)
    b.hipped_roof("PBR_Shingle_Roof", uw, ud, roof_y, 2.5, overhang=0.90, rafter_mat="PBR_Plaster_Trim")
    # Residential roof exhaust vent & side exterior AC condenser on upper ledge
    b.cyl("Metal_Dark", 0.10, 0.10, 0.55, 8, -2.5, roof_y + 1.9, -1.0)
    b.box("Metal_Hvac", 0.92, 0.84, 0.92, W * 0.5 - 0.65, lower_h + 0.54, -D * 0.22, bevel=0.03)
    b.cyl("Metal_Dark", 0.32, 0.32, 0.08, 12, W * 0.5 - 0.65, lower_h + 0.98, -D * 0.22)
    b.export("kit_suburb_bungalow.glb")


def build_suburb_ranch():
    """Middle-class Florida ranch / Spanish-suburban house with garage bay, terracotta roof & portico!"""
    W, H, D = 17.0, 9.4, 15.0
    b = KitBuilder("kit_suburb_ranch", W, H, D, grit=0.20)
    b.foundation(W, D)
    h1 = 3.8
    h2 = 3.2

    b.window_band(W, D, 0.0, h1, dict(
        wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Marble_Trim", frame_mat="PBR_Wood_Cedar",
        bay_span=4.0, win_ratio=0.44, sill_frac=0.30, head_frac=0.20,
        recess=0.34, mullion_v=1, mullion_h=1, sill_out=0.10,
        shutters=True, shutter_mat="PBR_Wood_Cedar", seed=1201,
    ))
    # Recessed double suburban sectional garage door on right half of +Z front
    gx = W * 0.24
    b.box("PBR_Plaster_Trim", 5.2, 2.65, 0.24, gx, 1.35, D * 0.5 - 0.06)
    b.box("PBR_Plaster_Wall", 4.8, 2.45, 0.16, gx, 1.25, D * 0.5 - 0.16)
    for gy in (0.65, 1.25, 1.85):
        b.box("Metal_Dark", 4.75, 0.04, 0.18, gx, gy, D * 0.5 - 0.14)
    # Recessed covered porch gable accent on left half (y >= 3.45m!)
    b.sloped_awning("PBR_Terracotta_Roof", 4.8, 1.25, 3.72, "z", 1, -W * 0.22, D * 0.5)

    # Split-level upper floor on left 68% of house + lower roof over garage wing!
    uw = W * 0.64
    ux = -W * 0.16
    b.window_band(uw, D * 0.90, h1, h2, dict(
        wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Marble_Trim", frame_mat="PBR_Wood_Cedar",
        bay_span=3.5, win_ratio=0.48, sill_frac=0.25, head_frac=0.18,
        recess=0.32, mullion_v=1, mullion_h=1, sill_out=0.10,
        shutters=True, shutter_mat="PBR_Wood_Cedar", cx=ux, seed=1237,
    ))
    # Terracotta barrel-tile roofs over both the upper split-level & lower garage wing!
    b.hipped_roof("PBR_Terracotta_Roof", uw, D * 0.90, h1 + h2, 2.4, overhang=0.82, ox=ux, rafter_mat="PBR_Wood_Cedar")
    b.hipped_roof("PBR_Terracotta_Roof", W * 0.36, D, h1, 1.9, overhang=0.72, ox=W * 0.32, rafter_mat="PBR_Wood_Cedar")
    b.export("kit_suburb_ranch.glb")


# ═══════════════════════════════════════════════════════════════════════════════
# 13-14. ULTRA-WEALTHY MODERNIST MANSIONS (SUNSET HILLS / KEY SOL / STARLIGHT)
# ═══════════════════════════════════════════════════════════════════════════════

def build_villa_modern():
    W, H, D = 18.0, 10.2, 16.0
    lower_h, upper_h = 4.6, 4.8
    b = KitBuilder("kit_villa_modern", W, H, D, grit=0.06)
    b.foundation(W, D)
    b.ground_storefront(W, D, lower_h, dict(
        pier_mat="PBR_Marble_Trim", base_mat="PBR_Marble_Trim", bay_span=4.5, recess=0.44, sconces=True,
    ))
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box("PBR_Plaster_Wall", 2.4, lower_h + 4.5, 1.9, sx * (W * 0.5 - 1.15), (lower_h - 4.5) * 0.5, sz * (D * 0.5 - 0.90), bevel=0.04)

    # Deep cantilevered 2nd-floor limestone slab + warm cedar soffit + frameless glass rail
    tw, td = W + 1.6, D + 1.6
    b.box("PBR_Marble_Trim", tw, 0.38, td, 0, lower_h, 0, bevel=0.04)
    b.box("PBR_Wood_Cedar", tw - 0.32, 0.10, td - 0.32, 0, lower_h - 0.22, 0)
    b.record_overhang(lower_h - 0.26, 0, 0, tw, td)
    b.hollow_perimeter("Glass_Balcony", tw - 0.16, td - 0.16, 1.02, 0.08, lower_h + 0.70)
    b.hollow_perimeter("Metal_Dark", tw - 0.14, td - 0.14, 0.06, 0.10, lower_h + 1.24)

    uw, ud = W * 0.80, D * 0.78
    b.window_band(uw, ud, lower_h + 0.20, upper_h, dict(
        wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Marble_Trim", frame_mat="Metal_Dark",
        bay_span=3.6, win_ratio=0.78, sill_frac=0.08, head_frac=0.10,
        recess=0.38, mullion_v=2, lit_chance=0.58, seed=1305,
    ))
    # Architectural vertical teak brise-soleil privacy louver screen
    for k in range(9):
        b.box("PBR_Wood_Cedar", 0.09, upper_h, 0.30, uw * 0.08 + k * 0.42, lower_h + 0.20 + upper_h * 0.5, ud * 0.5 + 0.18)

    # Sculptural cantilevered flat roof canopy + recessed cedar soffit + rooftop deck
    rw, rd = W + 2.0, D + 2.0
    ry = lower_h + upper_h + 0.38
    b.box("PBR_Marble_Trim", rw, 0.46, rd, 0, ry, 0, bevel=0.04)
    b.box("Roof_Membrane", rw - 0.34, 0.14, rd - 0.34, 0, ry + 0.24, 0)
    b.box("PBR_Wood_Cedar", rw - 0.36, 0.10, rd - 0.36, 0, ry - 0.26, 0)
    b.record_overhang(ry - 0.30, 0, 0, rw, rd)
    b.hollow_perimeter("Metal_Dark", rw, rd, 0.22, 0.20, ry + 0.34)
    b.export("kit_villa_modern.glb")


def build_villa_terrace():
    W, H, D = 18.0, 11.2, 16.0
    lower_h, upper_h = 4.6, 4.6
    b = KitBuilder("kit_villa_terrace", W, H, D, grit=0.06)
    b.foundation(W, D)
    b.ground_storefront(W, D, lower_h, dict(
        pier_mat="PBR_Marble_Trim", base_mat="PBR_Concrete_Base", bay_span=4.5, recess=0.44, sconces=True,
    ))
    # Asymmetric board-formed architectural shear wall anchored deep below grade
    b.box("PBR_Plaster_Wall", 2.8, H + 4.5, D * 0.64, -W * 0.5 + 1.35, (H - 4.5) * 0.5, 0, bevel=0.04)
    b.box("PBR_Marble_Trim", W + 1.4, 0.38, D + 1.4, 0, lower_h, 0, bevel=0.04)
    b.box("PBR_Wood_Cedar", W + 1.05, 0.10, D + 1.05, 0, lower_h - 0.22, 0)
    b.record_overhang(lower_h - 0.26, 0, 0, W + 1.4, D + 1.4)
    b.hollow_perimeter("Glass_Balcony", W + 1.24, D + 1.24, 0.98, 0.08, lower_h + 0.68)

    uw, ud, ox = W * 0.72, D * 0.78, W * 0.08
    b.window_band(uw, ud, lower_h + 0.20, upper_h, dict(
        wall_mat="PBR_Plaster_Wall", trim_mat="PBR_Marble_Trim", frame_mat="Metal_Dark",
        bay_span=3.4, win_ratio=0.76, sill_frac=0.08, head_frac=0.10,
        recess=0.36, mullion_v=1, cx=ox, lit_chance=0.55, seed=1411,
    ))
    # Rooftop infinity plunge pool + cedar shade pergola!
    roof_y = lower_h + upper_h + 0.20
    b.box("PBR_Marble_Trim", uw + 1.8, 0.44, ud + 1.8, ox, roof_y + 0.22, 0, bevel=0.04)
    b.box("Roof_Membrane", uw + 1.4, 0.12, ud + 1.4, ox, roof_y + 0.44, 0)
    b.box("PBR_Wood_Cedar", uw + 1.45, 0.10, ud + 1.45, ox, roof_y - 0.04, 0)
    b.hollow_perimeter("Glass_Balcony", uw + 1.56, ud + 1.56, 1.02, 0.08, roof_y + 0.94, ox, 0)
    b.hollow_perimeter("PBR_Marble_Trim", 5.6, 3.8, 0.30, 0.32, roof_y + 0.60, ox + 1.4, 0)
    b.box("Pool_Water", 5.0, 0.24, 3.2, ox + 1.4, roof_y + 0.58, 0)
    # Teak pergola over lounge area
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box("Metal_Dark", 0.14, 2.6, 0.14, ox - 3.0 + sx * 1.8, roof_y + 1.72, sz * 2.2)
    for r in range(7):
        b.box("PBR_Wood_Cedar", 4.0, 0.12, 0.12, ox - 3.0, roof_y + 3.02, -2.2 + r * 0.73)
    b.export("kit_villa_terrace.glb")


# ═══════════════════════════════════════════════════════════════════════════════
# 15. MIDTOWN NIGHTLIFE (NEON STRIP)
# ═══════════════════════════════════════════════════════════════════════════════

def build_club_lounge():
    W, H, D, lobby_h = 18.0, 16.0, 18.0, 4.3
    b = KitBuilder("kit_club_lounge", W, H, D, grit=0.14)
    b.foundation(W, D, 4.8, "PBR_Concrete_Dark")
    b.ground_storefront(W, D, lobby_h, dict(
        pier_mat="PBR_Concrete_Dark", base_mat="PBR_Concrete_Dark", bay_span=4.5,
        awnings=True, awning_mat="Metal_Dark", sconces=True,
    ))
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box("Metal_Dark", 0.92, H + 5.2, 0.92, sx * (W * 0.5 - 0.34), (H + 0.8 - 4.4) * 0.5, sz * (D * 0.5 - 0.34), bevel=0.04)

    story_h = (H - lobby_h) / 3.0
    for s in range(3):
        y = lobby_h + s * story_h
        b.window_band(W, D, y, story_h, dict(
            wall_mat="PBR_Concrete_Dark", trim_mat="Metal_Dark", frame_mat="Metal_Hvac",
            bay_span=4.5, win_ratio=0.72, sill_frac=0.20, head_frac=0.18,
            recess=0.40, mullion_v=2, lit_chance=0.62, cool_ratio=0.48, seed=1507 + s * 17,
        ))
        # Architectural vertical metal louver fins along facade
        if s == 1:
            for k in range(-3, 4):
                b.box("Metal_Hvac", 0.10, story_h, 0.24, k * 2.2, y + story_h * 0.5, D * 0.5 + 0.08)
        if s in (0, 2):
            b.box("Neon_Accent", W + 0.16, 0.10, D + 0.16, 0, y + story_h - 0.10, 0)

    b.rooftop_package(W, D, H, 15, dict(parapet_h=1.0, parapet_mat="PBR_Concrete_Dark"))
    b.export("kit_club_lounge.glb")


# ═══════════════════════════════════════════════════════════════════════════════
# 16-17. GRITTY WYNWOOD INDUSTRIAL GALLERIES & LOFTS
# ═══════════════════════════════════════════════════════════════════════════════

def build_wynwood_gallery():
    W, H, D, lobby_h = 20.0, 11.8, 18.0, 4.0
    b = KitBuilder("kit_wynwood_gallery", W, H, D, grit=0.34)
    b.foundation(W, D)
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box("PBR_Concrete_Base", 0.86, H + 5.1, 0.86, sx * (W * 0.5 - 0.32), (H + 0.7 - 4.4) * 0.5, sz * (D * 0.5 - 0.32), bevel=0.03)
    # Lower brick warehouse core + concrete lintel belt
    b.box("PBR_Brick_Wall", W - 0.12, H - 3.2, D - 0.12, 0, (H - 3.2) * 0.5, 0, uv_tile=3.4)
    b.box("PBR_Concrete_Base", W + 0.22, 0.34, D + 0.22, 0, H - 3.2, 0, bevel=0.03)

    # Corrugated steel roll-up loading bay doors + metal channel tracks + industrial steel awnings (y >= 3.55m!)
    door_w, door_h = 4.8, 3.4
    for sz in (-1, 1):
        b.box("Metal_Dark", door_w + 0.36, door_h + 0.24, 0.24, 0, door_h * 0.5, sz * (D * 0.5 - 0.04))
        b.box("PBR_Corrugated_Metal", door_w - 0.06, door_h - 0.06, 0.18, 0, door_h * 0.5, sz * (D * 0.5 - 0.08))
        for ry in range(1, 7):
            b.box("Metal_Dark", door_w - 0.04, 0.05, 0.22, 0, ry * 0.48, sz * (D * 0.5 - 0.02))
        b.sloped_awning("PBR_Corrugated_Metal", door_w + 0.8, 1.15, 3.85, "z", sz, 0, sz * D * 0.5)
    for sx in (-1, 1):
        b.quad("Glass_Storefront", 5.6, 3.3, "x", sx, sx * (W * 0.5 - 0.04), 1.9, 0)
        b.box("Metal_Dark", 0.14, 0.14, 5.8, sx * (W * 0.5 + 0.02), 3.6, 0)
        for mz in (-1.8, 0.0, 1.8):
            b.box("Metal_Dark", 0.12, 3.3, 0.08, sx * (W * 0.5 + 0.01), 1.9, mz)
        # Exterior galvanized industrial exhaust duct running up side wall!
        b.box("Metal_Hvac", 0.46, H - 4.0, 0.46, sx * (W * 0.5 + 0.24), 4.0 + (H - 4.0) * 0.5, -D * 0.32)

    # Upper multi-pane steel factory clerestory windows
    b.window_band(W, D, H - 3.2, 3.2, dict(
        wall_mat="PBR_Brick_Wall", trim_mat="PBR_Concrete_Base", frame_mat="Metal_Dark",
        bay_span=4.0, win_ratio=0.72, sill_frac=0.14, head_frac=0.16,
        recess=0.34, mullion_v=3, mullion_h=1, lit_chance=0.68, sill_out=0.10, seed=1619,
    ))
    # Parapet + authentic sawtooth north-light skylight bays
    b.rooftop_package(W, D, H, 16, dict(parapet_h=0.80, parapet_mat="PBR_Concrete_Base", bulkhead=False, hvac=False))
    ridges = 3
    rd = (D - 1.8) / ridges
    for r in range(ridges):
        rz = -(D - 1.8) * 0.5 + (r + 0.5) * rd
        b.box("PBR_Corrugated_Metal", W - 1.4, 0.22, rd * 0.86, 0, H + 1.05, rz, rx=0.34)
        b.quad("Glass_Window_Lit", W - 1.6, 1.25, "z", -1, 0, H + 0.82, rz - rd * 0.39)
        b.box("Metal_Dark", W - 1.3, 0.14, 0.20, 0, H + 1.50, rz - rd * 0.39)
    b.export("kit_wynwood_gallery.glb")


def build_wynwood_loft():
    """Gritty 3-story brick/concrete adaptive-reuse industrial loft w/ steel fire escape & water tank!"""
    W, H, D, lobby_h = 19.0, 14.5, 17.0, 4.0
    b = KitBuilder("kit_wynwood_loft", W, H, D, grit=0.38)
    b.foundation(W, D)
    b.ground_storefront(W, D, lobby_h, dict(
        pier_mat="PBR_Concrete_Base", base_mat="PBR_Concrete_Dark", bay_span=4.5,
        awnings=True, awning_mat="PBR_Corrugated_Metal",
    ))
    sh = (H - lobby_h) / 3.0
    for s in range(3):
        y = lobby_h + s * sh
        b.window_band(W, D, y, sh, dict(
            wall_mat="PBR_Brick_Wall", trim_mat="PBR_Concrete_Base", frame_mat="Metal_Dark",
            bay_span=3.6, win_ratio=0.62, sill_frac=0.20, head_frac=0.16,
            recess=0.36, mullion_v=2, mullion_h=1, sill_out=0.10, ac_chance=0.18, seed=1711 + s * 23,
        ))
        b.box("PBR_Concrete_Base", W + 0.26, 0.22, D + 0.26, 0, y + sh - 0.08, 0)
    b.fire_escape("z", 1, -W * 0.22, D * 0.5, [lobby_h + 0.1, lobby_h + sh + 0.1, lobby_h + 2 * sh + 0.1])
    b.rooftop_package(W, D, H, 17, dict(parapet_h=0.95, parapet_mat="PBR_Brick_Wall", water_tank=True, hvac=True))
    b.export("kit_wynwood_loft.glb")


# ═══════════════════════════════════════════════════════════════════════════════
# 18-20. WORKING-CLASS BARRIOS & DISTRESSED MIAMI SLUMS (EVERGLADE EDGE / PORT)
# ═══════════════════════════════════════════════════════════════════════════════

def build_slum_tenement():
    """
    Authentic Miami Overtown / Liberty City weathered 3-story concrete-block walk-up tenement:
    cantilevered exterior walkways, rusted tubular railings, window AC units, barred windows,
    exposed conduit & rooftop satellite dishes!
    """
    W, H, D = 18.0, 11.4, 16.0
    b = KitBuilder("kit_slum_tenement", W, H, D, grit=0.58)
    b.foundation(W, D, 4.8, "PBR_Concrete_Base")
    sh = H / 3.0  # 3.8m per floor -> 2nd floor slab starts at y=3.8m (safely > 3.3m!)

    for s in range(3):
        y = s * sh
        b.window_band(W, D, y, sh, dict(
            wall_mat="PBR_Weathered_Stucco", trim_mat="PBR_Concrete_Base", frame_mat="PBR_Rust_Metal",
            bay_span=3.4, win_ratio=0.46, sill_frac=0.28, head_frac=0.20,
            recess=0.32, mullion_v=1, mullion_h=1, sill_out=0.08,
            barred=True, ac_chance=0.58 if s >= 1 else 0.0, lit_chance=0.38, seed=1801 + s * 29,
        ))
        # Cantilevered exterior motel/tenement breezeway walkway + rusted railings on 2nd & 3rd floors!
        if s >= 1:
            walk_d = 1.25
            b.box("PBR_Concrete_Base", W + 0.2, 0.22, walk_d, 0, y + 0.08, D * 0.5 + walk_d * 0.5)
            b.record_overhang(y - 0.03, 0, D * 0.5 + walk_d * 0.5, W + 0.2, walk_d)
            # Rusted steel pipe balcony railing & vertical balusters
            b.box("PBR_Rust_Metal", W + 0.16, 0.06, 0.06, 0, y + 1.08, D * 0.5 + walk_d - 0.06)
            b.box("PBR_Rust_Metal", W + 0.16, 0.05, 0.05, 0, y + 0.58, D * 0.5 + walk_d - 0.06)
            for k in range(13):
                px = -W * 0.48 + k * (W * 0.96 / 12.0)
                b.box("PBR_Rust_Metal", 0.045, 0.98, 0.045, px, y + 0.58, D * 0.5 + walk_d - 0.06)
            # Corrugated tin rain drip overhang over top walkway
            if s == 2:
                b.sloped_awning("PBR_Corrugated_Metal", W + 0.2, 1.35, H - 0.12, "z", 1, 0, D * 0.5, frame_mat="PBR_Rust_Metal")
        # Exterior exposed utility conduit & rusting electrical boxes
        if s >= 1:
            b.box("PBR_Rust_Metal", 0.10, sh, 0.10, -W * 0.5 - 0.08, y + sh * 0.5, D * 0.28)
            b.box("Metal_Hvac", 0.14, 0.58, 0.42, -W * 0.5 - 0.10, y + 1.5, D * 0.28)

    # Exterior angled rusted steel staircase linking 2nd -> 3rd floor walkways!
    b.fire_escape("x", 1, 0.0, W * 0.5, [sh, sh * 2.0])
    b.rooftop_package(W, D, H, 18, dict(parapet_h=0.68, parapet_mat="PBR_Concrete_Base", bulkhead=False, hvac=True, dishes=True))
    b.export("kit_slum_tenement.glb")


def build_slum_bodega():
    """
    Gritty working-class Miami corner bodega / tire-shop / liquor store block (2 stories):
    rolling metal security shutters, burglar bars, sloped rusted corrugated tin awning,
    weathered commercial signband, rooftop swamp cooler & dishes!
    """
    W, H, D = 18.0, 9.2, 16.0
    b = KitBuilder("kit_slum_bodega", W, H, D, grit=0.62)
    b.foundation(W, D, 4.8, "PBR_Concrete_Base")
    lobby_h = 4.2

    b.ground_storefront(W, D, lobby_h, dict(
        pier_mat="PBR_Weathered_Stucco", base_mat="PBR_Concrete_Base", frame_mat="PBR_Rust_Metal",
        glass_mat="Glass_Window_Barred", bay_span=4.2, recess=0.34,
        awnings=True, awning_mat="PBR_Corrugated_Metal", barred=True,
    ))
    # Rolled-down corrugated steel security shutter over side bay
    b.box("PBR_Corrugated_Metal", 3.6, 3.1, 0.18, -W * 0.24, 1.85, D * 0.5 - 0.18)
    b.box("PBR_Rust_Metal", 3.8, 0.34, 0.30, -W * 0.24, 3.50, D * 0.5 + 0.05)

    # Commercial painted fascia parapet signband above ground storefront
    b.box("PBR_Accent_Trim", W + 0.24, 0.85, D + 0.24, 0, lobby_h + 0.42, 0)
    # 2nd floor gritty apartment over shop with window ACs & barred windows
    b.window_band(W * 0.94, D * 0.92, lobby_h + 0.85, H - lobby_h - 0.85, dict(
        wall_mat="PBR_Weathered_Stucco", trim_mat="PBR_Concrete_Base", frame_mat="PBR_Rust_Metal",
        bay_span=3.6, win_ratio=0.44, sill_frac=0.26, head_frac=0.20,
        recess=0.30, mullion_v=1, barred=True, ac_chance=0.65, lit_chance=0.35, seed=1907,
    ))
    b.rooftop_package(W * 0.94, D * 0.92, H, 19, dict(parapet_h=0.72, parapet_mat="PBR_Weathered_Stucco", bulkhead=False, hvac=True, dishes=True))
    b.export("kit_slum_bodega.glb")


def build_slum_projects():
    """
    Distressed 3-story concrete breeze-block low-income housing complex w/ Miami shadow-block
    central stairwell screen, recessed shadowy balconies, barred windows & window AC units!
    """
    W, H, D = 19.0, 11.6, 16.0
    b = KitBuilder("kit_slum_projects", W, H, D, grit=0.56)
    b.foundation(W, D, 4.8, "PBR_Concrete_Base")
    sh = H / 3.0

    for s in range(3):
        y = s * sh
        b.window_band(W, D, y, sh, dict(
            wall_mat="PBR_Concrete_Base", trim_mat="PBR_Weathered_Stucco", frame_mat="PBR_Rust_Metal",
            bay_span=3.6, win_ratio=0.48, sill_frac=0.26, head_frac=0.18,
            recess=0.38, mullion_v=1, mullion_h=1, barred=True,
            ac_chance=0.52 if s >= 1 else 0.0, lit_chance=0.40, seed=2011 + s * 31,
        ))
        # Continuous concrete floor slab eyebrows + dark weathered concrete spandrel trim
        if s >= 1:
            b.box("PBR_Concrete_Base", W + 0.42, 0.24, D + 0.42, 0, y, 0)
            b.record_overhang(y - 0.12, 0, 0, W + 0.42, D + 0.42)
            # Corner recessed-style utility balconies with rusted railings
            for sx in (-1, 1):
                bx = sx * (W * 0.34)
                b.box("PBR_Concrete_Base", 4.2, 0.20, 0.95, bx, y + 0.06, D * 0.5 + 0.44)
                b.box("PBR_Rust_Metal", 4.2, 0.06, 0.06, bx, y + 1.02, D * 0.5 + 0.88)
                for k in range(-4, 5):
                    b.box("PBR_Rust_Metal", 0.04, 0.94, 0.04, bx + k * 0.48, y + 0.54, D * 0.5 + 0.88)

    # Iconic Miami perforated concrete shadow-block central stairwell tower on +Z & -Z!
    for sz in (-1, 1):
        b.box("PBR_Concrete_Dark", 3.4, H - 0.4, 0.42, 0, H * 0.5, sz * (D * 0.5 - 0.04))
        for ry in range(1, int(H) - 1):
            b.box("PBR_Weathered_Stucco", 3.6, 0.14, 0.22, 0, ry + 0.5, sz * (D * 0.5 + 0.14))
        for rx in (-1.2, -0.4, 0.4, 1.2):
            b.box("PBR_Weathered_Stucco", 0.14, H - 0.4, 0.22, rx, H * 0.5, sz * (D * 0.5 + 0.14))

    b.rooftop_package(W, D, H, 20, dict(parapet_h=0.78, parapet_mat="PBR_Concrete_Base", bulkhead=True, hvac=True, dishes=True))
    b.export("kit_slum_projects.glb")


if __name__ == "__main__":
    print("[kit-blender] Generating 20 high-detail socioeconomic Miami architectural building kits…")
    build_artdeco_ziggurat()
    build_artdeco_streamline()
    build_artdeco_tripartite()
    build_skyscraper_stepped()
    build_skyscraper_slanted()
    build_skyscraper_cantilever()
    build_resort_wave()
    build_resort_terrace()
    build_med_courtyard()
    build_med_belvedere()
    build_suburb_bungalow()
    build_suburb_ranch()
    build_villa_modern()
    build_villa_terrace()
    build_club_lounge()
    build_wynwood_gallery()
    build_wynwood_loft()
    build_slum_tenement()
    build_slum_bodega()
    build_slum_projects()
    print("[kit-blender] All 20 building kit GLBs exported cleanly!")
