#!/usr/bin/env python3
"""Google GNM (Generative aNthropometric Model, Apache 2.0) GLB Generator Service.

Generates glTF 2.0 binary (.glb) assets from Google's official GNM V4 checkpoints
(GNM Body V4 and GNM Head V4) with:
  - Real glTF 2.0 facial expression morph targets:
    happy, sad, angry, surprised, jawOpen, blink (both POSITION and NORMAL deltas)
  - Anatomically grounded per-vertex colors (skin, lips, scleras, irises, pupils,
    teeth, gums, tongue) plus a translucent glossy cornea PBR primitive
  - Deterministic seeded identity sampling & uniform height scaling
  - Metadata JSON export for ModelScaper

Usage:
  # Generate default GNM V4 Body + Head GLBs and gnm-meta.json:
  .venv-gnm/bin/python workers/gnm/gnm_service.py

  # Generate a custom GNM asset on demand (e.g. from Vite API proxy):
  .venv-gnm/bin/python workers/gnm/gnm_service.py \
      --variant body --seed 42 --heightScale 1.05 --expression happy \
      --out apps/artifact/public/generated/gnm-custom.glb
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import sys
import time
from typing import Any

import numpy as np
import pygltflib
from pygltflib import (
    ARRAY_BUFFER,
    ELEMENT_ARRAY_BUFFER,
    FLOAT,
    UNSIGNED_INT,
    UNSIGNED_SHORT,
    Accessor,
    Asset,
    Attributes,
    Buffer,
    BufferView,
    GLTF2,
    Material,
    Mesh,
    Node,
    PbrMetallicRoughness,
    Primitive,
    Scene,
)

from gnm.shape import gnm_numpy
from gnm.shape import gnm_utils
from gnm.shape import semantic_sampler
from gnm.shape.conversion.openxr.openxr_to_pca import openxr_to_pca_converter
from gnm.shape.oss_data_loaders import oss_data_loaders

# Canonical morph target order embedded in every generated GNM GLB.
MORPH_TARGET_NAMES: tuple[str, ...] = (
    "happy",
    "sad",
    "angry",
    "surprised",
    "jawOpen",
    "blink",
)

# OpenXR FACS recipes converted via GNM's official OpenXRToPCAConverter
# into the shared 383-dimensional GNM V4 facial expression space.
OPENXR_EXPRESSION_RECIPES: dict[str, dict[str, float]] = {
    "happy": {
        "lip_corner_puller_l": 0.95,
        "lip_corner_puller_r": 0.95,
        "cheek_raiser_l": 0.72,
        "cheek_raiser_r": 0.72,
        "dimpler_l": 0.35,
        "dimpler_r": 0.35,
        "jaw_drop": 0.14,
        "lid_tightener_l": 0.22,
        "lid_tightener_r": 0.22,
    },
    "sad": {
        "inner_brow_raiser_l": 1.00,
        "inner_brow_raiser_r": 1.00,
        "lip_corner_depressor_l": 1.00,
        "lip_corner_depressor_r": 1.00,
        "chin_raiser_b": 0.65,
        "chin_raiser_t": 0.40,
        "brow_lowerer_l": 0.25,
        "brow_lowerer_r": 0.25,
        "lower_lip_depressor_l": 0.20,
        "lower_lip_depressor_r": 0.20,
    },
    "angry": {
        "brow_lowerer_l": 1.00,
        "brow_lowerer_r": 1.00,
        "nose_wrinkler_l": 0.70,
        "nose_wrinkler_r": 0.70,
        "lip_tightener_l": 0.60,
        "lip_tightener_r": 0.60,
        "lip_pressor_l": 0.55,
        "lip_pressor_r": 0.55,
        "upper_lip_raiser_l": 0.40,
        "upper_lip_raiser_r": 0.40,
        "lid_tightener_l": 0.55,
        "lid_tightener_r": 0.55,
    },
    "surprised": {
        "inner_brow_raiser_l": 0.95,
        "inner_brow_raiser_r": 0.95,
        "outer_brow_raiser_l": 0.90,
        "outer_brow_raiser_r": 0.90,
        "upper_lid_raiser_l": 0.80,
        "upper_lid_raiser_r": 0.80,
        "jaw_drop": 0.68,
    },
    "jawOpen": {
        "jaw_drop": 0.95,
        "lower_lip_depressor_l": 0.28,
        "lower_lip_depressor_r": 0.28,
    },
    "blink": {
        "eyes_closed_l": 1.00,
        "eyes_closed_r": 1.00,
    },
}

EXPRESSION_ALIASES: dict[str, str] = {
    "neutral": "neutral",
    "none": "neutral",
    "default": "neutral",
    "happy": "happy",
    "smile": "happy",
    "sad": "sad",
    "angry": "angry",
    "surprised": "surprised",
    "surprise": "surprised",
    "jawopen": "jawOpen",
    "jaw_open": "jawOpen",
    "jaw-open": "jawOpen",
    "open": "jawOpen",
    "blink": "blink",
    "eyesclosed": "blink",
    "eyes_closed": "blink",
}

# Linear RGB per-vertex anatomical colors (glTF 2.0 COLOR_0 uses linear RGB).
# Ordered from broad base regions to fine anatomical overrides.
ANATOMICAL_VERTEX_COLORS: tuple[tuple[str, tuple[float, float, float]], ...] = (
    ("skin", (0.72, 0.50, 0.39)),
    ("upper_lip", (0.58, 0.30, 0.26)),
    ("lower_lip", (0.58, 0.30, 0.26)),
    ("mouth_sock", (0.14, 0.04, 0.04)),
    ("gums", (0.54, 0.20, 0.19)),
    ("tongue", (0.52, 0.18, 0.17)),
    ("teeth", (0.85, 0.82, 0.76)),
    ("scleras", (0.86, 0.85, 0.82)),
    ("irises", (0.11, 0.23, 0.34)),
    ("pupils", (0.012, 0.012, 0.015)),
    ("eye_exteriors", (1.0, 1.0, 1.0)),
)


def _log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def _default_generated_dir() -> Path:
    return _repo_root() / "apps" / "artifact" / "public" / "generated"


def _expression_cache_path() -> Path:
    cache_dir = Path(str(oss_data_loaders.get_default_gnm_cache_dir()))
    cache_dir.mkdir(parents=True, exist_ok=True)
    return cache_dir / "gnm_v4_morph_expressions_pca.npz"


def load_or_build_morph_expression_vectors(
    head_gnm: gnm_numpy.GNM | None = None,
) -> dict[str, np.ndarray]:
    """Returns canonical 383-dim PCA expression vectors for all 6 morph targets.

    Computes them once via Google GNM's official OpenXRToPCAConverter and caches
    them in ~/.cache/gnm/models/ so subsequent on-demand runs are sub-second.
    """
    cache_file = _expression_cache_path()
    if cache_file.exists():
        try:
            with np.load(cache_file, allow_pickle=False) as data:
                if all(name in data for name in MORPH_TARGET_NAMES):
                    return {
                        name: np.asarray(data[name], dtype=np.float32)
                        for name in MORPH_TARGET_NAMES
                    }
        except Exception as exc:
            _log(f"[gnm] Warning: rebuilding expression cache ({exc})")

    _log("[gnm] Computing canonical V4 OpenXR->PCA expression vectors...")
    if head_gnm is None:
        head_gnm = gnm_numpy.GNM.from_remote(
            version=gnm_numpy.GNMMajorVersion.V4,
            variant=gnm_numpy.GNMVariant.HEAD,
        )
    oxr_gnm = gnm_numpy.GNM.from_remote(
        version=gnm_numpy.GNMMajorVersion.V4,
        variant=gnm_numpy.GNMVariant.OPENXR_HEAD,
    )
    converter = openxr_to_pca_converter.OpenXRToPCAConverter(
        pca_gnm=head_gnm, openxr_gnm=oxr_gnm
    )
    oxr_name_to_idx = {name: i for i, name in enumerate(oxr_gnm.expression_names)}

    vectors: dict[str, np.ndarray] = {}
    for target_name in MORPH_TARGET_NAMES:
        recipe = OPENXR_EXPRESSION_RECIPES[target_name]
        oxr_weights = np.zeros(oxr_gnm.expression_dim, dtype=np.float32)
        for blendshape_name, weight in recipe.items():
            oxr_weights[oxr_name_to_idx[blendshape_name]] = weight
        vectors[target_name] = np.asarray(converter(oxr_weights), dtype=np.float32)

    np.savez(cache_file, **vectors)
    return vectors


def sample_identity(
    gnm: gnm_numpy.GNM, variant: str, seed: int
) -> np.ndarray:
    """Returns deterministic identity coefficients for the given seed.

    seed == 0 returns the canonical population-mean template (all zeros).
    seed != 0 samples realistic correlated proportions & facial features.
    """
    if seed == 0:
        return np.zeros(gnm.identity_dim, dtype=np.float32)

    rng = np.random.default_rng(seed)

    if variant == "body":
        identity = np.zeros(gnm.identity_dim, dtype=np.float32)
        region_map = gnm_utils.region_to_component_indices_map(
            gnm_utils.BasisType.IDENTITY, gnm
        )
        if "skel" in region_map and gnm.skeletal_pca_mapping is not None:
            skel_indices = region_map["skel"]
            z_skel = rng.standard_normal(len(skel_indices)).astype(np.float32) * 0.70
            identity[skel_indices] = z_skel @ gnm.skeletal_pca_mapping
        for region, scale in (
            ("body", 0.75),
            ("face", 0.80),
            ("hand", 0.65),
            ("teeth", 0.50),
            ("eyes", 0.40),
        ):
            if region in region_map:
                idx = region_map[region]
                identity[idx] = rng.standard_normal(len(idx)).astype(np.float32) * scale
        return identity

    # Head variant: use GNM's bundled pure-NumPy IdentitySampler CVAE for natural faces.
    try:
        id_sampler = semantic_sampler.IdentitySampler()
        sampled = id_sampler.randomize_identities(num_samples=1, rng=rng)[0]
        if sampled.shape[0] == gnm.identity_dim:
            return np.asarray(sampled, dtype=np.float32)
    except Exception as exc:
        _log(f"[gnm] IdentitySampler fallback to Gaussian PCA ({exc})")

    return (rng.standard_normal(gnm.identity_dim) * 0.80).astype(np.float32)


def resolve_expression_request(
    expression_name: str,
    morph_vectors: dict[str, np.ndarray],
    seed: int,
) -> tuple[str, np.ndarray | None, int | None]:
    """Resolves --expression NAME into either a morph weight index or a custom base PCA vector.

    Returns:
      (canonical_name, base_expression_vector_or_None, active_morph_index_or_None)
    """
    raw = (expression_name or "neutral").strip()
    key = raw.lower()
    canonical = EXPRESSION_ALIASES.get(key)
    if canonical == "neutral":
        return "neutral", None, None
    if canonical in MORPH_TARGET_NAMES:
        return canonical, None, MORPH_TARGET_NAMES.index(canonical)

    # Check GNM semantic_sampler.Expression labels (e.g., smile_wide, squint, snarl, pucker).
    expr_map = {member.name.lower(): member for member in semantic_sampler.Expression}
    if key in expr_map:
        sampler = semantic_sampler.ExpressionSampler()
        rng = np.random.default_rng(seed if seed != 0 else 42)
        vec = sampler.sample_expression(expr_map[key], num_samples=1, rng=rng)[0]
        return key, np.asarray(vec, dtype=np.float32), None

    raise ValueError(
        f"Unsupported expression '{expression_name}'. "
        f"Supported: neutral, {', '.join(MORPH_TARGET_NAMES)}, "
        f"or semantic labels ({', '.join(sorted(expr_map))})."
    )


def compute_anatomical_vertex_colors(gnm: gnm_numpy.GNM) -> np.ndarray:
    """Computes clean linear-RGB per-vertex colors using GNM's named vertex groups."""
    colors = np.tile(np.array([0.72, 0.50, 0.39], dtype=np.float32), (gnm.num_vertices, 1))
    group_names = set(gnm.vertex_group_names)
    for region, rgb in ANATOMICAL_VERTEX_COLORS:
        if region in group_names:
            idx = gnm.vertex_group_indices(region)
            colors[idx] = np.asarray(rgb, dtype=np.float32)
    return np.ascontiguousarray(colors, dtype=np.float32)


