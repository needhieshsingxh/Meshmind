"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { useRef, useMemo, type ReactNode } from "react";
import { CubicBezierCurve3, Group, Mesh, Vector3 } from "three";

const positions: [number, number, number][] = [[-2.35, 1.15, -0.3], [2.35, 0.7, 0.5], [0.55, -1.7, 1.05]];
const orange = "#ee7847";
const darkMetal = "#4a4d50";
const ivory = "#d9d1c4";

function AgentModule({ position, index }: { position: [number, number, number]; index: number }) {
  const group = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (!group.current) return;
    group.current.position.y = position[1] + Math.sin(clock.elapsedTime * .65 + index * 2) * .085;
    group.current.rotation.y = clock.elapsedTime * .16 + index;
    group.current.rotation.x = .22 + Math.sin(clock.elapsedTime * .4 + index) * .13;
  });
  return <group ref={group} position={position} scale={.68}>
    <mesh rotation={[Math.PI / 2, 0, 0]}>
      <torusGeometry args={[.63, .115, 18, 64]}/>
      <meshPhysicalMaterial color={ivory} metalness={.55} roughness={.25} clearcoat={.55}/>
    </mesh>
    <mesh rotation={[0, Math.PI / 2, 0]}>
      <torusGeometry args={[.65, .08, 18, 64]}/>
      <meshPhysicalMaterial color={darkMetal} metalness={.7} roughness={.24}/>
    </mesh>
    <mesh>
      <icosahedronGeometry args={[.41, 1]}/>
      <meshStandardMaterial color={index === 0 ? orange : "#a3a8a6"} roughness={.23} metalness={.35} emissive={index === 0 ? "#993318" : "#1e2526"} emissiveIntensity={.33}/>
    </mesh>
    <mesh position={[0, .66, 0]}><sphereGeometry args={[.065, 12, 12]}/><meshBasicMaterial color={orange}/></mesh>
  </group>;
}

function Link({ end, index }: { end: [number, number, number]; index: number }) {
  const dot = useRef<Mesh>(null);
  const curve = useMemo(() => {
    const target = new Vector3(...end).multiplyScalar(.85);
    return new CubicBezierCurve3(new Vector3(0, 0, 0), new Vector3(end[0] * .18, end[1] * .65, .8), new Vector3(end[0] * .55, end[1] * .85, end[2]), target);
  }, [end]);
  useFrame(({ clock }) => {
    if (dot.current) dot.current.position.copy(curve.getPoint((clock.elapsedTime * .23 + index * .33) % 1));
  });
  return <>
    <mesh><tubeGeometry args={[curve, 42, .017, 6, false]}/><meshStandardMaterial color="#7e4f3c" metalness={.6} roughness={.38}/></mesh>
    <mesh ref={dot}><sphereGeometry args={[.045, 12, 12]}/><meshBasicMaterial color="#ffad7b"/></mesh>
  </>;
}

function Hub() {
  const outer = useRef<Group>(null);
  const nucleus = useRef<Mesh>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (outer.current) {
      outer.current.rotation.y = t * .13;
      outer.current.rotation.z = .26 + Math.sin(t * .25) * .12;
    }
    if (nucleus.current) nucleus.current.rotation.y = -t * .24;
  });
  return <group>
    <mesh ref={nucleus}>
      <icosahedronGeometry args={[.66, 2]}/>
      <meshPhysicalMaterial color="#db6439" roughness={.22} metalness={.4} emissive="#b23d1c" emissiveIntensity={.45} clearcoat={.8}/>
    </mesh>
    <group ref={outer} rotation={[.28, .3, .22]}>
      <mesh rotation={[.3, .2, 0]}>
        <torusGeometry args={[1.12, .19, 24, 100, Math.PI * 1.65]}/>
        <meshPhysicalMaterial color={ivory} metalness={.5} roughness={.19} clearcoat={.5}/>
      </mesh>
      <mesh rotation={[Math.PI / 2, .4, .3]}>
        <torusGeometry args={[.99, .13, 20, 90, Math.PI * 1.72]}/>
        <meshPhysicalMaterial color="#626669" metalness={.8} roughness={.21} clearcoat={.4}/>
      </mesh>
      <mesh rotation={[.55, -.65, 1.15]}>
        <torusGeometry args={[1.27, .045, 12, 100, Math.PI * 1.8]}/>
        <meshStandardMaterial color={orange} emissive="#a33211" emissiveIntensity={.22} roughness={.35} metalness={.5}/>
      </mesh>
    </group>
  </group>;
}

function NetworkModel() {
  const world = useRef<Group>(null);
  useFrame(({ pointer }) => {
    if (world.current) {
      world.current.rotation.y += (pointer.x * .13 - world.current.rotation.y) * .035;
      world.current.rotation.x += (-pointer.y * .10 - world.current.rotation.x) * .035;
    }
  });
  return <group ref={world}>
    {positions.map((position, i) => <Link key={i} end={position} index={i}/>)}
    <Hub/>
    {positions.map((position, i) => <AgentModule key={i} position={position} index={i}/>)}
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.95, -.4]}>
      <ringGeometry args={[2.5, 2.51, 100]}/><meshBasicMaterial color="#564b45" transparent opacity={.38}/>
    </mesh>
  </group>;
}

export default function HeroScene({ active, fallback }: { active: boolean; fallback: ReactNode }) {
  return <Canvas
    camera={{ position: [0, .3, 8.8], fov: 40 }}
    dpr={[1, 1.5]}
    frameloop={active ? "always" : "never"}
    gl={{ alpha: true, antialias: true, powerPreference: "low-power" }}
    fallback={fallback}
  >
    <ambientLight intensity={1.8}/>
    <directionalLight color="#fff1e0" position={[-3, 5, 5]} intensity={3.1}/>
    <directionalLight color="#e77948" position={[4, -1, 3]} intensity={1.9}/>
    <directionalLight color="#8ea5b0" position={[1, 4, -5]} intensity={2.5}/>
    <NetworkModel/>
  </Canvas>;
}
