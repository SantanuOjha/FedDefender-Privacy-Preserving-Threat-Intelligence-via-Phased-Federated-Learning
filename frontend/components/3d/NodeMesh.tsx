"use client";

import * as React from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Line, OrbitControls, Stars } from "@react-three/drei";
import gsap from "gsap";
import * as THREE from "three";

type Vec3 = [number, number, number];

const ORBIT_RADIUS = 4;
const SERVER_COLOR = "#2dd4bf"; // teal — the aggregator
const CLIENT_COLOR = "#fbbf24"; // amber — participating clients
const PARTICLE_COLOR = "#38bdf8"; // sky — weight updates in flight

/** Even points on a ring in the XZ plane. */
function ringPositions(n: number): Vec3[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [Math.cos(a) * ORBIT_RADIUS, 0, Math.sin(a) * ORBIT_RADIUS] as Vec3;
  });
}

/** Central aggregator: a glowing icosahedron that pulses while a run is live. */
function CentralServer({ running }: { running: boolean }) {
  const ref = React.useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (!ref.current) return;
    const t = state.clock.elapsedTime;
    const pulse = running ? 1 + Math.sin(t * 4) * 0.06 : 1;
    ref.current.scale.setScalar(pulse);
    ref.current.rotation.y += 0.004;
  });
  return (
    <mesh ref={ref}>
      <icosahedronGeometry args={[1.15, 1]} />
      <meshStandardMaterial
        color={SERVER_COLOR}
        emissive={SERVER_COLOR}
        emissiveIntensity={running ? 1.4 : 0.6}
        roughness={0.25}
        metalness={0.6}
        flatShading
      />
    </mesh>
  );
}

function ClientNode({ position }: { position: Vec3 }) {
  return (
    <mesh position={position}>
      <dodecahedronGeometry args={[0.45, 0]} />
      <meshStandardMaterial
        color={CLIENT_COLOR}
        emissive={CLIENT_COLOR}
        emissiveIntensity={0.5}
        roughness={0.4}
        metalness={0.3}
        flatShading
      />
    </mesh>
  );
}

/**
 * GSAP-driven weight updates flowing client → server. Fires a fresh burst every
 * time `round` changes. Particles live inside the rotating orbit group, so their
 * local target (0,0,0) always coincides with the server at the world origin.
 */
function WeightParticles({ positions, round }: { positions: Vec3[]; round: number }) {
  const refs = React.useRef<(THREE.Mesh | null)[]>([]);

  React.useEffect(() => {
    if (round <= 0) return;
    const tweens: gsap.core.Tween[] = [];
    positions.forEach((p, i) => {
      const mesh = refs.current[i];
      if (!mesh) return;
      const proxy = { t: 0 };
      mesh.visible = true;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      tweens.push(
        gsap.to(proxy, {
          t: 1,
          duration: 1.4,
          ease: "power2.in",
          delay: i * 0.06,
          onUpdate: () => {
            const k = 1 - proxy.t; // 1 at the client, 0 at the server
            mesh.position.set(p[0] * k, p[1] * k, p[2] * k);
            mesh.scale.setScalar(0.1 + proxy.t * 0.14);
            mat.opacity = proxy.t < 0.85 ? 1 : Math.max(0, (1 - proxy.t) / 0.15);
          },
          onComplete: () => {
            mesh.visible = false;
          },
        })
      );
    });
    return () => tweens.forEach((t) => t.kill());
  }, [round, positions]);

  return (
    <>
      {positions.map((_, i) => (
        <mesh
          key={i}
          visible={false}
          ref={(el) => {
            refs.current[i] = el;
          }}
        >
          <sphereGeometry args={[1, 14, 14]} />
          <meshStandardMaterial
            color={PARTICLE_COLOR}
            emissive={PARTICLE_COLOR}
            emissiveIntensity={2.5}
            transparent
          />
        </mesh>
      ))}
    </>
  );
}

function Scene({ clients, round, running }: { clients: number; round: number; running: boolean }) {
  const orbitRef = React.useRef<THREE.Group>(null);
  const positions = React.useMemo(() => ringPositions(clients), [clients]);

  useFrame((_, delta) => {
    if (orbitRef.current) orbitRef.current.rotation.y += delta * (running ? 0.28 : 0.1);
  });

  return (
    <>
      <ambientLight intensity={0.4} />
      <pointLight position={[0, 6, 0]} intensity={80} color={SERVER_COLOR} />
      <pointLight position={[8, 4, 8]} intensity={40} />
      <Stars radius={60} depth={40} count={1500} factor={4} fade speed={1} />

      <CentralServer running={running} />

      <group ref={orbitRef}>
        {positions.map((p, i) => (
          <ClientNode key={i} position={p} />
        ))}
        {positions.map((p, i) => (
          <Line
            key={`l-${i}`}
            points={[p, [0, 0, 0]]}
            color="#334155"
            lineWidth={1}
            transparent
            opacity={0.5}
          />
        ))}
        <WeightParticles positions={positions} round={round} />
      </group>

      <OrbitControls
        enablePan={false}
        enableZoom
        minDistance={6}
        maxDistance={20}
        autoRotate={false}
      />
    </>
  );
}

export interface NodeMeshProps {
  /** Number of orbiting client nodes to render (clamped 1–10). */
  activeClients: number;
  /** Latest completed round number; incrementing it fires a weight-flow burst. */
  round: number;
  running: boolean;
}

export default function NodeMesh({ activeClients, round, running }: NodeMeshProps) {
  const clients = Math.min(10, Math.max(1, activeClients || 3));
  return (
    <Canvas camera={{ position: [0, 4, 11], fov: 50 }} dpr={[1, 2]}>
      <color attach="background" args={["#070b14"]} />
      <Scene clients={clients} round={round} running={running} />
    </Canvas>
  );
}