def compute_combined_normals(
    vertices: np.ndarray,
    main_triangles: np.ndarray,
    cornea_triangles: np.ndarray,
) -> np.ndarray:
    """Computes clean unit vertex normals for both main surface and cornea shell."""
    normals = gnm_numpy.compute_vertex_normals(vertices, main_triangles).astype(np.float32)
    if len(cornea_triangles) > 0:
        cornea_normals = gnm_numpy.compute_vertex_normals(vertices, cornea_triangles).astype(
            np.float32
        )
        cornea_verts = np.unique(cornea_triangles)
        normals[cornea_verts] = cornea_normals[cornea_verts]

    # Ensure every vertex has a finite non-zero unit normal.
    mags = np.linalg.norm(normals, axis=-1, keepdims=True)
    zero_mask = (mags[:, 0] < 1e-6) | ~np.isfinite(mags[:, 0])
    if np.any(zero_mask):
        normals[zero_mask] = np.array([0.0, 1.0, 0.0], dtype=np.float32)
        mags = np.linalg.norm(normals, axis=-1, keepdims=True)
    normals = normals / np.maximum(mags, 1e-8)
    return np.ascontiguousarray(normals, dtype=np.float32)


class _BinaryBufferBuilder:
    """Packs 4-byte-aligned glTF 2.0 BufferViews and Accessors into a single GLB BIN chunk."""

    def __init__(self) -> None:
        self._chunks: list[bytes] = []
        self._byte_offset = 0
        self.buffer_views: list[BufferView] = []
        self.accessors: list[Accessor] = []

    def add_array(
        self,
        array: np.ndarray,
        *,
        component_type: int,
        accessor_type: str,
        target: int,
        include_minmax: bool = False,
        name: str | None = None,
    ) -> int:
        arr = np.ascontiguousarray(array)
        raw = arr.tobytes()

        # Align start offset to 4 bytes.
        pad_pre = (4 - (self._byte_offset % 4)) % 4
        if pad_pre:
            self._chunks.append(b"\x00" * pad_pre)
            self._byte_offset += pad_pre

        byte_offset = self._byte_offset
        byte_length = len(raw)
        self._chunks.append(raw)
        self._byte_offset += byte_length

        # Pad end to 4-byte boundary.
        pad_post = (4 - (self._byte_offset % 4)) % 4
        if pad_post:
            self._chunks.append(b"\x00" * pad_post)
            self._byte_offset += pad_post

        bv_index = len(self.buffer_views)
        self.buffer_views.append(
            BufferView(
                buffer=0,
                byteOffset=byte_offset,
                byteLength=byte_length,
                target=target,
            )
        )

        acc_kwargs: dict[str, Any] = {
            "bufferView": bv_index,
            "byteOffset": 0,
            "componentType": component_type,
            "count": int(arr.shape[0]),
            "type": accessor_type,
        }
        if name:
            acc_kwargs["name"] = name
        if include_minmax:
            if arr.ndim == 1:
                acc_kwargs["min"] = [float(arr.min())]
                acc_kwargs["max"] = [float(arr.max())]
            else:
                acc_kwargs["min"] = [float(x) for x in arr.min(axis=0)]
                acc_kwargs["max"] = [float(x) for x in arr.max(axis=0)]

        acc_index = len(self.accessors)
        self.accessors.append(Accessor(**acc_kwargs))
        return acc_index

    def build_blob(self) -> bytes:
        return b"".join(self._chunks)


