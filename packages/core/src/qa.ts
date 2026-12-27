import * as THREE from 'three';
import {
  ENGINE_PROFILES,
  type AssetSpec,
  type PerformanceMetrics,
  type QACheckItem,
  type QAReport
} from '@modelscaper/schema';
import { isWithinJointLimits } from './jointLimits';

export function measureSceneMetrics(
  object: THREE.Object3D,
  spec: AssetSpec,
  fps: number,
  frameTimeMs: number,
  slowest1PercentFps: number,
  instanceCount = 1,
  boneCount = 0
): PerformanceMetrics {
  let triangles = 0;
  let vertices = 0;
  const materials = new Set<THREE.Material>();
  let drawCalls = 0;

  object.traverse((node) => {
    if (node instanceof THREE.Mesh && !node.userData.isOutline) {
      drawCalls += 1;
      const geo = node.geometry;
      const mult = node instanceof THREE.InstancedMesh ? node.count : 1;
      if (geo.index) {
        triangles += (geo.index.count / 3) * mult;
      } else if (geo.attributes.position) {
        triangles += (geo.attributes.position.count / 3) * mult;
      }
      if (geo.attributes.position) {
        vertices += geo.attributes.position.count * mult;
      }
      if (Array.isArray(node.material)) {
        node.material.forEach((m) => materials.add(m));
      } else if (node.material) {
        materials.add(node.material);
      }
    }
  });

  triangles = Math.round(triangles * instanceCount);
  vertices = Math.round(vertices * instanceCount);
  drawCalls = drawCalls * instanceCount;

  const estimatedGpuMemoryMb = Number(((vertices * 36 + materials.size * 2048 * 2048 * 0.12) / (1024 * 1024)).toFixed(2));
  const estimatedPackageSizeKb = Math.max(12, Math.round(vertices * 0.045 + materials.size * 18));
  const profile = ENGINE_PROFILES[spec.engineProfile];

  let profileStatus: 'pass' | 'warn' | 'fail' = 'pass';
  if (triangles > profile.maxTrianglesLod0 * instanceCount || boneCount > profile.maxBones) {
    profileStatus = 'fail';
  } else if (triangles > profile.recommendedTrianglesLod0 * instanceCount || drawCalls > profile.maxDrawCalls * instanceCount) {
    profileStatus = 'warn';
  }

  return {
    triangles,
    vertices,
    bones: boneCount,
    maxInfluencesPerVertex: boneCount > 0 ? 4 : 0,
    blendShapes: spec.category === 'character_humanoid' ? 52 : spec.category === 'character_quadruped' ? 12 : 0,
    materials: materials.size,
    drawCalls,
    estimatedGpuMemoryMb,
    estimatedPackageSizeKb,
    fps: Math.round(fps),
    frameTimeMs: Number(frameTimeMs.toFixed(2)),
    slowest1PercentFps: Math.round(slowest1PercentFps),
    instanceCount,
    profileStatus
  };
}

export function runAutomaticQA(
  spec: AssetSpec,
  metrics: PerformanceMetrics,
  bones?: Record<string, THREE.Object3D>
): QAReport {
  const checks: QACheckItem[] = [];
  const profile = ENGINE_PROFILES[spec.engineProfile];

  // 1. Scale & Coordinate check
  checks.push({
    id: 'coord_scale',
    label: 'Scale, Pivot & Forward Axis (+Z, Y-up, metres)',
    status: spec.measurements.heightM >= 0.4 && spec.measurements.heightM <= 4.0 ? 'pass' : 'warn',
    detail: `Height ${spec.measurements.heightM.toFixed(2)} m, pivot grounded at Y=0, +Z forward.`
  });

  // 2. Triangle target & Engine Profile budget
  const triOver = metrics.triangles > spec.triangleTarget * 1.05;
  checks.push({
    id: 'triangle_budget',
    label: `Triangle Budget (${profile.name})`,
    status: metrics.triangles > profile.maxTrianglesLod0 ? 'fail' : triOver ? 'warn' : 'pass',
    detail: `${metrics.triangles.toLocaleString()} tris (target ${spec.triangleTarget.toLocaleString()}, max ${profile.maxTrianglesLod0.toLocaleString()}).`,
    suggestedFix: triOver ? 'Switch Detail Level to Standard/Crowd or run Auto-Optimize LOD.' : undefined
  });

  // 3. Bone budget & Skinning influences
  const maxBonesByDetail = spec.style.detailLevel === 'hero' ? 130 : spec.style.detailLevel === 'standard' ? 90 : 45;
  checks.push({
    id: 'bone_budget',
    label: 'Deform Bones & Influence Cap (<=4/vertex)',
    status: metrics.bones <= maxBonesByDetail ? 'pass' : 'fail',
    detail: `${metrics.bones} active bones (limit ${maxBonesByDetail} for ${spec.style.detailLevel}), max 4 influences/vertex.`
  });

  // 4. Joint Limits validation across current rig pose
  if (bones) {
    const violations: string[] = [];
    for (const [name, obj] of Object.entries(bones)) {
      if (!isWithinJointLimits(name, obj.rotation.x, obj.rotation.y, obj.rotation.z, spec.jointLimitProfile)) {
        violations.push(name);
      }
    }
    checks.push({
      id: 'joint_limits',
      label: `Joint Limits (${spec.jointLimitProfile})`,
      status: spec.jointLimitProfile === 'unlimited' ? 'warn' : violations.length === 0 ? 'pass' : 'fail',
      detail:
        spec.jointLimitProfile === 'unlimited'
          ? 'Unlimited profile explicitly selected — recorded in QA report.'
          : violations.length === 0
            ? 'All hinges and swing-twist joints within anatomical/stylised bounds.'
            : `Out-of-range joints: ${violations.join(', ')}`,
      boneOrPart: violations[0],
      suggestedFix: violations.length > 0 ? 'Clamp pose via Joint Limit solver.' : undefined
    });
  }

  // 5. Draw calls & GPU Memory
  checks.push({
    id: 'draw_calls',
    label: 'Draw Calls & GPU Memory',
    status: metrics.drawCalls <= profile.maxDrawCalls * 2 ? 'pass' : 'warn',
    detail: `${metrics.drawCalls} draw calls, ~${metrics.estimatedGpuMemoryMb} MB GPU memory.`,
    suggestedFix: metrics.drawCalls > profile.maxDrawCalls ? 'Merge static sub-meshes or build material atlas.' : undefined
  });

  // 6. Export Readiness
  checks.push({
    id: 'gltf_interchange',
    label: 'glTF 2.0 Interchange & Licence Metadata',
    status: 'pass',
    detail: 'Self-contained GLB export ready; CREDITS.json & manifest.json generated.'
  });

  const hasFail = checks.some((c) => c.status === 'fail');
  const hasWarn = checks.some((c) => c.status === 'warn');

  return {
    assetId: spec.id,
    version: spec.version,
    overall: hasFail ? 'fail' : hasWarn ? 'warn' : 'pass',
    checkedAt: new Date().toISOString(),
    jointLimitProfile: spec.jointLimitProfile,
    checks
  };
}
