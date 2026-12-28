import type { Metadata } from "next";
import { Workspace } from "@/components/workspace";
export const metadata:Metadata={title:"Judge demo"};
export default function DemoPage(){return <Workspace demoMode/>}