def build_gnm_glb(
    gnm: gnm_numpy.GNM,
    variant: str,
    morph_vectors: dict[str, np.ndarray],
    *,
    seed: int = 0,
    height_scale: float = 1.0,
    expression_name: str = "neutral",
    out_path: Path,
) -> dict[str, Any]:
    """Evaluates GNM V4, constructs a spec-compliant glTF 2.0 GLB with morph targets, and saves it."""
    t0 = time.perf_counter()

    if height_scale <= 0.05 or height_scale > 10.0:
        raise ValueError(f"heightScale must be in (0.05, 10.0], got {height_scale}")

    identity = sample_identity(gnm, variant, seed)
    canonical_expr, base_expr_vec, active_morph_idx = resolve_expression_request(
        expression_name, morph_vectors, seed
    )

    main_triangles = np.asarray(gnm.triangles_group("~eye_exteriors"), dtype=np.int32)
    cornea_triangles = np.asarray(gnm.triangles_group("eye_exteriors"), dtype=np.int32)

    # Evaluate neutral / base pose.
    base_expr = (
        base_expr_vec
        if base_expr_vec is not None
        else np.zeros(gnm.expression_dim, dtype=np.float32)
    )
    raw_base_verts = np.asarray(
        gnm(identity=identity, expression=base_expr), dtype=np.float32
    )

    # Ground-plant neatly on Y = 0 and apply uniform height scaling.
    y_min = float(raw_base_verts[:, 1].min())
    origin_shift = np.array([0.0, y_min, 0.0], dtype=np.float32)
    scale = np.float32(height_scale)

    base_verts = np.ascontiguousarray((raw_base_verts - origin_shift) * scale, dtype=np.float32)
    base_normals = compute_combined_normals(base_verts, main_triangles, cornea_triangles)
    vertex_colors = compute_anatomical_vertex_colors(gnm)

    # Evaluate all 6 facial expression morph targets as POSITION + NORMAL deltas.
    morph_pos_deltas: list[np.ndarray] = []
    morph_norm_deltas: list[np.ndarray] = []
    morph_stats: dict[str, dict[str, float]] = {}

    for target_name in MORPH_TARGET_NAMES:
        target_expr = base_expr + morph_vectors[target_name]
        raw_target_verts = np.asarray(
            gnm(identity=identity, expression=target_expr), dtype=np.float32
        )
        target_verts = (raw_target_verts - origin_shift) * scale
        pos_delta = np.ascontiguousarray(target_verts - base_verts, dtype=np.float32)

        target_normals = compute_combined_normals(
            target_verts, main_triangles, cornea_triangles
        )
        norm_delta = np.ascontiguousarray(target_normals - base_normals, dtype=np.float32)

        morph_pos_deltas.append(pos_delta)
        morph_norm_deltas.append(norm_delta)

        mags = np.linalg.norm(pos_delta, axis=-1)
        morph_stats[target_name] = {
            "maxDisplacementMm": round(float(mags.max()) * 1000.0, 2),
            "activeVertices": int((mags > 5e-4).sum()),
        }

    # Assemble binary buffer and accessors.
    builder = _BinaryBufferBuilder()

    pos_acc = builder.add_array(
        base_verts,
        component_type=FLOAT,
        accessor_type="VEC3",
        target=ARRAY_BUFFER,
        include_minmax=True,
        name="POSITION",
    )
    norm_acc = builder.add_array(
        base_normals,
        component_type=FLOAT,
        accessor_type="VEC3",
        target=ARRAY_BUFFER,
        include_minmax=False,
        name="NORMAL",
    )
    color_acc = builder.add_array(
        vertex_colors,
        component_type=FLOAT,
        accessor_type="VEC3",
        target=ARRAY_BUFFER,
        include_minmax=False,
        name="COLOR_0",
    )

    use_uint16 = gnm.num_vertices <= 65535
    idx_dtype = np.uint16 if use_uint16 else np.uint32
    idx_comp_type = UNSIGNED_SHORT if use_uint16 else UNSIGNED_INT

    main_idx_acc = builder.add_array(
        main_triangles.reshape(-1).astype(idx_dtype),
        component_type=idx_comp_type,
        accessor_type="SCALAR",
        target=ELEMENT_ARRAY_BUFFER,
        include_minmax=False,
        name="INDICES_MAIN",
    )
    cornea_idx_acc: int | None = None
    if len(cornea_triangles) > 0:
        cornea_idx_acc = builder.add_array(
            cornea_triangles.reshape(-1).astype(idx_dtype),
            component_type=idx_comp_type,
            accessor_type="SCALAR",
            target=ELEMENT_ARRAY_BUFFER,
            include_minmax=False,
            name="INDICES_CORNEA",
        )

    gltf_targets: list[Attributes] = []
    for target_name, pos_delta, norm_delta in zip(
        MORPH_TARGET_NAMES, morph_pos_deltas, morph_norm_deltas
    ):
        t_pos_acc = builder.add_array(
            pos_delta,
            component_type=FLOAT,
            accessor_type="VEC3",
            target=ARRAY_BUFFER,
            include_minmax=True,
            name=f"MORPH_POS_{target_name}",
        )
        t_norm_acc = builder.add_array(
            norm_delta,
            component_type=FLOAT,
            accessor_type="VEC3",
            target=ARRAY_BUFFER,
            include_minmax=False,
            name=f"MORPH_NORM_{target_name}",
        )
        gltf_targets.append(Attributes(POSITION=t_pos_acc, NORMAL=t_norm_acc))

    weights = [0.0] * len(MORPH_TARGET_NAMES)
    if active_morph_idx is not None:
        weights[active_morph_idx] = 1.0

    materials = [
        Material(
            name="GNM_Surface_PBR",
            pbrMetallicRoughness=PbrMetallicRoughness(
                baseColorFactor=[1.0, 1.0, 1.0, 1.0],
                metallicFactor=0.04,
                roughnessFactor=0.62,
            ),
            doubleSided=False,
        ),
        Material(
            name="GNM_Cornea_Glass",
            pbrMetallicRoughness=PbrMetallicRoughness(
                baseColorFactor=[1.0, 1.0, 1.0, 0.14],
                metallicFactor=0.0,
                roughnessFactor=0.05,
            ),
            alphaMode="BLEND",
            doubleSided=False,
        ),
    ]

    shared_attrs = Attributes(POSITION=pos_acc, NORMAL=norm_acc, COLOR_0=color_acc)
    primitives = [
        Primitive(
            attributes=shared_attrs,
            indices=main_idx_acc,
            material=0,
            mode=pygltflib.TRIANGLES,
            targets=gltf_targets,
        )
    ]
    if cornea_idx_acc is not None:
        primitives.append(
            Primitive(
                attributes=shared_attrs,
                indices=cornea_idx_acc,
                material=1,
                mode=pygltflib.TRIANGLES,
                targets=gltf_targets,
            )
        )

    blob = builder.build_blob()

    mesh = Mesh(
        name=f"GNM_V4_{variant.upper()}",
        primitives=primitives,
        weights=weights,
        extras={"targetNames": list(MORPH_TARGET_NAMES)},
    )

    gltf = GLTF2(
        asset=Asset(
            version="2.0",
            generator="ModelScaper GNM Service (Google GNM V4, Apache-2.0)",
            copyright="Google LLC - Apache License 2.0 (https://github.com/google/GNM)",
        ),
        scene=0,
        scenes=[
            Scene(
                name=f"GNM_V4_{variant.upper()}_Scene",
                nodes=[0],
                extras={
                    "provider": "google_gnm",
                    "model": f"GNM V4 {variant.capitalize()}",
                    "license": "Apache-2.0",
                    "seed": seed,
                    "heightScale": float(height_scale),
                    "expression": canonical_expr,
                    "jointCount": int(gnm.num_joints),
                    "jointNames": list(gnm.joint_names),
                    "morphTargets": list(MORPH_TARGET_NAMES),
                },
            )
        ],
        nodes=[Node(name=f"GNM_V4_{variant.upper()}", mesh=0)],
        meshes=[mesh],
        materials=materials,
        accessors=builder.accessors,
        bufferViews=builder.buffer_views,
        buffers=[Buffer(byteLength=len(blob))],
    )
    gltf.set_binary_blob(blob)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    gltf.save_binary(str(out_path))

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    bbox_min = [round(float(x), 5) for x in base_verts.min(axis=0)]
    bbox_max = [round(float(x), 5) for x in base_verts.max(axis=0)]
    height_m = round(float(bbox_max[1] - bbox_min[1]), 4)

    return {
        "variant": variant,
        "version": "V4",
        "path": str(out_path),
        "fileName": out_path.name,
        "bytes": out_path.stat().st_size,
        "vertexCount": int(gnm.num_vertices),
        "triangleCount": int(len(main_triangles) + len(cornea_triangles)),
        "mainTriangleCount": int(len(main_triangles)),
        "corneaTriangleCount": int(len(cornea_triangles)),
        "jointCount": int(gnm.num_joints),
        "identityDim": int(gnm.identity_dim),
        "expressionDim": int(gnm.expression_dim),
        "morphTargets": list(MORPH_TARGET_NAMES),
        "morphTargetCount": len(MORPH_TARGET_NAMES),
        "morphStats": morph_stats,
        "seed": seed,
        "heightScale": float(height_scale),
        "expression": canonical_expr,
        "heightMeters": height_m,
        "boundingBox": {"min": bbox_min, "max": bbox_max},
        "license": "Apache-2.0",
        "elapsedMs": elapsed_ms,
    }


