const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export function detectType(b){
 if(b.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v))return ['png','image/png'];
 if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return ['jpg','image/jpeg'];
 if(b.length>=5&&[37,80,68,70,45].every((v,i)=>b[i]===v))return ['pdf','application/pdf'];
 return null;
}
export async function onRequest({request,env}){
 if(request.method!=='POST')return reply({error:'method_not_allowed'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'origin_denied'},403);
 if(env.CATMS_ENABLED!=='true'||!env.CATMS_SUPABASE_URL||!env.CATMS_SERVICE_ROLE_KEY)return reply({error:'unavailable'},503);
 const token=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 if(!token)return reply({error:'invalid_token'},401);
 const headers={apikey:env.CATMS_SERVICE_ROLE_KEY,Authorization:'Bearer '+env.CATMS_SERVICE_ROLE_KEY};
 const base=env.CATMS_SUPABASE_URL;
 const rpc=(name,args)=>fetch(base+'/rest/v1/rpc/'+name,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(args)});
 try{
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
 const status=await rpc('cyberarmy_status',{p_token_hash:hash});
 if(!status.ok)return reply({error:'status_unavailable'},502);
 const row=await status.json();
 if(!row||row.status!=='pending_payment'||!/^CA-AIP-[0-9]{3,}$/.test(row.participant_id))return reply({error:'reservation_unavailable'},409);
 const type=request.headers.get('Content-Type')||'';
 if(!type.startsWith('multipart/form-data;'))return reply({error:'invalid_content_type'},415);
 const reader=request.body?.getReader();if(!reader)return reply({error:'invalid_body'},400);
 let size=0;const chunks=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>5242880+65536){await reader.cancel();return reply({error:'body_too_large'},413)}chunks.push(value)}
 const form=await new Response(new Blob(chunks),{headers:{'Content-Type':type}}).formData();
 const file=form.get('receipt'),payer=form.get('payer'),reference=form.get('reference'),date=form.get('paid_on');
 if(!(file instanceof File)||file.size<1||file.size>5242880||typeof payer!=='string'||payer.trim().length<2||payer.length>150||typeof reference!=='string'||!reference.trim()||reference.length>100||typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return reply({error:'invalid_input'},400);
 const bytes=new Uint8Array(await file.arrayBuffer()),kind=detectType(bytes);
 if(!kind||file.type!==kind[1])return reply({error:'invalid_file'},415);
 const path=row.participant_id+'/'+crypto.randomUUID()+'.'+kind[0];
 const upload=await fetch(base+'/storage/v1/object/cyberarmy-receipts/'+path,{method:'POST',headers:{...headers,'Content-Type':kind[1],'x-upsert':'false','Cache-Control':'no-store'},body:bytes});
 if(!upload.ok)return reply({error:'upload_failed'},502);
 const result=await rpc('cyberarmy_submit_receipt',{p_token_hash:hash,p_reference:reference,p_payer:payer,p_paid_on:date,p_path:path});
 if(!result.ok){
 // Keep uncertain uploads private for reconciliation; never delete a potentially committed receipt.
 return reply({error:'submission_requires_review'},409);
 }
 return reply(await result.json());
 }catch{return reply({error:'submission_unavailable'},503)}
}
