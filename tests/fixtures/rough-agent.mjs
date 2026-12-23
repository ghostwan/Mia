#!/usr/bin/env node
// Faux agent ACP difficile, pour e2e/chat-robust.js : muet, qui plante, lent, bavard (plus de 1 Mo), à deux cartes à la fois.
import { createInterface } from 'node:readline';
const out=(o)=>process.stdout.write(JSON.stringify(o)+'\n'); let n=1,s=0,url; const canc=new Set(); const W=(ms)=>new Promise(r=>setTimeout(r,ms));
const mcp=async(name,args={})=>{const r=await(await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:n++,method:'tools/call',params:{name,arguments:args}})})).json();return r.result.content[0].text;};
const jira=(t)=>mcp('jira_create_issue',{project:'MIA',issue_type:'Task',summary:t,description:'x'});
createInterface({input:process.stdin}).on('line',async(l)=>{const m=JSON.parse(l);const ok=(r)=>out({jsonrpc:'2.0',id:m.id,result:r});
 if(m.method==='initialize')return ok({protocolVersion:1,agentCapabilities:{}});
 if(m.method==='session/cancel'){canc.add(m.params.sessionId);return;}
 if(m.method==='session/new'){url=m.params.mcpServers[0].url; if(process.env.HANG_NEW)return; return ok({sessionId:'s'+(++s)});}
 if(m.method==='session/prompt'){const sid=m.params.sessionId;const q=m.params.prompt.map(b=>b.text||'').join('\n').split('</conversation_precedente>').pop().split('</consignes>').pop();
  const say=(t)=>out({jsonrpc:'2.0',method:'session/update',params:{sessionId:sid,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:t}}}});
  if(/REFAIS/.test(q)){globalThis.turn=(globalThis.turn||0)+1; if(globalThis.turn>1)process.exit(4); say('première réponse');}
  else if(/QA/.test(q)){say('A commence. ');await W(3000);const r=await jira('ticket de A');say('A: '+r.slice(0,60));}
  else if(/QB/.test(q)){say('B commence. ');await W(/LONG/.test(q)?6000:500);say('B fini.');}
  else if(/PARA/.test(q)){const r=await Promise.all([jira('un'),jira('deux')]);say('PARA fini');}
  else if(/CRASH/.test(q)){say('Voici un long début de réponse utile. ');await W(1000);process.exit(3);}
  else if(/GROS/.test(q)){out({jsonrpc:'2.0',method:'session/update',params:{sessionId:sid,update:{sessionUpdate:'tool_call',toolCallId:'g',title:'lire page',kind:'read',rawOutput:{content:'x'.repeat(1100000)}}}});await W(500);say('GROS fini');}
  else if(/SOURD/.test(q)){say('je travaille');return;}
  else {await W(1500);say('Rep normale a: '+q.slice(-20));}
  return ok({stopReason:canc.has(sid)?'cancelled':'end_turn'});}
 if(m.id!==undefined&&m.method)ok({});
});
