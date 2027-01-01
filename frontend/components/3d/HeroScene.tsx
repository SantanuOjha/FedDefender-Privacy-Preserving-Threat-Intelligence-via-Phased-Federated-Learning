"use client";

import * as React from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import gsap from "gsap";
import { useInView, useReducedMotion } from "motion/react";
import * as THREE from "three";

type Vec3 = [number, number, number];

const INK = "#111314";
const RED = "#a62c37";

const SHIELD = 2.5;
const RING = 1.55;
const CORE = 0.6;

const ATTACKS = 100;
/** Seconds for one attack to cross, and the share of that spent flying in. */
const PERIOD = 10;
const APPROACH = 0.72;

const DIRECTIONS = Array.from({ length: ATTACKS }, (_, i) => {
  // Golden-angle points on the side of the shield that faces the attacks.
  const cos = 1 - ((i + 0.5) / ATTACKS) * 0.75;
  const sin = Math.sqrt(1 - cos * cos);
  const phi = i * 2.39996;
  return new THREE.Vector3(cos, sin * Math.cos(phi), sin * Math.sin(phi));
});

/** Spreads the missed ones evenly through the stream. 37 and 100 share no factor, so each rank is used once. */
const getsThrough = (i: number, missed: number) => (i * 37) % ATTACKS < missed;

const from = new THREE.Vector3();
const hit = new THREE.Vector3();
const dummy = new THREE.Object3D();

/** One dot per attack in every 100: ink ones stop at the shield, red ones reach the model. */
function Attacks({ missed, reach, still }: { missed: number; reach: number; still: boolean }) {
  const mesh = React.useRef<THREE.InstancedMesh>(null);
  const time = React.useRef(0);
  const invalidate = useThree((s) => s.invalidate);

  React.useLayoutEffect(() => {
    const ink = new THREE.Color(INK);
    const red = new THREE.Color(RED);
    for (let i = 0; i < ATTACKS; i++) mesh.current?.setColorAt(i, getsThrough(i, missed) ? red : ink);
    if (mesh.current?.instanceColor) mesh.current.instanceColor.needsUpdate = true;
    invalidate();
  }, [missed, invalidate]);

  useFrame((_, delta) => {
    if (!mesh.current) return;
    time.current += Math.min(delta, 0.1);
    DIRECTIONS.forEach((dir, i) => {
      const through = getsThrough(i, missed);
      // Without motion: caught dots rest on the shield, missed ones sit halfway to the model.
      const t = still
        ? APPROACH + (through ? 0.5 * (1 - APPROACH) : 0)
        : (time.current / PERIOD + i * 0.7549) % 1; // unrelated to the golden angle, or the dots form a spiral
      hit.copy(dir).multiplyScalar(SHIELD);
      let scale = through ? 0.13 : 0.085;
      if (t < APPROACH) {
        from.set(reach, hit.y * 1.5, hit.z * 1.5);
        dummy.position.lerpVectors(from, hit, t / APPROACH);
      } else {
        const after = (t - APPROACH) / (1 - APPROACH);
        dummy.position.copy(hit);
        if (through) dummy.position.multiplyScalar(1 - after * (1 - CORE / SHIELD));
        scale *= Math.min(1, (1 - after) * 4);
      }
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      mesh.current!.setMatrixAt(i, dummy.matrix);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, ATTACKS]} frustumCulled={false}>
      <sphereGeometry args={[1, 12, 12]} />
      <meshBasicMaterial />
    </instancedMesh>
  );
}

function Shield({ still }: { still: boolean }) {
  const ref = React.useRef<THREE.LineSegments>(null);
  const edges = React.useMemo(() => new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(SHIELD, 2)), []);
  useFrame((_, delta) => {
    if (ref.current && !still) ref.current.rotation.y += Math.min(delta, 0.1) * 0.08;
  });
  return (
    <lineSegments ref={ref} geometry={edges}>
      <lineBasicMaterial color={INK} transparent opacity={0.28} />
    </lineSegments>
  );
}

/** The shared model: pulses while a run is training. */
function Core({ running, still }: { running: boolean; still: boolean }) {
  const ref = React.useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (!ref.current || still) return;
    ref.current.scale.setScalar(running ? 1 + Math.sin(state.clock.elapsedTime * 4) * 0.08 : 1);
    ref.current.rotation.y += 0.004;
  });
  return (
    <mesh ref={ref}>
      <icosahedronGeometry args={[CORE, 1]} />
      <meshStandardMaterial color={INK} roughness={0.5} flatShading />
    </mesh>
  );
}

