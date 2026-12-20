// Official individual tournament points; independent of duel rating and seeding.
export const POINT_DEFAULTS={win_first:1,win_step:2,margin_first:1,margin_step:2,loss_step:2,podium:[[0,0,0],[10,7,3],[20,15,8],[30,25,15],[50,35,25]],tiers:[0,25,50,100,200,400,800,1600],duel_tiers:[0,1100,1200,1300,1450,1600,1800,2000],team_tiers:[0,100,250,500,900,1500,2300,3500,5000],duel_win:20,duel_loss:20,team_win:25,team_loss:10,team_win_xp:100,team_loss_xp:40};
export const winBonus=(w,r=POINT_DEFAULTS)=>w>0?(r?.win_first??1)+(w-1)*(r?.win_step??2):0;
export const marginPoints=(won,a,b,r=POINT_DEFAULTS)=>{const d=Math.abs(Number(a)-Number(b));return d>0?(won?r.margin_first+(d-1)*r.margin_step:-r.loss_step*d):0};
export const podiumPoints=(n,place,r=POINT_DEFAULTS)=>{const idx=n>=1&&n<=8?0:n>=9&&n<=16?1:n>=17&&n<=32?2:n>=33&&n<=64?3:n>=65&&n<=128?4:-1;return (r.podium||POINT_DEFAULTS.podium)[idx]?.[place-1]||0};
export const botIds=data=>new Set((data.profiles||[]).filter(p=>p.event_bot_event_id).map(p=>p.id));
export const eligibleMatch=(m,bots)=>!m.event_bot_match&&m.status==='done'&&m.a&&m.b&&[m.a,m.b].includes(m.winner)&&!bots.has(m.a)&&!bots.has(m.b);
export function applyEventPoints(rows,matches,events){
 const byId=new Map(rows.map(r=>[r.id,r])),wins=new Map();
 const row=id=>{if(!byId.has(id)){const r={id,wins:0,losses:0,for:0,against:0,byes:0,points:0};rows.push(r);byId.set(id,r)}return byId.get(id)};
 for(const m of matches){const e=events.get(m.event_id);if(!e?.event_points_v2||e.participant_mode!=='individual')continue;
  const w=row(m.winner),l=row(m.winner===m.a?m.b:m.a);const rule=e.event_point_rule||POINT_DEFAULTS;w.points-=3;w.points+=marginPoints(true,m.score_a,m.score_b,rule);l.points+=marginPoints(false,m.score_a,m.score_b,rule);
  const k=m.event_id+'|'+m.winner;wins.set(k,{id:m.winner,n:(wins.get(k)?.n||0)+1,rule});
 }
 for(const x of wins.values())row(x.id).points+=winBonus(x.n,x.rule);
 for(const e of events.values())if(e.event_points_v2&&e.status==='finished')for(const a of e.event_rank_awards||[])if(Number(a.points))row(a.player_id).points+=Number(a.points);
 return rows;
}
