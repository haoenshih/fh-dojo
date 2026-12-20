// Official individual tournament points; independent of duel rating and seeding.
export const winBonus=w=>w>0?2*w-1:0;
export const marginPoints=(won,a,b)=>{const d=Math.abs(Number(a)-Number(b));return d>0?(won?2*d-1:-2*d):0};
export const podiumPoints=(n,place)=>{const tier=n>=9&&n<=16?[10,7,3]:n>=17&&n<=32?[20,15,8]:n>=33&&n<=64?[30,25,15]:n>=65&&n<=128?[50,35,25]:[0,0,0];return tier[place-1]||0};
export const botIds=data=>new Set((data.profiles||[]).filter(p=>p.event_bot_event_id).map(p=>p.id));
export const eligibleMatch=(m,bots)=>!m.event_bot_match&&m.status==='done'&&m.a&&m.b&&[m.a,m.b].includes(m.winner)&&!bots.has(m.a)&&!bots.has(m.b);
export function applyEventPoints(rows,matches,events){
 const byId=new Map(rows.map(r=>[r.id,r])),wins=new Map();
 const row=id=>{if(!byId.has(id)){const r={id,wins:0,losses:0,for:0,against:0,byes:0,points:0};rows.push(r);byId.set(id,r)}return byId.get(id)};
 for(const m of matches){const e=events.get(m.event_id);if(!e?.event_points_v2||e.participant_mode!=='individual')continue;
  const w=row(m.winner),l=row(m.winner===m.a?m.b:m.a);w.points-=3;w.points+=marginPoints(true,m.score_a,m.score_b);l.points+=marginPoints(false,m.score_a,m.score_b);
  const k=m.event_id+'|'+m.winner;wins.set(k,{id:m.winner,n:(wins.get(k)?.n||0)+1});
 }
 for(const x of wins.values())row(x.id).points+=winBonus(x.n);
 for(const e of events.values())if(e.event_points_v2&&e.status==='finished')for(const a of e.event_rank_awards||[])if(Number(a.points))row(a.player_id).points+=Number(a.points);
 return rows;
}
