// Cloudflare Pages Function. Secrets are configured in the deployment environment.
const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
export async function onRequest({request,env,params}){
 if(request.method!=='POST')return reply({error:'method_not_allowed'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'origin_denied'},403);
 if(env.CATMS_ENABLED!=='true'||!env.CATMS_SUPABASE_URL||!env.CATMS_SERVICE_ROLE_KEY)return reply({error:'registration_unavailable'},503);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return reply({error:'invalid_content_type'},415);
 try{
 const reader=request.body?.getReader();if(!reader)return reply({error:'invalid_body'},400);
 let size=0;const chunks=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192){await reader.cancel();return reply({error:'body_too_large'},413)}chunks.push(value)}
 const body=JSON.parse(await new Blob(chunks).text());
 const action=params.action;
 let rpc,args,token;
 if(action==='reserve'){
 if(body.ethics!==true||typeof body.name!=='string'||typeof body.email!=='string'||typeof body.phone!=='string'||typeof body.challenge!=='string'||!env.CATMS_TURNSTILE_SECRET)return reply({error:'invalid_input'},400);
 const check=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.CATMS_TURNSTILE_SECRET,response:body.challenge})});
 const verdict=await check.json();if(!verdict.success||verdict.hostname!==new URL(request.url).hostname||verdict.action!=='catms_reserve')return reply({error:'challenge_failed'},403);
 token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
 rpc='cyberarmy_reserve';args={p_batch:'aip-001',p_name:body.name,p_email:body.email,p_phone:body.phone,p_token_hash:await hash(token)};
 }else if(action==='status'||action==='sessions'){
 if(typeof body.token!=='string'||!/^[a-f0-9]{64}$/.test(body.token))return reply({error:'invalid_token'},400);
 rpc=action==='sessions'?'cyberarmy_live_sessions':'cyberarmy_status';args={p_token_hash:await hash(body.token)};
 }else return reply({error:'not_found'},404);
 const result=await fetch(env.CATMS_SUPABASE_URL+'/rest/v1/rpc/'+rpc,{method:'POST',headers:{apikey:env.CATMS_SERVICE_ROLE_KEY,Authorization:'Bearer '+env.CATMS_SERVICE_ROLE_KEY,'Content-Type':'application/json'},body:JSON.stringify(args)});
 const data=await result.json();
 if(!result.ok){const known=['registration_closed','batch_full','invalid_input'];return reply({error:known.includes(data.message)?data.message:data.code==='23505'?'duplicate_registration':'request_failed'},409)}
 if(!data)return reply({error:'not_found'},404);
 return reply(token?{...data,token}:data);
 }catch{return reply({error:'request_failed'},400)}
}
