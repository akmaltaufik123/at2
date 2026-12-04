const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function onRequest({request,env}){
 if(request.method!=='POST')return reply({error:'method_not_allowed'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'origin_denied'},403);
 if(env.CATMS_ADMIN_ENABLED!=='true'||env.CATMS_PASSWORD_LOGIN_ENABLED!=='true'||!env.CATMS_SUPABASE_URL||!env.CATMS_PUBLISHABLE_KEY||!env.CATMS_SERVICE_ROLE_KEY)return reply({error:'unavailable'},503);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return reply({error:'invalid_content_type'},415);
 try{
 const reader=request.body?.getReader();if(!reader)return reply({error:'invalid_body'},400);
 let size=0;const chunks=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4096){await reader.cancel();return reply({error:'body_too_large'},413)}chunks.push(value)}
 const b=JSON.parse(await new Blob(chunks).text());
 if(typeof b.email!=='string'||b.email.length>254||typeof b.password!=='string'||!b.password||b.password.length>1024)return reply({error:'invalid_credentials'},401);
 const base=env.CATMS_SUPABASE_URL;
 const auth=await fetch(base+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:env.CATMS_PUBLISHABLE_KEY,'Content-Type':'application/json'},body:JSON.stringify({email:b.email.trim(),password:b.password})});
 if(!auth.ok)return reply({error:'login_failed'},auth.status===429?429:401);
 const session=await auth.json(),id=session.user?.id;
 if(typeof id!=='string'||! /^[0-9a-f-]{36}$/.test(id)||typeof session.access_token!=='string')return reply({error:'login_failed'},401);
 const allow=await fetch(base+'/rest/v1/cyberarmy_admins?select=user_id&active=eq.true&user_id=eq.'+id,{headers:{apikey:env.CATMS_SERVICE_ROLE_KEY,Authorization:'Bearer '+env.CATMS_SERVICE_ROLE_KEY}});
 if(!allow.ok||!(await allow.json()).length)return reply({error:'login_failed'},401);
 return reply({access_token:session.access_token,expires_in:session.expires_in});
 }catch{return reply({error:'unavailable'},503)}
}
