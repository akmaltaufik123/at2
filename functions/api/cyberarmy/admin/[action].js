const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function onRequest({request,env,params}){
 if(env.CATMS_ADMIN_ENABLED!=='true'||!env.CATMS_SUPABASE_URL||!env.CATMS_SERVICE_ROLE_KEY||!env.CATMS_PUBLISHABLE_KEY)return reply({error:'unavailable'},503);
 const token=request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9._-]{20,8192})$/)?.[1];
 if(!token)return reply({error:'unauthorized'},401);
 const base=env.CATMS_SUPABASE_URL;
 const headers={apikey:env.CATMS_SERVICE_ROLE_KEY,Authorization:'Bearer '+env.CATMS_SERVICE_ROLE_KEY};
 try{
 const auth=await fetch(base+'/auth/v1/user',{headers:{apikey:env.CATMS_PUBLISHABLE_KEY,Authorization:'Bearer '+token}});
 if(!auth.ok)return reply({error:'unauthorized'},401);
 const user=await auth.json();
 if(!/^[0-9a-f-]{36}$/.test(user.id))return reply({error:'unauthorized'},401);
 const allow=await fetch(base+'/rest/v1/cyberarmy_admins?select=user_id&active=eq.true&user_id=eq.'+user.id,{headers});
 if(!allow.ok||!(await allow.json()).length)return reply({error:'forbidden'},403);
 if(params.action==='sessions'&&request.method==='GET'){
 const result=await fetch(base+'/rest/v1/cyberarmy_sessions?batch_id=eq.aip-001&order=starts_at.asc',{headers});
 return result.ok?reply(await result.json()):reply({error:'query_failed'},502);
 }
 if(params.action==='sessions'&&request.method==='POST'){
 if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'origin_denied'},403);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return reply({error:'invalid_content_type'},415);
 const reader=request.body?.getReader();if(!reader)return reply({error:'invalid_body'},400);
 let size=0;const chunks=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192){await reader.cancel();return reply({error:'body_too_large'},413)}chunks.push(value)}
 const b=JSON.parse(await new Blob(chunks).text());
 if(b.id!==undefined&&(typeof b.id!=='string'||! /^[0-9a-f-]{36}$/.test(b.id)))return reply({error:'invalid_id'},400);
 if(!['google_meet','zoom','teams'].includes(b.platform)||typeof b.meeting_url!=='string'||b.meeting_url.length>2048||typeof b.published!=='boolean'||typeof b.closed!=='boolean')return reply({error:'invalid_input'},400);
 const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(v)&&Number.isFinite(Date.parse(v));
 if(!validDate(b.starts_at)||!validDate(b.release_at)||Date.parse(b.release_at)>Date.parse(b.starts_at)||(b.ends_at!==null&&(!validDate(b.ends_at)||Date.parse(b.ends_at)<=Date.parse(b.starts_at))))return reply({error:'invalid_schedule'},400);
 const url=new URL(b.meeting_url),host=url.hostname;
 if(url.protocol!=='https:'||url.username||url.password||url.port||!(b.platform==='google_meet'?host==='meet.google.com':b.platform==='zoom'?(host==='zoom.us'||host.endsWith('.zoom.us')):host==='teams.microsoft.com'))return reply({error:'invalid_url'},400);
 const payload={batch_id:'aip-001',platform:b.platform,meeting_url:b.meeting_url,starts_at:b.starts_at,release_at:b.release_at,ends_at:b.ends_at,published:b.published,closed:b.closed};
 const result=await fetch(base+'/rest/v1/cyberarmy_sessions'+(b.id?'?batch_id=eq.aip-001&id=eq.'+b.id:''),{method:b.id?'PATCH':'POST',headers:{...headers,'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify(payload)});
 if(!result.ok)return reply({error:'save_failed'},409);
 const saved=await result.json();return saved.length?reply(saved[0]):reply({error:'not_found'},404);
 }
 if(params.action==='participants'&&request.method==='GET'){
 const url=new URL(request.url),offset=Number(url.searchParams.get('offset')||0);
 if(!Number.isSafeInteger(offset)||offset<0||offset>100000)return reply({error:'invalid_offset'},400);
 const query='select=participant_id,full_name,email,phone,status,expires_at,cyberarmy_payments(bank_reference,payer_name,paid_on,amount_sen,verified_at,review_reason)&batch_id=eq.aip-001&order=id.asc&limit=100&offset='+offset;
 const result=await fetch(base+'/rest/v1/cyberarmy_registrations?'+query,{headers});
 return result.ok?reply(await result.json()):reply({error:'query_failed'},502);
 }
 if(params.action==='receipt'&&request.method==='GET'){
 const id=new URL(request.url).searchParams.get('participant_id');
 if(!id||!/^CA-AIP-[0-9]{3,}$/.test(id))return reply({error:'invalid_input'},400);
 const lookup=await fetch(base+'/rest/v1/cyberarmy_registrations?select=cyberarmy_payments(receipt_path)&batch_id=eq.aip-001&participant_id=eq.'+id,{headers});
 if(!lookup.ok)return reply({error:'query_failed'},502);
 const rows=await lookup.json(),p=rows[0]?.cyberarmy_payments;
 const path=(Array.isArray(p)?p[0]:p)?.receipt_path;
 if(typeof path!=='string'||!path.startsWith(id+'/')||!/^CA-AIP-[0-9]{3,}\/[0-9a-f-]{36}\.(jpg|png|pdf)$/.test(path))return reply({error:'not_found'},404);
 const file=await fetch(base+'/storage/v1/object/authenticated/cyberarmy-receipts/'+path,{headers});
 if(!file.ok)return reply({error:'receipt_unavailable'},502);
 return new Response(file.body,{headers:{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="'+id+'.'+path.split('.').pop()+'"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
 }
 if(params.action==='review'&&request.method==='POST'){
 if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'origin_denied'},403);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return reply({error:'invalid_content_type'},415);
 const reader=request.body?.getReader();if(!reader)return reply({error:'invalid_body'},400);
 let size=0;const chunks=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4096){await reader.cancel();return reply({error:'body_too_large'},413)}chunks.push(value)}
 const b=JSON.parse(await new Blob(chunks).text());
 if(typeof b.participant_id!=='string'||!/^CA-AIP-[0-9]{3,}$/.test(b.participant_id)||!['confirmed','rejected'].includes(b.decision)||typeof b.reason!=='string'||b.reason.length>500)return reply({error:'invalid_input'},400);
 const result=await fetch(base+'/rest/v1/rpc/cyberarmy_review_payment',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({p_actor:user.id,p_participant:b.participant_id,p_decision:b.decision,p_reason:b.reason,p_bank_checked:b.bank_checked===true})});
 return result.ok?reply(await result.json()):reply({error:'review_failed'},409);
 }
 return reply({error:'not_found'},404);
 }catch{return reply({error:'unavailable'},503)}
}