/** Model weights flowing client → server, one burst each time `round` changes. */
function Weights({ positions, round }: { positions: Vec3[]; round: number }) {
  const refs = React.useRef<(THREE.Mesh | null)[]>([]);

  React.useEffect(() => {
    if (round <= 0) return;
    const tweens = positions.flatMap((p, i) => {
      const mesh = refs.current[i];
      if (!mesh) return [];
      mesh.visible = true;
      const proxy = { t: 0 };
      return gsap.to(proxy, {
        t: 1,
        duration: 1.4,
        ease: "power2.inOut",
        delay: i * 0.06,
        onUpdate: () => mesh.position.set(...(p.map((v) => v * (1 - proxy.t)) as Vec3)),
        onComplete: () => {
          mesh.visible = false;
        },
      });
    });
    return () => tweens.forEach((t) => t.kill());
  }, [round, positions]);

  return positions.map((_, i) => (
    <mesh
      key={i}
      visible={false}
      ref={(el) => {
        refs.current[i] = el;
      }}
    >
      <sphereGeometry args={[0.12, 14, 14]} />
      <meshBasicMaterial color="white" />
    </mesh>
  ));
}

function Federation({ clients, round, still }: { clients: number; round: number; still: boolean }) {
  const orbit = React.useRef<THREE.Group>(null);
  const positions = React.useMemo(
    () =>
      Array.from({ length: clients }, (_, i): Vec3 => {
        const a = (i / clients) * Math.PI * 2;
        return [Math.cos(a) * RING, 0, Math.sin(a) * RING];
      }),
    [clients]
  );
  useFrame((_, delta) => {
    if (orbit.current && !still) orbit.current.rotation.y += Math.min(delta, 0.1) * 0.15;
  });
  return (
    <group rotation={[0.45, 0, 0.15]}>
      <group ref={orbit}>
        {positions.map((p, i) => (
          <React.Fragment key={i}>
            <mesh position={p}>
              <dodecahedronGeometry args={[0.28, 0]} />
              <meshStandardMaterial color={INK} roughness={0.5} flatShading />
            </mesh>
            <Line points={[p, [0, 0, 0]]} color={INK} lineWidth={1.5} />
          </React.Fragment>
        ))}
        {!still && <Weights positions={positions} round={round} />}
      </group>
    </group>
  );
}

interface SceneProps {
  clients: number;
  round: number;
  running: boolean;
  /** Attacks in every 100 that get through; null before there is a score. */
  missed: number | null;
  still: boolean;
}

/** The shield sits at the left edge of the canvas; attacks enter past the right edge. */
function Scene({ clients, round, running, missed, still }: SceneProps) {
  const width = useThree((s) => s.viewport.width);
  const left = Math.min(0, SHIELD + 0.5 - width / 2);
  return (
    <>
      <ambientLight intensity={2} />
      <directionalLight position={[4, 6, 5]} intensity={12} />
      <group position={[left, 0, 0]}>
        <Shield still={still} />
        <Core running={running} still={still} />
        <Federation clients={clients} round={round} still={still} />
        {missed !== null && <Attacks missed={missed} reach={width / 2 - left + 0.5} still={still} />}
      </group>
    </>
  );
}

export type HeroSceneProps = Omit<SceneProps, "still"> & { paused: boolean };

export default function HeroScene({ clients, paused, ...props }: HeroSceneProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  const visible = useInView(ref);
  const still = useReducedMotion() ?? false;
  // The hero is readable without it, so a browser with no WebGL just gets the text.
  const [supported] = React.useState(() => !!document.createElement("canvas").getContext("webgl2"));

  return (
    <div ref={ref} className="size-full">
      {supported && (
        <Canvas
          flat
          camera={{ position: [0, 1.4, 10], fov: 34 }}
          dpr={[1, 2]}
          frameloop={visible && !paused && !still ? "always" : "demand"}
        >
          <Scene clients={Math.min(10, Math.max(1, clients || 3))} still={still} {...props} />
        </Canvas>
      )}
    </div>
  );
}