def generate_defaults(out_dir: Path, seed: int = 0, height_scale: float = 1.0) -> dict[str, Any]:
    """Generates gnm-body-v4.glb, gnm-head-v4.glb, and gnm-meta.json."""
    out_dir.mkdir(parents=True, exist_ok=True)

    _log("[gnm] Loading Google GNM V4 HEAD from official remote checkpoint...")
    head_gnm = gnm_numpy.GNM.from_remote(
        version=gnm_numpy.GNMMajorVersion.V4,
        variant=gnm_numpy.GNMVariant.HEAD,
    )
    morph_vectors = load_or_build_morph_expression_vectors(head_gnm=head_gnm)

    head_path = out_dir / "gnm-head-v4.glb"
    _log(f"[gnm] Building {head_path.name}...")
    head_info = build_gnm_glb(
        head_gnm,
        "head",
        morph_vectors,
        seed=seed,
        height_scale=height_scale,
        expression_name="neutral",
        out_path=head_path,
    )

    _log("[gnm] Loading Google GNM V4 BODY from official remote checkpoint...")
    body_gnm = gnm_numpy.GNM.from_remote(
        version=gnm_numpy.GNMMajorVersion.V4,
        variant=gnm_numpy.GNMVariant.BODY,
    )
    body_path = out_dir / "gnm-body-v4.glb"
    _log(f"[gnm] Building {body_path.name}...")
    body_info = build_gnm_glb(
        body_gnm,
        "body",
        morph_vectors,
        seed=seed,
        height_scale=height_scale,
        expression_name="neutral",
        out_path=body_path,
    )

    meta = {
        "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "provider": "google_gnm",
        "sourceRepo": "https://github.com/google/GNM",
        "version": "V4",
        "license": "Apache-2.0",
        "morphTargets": list(MORPH_TARGET_NAMES),
        "body": {
            **body_info,
            "glbUrl": "/generated/gnm-body-v4.glb",
        },
        "head": {
            **head_info,
            "glbUrl": "/generated/gnm-head-v4.glb",
        },
    }

    meta_path = out_dir / "gnm-meta.json"
    meta_path.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    _log(f"[gnm] Wrote metadata to {meta_path}")
    return meta


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Generate glTF 2.0 (.glb) parametric humans & heads from Google GNM V4 (Apache 2.0)."
    )
    parser.add_argument(
        "--variant",
        choices=("body", "head", "all"),
        default="all",
        help="Model variant to generate: 'body', 'head', or 'all' (default: all).",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=0,
        help="Deterministic identity seed (0 = canonical population template, >0 = seeded identity).",
    )
    parser.add_argument(
        "--heightScale",
        "--height-scale",
        dest="height_scale",
        type=float,
        default=1.0,
        help="Uniform height scale multiplier (default: 1.0).",
    )
    parser.add_argument(
        "--expression",
        type=str,
        default="neutral",
        help="Initial expression: neutral, happy, sad, angry, surprised, jawOpen, blink, or GNM semantic label.",
    )
    parser.add_argument(
        "--out",
        type=str,
        default=None,
        help="Output .glb file path (required or used when --variant is body or head).",
    )
    parser.add_argument(
        "--out-dir",
        type=str,
        default=None,
        help="Output directory when --variant is 'all' (defaults to apps/artifact/public/generated).",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)

    if args.variant == "all" and args.out is None:
        out_dir = Path(args.out_dir) if args.out_dir else _default_generated_dir()
        meta = generate_defaults(out_dir, seed=args.seed, height_scale=args.height_scale)
        print(json.dumps(meta, indent=2))
        return 0

    variant = "body" if args.variant == "all" else args.variant
    default_name = f"gnm-{variant}-v4.glb"
    out_path = Path(args.out) if args.out else (_default_generated_dir() / default_name)

    gnm_variant = (
        gnm_numpy.GNMVariant.BODY if variant == "body" else gnm_numpy.GNMVariant.HEAD
    )
    _log(f"[gnm] Loading Google GNM V4 {variant.upper()}...")
    gnm_model = gnm_numpy.GNM.from_remote(
        version=gnm_numpy.GNMMajorVersion.V4,
        variant=gnm_variant,
    )
    morph_vectors = load_or_build_morph_expression_vectors(
        head_gnm=gnm_model if variant == "head" else None
    )

    result = build_gnm_glb(
        gnm_model,
        variant,
        morph_vectors,
        seed=args.seed,
        height_scale=args.height_scale,
        expression_name=args.expression,
        out_path=out_path,
    )
    result["generatedAt"] = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
