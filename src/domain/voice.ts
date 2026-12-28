import {z} from "zod";
export const voiceMaxBytes=2_000_000;
export const voiceSeconds=18;
export function voiceMediaType(contentType:string|null){
  const type=contentType?.toLowerCase().split(";")[0].trim();
  if(type==="audio/webm")return {type,extension:"webm"};
  if(type==="audio/ogg")return {type,extension:"ogg"};
  if(type==="audio/mp4")return {type,extension:"mp4"};
  if(type==="audio/wav")return {type,extension:"wav"};
  return null;
}
export function voiceConfig(env:Record<string,string|undefined>){return env.GROQ_VOICE_ENABLED!=="false"&&env.GROQ_API_KEY?.trim()?{apiKey:env.GROQ_API_KEY}:null;}
const translated=z.object({text:z.string().trim().min(1).max(240)});
export async function translateVoice(config:{apiKey:string},data:Uint8Array,contentType:string,fetcher:typeof fetch=fetch){
  const media=voiceMediaType(contentType);
  if(!media||data.length===0||data.length>voiceMaxBytes)throw new Error("invalid_audio");
  const form=new FormData();form.append("model","whisper-large-v3");
  form.append("response_format","json");
  form.append("temperature","0");
  form.append("file",new Blob([new Uint8Array(data)],{type:media.type}),"instruction."+media.extension);
  const response=await fetcher("https://api.groq.com/openai/v1/audio/translations",{method:"POST",headers:{Authorization:"Bearer "+config.apiKey},body:form,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(20_000)});
  if(!response.ok){await response.body?.cancel();throw new Error(response.status===429?"voice_quota_reached":"voice_provider_failed");}
  const reader=response.body?.getReader();if(!reader)throw new Error("voice_provider_failed");
  let result="",length=0;const decoder=new TextDecoder();
  try{while(true){const {value,done}=await reader.read();if(done){result+=decoder.decode();break;}length+=value.byteLength;if(length>8192){await reader.cancel();throw new Error("voice_provider_failed");}result+=decoder.decode(value,{stream:true});}}
  finally{reader.releaseLock()}
  return translated.parse(JSON.parse(result)).text;
}
