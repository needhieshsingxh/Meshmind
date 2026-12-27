import type {NextRequest} from "next/server";
import {apiFailure,json} from "@/server/http";
import {requireSession} from "@/server/sessions";
import {attendanceFixture,fixtureVersion} from "@/fixtures/attendance";
export const runtime="nodejs";
export async function GET(req:NextRequest){
  try{await requireSession(req);return json({synthetic:true,version:fixtureVersion,rows:attendanceFixture});}catch(error){return apiFailure(error);}
}
